---
title: "Warum docker compose up deine API mit einer toten Datenbank verbunden lässt"
description: "Angenommen, du erhöhst das Speicherlimit für deinen postgresql-Service (oder passt eine Umgebungsvariable in..."
publishedAt: "2026-12-04"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "postgres"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0zjild2sw1jtxgjgoe8l.png"
featured: false
draft: false
---

Angenommen, du erhöhst das Speicherlimit für deinen `postgresql`-Service (oder passt eine Umgebungsvariable bei Redis an) und deployst erneut:

```bash
docker compose up -d
```

Docker Compose erkennt, dass sich `postgresql` geändert hat, und erstellt dessen Container neu. Alle anderen Services – `api`, `worker`, `scheduler` – blieben unverändert, also gibt Compose daneben `Running` aus und beendet sich mit `0`.

Dann trifft die erste echte Anfrage auf `api` und schlägt mit `ECONNRESET`, `connection terminated unexpectedly` oder einer veralteten, im Connection-Pool zwischengespeicherten Container-IP fehl.

Sofern die vorgelagerte Compose-Datei nicht explizit `depends_on.<service>.restart: true` setzt, **erstellt `docker compose up` eine geänderte Abhängigkeit neu, lässt aber deren laufende abhängige Services weiterhin mit dem alten, toten Container verbunden.**

Der bequeme Workaround ist ein `docker compose restart` für den gesamten Stack – wodurch unbeteiligte Services (wie Object Storage, Analytics oder ein separater Cache) unnötig neu gestartet werden und vermeidbare Ausfallzeiten entstehen.

Das ist der Bug (`BUG-023`), der hinter den **gezielten Neustarts abhängiger Services** in Nitrobase steckt (`services/apps/dependents.ts` und `features/apps/app-jobs.server.ts`).

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta**. Dieser Mechanismus ist kein Service Mesh und kein Connection-Draining-Proxy; seine Aufgabe ist pragmatisch und präzise: herausfinden, *welche* Container `compose up` exakt neu erstellt hat, `depends_on` transitiv durchlaufen und nur die laufenden abhängigen Services neu starten, die noch auf den alten Container zeigen – und zwar in der richtigen Abhängigkeitsreihenfolge.

## 1. Fingerprinting der Container vor und nach `compose up`

Anstatt anhand von YAML-Diffs zu raten, was Compose *möglicherweise* neu erstellt, liest Nitrobase den tatsächlichen Zustand direkt vor und direkt nach `docker compose up` aus Docker aus (`composeIdentityCommand`):

```text
docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}\t{{.Id}}\t{{.State.StartedAt}}\t{{.State.Status}}'
```

Die Identität jedes Services wird als sortierte Liste von `<id>@<startedAt>` über alle seine Container hinweg als Fingerprint erfasst (`parseContainerIdentities`):

- **Gleicher Fingerprint vor & nach `up`:** Compose hat diesen Service unverändert weiterlaufen lassen.
- **Unterschiedlicher Fingerprint:** Compose hat diesen Service neu erstellt oder (neu) gestartet.
- **Nichts vor `up` (erstes Deployment):** Vorher lief nichts, also ist kein nachträglicher Neustart nötig.

Da hierbei tatsächliche Container-IDs und Startzeitstempel verglichen werden, deckt dies automatisch auch Randfälle ab, in denen Compose einen abhängigen Service bereits über `depends_on.restart: true` neu gestartet hat – auch dessen Fingerprint hat sich geändert, sodass Nitrobase ihn nicht ein zweites Mal neu startet.

## 2. `depends_on` transitiv durchlaufen – aber One-Shot-Jobs überspringen

Nicht jede `depends_on`-Kante steht für eine aktive Netzwerkverbindung:

```yaml
services:
  migrate:
    command: ["prisma", "migrate", "deploy"]
    restart: "no"
  api:
    depends_on:
      postgresql:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
  worker:
    depends_on:
      - api
```

Wenn `postgresql` neu erstellt wird, müssen sich sowohl `api` (direkt abhängig) als auch `worker` (transitiv über `api` abhängig) neu verbinden.

Andererseits führt `docker compose up` den One-Shot-Container `migrate` bei jedem Deployment erneut aus – sein Fingerprint ändert sich *immer*, obwohl `api` keinerlei aktive Verbindungen zu einem beendeten Migrationscontainer hält.

`dependentsToRestart` behandelt beide Fälle sauber:

| Kanten- / Servicetyp | Im Neustart-Graphen enthalten? | Warum |
|---|---|---|
| `depends_on: [postgresql]` oder `condition: service_healthy` / `service_started` | **Ja** (transitiv durchlaufen, zyklussicher) | Abhängige Services halten aktive Connection-Pools oder zwischengespeicherte DNS-IPs zum neu erstellten Service |
| `condition: service_completed_successfully` (`runtimeOnly: true`) | **Nein** | Einmaliger Init-/Migrationsschritt; abhängige Services halten zur Laufzeit keine Verbindungen zu ihm |
| `oneShot`-Services (Container, die einmal laufen und sich beenden) | **Nein** (nie ein Auslöser für Neustarts) | Die erneute Ausführung einer Migration beim Deployment darf keine gesunden, langlebigen Services neu starten |
| Unveränderte, unbeteiligte Services (z. B. `minio`, `redis`) | **Nein** | Von keinem geänderten Service über `depends_on` erreichbar; null unnötige Ausfallzeit |
| Bereits neu erstellte/neu gestartete Services | **Nein** | Haben sich während `compose up` bereits neu mit ihren Abhängigkeiten verbunden |

Die endgültige Neustart-Liste wird topologisch sortiert – Abhängigkeiten zuerst (`orderByDependencies`) –, passend dazu, wie `docker compose restart <services...>` sie wieder hochfährt.

## 3. Warten, bis die neue DB healthy ist, *bevor* abhängige Services neu gestartet werden

Das Timing ist genauso entscheidend wie die Auswahl der richtigen Services (`restartDependents` in `app-jobs.server.ts`):

```text
1. Snapshot container identities (`before`)
        v
2. Run `docker compose up -d`
        v
3. Wait until the app is healthy (`waitUntilHealthy` #1)
        └─ Ensures recreated `postgresql` is actually accepting connections first!
        v
4. Snapshot container identities (`after`) -> `dependentsToRestart(before, after, dependsOn)`
        v
5. Restart ONLY the affected running dependents (`composeRestartServicesCommand`)
        v
6. Run a fresh `waitUntilHealthy` #2 (its own full timeout budget)
```

Zwei Details verhindern hier subtile Deployment-Probleme:

- **Der Neustart *nach* dem ersten Readiness-Durchlauf** stellt sicher, dass `api` und `worker` nicht sofort in einen Crash-Loop geraten, wenn sie versuchen, sich zu verbinden, während die neu erstellte Datenbank noch das Recovery durchläuft.
- **Dem zweiten `waitUntilHealthy` ein eigenes Timeout-Budget zu geben** verhindert, dass ein langsamer Datenbank-Neustart das Zeitbudget aufbraucht, das die neu gestarteten API-Container zum sauberen Hochfahren benötigen.
- **Opt-out für selbstheilende Stacks:** Templates, deren Services sich bereits ohne Neustart sauber neu verbinden, können diesen Schritt mit `restart_dependents = false` deaktivieren.

## Was die `depends_on`-Analyse weiterhin nicht sehen kann

Dieser Ansatz stützt sich auf den in der Compose-Datei deklarierten `depends_on`-Graphen. Wenn sich eine App mit `postgresql` oder `redis` verbindet, ohne dies in `depends_on` zu deklarieren – etwa in einer benutzerdefinierten Compose-Datei, die rein auf Retry-Loops setzt –, weiß Nitrobase nicht, dass dieser Service vom neu erstellten Container abhängt. Ebenso liegen externe Apps, die über getrennte Compose-Projekte hinweg über gemeinsame Datenbank-Links verbunden sind, außerhalb des `depends_on`-Graphen eines einzelnen Projekts.

## Meine Checkliste für das Aktualisieren von Abhängigkeiten in Docker Compose

- Denke daran, dass `docker compose up -d` abhängige Services eines neu erstellten Services *nicht* neu startet, sofern nicht `depends_on.<svc>.restart: true` konfiguriert ist
- Erstelle vor und nach `up` Fingerprints der Container (`Id` + `StartedAt`), anstatt zu raten, was Compose neu erstellt hat
- Durchlaufe `depends_on` transitiv, schließe aber One-Shot-Container und Kanten mit `condition: service_completed_successfully` aus
- Warte, bis neu erstellte Datenbanken ihre Health-Checks bestehen, *bevor* du ihre abhängigen Services neu startest
- Überprüfe die Betriebsbereitschaft nach dem Neustart der abhängigen Services erneut mit einem frischen Timeout-Budget

Den gesamten Stack blind neu zu starten, tauscht ein Problem nur gegen unnötige Ausfallzeiten ein. Der Vergleich von Container-Identitäten rund um `compose up` ermöglicht es dir, genau die Services neu zu starten, die tatsächlich ihren Upstream verloren haben – und alles andere weiterlaufen zu lassen.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
