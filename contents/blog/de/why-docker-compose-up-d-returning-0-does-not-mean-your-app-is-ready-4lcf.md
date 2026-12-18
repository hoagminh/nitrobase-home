---
title: "Warum docker compose up -d mit Exit-Code 0 nicht bedeutet, dass deine App bereit ist"
description: "Fast jedes VPS-Deployment-Skript endet auf dieselbe Weise:    docker compose up -d        Vollbildmodus aktivieren..."
publishedAt: "2026-11-26"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fhenfx96ib488tqqkp60z.png"
featured: false
draft: false
---

Fast jedes VPS-Deployment-Skript endet auf dieselbe Weise:

```bash
docker compose up -d
```

Docker beendet sich mit Exit-Code `0`. Deine CI-Pipeline wird grün. Dreißig Sekunden später schlagen deine Monitoring-Alarme an, weil der API-Container in einem Crash-Loop feststeckt.

`docker compose up -d` sagt dir nur, dass Docker die Container *gestartet* hat. Selbst ein einzelner `docker inspect`-Check direkt danach täuscht dich noch – ein Container im Crash-Loop wechselt ständig zwischen `restarting` und `running`. Trifft eine Abfrage zufällig genau die eine Sekunde, in der er `running` ist, meldet sie fälschlicherweise einen Erfolg.

Genau dieses Problem adressiert die **Deploy-Readiness- und OOM-Diagnose** in Nitrobase.

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta**. Sein Readiness-Tracker ist keine vollständige APM- oder Distributed-Tracing-Suite. Seine Aufgabe ist enger gefasst: Er beobachtet einen Multi-Container-Compose-Stack über die Zeit, sodass ein Deploy nur dann grün wird, wenn jeder Service tatsächlich stabil läuft – und wenn er fehlschlägt, sagt er dir *warum*, statt dich auf ein generisches Timeout starren zu lassen.

## Eine einzelne Stichprobe reicht nie: Ein stabiles Zeitfenster verlangen

Wenn Nitrobase `waitUntilHealthy` ausführt, fragt es `docker inspect` alle `5s` (`APP_HEALTH_INTERVAL_MS`) ab und liest fünf Felder pro Container aus: Compose-Service-Name, `State.Status`, `State.ExitCode`, `RestartCount` und `State.Health.Status`.

Anstatt beim ersten grünen Check Erfolg zu melden, verlangt `ReadinessTracker`, dass **jeder Service** über mindestens **3 aufeinanderfolgende Stichproben** (`APP_READY_STABLE_SAMPLES`) und über einen Zeitraum von mindestens **20 Sekunden** (`APP_READY_STABLE_MS`) hinweg ohne **einen einzigen neuen Neustart** bereit bleibt:

```text
docker compose up -d
        |
        v
Poll docker inspect every 5s (ReadinessTracker)
        |
        +--> Boot phase: all services not up together yet
        |      └─ backstop limit: 3x restartLimit (default: 18)
        |
        +--> All services ready at once -> reset post-boot restart baseline
        |      ├─ any service hits restartLimit (default: 6) -> fail: APP_RESTART_LOOP
        |      ├─ same container unhealthy >= 60s & >= 3 polls -> fail: APP_UNHEALTHY
        |      └─ all ready, 0 new restarts for >= 20s & >= 3 polls -> container ready
        |
        v
Run HTTP health probe (throwaway curl container on proxy network)
        |
        v
Sample docker inspect one final time (catches crashes during probe)
```

Zwei kleine Klassifizierungsregeln verhindern häufige Compose-Fehlalarme:

- **One-Shot-Container (`exited` mit Code `0`):** Datenbank-Migrations- oder Setup-Jobs sollen sich sauber beenden, daher wird `exited(0)` als `ready` eingestuft.
- **Exits ungleich null (`exited` mit Code `!= 0`):** Ein Container, den Docker gerade neu startet, kann bei einer Abfrage kurzzeitig als `exited` erscheinen. Nitrobase wertet ihn nur dann als abgestürzt, wenn er über **zwei aufeinanderfolgende Stichproben** mit demselben Exit-Code und demselben Restart-Count im Zustand `exited` bleibt.

## Zweiphasige Restart-Zählung: Warum Boot-Retries keine Crash-Loops sind

Beim ersten Start einer Multi-Container-App stürzen Services, die von einer Datenbank abhängen, routinemäßig ein paar Mal ab und starten neu, während Postgres oder MySQL noch die Initialisierung abschließen. Viele Upstream-Compose-Dateien setzen bewusst auf `restart: unless-stopped` als Retry-Schleife.

Wenn du jeden Neustart ab Sekunde null gegen ein strenges Limit zählst, schlagen gesunde Apps bei ihrem ersten Deploy fehl. Schlimmer noch: Du kannst nicht einfach prüfen, ob „dieser einzelne Service einmal als `running` gesehen wurde“, denn ein Web-Container im Retry-Zyklus *ist* zwischen fehlgeschlagenen Datenbankverbindungsversuchen kurzzeitig `running`.

Nitrobase löst dies, indem es das Restart-Tracking in zwei Phasen aufteilt:

| Phase | Wann sie greift | Fehlerschwelle | Warum |
|---|---|---|---|
| **Boot-Phase** | Bevor *jeder* Service gleichzeitig bereit ist | `3 × restartLimit` (Standard: `18`) | Erlaubt legitime Neustarts bei Abhängigkeiten und schlägt dennoch schnell fehl, statt das volle 5-Minuten-Timeout abzuwarten |
| **Post-Boot-Phase** | Startet bei der ersten Abfrage, bei der *jeder* Service gleichzeitig bereit ist (frische `RestartCounter`-Baseline) | `restartLimit` (Standard: `6`) | Erkennt echte Crash-Loops, sobald der Stack gebootet hat; weniger Neustarts lösen weiterhin ein `job.warning` mit dem Service-Namen aus (`api (↻2)`) |

Wird ein Container während des Wartens neu erstellt und Docker setzt seinen `RestartCount` auf `0` zurück, passt `RestartCounter` seine Basis automatisch neu an, sodass Deltas niemals negativ werden.

## Langsamen `unhealthy`-Containern eine Schonfrist geben

Docker markiert einen Container als `unhealthy`, sobald `start_period` plus `retries` abgelaufen sind. Auf einem kleinen VPS mit kalten Caches oder aufwendigen Initial-Migrationen kann ein Service kurzzeitig auf `unhealthy` springen und sich schon beim nächsten Healthcheck wieder erholen.

Anstatt bereits bei der ersten `unhealthy`-Abfrage abzubrechen, verfolgt `ReadinessTracker` pro Service eine Serie von `unhealthy`-Zuständen, die an den aktuellen Restart-Count des Containers gekoppelt ist:

- Ein Service schlägt nur dann als `APP_UNHEALTHY` fehl, wenn *dieselbe* Container-Instanz über mindestens **60 Sekunden** (`APP_UNHEALTHY_GRACE_MS`) und über mindestens **3 aufeinanderfolgende Stichproben** (`APP_UNHEALTHY_SAMPLES`) hinweg ununterbrochen `unhealthy` bleibt.
- Startet der Container neu oder erholt er sich, wird seine Unhealthy-Serie zurückgesetzt.
- `dead`-Container schlagen sofort fehl.

Sobald das Stabilitätsfenster der Container bestanden ist, führt Nitrobase eine isolierte HTTP-Probe aus einem Wegwerf-`curl`-Container im Proxy-Netzwerk aus – und nimmt anschließend **eine letzte `docker inspect`-Stichprobe**, da eine langsame Probe mehrere Sekunden dauern kann, in denen ein fragiler Service abstürzen könnte.

## Stille OOM-Kills erkennen, ohne auf veraltete Flags hereinzufallen

Erreicht ein Container sein Speicherlimit, beendet ihn der Linux-Kernel mit `SIGKILL`. Oft hat die Anwendung gar keine Gelegenheit mehr, auch nur eine einzige Fehlerzeile in die Logs zu schreiben – du siehst lediglich Exit-Code `137` und einen Restart-Loop.

Docker stellt `State.OOMKilled` bereit, was auf den ersten Blick simpel aussieht – bis man in zwei Fallen tappt:

1. **`State.OOMKilled` ist klebrig (sticky).** Docker setzt das Flag für das *letzte Beenden* des Containers und belässt es auf `true`, bis sich der Container erneut beendet oder neu erstellt wird. Wurde ein Container vor drei Tagen per OOM gekillt und scheitert heute wegen einer fehlerhaften Konfigurationsänderung, gibt ein naives Auslesen von `State.OOMKilled` dem Speicher die Schuld, obwohl dieser nichts damit zu tun hatte.
2. **Host- vs. Container-OOM.** Wenn `HostConfig.Memory` gleich `0` ist (kein Container-Limit konfiguriert), ist dem *Host* der RAM ausgegangen – dem Nutzer zu raten, „das Speicherlimit des Containers zu erhöhen“, wäre der falsche Hinweis.

Nitrobases `composeOomCommand` inspiziert ausschließlich Container-Labels und -Status (niemals Umgebungsvariablen oder Secrets) und gibt zuerst die **eigene Uhrzeit des Hosts** aus:

```text
now<TAB>1795694400
api<TAB>true<TAB>536870912<TAB>2026-11-26T12:00:05.123456789Z
```

`parseOomKills` wendet anschließend drei Filter an:

- Vergleicht `State.FinishedAt` mithilfe der **eigenen Uhrzeit des Hosts** mit `now - withinSeconds`, wodurch Zeitabweichungen (Clock Skew) zwischen Control Plane und VPS eliminiert und veraltete OOM-Kills von vor dem Deploy-Start ignoriert werden.
- Ignoriert jeden Kill, bei dem `HostConfig.Memory <= 0` gilt, sodass Hinweise auf Container-Limits nur dann erscheinen, wenn tatsächlich ein Container-Limit die Ursache war.
- Kombiniert OOM-Checks mit kodierten Log-Fehlersignaturen (`FailureHints`), ohne jemals rohe Container-Logs (die Secrets enthalten könnten) in den Job-Event-Stream zu kopieren.

## Was Deploy-Readiness-Checks weiterhin nicht beweisen können

Container-Stabilität und eine erfolgreiche HTTP-Probe bestätigen, dass deine Prozesse sauber gestartet sind und Anfragen beantwortet haben, ohne während des Wartefensters abzustürzen. Sie können keine langsamen Memory-Leaks abfangen, die drei Stunden später zu einem OOM führen, keine Deadlocks von Background-Workern ohne Healthcheck und keine subtilen Datenfehler auf Anwendungsebene. Dafür sind kontinuierliches Monitoring und Tests auf Anwendungsebene zuständig.

## Meine Checkliste für zuverlässige Compose-Deploy-Readiness

- Werte Exit-Code `0` bei `docker compose up -d` oder eine einzelne `docker inspect`-Abfrage niemals als „bereit“
- Verlange ein Stabilitätsfenster über mehrere Stichproben (`running` / `healthy`, null neue Neustarts), bevor du Erfolg meldest
- Trenne abhängigkeitsbedingte Boot-Retries von Post-Boot-Crash-Loops, damit gesunde Erststarts nicht fälschlich fehlschlagen
- Behandle One-Shot-Migrationscontainer (`exited(0)`) korrekt und verlange zwei Stichproben, bevor Exits ungleich null als Fehler gewertet werden
- Frage den Container-Status *nach* dem Ausführen von HTTP-Probes erneut ab
- Filtere `State.OOMKilled` über `State.FinishedAt` anhand der eigenen Uhrzeit des Hosts und prüfe `HostConfig.Memory > 0`, bevor du ein Container-Limit verantwortlich machst

Exit-Code `0` bedeutet, dass Docker deine Anfrage angenommen hat. Erst die Beobachtung von Stabilität, Neustarts, Health-Serien und OOM-Zeitstempeln über die Zeit verrät dir, ob deine App den Start tatsächlich überlebt hat.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
