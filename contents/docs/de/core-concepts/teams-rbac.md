---
title: "Teams & Rollenbasierte Zugriffskontrolle (RBAC)"
description: "Mandantenfähige Teams, Berechtigungsmodell, Rollen, Instanzadministratoren und Einladungslinks in Nitrobase."
---

Nitrobase ist von Grund auf mandantenfähig. Jeder Server, jeder SSH-Schlüssel, jede App, jede eigenständige Datenbank, jedes Backup-Ziel, jeder Benachrichtigungskanal und jedes API-Token gehört zu einem **Team**.

## Team-Rollen

Rollen sind in `src/config/permissions.ts` definiert und hierarchisch geordnet (Mitglieder mit höherem Rang verwalten Mitglieder mit niedrigerem Rang; ein Admin kann keinen Owner herabstufen, und ein Team behält immer mindestens einen Owner):

| Rolle | Rang | Berechtigungen |
| :--- | :---: | :--- |
| **Owner** | 40 | Vollzugriff auf alle Team-Berechtigungen, einschließlich Umbenennen/Löschen des Teams (`team.manage`) und Verwalten von Ownern. |
| **Admin** | 30 | Alle Team-Berechtigungen außer Löschen/Umbenennen des Teams (`team.manage`) und Verwalten von Ownern. Kann Server, SSH-Schlüssel, Mitglieder, API-Tokens, Ziele und Benachrichtigungen verwalten. |
| **Developer** | 20 | Apps bereitstellen, erneut bereitstellen, starten/stoppen/neustarten; App-Umgebungsvariablen/Secrets bearbeiten & anzeigen; Container-Terminals öffnen; SQL ausführen & Datenbanken verwalten (`database.manage`, `database.write`, `database.credentials.reveal`); Domains, Git-Quellen, geplante Aufgaben und Update-Richtlinien verwalten; Backups erstellen, wiederherstellen, Restore Drills ausführen (`backup.drill`) und herunterladen; Audit-Log einsehen. **Kann keine** Server, SSH-Schlüssel, Backup-Ziele, Benachrichtigungskanäle oder Team-Mitglieder verwalten und keine Apps löschen/verschieben. |
| **Viewer** | 10 | Nur-Lese-Zugriff (`team.view`, `server.view`, `ssh_key.view`, `app.view`, `database.view`, `backup.view`, `monitoring.view`, `cloud_connection.view`). Alle Secrets und Zugangsdaten bleiben verborgen. |

## Instanzadministratoren

Das erste während der Ersteinrichtung (First-Run Setup) erstellte Konto ist ein **Instanzadministrator**. Instanzweite Berechtigungen (`instance.manage`) werden niemals über eine Team-Rolle vergeben – sie gehören ausschließlich Instanzadministratoren und umfassen:

- **Einstellungen → Instanz:** Panel-Domain, HTTPS-Konfiguration und In-Panel-Upgrades von Nitrobase.
- **Nitrobase Self-Backup:** Erstellen und Herunterladen verschlüsselter Backups der Panel-Datenbank.
- **Team-Erstellung:** Gesteuert über `TEAM_CREATION` (standardmäßig `admins`, oder `everyone`, damit jeder Benutzer zusätzliche Teams erstellen kann).

## Team-Mitglieder einladen

1. Öffnen Sie **Einstellungen → Team** und erstellen Sie einen Einladungslink mit der gewünschten Rolle.
2. Einladungslinks laufen nach `INVITE_TTL_HOURS` ab (Standard **72 Stunden**).
3. Teilen Sie die Einladungs-URL mit Ihrem Teammitglied (wenn `APP_URL` gesetzt ist, werden vollständige absolute URLs generiert).
4. Team-Aktionen – einschließlich Einladungen, Rollenänderungen und Secret-Offenlegungen – werden im **Audit-Log** protokolliert.
