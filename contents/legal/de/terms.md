---
title: "Nutzungsbedingungen"
description: "Nutzungsbedingungen der Website, Zusammenfassung der FSL-1.1-ALv2-Softwarelizenz, Vorlagen von Drittanbietern und Haftungsausschlüsse für Nitrobase."
lastUpdated: "2026-11-27"
---

## 1. Geltungsbereich & Vereinbarung

Diese Nutzungsbedingungen („Bedingungen“) regeln Ihre Nutzung der **Nitrobase**-Website (`https://nitrobase.app`), der Dokumentation und des öffentlichen Installationsskripts (`https://nitrobase.app/install.sh`).

Herunterladen, Installation, Änderung, Weiterverbreitung und Nutzung der **Nitrobase-Software** (`github.com/AydenGroup/nitrobase`) unterliegen der **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)**, die in [`LICENSE.md`](https://github.com/AydenGroup/nitrobase/blob/main/LICENSE.md) enthalten ist. **Bei Widersprüchen zwischen diesen Bedingungen und `LICENSE.md` hinsichtlich Ihrer Rechte an der Nitrobase-Software hat `LICENSE.md` Vorrang.**

## 2. Softwarelizenz (`FSL-1.1-ALv2`)

Nitrobase ist **Fair-Source**-Software (Copyright © 2026 Jimmy Phong), veröffentlicht unter `FSL-1.1-ALv2`:

- **Erlaubte Zwecke:** Vorbehaltlich der Bedingungen in `LICENSE.md` dürfen Sie Nitrobase für jeden Zweck außer einer konkurrierenden Nutzung („Competing Use“) verwenden, kopieren, modifizieren, abgeleitete Werke erstellen, selbst hosten und weiterverbreiten – einschließlich interner privater oder geschäftlicher Nutzung, nicht-kommerzieller Bildung, nicht-kommerzieller Forschung und professioneller Dienstleistungen für Kunden unter Verwendung von Nitrobase.
- **Keine konkurrierende Nutzung:** Sie dürfen Nitrobase **nicht** Dritten in einem kommerziellen Produkt oder Dienst zur Verfügung stellen, das Nitrobase ersetzt, ein anderes von uns mit Nitrobase angebotenes Produkt oder einen Dienst ersetzt oder dieselben bzw. im Wesentlichen ähnliche Funktionen wie Nitrobase bietet.
- **Künftige Umwandlung in Apache 2.0:** Jede Version von Nitrobase wird am zweiten Jahrestag ihrer Bereitstellung automatisch unter der **Apache License, Version 2.0** verfügbar.
- **Weiterverbreitung & Namensnennung:** Jede weiterverbreitete Kopie, Änderung oder jedes abgeleitete Werk muss eine Kopie von oder einen Link zu `LICENSE.md` enthalten und alle Copyright-Hinweise beibehalten.
- **Patente & Marken:** `LICENSE.md` enthält eine Patentlizenz für erlaubte Zwecke (die bei Patentklagen gegen die Software endet). Weder `LICENSE.md` noch diese Bedingungen gewähren das Recht, den Namen **Nitrobase**, das Logo oder Marken zu verwenden, außer soweit dies zur Angabe von Lizenzdetails und zur Kennzeichnung von Nitrobase als Ursprung der Software erforderlich ist.

## 3. Verantwortung für selbst gehostete Infrastruktur

Nitrobase ist selbst gehostete Software, die vollständig auf von Ihnen eigener oder gemieteter Infrastruktur läuft. Sie sind allein verantwortlich für:

- **Hosting- & Cloud-Kosten Dritter:** Alle VPS-, Bandbreiten-, Speicher- (S3/R2/B2), DNS- und Domain-Kosten bei Drittanbietern.
- **Secrets & Zugriffskontrolle:** Den Schutz Ihrer `.env`-Datei, von `ENCRYPTION_KEY`, `SESSION_SECRET`, `SETUP_TOKEN`, SSH-Schlüsseln, `nbk_...`-API/MCP-Tokens, Team-RBAC-Rollen und Zwei-Faktor-Authentifizierung (2FA). Geht `ENCRYPTION_KEY` verloren, können gespeicherte Secrets und verschlüsselte Backups nicht mehr entschlüsselt werden.
- **Backups & Notfallwiederherstellung:** Konfiguration von Off-Site-Backups, regelmäßiges Testen von Wiederherstellungen und Überprüfung von Datenbankmigrationen vor Upgrades von Produktivsystemen.
- **Systemadministration & Compliance:** Pflege von Sicherheitsupdates des Host-Betriebssystems, Firewall-Regeln sowie rechtlicher/regulatorischer Compliance für die von Ihnen gehosteten Anwendungen und Daten.

## 4. Software & Vorlagen von Drittanbietern

Nitrobase unterstützt Sie bei der Bereitstellung von Anwendungen, Datenbanken und Tools von Drittanbietern – darunter Supabase, Appwrite, PocketBase, PostgreSQL, MySQL, MariaDB, Valkey, MongoDB, n8n, Plausible, Umami, RustFS, Docker, Traefik, rclone, Railpack und Cloudflare Tunnel.

- Jedes Drittanbieter-Projekt unterliegt seiner **eigenen Lizenz** (zum Beispiel Apache 2.0, MIT, PostgreSQL, BSD-3-Clause, GPL-2.0, AGPL, Sustainable Use License oder MongoDBs **SSPL-1.0**, die keine OSI-Open-Source-Lizenz ist).
- Sie sind dafür verantwortlich, die Lizenzen und Bedingungen jeder Vorlage, jedes Container-Images oder jedes Cloud-Dienstes (wie Supabase Cloud oder Appwrite Cloud), den Sie bereitstellen oder verbinden, zu prüfen und einzuhalten.

## 5. Zulässige Nutzung der Website

Bei der Nutzung von `https://nitrobase.app` und ihrer Verteilungs-Endpunkte (wie `/install.sh`) verpflichten Sie sich, Folgendes zu unterlassen:

- Nutzung der Website unter Verstoß gegen geltende Gesetze oder Vorschriften.
- Durchführung von Denial-of-Service-Angriffen, missbräuchlichem automatisiertem Scraping oder Versuchen, die Website-Hosting-Infrastruktur zu kompromittieren oder zu stören.
- Falsche Darstellung Ihrer Verbindung zu Nitrobase oder Verbreitung modifizierter Installer unter dem Anschein offizieller Nitrobase-Releases.

Nichts in diesem Abschnitt schränkt Rechte ein, die Ihnen ausdrücklich für die Nitrobase-Software unter `FSL-1.1-ALv2` (oder Apache 2.0 nach Ablauf der 2-Jahres-Frist) gewährt werden.

## 6. Geistiges Eigentum

- **Nitrobase-Software & Dokumentation:** Lizenziert unter `FSL-1.1-ALv2` gemäß `LICENSE.md` (Copyright © 2026 Jimmy Phong).
- **Marken & Branding:** Name, Logo und Markenassets von Nitrobase bleiben ausschließliches Eigentum des Nitrobase-Urheberrechtsinhabers.
- **Ihre Anwendungen & Daten:** Sie behalten zu 100 % das Eigentum und alle geistigen Eigentumsrechte an Ihrem eigenen Quellcode, Ihren Datenbanken, Schemata, Dateien und Deployments.

## 7. Gewährleistungsausschluss

DIE NITROBASE-WEBSITE, DOKUMENTATION, INSTALLATIONSSKRIPTE, VORLAGEN UND SOFTWARE WERDEN **„WIE BESEHEN“ („AS IS“)** UND **„WIE VERFÜGBAR“ („AS AVAILABLE“)** OHNE JEGLICHE AUSDRÜCKLICHE ODER STILLSCHWEIGENDE GEWÄHRLEISTUNG BEREITGESTELLT, EINSCHLIESSLICH, ABER NICHT BESCHRÄNKT AUF GEWÄHRLEISTUNGEN DER MARKTGÄNGIGKEIT, EIGNUNG FÜR EINEN BESTIMMTEN ZWECK, DES RECHTSANSPRUCHS, DER VERFÜGBARKEIT ODER DER NICHTVERLETZUNG VON RECHTEN DRITTER.

## 8. Haftungsbeschränkung

SOWEIT NACH GELTENDEM RECHT ZULÄSSIG, HAFTEN NITROBASE, SEIN URHEBERRECHTSINHABER, MITWIRKENDE ODER VERBUNDENE UNTERNEHMEN IN KEINEM FALL FÜR INDIREKTE, ZUFÄLLIGE, BESONDERE, FOLGE- ODER STRAFSCHÄDEN ODER FÜR DATENVERLUST, ENTGANGENEN GEWINN ODER SERVERAUSFALLZEITEN IM ZUSAMMENHANG MIT DER WEBSITE ODER SOFTWARE, SELBST WENN AUF DIE MÖGLICHKEIT SOLCHER SCHÄDEN HINGEWIESEN WURDE.

## 9. Änderungen dieser Bedingungen

Wir können diese Website-Bedingungen von Zeit zu Zeit aktualisieren, indem wir eine überarbeitete Version auf dieser Seite veröffentlichen und das Datum unter `Zuletzt aktualisiert` anpassen. Änderungen an der Softwarelizenz für bereits veröffentlichte Nitrobase-Versionen unterliegen weiterhin den Bestimmungen von `FSL-1.1-ALv2` (einschließlich der unwiderruflichen Umwandlung in Apache License 2.0 nach 2 Jahren).

## 10. Kontakt

Wenn Sie Fragen zu diesen Bedingungen oder zur Nitrobase-Lizenzierung haben, kontaktieren Sie uns bitte:

- **E-Mail:** support@nitrobase.app
- **GitHub:** https://github.com/AydenGroup/nitrobase
- **Website:** https://nitrobase.app
