---
title: "Eigener Server statt Betriebsstress: Das ist Nitrobase"
description: "Einen VPS zu mieten ist einfach. Alles darauf zuverlässig am Laufen zu halten – da beginnt die eigentliche Arbeit. Du beginnst..."
publishedAt: "2026-11-06"
author: "nitrobase"
category: "announcement"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "webdev"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fpwwzo2fiz85s6qdek77m.png"
featured: false
draft: false
---

Einen VPS zu mieten ist einfach. Alles darauf zuverlässig am Laufen zu halten – genau da beginnt die eigentliche Arbeit.

Du beginnst mit einer kleinen Anwendung und einer Datenbank. Schon bald pflegst du Docker-Compose-Dateien, konfigurierst einen Reverse Proxy, erneuerst Zertifikate, planst Backups, behältst die Festplattenauslastung im Blick und hoffst, dass das nächste Container-Update nicht die Produktionsumgebung zerschießt.

Managed-Plattformen lösen einen Großteil davon, kontrollieren im Gegenzug aber auch die Infrastruktur, die Preisgestaltung und manchmal den Standort deiner Daten.

Was wäre, wenn du deinen eigenen Server behalten könntest und trotzdem einen Workflow bekämst, der einer Managed-Plattform nahekommt?

Genau dieses Problem soll **Nitrobase** lösen.

## Eine PaaS für Infrastruktur, die du kontrollierst

Nitrobase ist eine Fair-Source-Platform-as-a-Service, die auf deiner eigenen Infrastruktur läuft. Sie verbindet sich per SSH mit einem Linux-VPS, richtet den Server ein und stellt dir eine Weboberfläche für das Deployment und den Betrieb von Anwendungen zur Verfügung.

Der grundlegende Ablauf ist bewusst einfach gehalten:

1. Verbinde einen VPS mithilfe eines SSH-Schlüssels.
2. Wähle ein Anwendungstemplate, ein Git-Repository oder ein Docker-Compose-Projekt aus.
3. Klicke auf Deploy und erhalte einen HTTPS-Endpunkt.

Hinter diesen drei Schritten übernimmt Nitrobase die wiederkehrende Betriebsarbeit: Konfiguration von Docker und Traefik, Routing, Zertifikate, Secrets, Health-Checks, Backups, Monitoring, Updates und Recovery-Workflows.

Du behältst die Kontrolle über den Server und seine Daten. Nitrobase reduziert den manuellen Aufwand im Betrieb.

## Ein komplettes Backend mit einem Klick deployen

Nitrobase enthält Templates für beliebte Self-Hosted-Software und Backend-Dienste, darunter:

- Supabase
- Appwrite
- PocketBase
- PostgreSQL, MySQL, MariaDB, MongoDB und Valkey
- n8n
- Plausible und Umami
- RustFS

Diese Templates sind mehr als nur Abkürzungen zum Starten eines Container-Images. Sie können benötigte Secrets generieren, Routen konfigurieren, die passende Administrationsoberfläche bereitstellen und festlegen, wie Anwendungsdaten gesichert werden sollen.

Du kannst auch deine eigene Anwendung direkt aus einem Git-Repository deployen. Nitrobase unterstützt Dockerfiles, Railpack-Builds und statische Websites – inklusive automatischem Redeployment, sobald sich ein konfigurierter Branch ändert.

Du hast bereits eine `docker-compose.yml`? Die kannst du ebenfalls verwenden.

## HTTPS, ohne jedes Mal dasselbe Proxy-Setup neu aufzubauen

Jedes neue VPS-Projekt scheint mit derselben Checkliste zu beginnen:

- einen Reverse Proxy konfigurieren;
- DNS-Einträge anlegen;
- ein Zertifikat anfordern;
- den Traffic an den richtigen Container weiterleiten;
- sich sechs Monate später noch daran erinnern, wie alles konfiguriert wurde.

Nitrobase nutzt Traefik für das Routing und kann für sofortige Tests eine kostenlose `sslip.io`-Adresse mit HTTPS bereitstellen. Produktivanwendungen können eigene Domains mit automatisierten Let's-Encrypt-Zertifikaten verwenden.

Auch Cloudflare Tunnel wird unterstützt – ideal für Deployments, bei denen die Ports 80 und 443 nicht direkt nach außen freigegeben werden sollen.

Das Ergebnis ist ein reproduzierbarer Domain-Workflow statt einer Sammlung von einmaligen Serverkonfigurationen.

## Backups, die Datenbanken verstehen

Ein Container-Volume zu kopieren, während eine Datenbank aktiv schreibt, ist kein verlässliches Backup.

Nitrobase unterstützt datenbankbewusste Anwendungs-Backups. Es kann Schreibzugriffe anhalten, einen sauberen Datenbank-Dump erstellen, die benötigten Volumes sichern und das Ergebnis an folgende Ziele senden:

- Amazon S3 oder kompatiblen Speicher;
- Cloudflare R2;
- Backblaze B2;
- einen lokalen oder entfernten Server-Ordner.

Backups können nach Zeitplänen und Aufbewahrungsrichtlinien ablaufen. Sie lassen sich direkt an Ort und Stelle wiederherstellen oder nutzen, um eine separate Anwendung zu erstellen.

Nitrobase kann außerdem ein verschlüsseltes Self-Backup des eigenen Panel-Zustands erstellen – ein wichtiger Wiederherstellungspfad, falls der Management-Server neu aufgesetzt werden muss.

## Updates sollten eine Rückfalloption bieten

Ein Container-Update sollte dich nicht vor die Wahl stellen, entweder Sicherheitslücken in Kauf zu nehmen oder einen Ausfall zu riskieren.

Nitrobase kann auf Updates für Templates, Datenbank-Images und Git-Branches prüfen. Bevor ein Update eingespielt wird, lässt sich ein Backup anlegen. Nach dem Deployment führt Nitrobase Health-Checks durch. Schlägt die neue Version fehl, kann Nitrobase die Anwendung automatisch zurückrollen.

Teams können außerdem Patch- oder Minor-Updates innerhalb eines Wartungsfensters einplanen.

Das beseitigt zwar nicht jedes Deployment-Risiko, macht Updates aber zu einem transparenten, wiederholbaren Prozess mit klarer Wiederherstellungsoption.

## Eine Anwendung auf einen anderen VPS umziehen

Server ändern sich. Ein Projekt wächst vielleicht über seine erste Maschine hinaus, benötigt eine andere Region oder zieht zu einem anderen Anbieter um.

Nitrobase bietet einen Workflow für den Umzug einer Anwendung zwischen verwalteten Servern. Dabei wird die Anwendung gesichert, auf dem Zielserver wiederhergestellt, das neue Deployment verifiziert und die Quelle erst dann entfernt, wenn das Ziel fehlerfrei läuft.

Schlägt der Umzug fehl, bereinigt Nitrobase das unvollständige Ziel und startet die ursprüngliche Anwendung wieder.

So wird die Migration zu einem kontrollierten Vorgang statt zu einer nächtlichen Abfolge manueller Befehle.

## Monitoring und Alerts sind direkt integriert

Ein erfolgreiches Deployment ist erst der Anfang des Anwendungsbetriebs.

Nitrobase überwacht den Zustand von Servern und Containern – einschließlich CPU, Arbeitsspeicher, Festplattenauslastung, Restart-Loops, gestoppten Diensten und Out-of-Memory-Ereignissen.

Alerts lassen sich per E-Mail, Telegram, Discord, Slack oder über einen eigenen Webhook zustellen. Das Ziel ist es, Ausfälle sichtbar zu machen, bevor ein Nutzer sie meldet.

## Leitplanken für eigene Workloads

Beliebige Compose-Dateien zu akzeptieren ist mächtig, kann aber auch gefährlich sein. Ein privilegierter Container oder ein uneingeschränkter Host-Mount kann den gesamten Server kompromittieren.

Nitrobase wendet Sicherheitsprüfungen auf Marketplace-Templates sowie auf von Nutzern bereitgestellte Compose-Projekte an. Es lehnt privilegierte Container, unsichere Host-Mounts außerhalb des Anwendungsverzeichnisses sowie reservierte Netzwerk- oder Routing-Konfigurationen ab.

Zugangsdaten, SSH-Schlüssel und Backup-Secrets werden im Ruhezustand (at rest) verschlüsselt gespeichert. Für Teams bietet Nitrobase rollenbasierte Zugriffskontrolle, Zwei-Faktor-Authentifizierung, Audit-Logs und API-Tokens mit begrenztem Gültigkeitsbereich.

## Für wen ist Nitrobase gedacht?

Nitrobase richtet sich an alle, die ihre Infrastruktur selbst besitzen möchten, ohne dafür eine komplette Betriebsplattform von Hand aufbauen zu müssen:

- Indie-Entwickler, die ihre Produkte auf günstigen VPS-Instanzen betreiben;
- Startups, die Kontrolle über Infrastrukturkosten oder den Datenstandort benötigen;
- Agenturen, die Anwendungen über mehrere Kundenserver hinweg verwalten;
- Teams, die Supabase, Appwrite, PocketBase, Datenbanken oder interne Tools selbst hosten;
- Entwickler, die Spaß am Self-Hosting haben, aber nicht wollen, dass jedes Deployment zu einem Shell-Skript-Projekt ausartet.

Es tut nicht so, als wäre die Infrastruktur einfach verschwunden. Dir gehören die Maschinen nach wie vor, und du solltest deinen Wiederherstellungsplan kennen. Das Ziel ist es, den Routinebetrieb klarer, wiederholbarer und sicherer zu machen.

## Nitrobase Beta ausprobieren

Nitrobase unterstützt aktuell Linux-Server mit AMD64- und ARM64-Architektur. Für das Panel werden rund 2 GB RAM empfohlen.

Das Projekt steht unter der Fair-Source-Lizenz FSL-1.1-ALv2. Du darfst es für deine eigenen Projekte, dein Unternehmen oder deine Kunden nutzen, anpassen und selbst hosten – ausgenommen ist das Anbieten eines konkurrierenden Produkts oder Dienstes. Jedes Release geht nach zwei Jahren in die Apache License 2.0 über.

- GitHub: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)

Wenn Nitrobase ein Problem löst, das dir beim Self-Hosting schon begegnet ist, probiere die Beta aus, erstelle ein Issue oder gib dem Projekt einen Stern auf GitHub. Feedback aus echten VPS-Deployments ist in dieser Phase besonders wertvoll.
