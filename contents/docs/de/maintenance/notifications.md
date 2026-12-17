---
title: Alarme & Benachrichtigungen
description: Konfigurieren Sie E-Mail- (SMTP), Discord-, Slack-, Telegram- und HMAC-signierte Webhook-Kanäle mit Deduplizierung und Ereignisabonnements.
---

Konfigurieren Sie Benachrichtigungskanäle unter **Settings → Notifications** (Berechtigung `notification.manage`), um Echtzeit-Alarme für Jobs, Backups, Monitoring-Schwellenwerte, TLS-Zertifikate, Updates und Sicherheitsereignisse zu erhalten.

## Unterstützte Kanäle

| Kanal | Konfiguration | Hinweise |
| :--- | :--- | :--- |
| **Email (SMTP)** | Host, Port (`587`/`465`), Sicherheit (`STARTTLS`, `TLS` oder `None` im privaten Netzwerk), Zugangsdaten, Absender-/Empfängeradressen. | Unterstützt kommagetrennte Empfängerlisten. |
| **Discord** | Discord-Kanal-Webhook-URL. | Standardmäßig öffentliches HTTPS; optionaler Schalter für privates Netzwerk. |
| **Slack** | Slack Incoming Webhook URL. | Standardmäßig öffentliches HTTPS; optionaler Schalter für privates Netzwerk. |
| **Telegram** | Bot-Token (von `@BotFather`) und numerische Chat-ID oder `@channelname`. | Der Bot muss Mitglied des Ziel-Chats/-Kanals sein. |
| **Webhook** | Endpunkt-URL + automatisch generiertes 64-Hex-Signatur-Secret. | Sendet ein JSON-`POST`, signiert mit HMAC-SHA256 im Header `x-nitrobase-signature` (`x-nitrobase-timestamp`, `x-nitrobase-event`, `x-nitrobase-delivery`). |

## Ereigniskategorien

Für jeden Kanal können Sie auswählen, welche Ereignisse abonniert werden sollen:

- **Jobs:** Deployment-/Job-Fehler & -Erfolge, Git-Build-Fehler & -Deployments, Fehler/Überspringungen geplanter Aufgaben, abgelehnte Push-Webhooks.
- **Backups:** `backup.failed`, `backup.drill_failed` (standardmäßig aktiv, einschließlich abgelehnter geplanter Drills), `backup.drill_passed` (Opt-in), `backup.stale` (kein erfolgreiches Backup innerhalb von `BACKUP_STALE_DAYS`, standardmäßig 2 Tage).
- **Monitoring:** `alert.opened`, `alert.resolved`, `server.unreachable`, `server.reachable`.
- **Domains & Zertifikate:** `cert.expiring` (innerhalb von 14 Tagen), `cert.error`.
- **Updates:** `app.update_available`, `app.update_rolled_back`, `app.update_failed`.
- **Sicherheit (Kritisch):** `security.new_login` (Anmeldung von einem neuen Gerät/einer neuen IP), `security.2fa_disabled` und `security.secret_revealed` (Opt-in).

## Zuverlässigkeit & Schutz vor Alarmfluten

- **Wiederholungsversuche:** Fehlgeschlagene Zustellungen werden bis zu `4`-mal wiederholt (`NOTIFY_MAX_ATTEMPTS`) mit exponentiellem Backoff ab `5s`.
- **Deduplizierung & Rate-Limiting:** Identische `(event, subject)`-Benachrichtigungen auf einem Kanal werden `30` Minuten lang dedupliziert (`NOTIFY_DEDUPE_WINDOW_MS`) und auf `30` Zustellungen/Stunde pro Kanal begrenzt (`NOTIFY_RATE_LIMIT`).
- **Kritische Umgehung:** Sicherheitsereignisse (`security.new_login`, `security.2fa_disabled`, `security.secret_revealed`) werden **niemals** dedupliziert oder rate-limitiert, sodass eine Alarmflut niemals einen Sicherheitsvorfall verbergen kann.
- **Lokalisierung:** Benachrichtigungen verwenden `NOTIFY_LOCALE` (Standard `en`, unterstützt `en`, `vi`, `de`, `fr`). Der Zustellverlauf wird `30` Tage lang aufbewahrt.
