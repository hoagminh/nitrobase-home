---
title: "Wie sich eine Docker-Control-Plane selbst aktualisiert, ohne mitten im Neustart abzubrechen"
description: "Wer eine selbst gehostete Control Plane entwickelt, die in Docker läuft, wird irgendwann nach einem..."
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fepqaitinzihiuc2flqip.png"
featured: false
draft: false
---

Wer eine selbst gehostete Control Plane entwickelt, die in Docker läuft, wird irgendwann nach einem Ein-Klick-Button „Upgrade Panel“ gefragt.

Die naive Implementierung wirkt verlockend: Man führt einfach `docker compose pull && docker compose up -d panel` direkt aus dem Panel-Container heraus aus.

In dem Moment, in dem Docker den alten `panel`-Container stoppt, um ihn mit dem neuen Image neu zu erstellen, **wird der Prozess, der das Upgrade ausführt, mitten im Lauf beendet.** Niemand ist mehr da, um zu prüfen, ob die neue Version tatsächlich hochfährt, niemand kann ein Rollback auslösen, falls eine Migration fehlschlägt, und der Upgrade-Job in der Datenbank bleibt für immer im Status `running` hängen.

Genau das ist das Bootstrap-Paradoxon hinter den **Self-Upgrades der Control Plane** in Nitrobase (`services/upgrade/state-machine.ts` und `services/upgrade/updater-script.ts`).

Nitrobase wurde erst kürzlich veröffentlicht und befindet sich noch in der **Beta**. Statt nur für Panel-Updates einen zusätzlichen, ständig laufenden Daemon anzubinden, teilt Nitrobase den Upgrade-Lebenszyklus sauber auf zwei Prozesse auf: Das Panel selbst übernimmt alle umkehrbaren Vorbereitungsschritte und übergibt den destruktiven Container-Austausch anschließend an einen kurzlebigen, abgekoppelten (detached) **Updater-Container**, der den Neustart überdauert.

## 1. Die State Machine über die Neustartgrenze hinweg aufteilen

Das Upgrade ist als strikter endlicher Automat (Finite State Machine) mit zehn Phasen und einer expliziten Tabelle erlaubter Übergänge (`transitions` in `state-machine.ts`) modelliert:

```text
Panel owns:    preflight -> backup -> pull -> handoff
                                                 |
                                                 v  (detached docker run -d)
Updater owns:                             switching -> health -> succeeded
                                               |          |
                                               +----------+--> rolling_back -> rolled_back | failed
```

Die Trennung der Zuständigkeiten entlang der `handoff`-Grenze verschafft zwei wesentliche Garantien:

1. **Vor `handoff` ändert sich nichts.** Schlägt `preflight`, das Datenbank-`backup` oder `docker pull` fehl, wird das Upgrade sauber innerhalb des Panels beendet, bevor `.env` oder irgendein laufender Container angerührt wird.
2. **Jeder Übergang ist ausschließlich vorwärtsgerichtet.** Der Updater schreibt strukturierte Marker (`@@nitrobase-upgrade <phase>`) nach stdout. Wenn das jeweilige überlebende Panel das Log erneut abspielt (`replayPhases`), werden nicht in der Reihenfolge liegende oder doppelte Marker ignoriert – ein Marker kann das Upgrade niemals zurücksetzen oder über eine Endphase (`succeeded`, `rolled_back`, `failed`) hinausbewegen.

## 2. Übergabe an einen detached Updater-Container – ganz ohne Shell-Interpolation

Erreicht das Panel die Phase `handoff`, führt es zunächst `updaterClearCommand` aus, um sicherzustellen, dass kein früherer Updater-Container mehr läuft (ist noch einer aktiv, wird abgelehnt; ein beendeter wird andernfalls entfernt).

Anschließend startet es einen abgekoppelten Hilfscontainer (`updaterRunCommand`) mit:

- eingehängtem Docker-Socket des Hosts (`-v /var/run/docker.sock:/var/run/docker.sock`),
- dem Installationsverzeichnis des Panels unter exakt demselben Host-Pfad eingehängt (`-v <dir>:<dir> -w <dir>`), damit relative Compose-Pfade identisch aufgelöst werden,
- zwei Container-Labels: `upgrade=<deploymentId>` und `instance=<instanceId>`,
- **keinerlei String-Interpolation im Shell-Skript:** `UPDATER_SCRIPT` ist ein statisches, konstantes Shell-Skript. Jeder validierte Parameter (`SB_TARGET`, `SB_PREVIOUS`, `SB_DIR`, `SB_PROJECT`, `SB_SERVICE`, `SB_CONTAINER`, `COMPOSE_FILE`) wird nach einer Regex-Validierung (`IMAGE_TAG`, `SAFE_NAME`, `HOST_PATH`) strikt über Umgebungsvariablen der Form `-e KEY=VAL` übergeben.

Ein subtiles Docker-Detail: Zum Startzeitpunkt kennt das Panel seine eigene Container-*ID*, aber `docker compose up -d` erstellt das Panel mit einer **neuen Container-ID** unter demselben Container-*Namen* neu. Daher übergibt `updaterRunCommand` den Wert `SB_CONTAINER=<containerName>`, sodass der Updater den neu erstellten Container nach dem Austausch weiterhin inspizieren kann.

## 3. Atomare `.env`-Anpassungen, `--pull never` und Offline-Rollback

Innerhalb von `UPDATER_SCRIPT` ist jeder Schritt so ausgelegt, dass er auch dann sicher fehlschlägt, wenn die Registry oder das Netzwerk mitten im Upgrade ausfällt:

1. **Ablehnung bei fehlenden Vorbedingungen (`exit 2`):** Bevor irgendetwas verändert wird, prüft der Updater, ob `.env` existiert und `docker image inspect "$SB_IMAGE_REPO:$SB_TARGET"` lokal erfolgreich ist. Falls nicht, beendet er sich mit `UPDATER_EXIT.refused (2)` – es wurde nichts angerührt.
2. **Atomares Neuschreiben von `.env`:** Er kopiert `.env` nach `.env.before-upgrade` (`cp -p`), bearbeitet eine temporäre `.env.upgrade-tmp`, setzt `chmod 600` und ersetzt `.env` atomar mit `mv -f`.
3. **Offline-Wechsel (`--pull never`):** Er führt Folgendes aus:
   ```sh
   docker compose --project-directory "$SB_DIR" --project-name "$SB_PROJECT" \
     up -d --no-deps --pull never "$SB_SERVICE"
   ```
   Durch `--no-deps` wird verhindert, dass unbeteiligte Services neu gestartet werden, und `--pull never` garantiert, dass weder das Upgrade noch ein anschließendes Rollback jemals auf eine externe Registry wartet und blockiert.
4. **Image- und Health-Prüfung:** `wait_healthy` fragt `docker inspect` wiederholt ab, bis **sowohl** `{{.Config.Image}}` gleich `$SB_IMAGE_REPO:$SB_TARGET` ist **als auch** `State.Status/Health` den Wert `running/healthy` hat (so bleibt genug Zeit, damit Datenbankmigrationen beim Einstiegspunkt abgeschlossen werden können).
5. **Automatisches Rollback:** Schlägt `compose up` fehl oder läuft der Health Check in ein Timeout, gibt der Updater das Ende der `docker logs` des fehlgeschlagenen Panel-Containers aus, schreibt `.env` zurück auf `SB_PREVIOUS`, führt `compose up -d --no-deps --pull never` aus und wartet darauf, dass der alte Container wieder `running/healthy` meldet.

## 4. Wie das *neue* (oder *wiederhergestellte*) Panel das abgeschlossene Upgrade übernimmt

Bemerkenswert ist, dass `updaterRunCommand` bewusst auf `--rm` verzichtet.

Wenn der Updater fertig ist, bleibt sein gestoppter Container lange genug erhalten, damit das jeweils aktive Panel – im Erfolgsfall die neue Version, beim Rollback die wiederhergestellte Version oder die ursprüngliche Version, falls `handoff` abgelehnt hat – ihn über `updaterStateCommand` (`docker inspect`-Status, Exit-Code und `upgrade`-Label) auslesen kann:

| Updater-Exit-Code | Zuletzt abgespielte Phase | Zugeordnetes Ergebnis (`outcomeOfUpdater`) | Bedeutung |
|---|---|---|---|
| `0` | `succeeded` | `succeeded` | Neues Panel-Image läuft und ist healthy |
| `10` | `rolled_back` | `rolled_back` | Wechsel oder Health Check fehlgeschlagen; vorheriges Image ist wieder healthy |
| `2` | nicht `switching` | `rolled_back` | Vorbedingung vor jeglicher Änderung abgelehnt; alte Version läuft weiterhin |
| `11` (oder anderer) | beliebig | `failed` | Rollback fehlgeschlagen oder unerwarteter Absturz; `.env.before-upgrade` bleibt für eine manuelle Wiederherstellung auf dem Datenträger |

Das überlebende Panel spielt die `@@nitrobase-upgrade <phase>`-Marker aus `docker logs` erneut ab, hängt die vollständige Updater-Ausgabe an den Deployment-Job an, finalisiert den Job-Status und entfernt den gestoppten Updater-Container.

## Was dieses Design nicht auf magische Weise löst

Ein automatisiertes Container-Rollback stellt das vorherige Image und die `.env` wieder her, **nicht** aber eine destruktive Datenbankschema-Migration. Wenn ein neues Release eine Spalte löscht oder eine Tabelle so verändert, dass die vorherige Binary sie nicht mehr lesen kann, reicht ein reines Image-Rollback nicht aus – genau deshalb läuft `backup` als verpflichtende Phase *vor* `pull` und `handoff`, damit dem Betreiber weiterhin ein Snapshot vom Stand vor dem Upgrade auf dem Datenträger zur Verfügung steht.

## Meine Checkliste für Self-Upgrades eines Docker-Services

- Niemals `docker compose up` für den eigenen Container aus demselben Prozess heraus ausführen
- Alle umkehrbaren Schritte (`preflight`, `backup`, `pull`) in der Hauptanwendung belassen; nur Austausch + Health Check + Rollback an einen detached Hilfscontainer übergeben
- Parameter über validierte Umgebungsvariablen an den Updater übergeben, nicht per Shell-String-Interpolation
- `--pull never` sowohl für den Wechsel als auch für das Rollback verwenden, damit die Wiederherstellung niemals von der Erreichbarkeit der Registry abhängt
- Den beendeten Updater-Container behalten (kein `--rm`), mit strukturierten Phasen-Markern und eindeutigen Exit-Codes, sodass die neu gestartete App dessen Logs und Endstatus übernehmen kann

Self-Upgrades verlieren ihren Schrecken in genau dem Moment, in dem der Prozess, der den Austausch durchführt, nicht mehr der Prozess ist, der ersetzt wird.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
