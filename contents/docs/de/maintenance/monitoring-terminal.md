---
title: "Monitoring, Logs & Web-Terminal"
description: Live-Server- und Container-Telemetrie, Metrik-Rollups, integrierte Alarmregeln, Live-Log-Streaming und xterm.js-Web-Terminals.
---

Nitrobase erfasst Server- und Container-Telemetrie direkt per SSH oder lokaler Host-Ausführung – ohne externes Prometheus, Grafana oder Host-Agenten.

## Server- & Container-Monitoring

- **Erfassungsschleife:** Fragt jeden bereiten Server alle `15s` ab (`MONITORING_INTERVAL_MS`, umschaltbar mit `MONITORING_ENABLED=true`) für CPU, Load Average, Arbeitsspeicher, Swap, Festplattennutzung, Netzwerk-I/O sowie Statistiken und Status je Container.
- **Aufbewahrung & Rollups:** Rohdaten werden `24` Stunden lang aufbewahrt (`METRICS_RAW_RETENTION_HOURS`) und in `5`-Minuten-Buckets zusammengefasst, die `7` Tage lang gespeichert bleiben (`METRICS_ROLLUP_RETENTION_DAYS`) und die Verlaufsdiagramme für `1h`, `24h` und `7d` speisen.
- **Integrierte Alarmregeln:**
  - **Festplattennutzung:** Wird ab `85%` ausgelöst (`ALERT_DISK_PERCENT`) und unter `80%` behoben (`ALERT_HYSTERESIS_PERCENT=5`).
  - **Arbeitsspeichernutzung:** Wird ab `90%` ausgelöst (`ALERT_MEMORY_PERCENT`) und unter `85%` behoben.
  - **Neustart-Schleifen:** Wird ausgelöst, wenn ein Container innerhalb von `10` Minuten `3`-mal neu startet (`ALERT_RESTART_LOOP_COUNT`, `ALERT_RESTART_LOOP_WINDOW_MINUTES`).
  - **OOM-Kills & gestoppte Dienste:** Direkt über die Container-Inspektion erkannt.
  - **Server nicht erreichbar:** Wird nach `3` aufeinanderfolgenden fehlgeschlagenen Abfragen ausgelöst (`ALERT_UNREACHABLE_FAILURES`).
  - **Selbstheilung des Proxy-Netzwerks:** Stellt Container, die von `nitrobase-network` getrennt wurden, automatisch wieder her oder löst nach `3` aufeinanderfolgenden Reparaturversuchen einen `network_flap`-Alarm aus (`NETWORK_REPAIR_MAX_ATTEMPTS`).

## Live-Container-Logs

Streamen Sie Container-stdout/stderr in Echtzeit im Browser (`/api/apps/<appId>/logs`) oder rufen Sie maskierte Log-Enden über die REST-API bzw. den MCP-Server ab (`POST /api/v1/apps/{appId}/logs`). Geheime Werte werden automatisch unkenntlich gemacht, bevor sie den Server verlassen. Bis zu `4` gleichzeitige Log-Streams pro Benutzer (`APP_LOG_STREAMS_PER_USER`) werden unterstützt.

## Interaktives Web-Terminal

Öffnen Sie ein vollständiges interaktives PTY-Terminal auf Basis von **xterm.js** über WebSockets:

- **Server-Terminal** (Berechtigung `server.terminal`): Direkter Shell-Zugriff auf einem verwalteten VPS oder Localhost.
- **Container-Terminal** (Berechtigung `app.terminal`): Interaktive `docker exec`-Shell in jedem laufenden App-Container.
- **Sicherheit:** Sitzungen werden alle `30s` neu validiert (`SESSION_REVALIDATE_INTERVAL_MS`), sofort geschlossen, wenn die Sitzung des Benutzers widerrufen wird, nach `30` Minuten Inaktivität getrennt (`TERMINAL_IDLE_TIMEOUT_MS`) und im Audit-Log protokolliert.
