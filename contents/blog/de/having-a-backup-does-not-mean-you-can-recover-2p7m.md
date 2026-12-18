---
title: "Ein Backup zu haben bedeutet nicht, dass man es wiederherstellen kann"
description: "Lange Zeit war meine Definition eines erfolgreichen Backups simpel: Ein Archiv wurde planmäßig erstellt, seine..."
publishedAt: "2026-11-07"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "database"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmycd87eexi4jgey40gtz.png"
featured: false
draft: false
---

Lange Zeit war meine Definition eines erfolgreichen Backups simpel: Ein Archiv wurde planmäßig erstellt, seine Größe sah plausibel aus und der Job meldete keine Fehler.

Wenn das Dashboard ein grünes Häkchen anzeigte, fühlte ich mich sicher.

Irgendwann wurde mir klar, dass dies nur bewies, dass eine Datei erstellt worden war. Es bewies nicht, dass die darin enthaltenen Daten konsistent waren – und es garantierte erst recht nicht, dass ich damit eine Anwendung wieder online bringen konnte.

Als ich anfing, an Nitrobase zu arbeiten, musste ich mich ernsthafter mit diesem Problem auseinandersetzen. Ein Backup ist nicht nur ein Task, der um 2 Uhr morgens läuft. Es ist ein Prozess: Man muss wissen, was gesichert werden muss, wo es gespeichert wird und wie es wiederhergestellt werden kann, wenn ein VPS ausfällt.

Nitrobase ist erst vor Kurzem gestartet und befindet sich derzeit in der **Beta**-Phase. In diesem Stadium möchte ich keine lange Liste an Features in den Vordergrund stellen. Stattdessen möchte ich mich auf das Problem konzentrieren, das das Produkt lösen soll: Menschen, die selbst hosten, einen klareren Backup- und Wiederherstellungsprozess an die Hand zu geben, anstatt sie mit Backup-Dateien zurückzulassen, die sich im Ernstfall möglicherweise gar nicht verwenden lassen.

## Das Kopieren eines Volumes sichert unter Umständen keine Datenbank

Die erste Backup-Methode, an die viele denken – mich eingeschlossen –, besteht darin, ein Container-Volume zu archivieren und an einen anderen Ort zu kopieren.

Für statische Dateien mag das ausreichen. Bei Datenbanken sieht es anders aus.

PostgreSQL, MySQL oder MongoDB schreiben möglicherweise gerade Daten, aktualisieren Indizes oder verarbeiten Transaktionen, während das Backup-Tool das Volume liest. Die kopierten Dateien können daher unterschiedliche Zeitpunkte abbilden.

Der Backup-Job läuft trotzdem erfolgreich durch. Die Archivgröße sieht weiterhin korrekt aus. Das Problem wird erst sichtbar, wenn die Datenbank nach einem Restore nicht mehr startet – oder schlimmer noch, mit inkonsistenten Daten hochfährt.

Deshalb geht Nitrobase bei Backups je nach Anwendungstyp unterschiedlich vor, anstatt jeden Container gleich zu behandeln. Ein zuverlässiger Prozess muss gegebenenfalls:

1. Tasks pausieren, die Daten schreiben;
2. einen konsistenten Datenbank-Dump erstellen;
3. die benötigten Volumes und Konfigurationsdateien einsammeln;
4. die für die Wiederherstellung erforderlichen Metadaten aufbewahren;
5. das Backup vom Server, auf dem die Anwendung läuft, an einen anderen Ort verschieben.

Das Ziel von Nitrobase-Templates besteht darin, zu beschreiben, welche Daten gesichert werden müssen und wie eine Datenbank vorbereitet werden sollte. Für mich ist die Lösung dieses Problems viel wichtiger, als einfach nur einen „Backup“-Button zu einem Dashboard hinzuzufügen.

## Ein Backup sollte außerhalb der Ausfallzone liegen

Ein Backup auf dem Quell-VPS aufzubewahren ist bequem. Es ist schnell, einfach zu konfigurieren und erfordert keinen zusätzlichen Dienst.

Aber wenn die Festplatte ausfällt, der VPS versehentlich gelöscht wird oder der gesamte Server nicht mehr erreichbar ist, verschwindet dieses Backup zusammen mit den Originaldaten.

Der Prozess, auf den Nitrobase hinarbeitet, kann Backups an externen Speicher wie S3-kompatible Dienste, Cloudflare R2 oder Backblaze B2 senden. Entscheidend ist dabei nicht die Anzahl der Speicheroptionen, sondern zu verhindern, dass die Originaldaten und ihre Sicherungskopie bei ein und demselben Vorfall verschwinden.

Zeitpläne und Aufbewahrungsrichtlinien müssen ebenfalls berücksichtigt werden. Zu wenige Backups aufzubewahren schränkt die verfügbaren Wiederherstellungspunkte ein. Alles für immer aufzubewahren verbraucht irgendwann den gesamten verfügbaren Speicherplatz.

Für ein kleines Projekt beginne ich normalerweise mit einem einfachen Plan:

- jeden Tag ein Backup erstellen;
- mindestens die sieben neuesten Kopien aufbewahren;
- eine Kopie außerhalb des Produktions-VPS speichern;
- regelmäßig ein Backup in eine separate Anwendung wiederherstellen.

Die genauen Zahlen sind weniger wichtig als die Frage, ob sie zu der Datenmenge passen, deren Verlust du verkraften kannst, und dazu, wie lange du auf die Wiederherstellung der Anwendung warten kannst.

## Das eigentliche Problem zeigt sich, wenn du wiederherstellen musst

Das ist vielleicht die wichtigste Lektion, die ich gelernt habe: Wenn ich noch nie einen Restore getestet habe, weiß ich nicht wirklich, ob ich überhaupt ein Backup habe.

Ein aktiver Störfall ist der denkbar schlechteste Zeitpunkt, um festzustellen, dass in einem Archiv Umgebungsvariablen fehlen, eine andere Image-Version erwartet wird oder ein Passwort benötigt wird, von dem niemand mehr weiß, wo es zu finden ist.

Nitrobase ist so konzipiert, dass ein Backup in die bestehende Anwendung wiederhergestellt oder zur Erstellung einer neuen Anwendung verwendet werden kann. Die zweite Option ermöglicht es, die wiederhergestellte Kopie zu testen, ohne die Produktionsumgebung anzutasten.

Der Ablauf, den ich mir wünsche, ist unkompliziert:

1. eine separate Anwendung aus dem Backup erstellen;
2. bestätigen, dass ihre Container starten;
3. die Daten und kritische Funktionen überprüfen;
4. den Traffic erst dann umleiten, wenn die wiederhergestellte Anwendung bereit ist.

Ein regelmäßiger Restore-Test sagt mir in der Regel mehr als Dutzende von „Backup erfolgreich“-Benachrichtigungen.

## Auch Anwendungs-Updates brauchen einen Weg zurück

Nicht jeder Vorfall beginnt mit einem Hardware-Ausfall. Viele starten mit einer ganz alltäglichen Änderung: einem neuen Container-Image, einem Konfigurations-Update oder einem frisch deployten Commit.

Eines der Probleme, die Nitrobase lösen möchte, besteht darin, das Backup zu einem festen Bestandteil des Update-Prozesses zu machen:

1. einen Wiederherstellungspunkt erstellen, bevor eine Änderung vorgenommen wird;
2. die neue Version deployen;
3. einen Health-Check ausführen;
4. ein Rollback durchführen, falls die neue Version nicht funktioniert.

Früher hielt ich Backup und Rollback für dasselbe. In der Praxis schützen sie jedoch unterschiedliche Teile des Systems. Ein Rollback stellt die vorherige Anwendungsversion wieder her. Ein Backup schützt den Datenstand, wenn ein Update eine Datenbank oder ein Volume verändert.

Zusammen sorgen sie dafür, dass ein Update weniger einem Sprung ins kalte Wasser gleicht. Stattdessen wird es zu einem Prozess mit einem Ausgangspunkt, einem Verifizierungsschritt und einem Weg zurück.

## Der Umzug auf einen anderen VPS ist ebenfalls ein Restore-Problem

Beim Upgrade eines Servers, einem Anbieterwechsel oder dem Umzug eines Workloads in eine andere Region habe ich früher manuell ein Backup erstellt, Dateien kopiert, das Compose-Projekt neu aufgesetzt, die Domain aktualisiert und jeden Container einzeln überprüft.

Das Fehlen einer einzigen Umgebungsvariable konnte den Prozess um Stunden verlängern.

Deshalb ist der Migrations-Flow für Anwendungen in Nitrobase darauf ausgelegt:

1. ein Backup der Anwendung auf dem Quellserver zu erstellen;
2. sie auf dem Zielserver wiederherzustellen;
3. das neue Deployment zu verifizieren;
4. die alte Kopie erst dann zu entfernen, wenn das Ziel fehlerfrei läuft.

Schlägt der Prozess fehl, wird das unvollständige Ziel bereinigt und die ursprüngliche Anwendung wieder gestartet.

Wichtig ist mir dabei, dass der Quellserver nicht zu früh entfernt wird. Ich möchte mir einen Weg zurück offenhalten, bis ich sicher weiß, dass die Anwendung in ihrem neuen Zuhause funktioniert.

## Auch das Verwaltungstool kann zum Point of Failure werden

Es gibt noch einen weiteren blinden Fleck, den ich relativ spät bemerkt habe: Wir sichern oft unsere Workloads, vergessen aber, das Tool zu sichern, mit dem wir sie verwalten.

Das Nitrobase-Panel enthält Informationen über Server, Anwendungen und Backup-Konfigurationen. Fällt die Maschine mit dem Panel ohne eine Kopie dieses Zustands aus, müsste ich die Verwaltungsumgebung aus dem Gedächtnis neu aufbauen.

Nitrobase möchte diesen blinden Fleck mit einem verschlüsselten Selbst-Backup des Panel-Zustands schließen. Das ersetzt zwar nicht den Schutz von SSH-Schlüsseln, Zugangsdaten oder einer Dokumentation für den Störfall, bietet aber einen klareren Ausgangspunkt, um das Panel an anderer Stelle wieder aufzubauen.

## Die Checkliste, die ich verwende

Nachdem ich an diesem Feature gearbeitet hatte, begann ich, anhand dieser Fragen einen Wiederherstellungsplan zu bewerten:

- Welche Datenbanken, Volumes, Uploads und Konfigurationsdateien sichere ich?
- Ist mindestens eine Kopie außerhalb des Produktions-VPS gespeichert?
- Wann lief das letzte erfolgreiche Backup?
- Wer hat Zugriff auf die für die Wiederherstellung benötigten Zugangsdaten?
- Wie lange würde es dauern, die Anwendung auf einem neuen VPS neu aufzubauen?
- Wurde das neueste Backup jemals erfolgreich wiederhergestellt?
- Falls ein Update fehlschlägt: Wie kehren die Anwendungsversion und ihre Daten zu einem bekannten Zustand zurück?

Wenn ich auch nur eine dieser Fragen nicht klar beantworten kann, weiß ich, dass der Prozess noch eine Lücke hat.

## Das Problem, das Nitrobase Beta lösen möchte

Früher habe ich ein Backup als Ergebnis betrachtet: eine `.tar.gz`-Datei, einen Datenbank-Dump oder einen erfolgreichen Log-Eintrag.

Heute sehe ich es als Kreislauf: die richtige Kopie erstellen, sie aus der Ausfallzone bringen, den Restore testen und den Prozess anpassen, sobald sich die Anwendung ändert.

Genau dieses Problem versucht Nitrobase in seinem Beta-Release zu lösen: Backup und Wiederherstellung zu einem sichtbaren, wiederholbaren und testbaren Prozess zu machen, statt zu einer Sammlung von Dateien und Befehlen, an die man sich erst nach einem Vorfall erinnert.

Da das Produkt erst vor Kurzem gestartet ist, braucht Nitrobase noch Feedback und Tests in realen Umgebungen. Es verspricht nicht, jedes betriebliche Risiko auszuschließen. Das aktuelle Ziel ist simpler: Menschen, die selbst hosten, dabei zu helfen, einen klaren Wiederherstellungsweg vorzubereiten, bevor sie ihn tatsächlich brauchen.

Wenn du eine selbst gehostete Anwendung betreibst und dein neuestes Backup noch nie getestet hast, ist heute vielleicht ein guter Zeitpunkt dafür.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
