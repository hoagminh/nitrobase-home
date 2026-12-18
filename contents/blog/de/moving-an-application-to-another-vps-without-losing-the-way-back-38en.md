---
title: "Eine Anwendung auf einen anderen VPS umziehen, ohne den Weg zurück zu verlieren"
description: "Ein VPS ist selten das dauerhafte Zuhause einer Anwendung. Irgendwann brauche ich vielleicht eine leistungsfähigere..."
publishedAt: "2026-11-09"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "vps"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fxtbwjvn3szkvfszqb6zl.png"
featured: false
draft: false
---

Ein VPS ist selten das dauerhafte Zuhause einer Anwendung.

Irgendwann brauche ich vielleicht eine leistungsfähigere Maschine, eine Region näher an meinen Nutzern oder einfach einen anderen Anbieter. Einen neuen Server auszuwählen ist meistens der einfache Teil. Eine laufende Anwendung dorthin umzuziehen ist das, was mich zögern lässt.

Ich muss die Daten sichern, die Container neu erstellen, die Umgebungsvariablen übertragen, die Domain konfigurieren und überprüfen, ob alles tatsächlich funktioniert. Wenn auf halbem Weg etwas fehlschlägt, lautet die wichtigste Frage, ob sich der alte Server noch in einem Zustand befindet, aus dem die Anwendung wieder gestartet werden kann.

Genau dieses Problem soll die Funktion **Move to another server** in Nitrobase lösen.

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta**. Diese Funktion verspricht nicht, einen Serverumzug in eine Zero-Downtime-Migration zu verwandeln. Ihr pragmatischeres Ziel ist es, den Umzug zu einem geordneten Prozess mit Verifizierung und einem Rollback-Pfad zu machen, falls das Ziel noch nicht bereit ist.

## Ein typischer manueller VPS-Umzug

Wenn ich eine Docker-Compose-Anwendung von Hand umziehe, sieht mein Ablauf normalerweise so aus:

1. den neuen VPS vorbereiten;
2. die Compose-Datei und `.env` kopieren;
3. die Datenbank oder Volumes übertragen;
4. die Container auf dem neuen Server starten;
5. das DNS aktualisieren;
6. die Anwendung testen;
7. die Daten vom alten Server entfernen.

Die Liste wirkt vernünftig. Das Risiko liegt darin, wann welcher Schritt passiert.

Wenn ich die alte Kopie zu früh lösche, verliere ich den Weg zurück. Wenn beide Kopien weiterhin Schreibzugriffe annehmen, kann ihr Zustand auseinanderlaufen. Wenn ich das DNS aktualisiere, bevor ich den Zustand der Anwendung geprüft habe, landen Nutzer womöglich direkt auf einem fehlerhaften Deployment.

Bei einem Umzug geht es daher nicht nur darum, Daten zu kopieren. Es geht darum, die Verantwortung im richtigen Moment vom Quellserver an das Ziel zu übergeben.

## Die wichtigste Regel: Nicht umschalten, bevor die Anwendung gesund ist

Beim Entwurf des Umzugs-Workflows in Nitrobase habe ich eine einfache Regel gewählt:

> Die Anwendung gilt erst dann als umgezogen, wenn die Kopie auf dem Zielserver ihren Health-Check besteht.

Der Prozess umfasst vier Hauptphasen:

1. ein Backup auf dem Quellserver erstellen;
2. die Anwendung, ihre Daten und ihre Konfiguration auf dem Ziel wiederherstellen;
3. sie auf dem Ziel deployen und die Health-Checks ausführen;
4. erst nachdem diese Prüfungen erfolgreich waren, den verwalteten Zustand umschalten und die Quellkopie entfernen.

Der letzte Schritt ist entscheidend. Die alte Kopie wird nicht bloß deshalb entfernt, weil die Datenübertragung abgeschlossen ist oder die neuen Container gestartet wurden. Nitrobase wartet, bis die Anwendung einen gesunden Zustand meldet.

Schlägt die Wiederherstellung, das Deployment oder der Health-Check fehl, wird die unvollständige Zielkopie entfernt und die Anwendung auf dem Quellserver wieder gestartet.

Das ist keine neue oder ungewöhnliche Migrationstechnik. Ihr Wert liegt darin, die sicherere Reihenfolge konsequent anzuwenden, statt sich während eines Serverumzugs auf das eigene Gedächtnis zu verlassen.

## Das Backup ist die Brücke zwischen zwei Servern

Nitrobase nutzt seinen Backup- und Restore-Workflow, um eine Anwendung umzuziehen.

Der Quellserver erstellt eine Kopie mit den Daten, der Konfiguration und den für die Wiederherstellung erforderlichen Informationen. Das Ziel liest diese Kopie, um die Anwendung mit derselben Identität und denselben Umgebungsvariablen neu zu erstellen.

Da beide Server Zugriff auf das Backup benötigen, muss es in einem gemeinsam genutzten Speicher liegen, etwa:

- Amazon S3 oder ein anderer S3-kompatibler Dienst;
- Cloudflare R2;
- Backblaze B2.

Ein Ordner, der nur auf dem Quellserver existiert, kann für diesen Workflow nicht verwendet werden, da das Ziel keine Möglichkeit hat, ihn zu lesen.

Diese Anforderung unterstreicht ein Prinzip, das ich auch dann für sinnvoll halte, wenn ich keinen VPS-Anbieter wechsle: Ein wichtiges Backup sollte außerhalb des Servers liegen, auf dem die Anwendung läuft.

## Dies ist keine Zero-Downtime-Migration

Ich möchte diese Einschränkung ausdrücklich betonen, denn der Begriff „One-Click-Migration“ kann leicht falsche Erwartungen wecken.

Während eines Umzugs erstellt Nitrobase ein Backup und stoppt die Quellanwendung, damit nach dem Backup-Zeitpunkt keine neuen Daten mehr geschrieben werden. Die Anwendung bleibt gestoppt, während die Kopie auf dem Ziel heruntergeladen, deployt und geprüft wird.

Das bedeutet, dass es zu einer Unterbrechung kommt. Deren Dauer hängt ab von:

- der Größe der Datenbank und der Volumes;
- der Upload- und Download-Geschwindigkeit des Backup-Speichers;
- der Zeit, die zum Ziehen der Container-Images benötigt wird;
- der Startzeit der Anwendung;
- der Dauer ihrer Health-Checks.

Im Gegenzug ändern sich die Quelldaten nach der Erstellung des Backups nicht weiter. Für viele kleine Self-Hosted-Anwendungen ist ein kontrolliertes Wartungsfenster leichter hinzunehmen als der Versuch, zwei aktive Kopien zu synchronisieren.

Wenn ein Workload wirklich Zero-Downtime erfordert, braucht er eine spezialisierte Architektur für Replikation, Traffic-Umschaltung und Datensynchronisation. Nitrobase Beta versucht nicht, solche Systeme zu ersetzen.

## Was passiert mit der Domain?

Sobald die Anwendung auf dem neuen Server läuft, muss auch ihre Domain auf das richtige Ziel zeigen.

Bei einer kostenlosen `sslip.io`-Domain enthält die Adresse die Server-IP, sodass Nitrobase sie während des Umzugs auf das neue Ziel aktualisieren kann.

Bei einer eigenen Domain kann das System keine DNS-Einträge in einem Konto ändern, das es nicht kontrolliert. Sobald die Anwendung auf dem neuen Server bereit ist, listet das Job-Log die Einträge auf, die der Nutzer aktualisieren muss.

Mir gefällt diese Trennung, weil Nitrobase das automatisiert, was es selbst kontrolliert, ohne vorzugeben, Berechtigungen zur Änderung externer DNS-Einträge zu besitzen.

## Was passiert, wenn Nitrobase auf halbem Weg neu startet?

Ein Serverumzug kann einige Zeit dauern. Währenddessen kann das Nitrobase-Panel selbst neu starten oder auf einen Fehler stoßen.

Bevor der Teil des Jobs beginnt, der eventuell rückgängig gemacht werden muss, persistiert Nitrobase den Wiederherstellungszustand. Wird der Prozess unterbrochen, bevor die Anwendung offiziell auf das Ziel umgeschaltet wird, setzt die Startup-Wiederherstellung die Domains und den verwalteten Zustand auf die Quelle zurück, entfernt die unvollständige Zielkopie und startet die gestoppten Dienste neu.

Dieses Detail springt in der Oberfläche nicht sofort ins Auge, aber mir ist es wichtig. Ein zuverlässiger Workflow muss nicht nur erwartete Fehler abfangen; er muss auch wissen, an welchem Punkt er stand, wenn der Koordinator selbst unterbrochen wurde.

## Prüfungen vor Beginn des Umzugs

Nicht jede Anwendung lässt sich sofort umziehen. Nitrobase verweigert den Start, wenn es unsichere Bedingungen erkennt, wie etwa:

- der Zielserver nicht Ready oder nicht erreichbar ist;
- ein anderer Job die Anwendung bereits verwendet;
- die Anwendung noch nie deployt wurde;
- auf dem Ziel bereits ein Anwendungsordner mit derselben Identität existiert;
- das ausgewählte Backup-Ziel nur lokal auf einem einzigen Server liegt;
- Quelle und Ziel nicht demselben Team angehören.

Diese Prüfungen machen einen Umzug nicht schneller. Sie stellen sicher, dass vorhersehbare Fehler auffallen, bevor Nitrobase die Quellanwendung stoppt.

## Welches Problem diese Funktion lösen soll

Ich habe die VPS-Migration nicht entwickelt, weil das Kopieren von Dateien zu schwierig wäre. Ich habe sie entwickelt, weil die Grenze zwischen „Kopieren“ und „erfolgreich umgezogen“ oft unklar ist.

Ein verlässlicher Migrationsprozess sollte folgende Fragen beantworten können:

- Welche Kopie der Daten ist die endgültige?
- Wann wird die Quellanwendung gestoppt?
- Ist das Ziel tatsächlich gesund?
- Wann ist es sicher, die Quellkopie zu entfernen?
- Wie kehrt das System zur Quelle zurück, falls etwas fehlschlägt?

Nitrobase versucht, diese Antworten in einen Job mit sichtbaren Logs, klarem Zustand und Rollback-Verhalten zu gießen.

## Eine Beta-Funktion, die Praxistests braucht

Der Umzugs-Workflow ist weiterhin Teil von Nitrobase Beta. Jede Anwendung hat unterschiedliche Dateneigenschaften und Startzeiten, daher braucht die Funktion mehr Feedback aus realen Umgebungen.

Beim Testen würde ich dennoch mit einer unkritischen Anwendung beginnen, überprüfen, ob sich das Backup wiederherstellen lässt, und ein passendes Wartungsfenster wählen. Automatisierung macht den Prozess konsistenter, ersetzt aber nicht das Verständnis für die eigenen Daten und den Wiederherstellungsplan.

Das Ergebnis, das ich mir wünsche, ist einfach: Wenn ein VPS nicht mehr passt, sollte sich der Abschied von ihm nicht wie ein Glücksspiel anfühlen.

Nitrobase-Quellcode: https://github.com/AydenGroup/nitrobase
