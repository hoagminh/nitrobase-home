---
title: "Sicherheit & Verschlüsselung"
description: Authentifizierte AES-256-GCM-Verschlüsselung at Rest (Format v3), Compose-Sicherheitsrichtlinie, SSRF-Schutz und Login-Härtung.
---

Sicherheit ist in jeder Schicht von Nitrobase verankert – von der authentifizierten Verschlüsselung gespeicherter Secrets über striktes Docker-Compose-Sandboxing bis hin zum Rate-Limiting beim Login.

## Verschlüsselung von Secrets at Rest (Format v3)

Alle in PostgreSQL gespeicherten sensiblen Daten – private SSH-Schlüssel, Server-Passwörter, App-Umgebungsvariablen, Service-Secret-Dateien, Datenbank-Zugangsdaten, Schlüssel für Backup-Ziele, Cloud-Sync-Tokens und Benachrichtigungs-Secrets – werden at Rest mit **Format v3** verschlüsselt:

- **Algorithmus:** `AES-256-GCM` (authentifizierte Verschlüsselung mit zufälligem 12-Byte-IV und festem 16-Byte-Authentifizierungs-Tag).
- **Schlüsselableitung:** `HKDF-SHA256`, das einen 32-Byte-Schlüssel aus `ENCRYPTION_KEY` mit festem Salt `nitrobase/secrets-at-rest` und Info `aes-256-gcm/v3` ableitet.
- **Payload-Format:** `v3:` + `base64(iv[12] || authTag[16] || ciphertext)`.
- **Manipulationserkennung:** Jede Änderung, Kürzung, ein fehlendes Präfix oder ein falscher Schlüssel führt sofort zum Fehlschlagen der GCM-Authentifizierung.
- **Rotations-Fallback:** Schlägt beim Entschlüsseln die GCM-Authentifizierung mit dem aktuellen `ENCRYPTION_KEY` fehl, testet Nitrobase automatisch jeden Schlüssel in `ENCRYPTION_KEY_PREVIOUS` (kommagetrennt, neuester zuerst), sodass Backup-Archive vor einer Rotation (`env.enc`) wiederherstellbar bleiben.

:::note[Verschlüsselung von Self-Backup-Archiven]
Während Datenbankfelder und `env.enc`-Dateien von Apps AES-256-GCM (Format v3) verwenden, werden die portablen **Self-Backup**-Archive von Nitrobase (`.tar.gz.enc`) mit OpenSSL `aes-256-cbc -pbkdf2 -md sha256 -iter 200000` unter Verwendung von `ENCRYPTION_KEY` verschlüsselt, sodass Sie sie auf jedem System mit Standard-`openssl` entschlüsseln können.
:::

## Docker-Compose-Sicherheitsrichtlinie

Jede Compose-Datei – ob aus Marketplace-Templates, Upstream-GitHub-Repositories oder Custom Compose – wird sowohl beim Rendern als auch erneut anhand des vollständig interpolierten `docker compose config --format json`-Modells auf dem Server geparst, umgeschrieben und validiert:

- **Keine Host-Ausbrüche:** Relative Bind-Mounts, `env_file` und Build-Kontexte werden auf `/etc/nitrobase/apps/<folder>` festgeschrieben. Das Bind-Mounten des App-Ordners selbst, von `.env`, `custom.env`, `service-env/` oder `docker-compose.yml` wird stets abgelehnt, und Host-Pfade werden darauf geprüft, dass sie keine Symlinks durchlaufen.
- **Standardmäßig keine unsicheren Privilegien:** `privileged`, `network_mode: host`, `pid/ipc/uts/userns_mode: host`, `cap_add`, `devices`, `security_opt`, Docker-Socket-Mounts, Host-Pfade außerhalb des App-Ordners sowie externe Volumes/Netzwerke werden abgelehnt, sofern sie nicht ausdrücklich im `[security]`-Abschnitt eines Templates freigegeben sind (was im Deploy-Assistenten eine Bestätigungswarnung auslöst).
- **Immer blockiert:** `container:`-Namespaces anderer Apps, `network_mode: bridge`, `device_cgroup_rules`, `cgroup_parent`, `runtime`, `sysctls`, `isolation`, `oom_kill_disable`, `use_api_socket`, `external_links`, `include`, Remote-Build-Kontexte sowie `$`-Variableninterpolation innerhalb sicherheitsrelevanter Felder.
- **Keine reservierten Labels oder Ports:** `traefik.*`-, `com.docker.*`- und `nitrobase.*`-Labels werden entfernt/blockiert, und veröffentlichte `ports` werden entfernt, sofern sie nicht explizit über `[[ports]]` im Template aktiviert wurden (wobei die reservierten Host-Ports `22, 80, 443, 2375, 2376, 3000` immer blockiert bleiben).

## Secret-Maskierung & Audit-Protokollierung

- **Automatische Secret-Maskierung:** Umgebungsvariablen, die in einem Template mit `secret = true` markiert sind – ebenso wie jede Variable, deren Name auf `SECRET_ENV_NAME_PATTERN` (`PASS|SECRET|TOKEN|PRIVATE|_KEY$|^KEY$|ENC_KEY|CRYPTO`) passt oder deren Wert eine URL mit Zugangsdaten ist –, werden in der UI, in API-Antworten und in Container-Logs maskiert.
- **Audit-Trail:** Jede administrative Aktion, jeder API-/MCP-Aufruf und jede Offenlegung eines Secrets wird im Audit-Log des Teams protokolliert (standardmäßig 365 Tage aufbewahrt, bis zu 50.000 Zeilen exportierbar).

## Konto- & Sitzungshärtung

- **Passwörter:** Gehasht mit `bcrypt` (`PASSWORD_BCRYPT_COST`, Standard `12`), mindestens 8 Zeichen.
- **Zwei-Faktor-Authentifizierung (2FA):** TOTP mit 10 einmalig verwendbaren Wiederherstellungscodes (`TWO_FACTOR_RECOVERY_CODES`).
- **Rate-Limiting:** Integrierte Limits für fehlgeschlagene Logins (`LOGIN_RATE_PER_IP=20`, `LOGIN_RATE_PER_ACCOUNT=8` pro 15 Min.), 2FA-Versuche (`6` pro 15 Min.), Registrierungen (`10` pro 15 Min.), API-Anfragen (`120` pro Min.) und Webhooks (`30` pro Min.).
- **SSRF-Schutz:** Benachrichtigungs-Webhooks, SMTP-Hosts, S3-Endpunkte und Cloud-Sync-Verbindungen blockieren private/Loopback-/Link-Local-Adressen sowie unverschlüsseltes HTTP, sofern nicht ausdrücklich aktiviert (z. B. über die Option `Private network` bei Kanälen/S3).
