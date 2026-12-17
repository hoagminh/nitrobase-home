---
title: "Datenschutzerklärung"
description: "Erfahren Sie, wie die Nitrobase-Website Besucherdaten verarbeitet und wie die selbst gehostete Nitrobase-Software Ihre Infrastrukturdaten strikt auf Ihren eigenen Servern hält."
lastUpdated: "2026-11-27"
---

## 1. Überblick

Diese Datenschutzerklärung beschreibt, wie Daten verarbeitet werden auf:

1. **Der Nitrobase-Website** (`https://nitrobase.app`), einschließlich unserer Produktseiten, der Dokumentation und des öffentlichen Installationsskripts (`https://nitrobase.app/install.sh`).
2. **Der selbst gehosteten Nitrobase-Software** (`github.com/AydenGroup/nitrobase`), die Sie herunterladen und auf Ihren eigenen Servern unter der **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)** betreiben.

Da Nitrobase ein **zu 100 % selbst gehostetes** Control Panel ist, gibt es keinen gehosteten Nitrobase-Cloud-Dienst, der Ihre Server-Zugangsdaten, Datenbanken oder Anwendungsdaten erfasst.

## 2. Selbst gehostete Nitrobase-Software (Ihre Server, Ihre Daten)

Wenn Sie Nitrobase auf Ihrem eigenen VPS oder lokalen Rechner installieren und betreiben:

- **Keine Telemetrie oder „Phone-Home“:** Nitrobase sendet **keine** Nutzungsanalysen, Server-IP-Adressen, Kontodaten, Deployment-Logs oder Absturzberichte an uns zurück.
- **Vollständige lokale Eigentümerschaft:** Jedes Panel-Benutzerkonto, Team, jeder SSH-Schlüssel, jedes Server-Passwort, jede Umgebungsvariable, jeder Datenbankeintrag, jede Überwachungsmetrik, jedes Audit-Log und jedes Backup-Archiv verbleibt ausschließlich auf der von Ihnen kontrollierten Infrastruktur.
- **Software-Verschlüsselung im Ruhezustand:** Gespeicherte Secrets in der PostgreSQL-Datenbank Ihres Panels sowie `env.enc`-Backup-Bestandteile werden auf Ihrem Server mit authentifiziertem **AES-256-GCM** und **HKDF-SHA256** (Format `v3:`) verschlüsselt, abgeleitet aus Ihrem eigenen `ENCRYPTION_KEY`. Portable Panel-Selbstsicherungsarchive (`.tar.gz.enc`) werden mit OpenSSL **AES-256-CBC** (PBKDF2-SHA256, 200.000 Iterationen) unter Verwendung Ihres `ENCRYPTION_KEY` verschlüsselt. Wir haben niemals Zugriff auf Ihren `ENCRYPTION_KEY` oder Ihre verschlüsselten Daten.

### Ausgehende Verbindungen Ihrer selbst gehosteten Instanz

Ihre selbst gehostete Nitrobase-Instanz stellt nur ausgehende Netzwerkverbindungen zu externen Diensten her, die für von Ihnen genutzte oder konfigurierte Funktionen erforderlich sind – direkt von Ihrem Server zu diesen Drittanbietern:

- **Release- & Vorlagen-Versionsprüfungen:** Fragt `RELEASE_REPO` (standardmäßig `AydenGroup/nitrobase` auf GitHub) und Upstream-Vorlagen-Repositories auf GitHub ab, um nach neueren Versionen zu suchen. Sie können Update-Prüfungen deaktivieren, indem Sie `UPDATE_CHECK_ENABLED=false` in `.env` setzen, oder `RELEASE_REPO` / `RELEASE_API_URL` auf Ihren eigenen Git-Server verweisen.
- **Container-Registries:** Lädt Docker-Images von GHCR (`ghcr.io`), Docker Hub oder Registries, die in Ihren Apps/Vorlagen angegeben sind.
- **TLS & Domains:** Kontaktiert Let's Encrypt (ACME) bei der Ausstellung/Erneuerung von HTTPS-Zertifikaten und `sslip.io` bei der Nutzung automatischer kostenloser Domains.
- **Vom Nutzer konfigurierte Integrationen:** Verbindet sich direkt mit den von Ihnen ausdrücklich konfigurierten Backup-Zielen (S3, Cloudflare R2, Backblaze B2), Git-Hosts, Cloudflare Tunnel, Benachrichtigungskanälen (SMTP, Discord, Slack, Telegram, Webhooks) oder Cloud-Sync-Anbietern (Supabase Cloud, Appwrite Cloud).

Jeder Drittanbieterdienst, zu dem Sie eine Verbindung herstellen, unterliegt seiner eigenen Datenschutzerklärung.

## 3. Von der Nitrobase-Website (`https://nitrobase.app`) verarbeitete Informationen

Wenn Sie `https://nitrobase.app` besuchen oder `https://nitrobase.app/install.sh` herunterladen:

- **Standard-Hosting- & CDN-Logs:** Unsere Webhosting-/CDN-Infrastruktur (Cloudflare) kann standardmäßige HTTP-Anfrage-Metadaten – wie IP-Adresse, Browser-User-Agent, angeforderte URL und Zeitstempel – für Sicherheit, DDoS-Schutz und Zuverlässigkeit verarbeiten.
- **Einstellungen:** Ihr Browser speichert schlanke lokale Einstellungen (wie die gewählte Sprache `en`/`vi`/`de`/`fr` und das helle/dunkle Farbschema).
- **Freiwillige Kommunikation:** Wenn Sie uns an `support@nitrobase.app` schreiben oder auf der Website eine Anfrage bzw. Update-Anmeldung absenden, verwenden wir Ihre Kontaktdaten ausschließlich zur Beantwortung Ihrer Nachricht oder zum Versand gewünschter Produktupdates.

## 4. Wie wir Website-Informationen verwenden

Über `https://nitrobase.app` erfasste Informationen werden ausschließlich verwendet, um:

- Dokumentation, Website-Inhalte und das Installationsskript zuverlässig und sicher bereitzustellen.
- Missbrauch, automatisierte Angriffe und unbefugte Störungen unserer Website-Infrastruktur zu verhindern.
- Support-, Sicherheits-, Lizenz- oder Rechtsanfragen zu beantworten, die Sie an uns richten.

Wir **verkaufen, vermieten oder handeln niemals** Ihre personenbezogenen Daten an Dritte.

## 5. Datenspeicherung & Ihre Rechte

- **Selbst gehostete Daten:** Sie kontrollieren Aufbewahrung, Löschung, Backups und Zugriff für alle Daten innerhalb Ihrer eigenen Nitrobase-Instanz direkt auf Ihren Servern.
- **Website-Kommunikation:** E-Mails oder Anfragen an uns werden nur so lange aufbewahrt, wie es zur Bearbeitung Ihres Anliegens oder zur Erfüllung gesetzlicher Pflichten erforderlich ist.
- **Ihre Datenschutzrechte:** Je nach Rechtsordnung (einschließlich DSGVO/GDPR und CCPA) können Sie Auskunft über sowie Berichtigung oder Löschung aller personenbezogenen Kontaktdaten verlangen, die Sie uns per E-Mail mitgeteilt haben.

## 6. Änderungen dieser Richtlinie

Wir können diese Datenschutzerklärung von Zeit zu Zeit aktualisieren, um Änderungen auf unserer Website oder rechtlichen Anforderungen Rechnung zu tragen. Jede Aktualisierung wird auf dieser Seite mit einem aktualisierten Datum unter `Zuletzt aktualisiert` veröffentlicht.

## 7. Kontakt

Wenn Sie Fragen zu dieser Datenschutzerklärung haben oder Ihre Datenschutzrechte ausüben möchten, kontaktieren Sie uns bitte:

- **E-Mail:** support@nitrobase.app
- **GitHub:** https://github.com/AydenGroup/nitrobase
- **Website:** https://nitrobase.app
