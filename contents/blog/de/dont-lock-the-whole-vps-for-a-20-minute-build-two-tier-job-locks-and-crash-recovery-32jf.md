---
title: "Nicht den gesamten VPS für einen 20-Minuten-Build sperren: Zweistufige Job-Locks und Crash-Recovery"
description: "Wenn man eine Control Plane baut, die SSH- und Docker-Befehle auf einem VPS ausführt, zeigt sich der erste..."
publishedAt: "2026-12-01"
author: "nitrobase"
category: "engineering"
tags:
  - "architecture"
  - "devops"
  - "typescript"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F5ao6wrnbtct7g727uzrz.png"
featured: false
draft: false
---

Wenn man eine Control Plane baut, die SSH- und Docker-Befehle auf einem VPS ausführt, zeigt sich der erste Concurrency-Bug ziemlich schnell: Zwei Deploys überschneiden sich, schreiben gleichzeitig `.env` und `docker-compose.yml` und hinterlassen eine defekte App.

Die naheliegende Lösung ist ein einzelner Mutex pro Server (`lock(serverId)`).

Das verhindert zwar überlappende Deploys – schafft aber sofort ein neues Betriebsproblem. Sobald App A einen 20-minütigen Git-Docker-Build oder einen langen geplanten Wartungs-Task startet, ist der gesamte Server gesperrt. Man kann weder die Umgebungsvariablen von App B bearbeiten noch eine Domain zu App C hinzufügen oder ein Backup von App D ausführen, bis App A fertig ist.

Gleichzeitig schlummert ein zweites Problem bis zum ersten unerwarteten Neustart des Panels: Was passiert, wenn der Control-Plane-Prozess mitten in einem Backup oder Restore abstürzt, nachdem bereits `docker compose stop` für Postgres ausgeführt wurde?

Genau darum geht es beim Design von **Job-Locking, Idle-Draining und Crash-Recovery** in Nitrobase.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Sein Job-Runner ist keine Multi-Region-Workflow-Engine wie Temporal, sondern läuft innerhalb eines einzigen Control-Plane-Prozesses mit reinen, per Unit-Test geprüften Lock-Regeln (`locks.ts`), Idle-Hooks (`idle-hooks.ts`) und Boot-Recovery (`recovery.ts`).

## 1. Zweistufige Locks in einer gemeinsamen Registry

Statt sich zwischen „den ganzen Server sperren“ und „nur die App sperren“ zu entscheiden, kombiniert Nitrobase zwei Lock-Scopes in einem einzigen `serverLocks`-Set (`jobs/locks.ts`):

- **Server-Lock (`<serverId>`):** Wird von Jobs auf Server-Ebene (`bootstrap`, `deploy`, `backup`, Multi-Server-Transfers über `alsoLock`) sowie kurzen `withServerLock`-Mutationen gehalten.
- **App-Lock (`app:<appId>`):** Wird von langlaufenden App-bezogenen Jobs gehalten (Git-Builds und geplante Task-Läufe).

Die beiden Scopes blockieren sich gegenseitig asymmetrisch, je nachdem, ob eine Operation nur eine einzelne App oder den gesamten Host betrifft:

| Eingehende Operation | Blockiert durch `<serverId>`? | Blockiert durch `app:<appId>`? | Warum |
|---|---|---|---|
| **App-bezogener Job** (Build / Task für App A) | Nur, wenn das Lock von einem serverweiten Job (`appId: null`), einem anderen Job für App A oder einer reinen `withServerLock`-Mutation gehalten wird | Nur, wenn `app:A` bereits gesperrt ist | Zwei Builds für App A können sich nicht überschneiden, aber Tasks und Einstellungen von App B bleiben frei |
| **Server-Level-Job für App B** (Deploy / Backup) | Ja (einschließlich aller `alsoLock`-Server) | Nur, wenn `app:B` gesperrt ist | Der 20-Minuten-Build von App A blockiert nicht das Deployment von App B |
| **Serverweiter Job (`appId: null`)** (Bootstrap, Orphan-Bereinigung) | Ja | Ja – blockiert durch *jedes* aktive `app:*`-Lock auf diesem Server | Host-weite Operationen geraten nie mit laufenden Builds oder Tasks in Konflikt |
| **`withServerLock`-Mutation** (Einstellungen, Domains, Ressourcen) | Ja | Nur `app:<appId>`, wenn `appId` übergeben wird; *alle* App-Locks bei serverweiten Änderungen | Das Bearbeiten der Domains von App B bleibt reaktionsschnell, während App A kompiliert |

Wenn ein langer Git-Build unter seinem `app:<appId>`-Lock fertig kompiliert hat und für die kurze Cutover-Phase bereit ist, führt er über `ctx.withServerLock(step)` ein temporäres Upgrade durch – und wartet sauber, bis kein Server-Level-Job mehr `<serverId>` hält, ohne den Server die vorherigen 20 Minuten lang blockiert zu haben.

## 2. Abbruchsichere kritische Abschnitte und persistierte Seiteneffekte

Auf **Cancel** bei einem laufenden Deploy zu klicken, ist praktisch – bis jemand genau in der Mitte eines Restores zwischen `docker compose down` und dem Einspielen des Backup-Dumps darauf klickt.

Der `JobContext` von Nitrobase trennt normale unterbrechbare Schritte von atomaren Schritten:

- **`ctx.critical(label, step)`:** Markiert einen Schritt, der nicht mittendrin auseinandergerissen werden darf. Geht während eines kritischen Abschnitts eine Abbruchanfrage ein, wird `cancelPending` vorgemerkt und der Abbruch wartet, bis der kritische Schritt abgeschlossen ist.
- **Persistiertes Seiteneffekt-Ledger (`servicesStopped`, `setWorkDir`, `setRollback`):** Bevor ein Job Container stoppt (z. B. das Stoppen einer Datenbank vor einem Cold-Backup) oder ein Staging-Verzeichnis auf dem VPS anlegt, speichert er exakt diese Service-Namen und Ordnerpfade in der Deployment-Zeile der Datenbank, *bevor* er fortfährt.

Selbst wenn der Job mit einem Fehler endet – oder der Node-Prozess fünf Millisekunden später per `SIGKILL` beendet wird – weiß die Datenbank bereits, welche Services gestoppt geblieben sind und welcher Staging-Ordner zurückgelassen wurde.

## 3. Crash-Recovery beim Boot (und Adoption)

Da laufende Jobs im Control-Plane-Prozess leben, wurde jedes Deployment, das nach einem Prozess-Neustart in Postgres noch als `pending` oder `running` markiert ist, durch einen Absturz oder Neustart unterbrochen.

Beim Start läuft `recoverOrphanedJobs()` einmalig (`deployments.server.ts` + `jobs/recovery.ts`):

```text
Control plane boots
        │
        ├── Instance paused (restored/cloned DB)? ──► skip recovery (never fight the live owner!)
        │
        v
1. hook.adopt()
        └─ Let features claim surviving jobs (e.g. a panel self-upgrade finished by the new panel)
        v
2. Mark remaining pending/running rows failed (JOB_INTERRUPTED)
        v
3. hook.onInterrupted(ids) + hook.removeWorkDir(...)
        └─ Notify owning features & delete orphaned staging folders on remote VPSes
        v
4. Group stoppedServices per app ──► launch one locked `app_recover` job per affected app
        └─ Brings back ONLY the services the dead job had stopped
```

Beachte zwei unscheinbare Details, die verhindern, dass die Recovery selbst Schaden anrichtet:

- **Schutz für pausierte Instanzen:** Wenn das Panel aus einer wiederhergestellten oder geklonten Datenbank gestartet wurde (`instancePauseReason()`), wird die Boot-Recovery vollständig übersprungen, damit ein geklontes Panel niemals auf Server zugreift und Container neu startet, die der echten Produktionsinstanz gehören.
- **Adoption vor dem Fehlschlagen:** Ein Self-Upgrade des Panels startet die Control Plane mitten im Job absichtlich neu; der Aufruf von `hook.adopt()` *vor* dem Markieren von Jobs als `JOB_INTERRUPTED` ermöglicht es dem neu gestarteten Panel, die Kontrolle zu übernehmen und den Upgrade-Eintrag sauber abzuschließen.

## 4. Sequenzielles Draining mit Backoff-geschützten Idle-Hooks

Was passiert, wenn man Traefik-Routen einer App ändert, während ein anderer Job gerade das Server-Lock hält?

Anstatt die Änderung abzulehnen oder einen separaten Background-Queue-Daemon zu betreiben, vermerkt Nitrobase `routesPending` und hängt einen Idle-Listener (`jobs/idle-hooks.ts`) ein, der innerhalb von `releaseServer(serverId)` ausgelöst wird, sobald das Server-Lock freigegeben wird:

1. `pendingRoutesListener` wählt die **älteste** App mit `routesPending`, deren Cooldown abgelaufen ist, und startet *einen* Routes-Job.
2. Wenn dieser Job endet und das Server-Lock freigibt, benachrichtigt `releaseServer` den Listener erneut – und arbeitet ausstehende Apps strikt nacheinander ab, ganz ohne zusätzliche Queue-Infrastruktur.
3. Um sicherzustellen, dass ein fehlerhaftes Route-Update niemals in einer Endlosschleife kreist, hat jede App einen In-Memory-Cooldown `backoffMs` (`attempts`). Schlägt der Start des Jobs nur deshalb fehl, weil ein anderer Job sich das Lock zuerst geschnappt hat, wird der Cooldown-Eintrag sofort gelöscht, sodass er bei der nächsten Lock-Freigabe direkt läuft; ist der Job tatsächlich gelaufen und fehlgeschlagen, greift der Backoff und die UI bietet weiterhin einen manuellen Button „Apply routes“ an.

## Was ein In-Process-Job-Runner dennoch nicht leistet

Ein In-Process-Lock-Set und ein Idle-Hook-System halten das Deployment auf einem einzelnen Control-Plane-Node einfach (kein Redis oder externer Broker nötig), setzen aber **einen aktiven Control-Plane-Prozess** pro Datenbank voraus. Horizontales Active-Active-Scaling über mehrere Control-Plane-Replikate hinweg würde erfordern, Locks und Idle-Benachrichtigungen in Postgres Advisory Locks oder eine geteilte Queue auszulagern.

## Meine Checkliste für PaaS- / Control-Plane-Job-Runner

- [ ] Host-Level-Locks von App-Level-Locks trennen, damit ein 20-Minuten-Build niemals unbeteiligte Apps auf demselben Server blockiert
- [ ] Langlaufende App-bezogene Jobs nur für den finalen Cutover-Schritt kurzzeitig hochstufen (`withServerLock`)
- [ ] Destruktive / nicht unterbrechbare Schritte in abbruchsichere kritische Abschnitte verpacken
- [ ] `stoppedServices` und `workDir` persistieren, *bevor* der Host verändert wird, sodass die Boot-Recovery nach einem `SIGKILL` aufräumen kann
- [ ] Boot-Recovery durch einen Adoption-Schritt (für Self-Upgrades) und eine Prüfung auf geklonte Instanzen absichern
- [ ] Lock-Release-Idle-Listener um einen Backoff pro App ergänzen, damit fehlschlagende Folge-Jobs keine Tight-Loop bilden

Gute Concurrency-Kontrolle in einem Self-Hosted-PaaS besteht vor allem darin, den Blast-Radius klein zu halten: Unbeteiligte Apps während langer Jobs weiterarbeiten lassen und genügend Spuren auf der Festplatte hinterlassen, um bei einem Prozessabbruch sauber wiederherstellen zu können.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
