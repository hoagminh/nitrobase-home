---
title: Echtzeit-Job-Log-Streaming (SSE)
description: Streamen Sie Live-Deployment-, Build- und Backup-Logs über Server-Sent Events (SSE) mit Last-Event-ID-Wiederaufnahme.
---

Verändernde Endpunkte wie Deploy, Redeploy, Start, Stop, Restart, App erstellen und Backup geben sofort eine Job-ID (`deploymentId`) zurück. Sie können entweder `GET /api/v1/jobs/{jobId}` abfragen oder Live-Logs in Echtzeit über **Server-Sent Events (SSE)** streamen.

## Endpunkt

```http
GET /api/v1/jobs/{jobId}/stream
Authorization: Bearer nbk_...
Accept: text/event-stream
```

Erfordert die Berechtigung `server.view`.

## Beispiel mit `curl`

```bash
curl -N -H "Authorization: Bearer $TOKEN" \
  https://panel.example.com/api/v1/jobs/<jobId>/stream
```

## Verhalten des Event-Streams

- **`log`-Events:** Werden ausgegeben, sobald Job-Logzeilen entstehen (im Arbeitsspeicher gepuffert bis zu `JOB_MEMORY_LINES=2000` und stapelweise in PostgreSQL geschrieben).
- **`complete`-Event:** Wird gesendet, sobald der Job abgeschlossen ist (erfolgreich, fehlgeschlagen oder abgebrochen), danach wird der Stream geschlossen.
- **Heartbeat:** Regelmäßige Keep-Alive-Heartbeats alle `15s` (`SSE_HEARTBEAT_MS`) verhindern, dass Proxys inaktive Verbindungen während langer Image-Pulls oder Builds schließen.
- **Wiederaufnahme:** Übergeben Sie beim erneuten Verbinden den Header `Last-Event-ID`, um ab der zuletzt empfangenen Logzeile fortzufahren, ohne Ausgaben zu verpassen.
