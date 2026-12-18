---
title: "Der Update-Button, den ich mir vor dem Self-Hosting in Produktion gewünscht hätte"
description: "Das erste Deployment ist selten der Moment, der mich nervös macht. Die Anwendung ist neu, es gibt..."
publishedAt: "2026-11-09"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "docker"
  - "webdev"
  - "saas"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F61dj3b2nkjijmxznkpei.png"
featured: false
draft: false
---

Das erste Deployment ist selten der Moment, der mich nervös macht.

Die Anwendung ist neu, es gibt kaum Daten, und wenn etwas schiefgeht, kann ich meist einfach von vorn anfangen. Der unangenehme Moment kommt erst Monate später, wenn die Anwendung bereits produktiv im Einsatz ist und eine neue Version verfügbar ist.

Ab diesem Punkt fühlt sich „das neueste Image ziehen und den Container neu starten“ nicht mehr wie ein vollständiger Update-Plan an.

Was, wenn der neue Container startet, aber nie healthy wird? Was, wenn sich eine Umgebungsvariable geändert hat? Was, wenn das Update die Datenbank migriert hat und das vorherige Image sie nicht mehr lesen kann? Und falls ich zurückrollen muss: Zu welcher Version und welchem Datenstand kehre ich zurück?

Genau dieses Problem steckt hinter den **sicheren Updates** in Nitrobase.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Das Feature verspricht keine risikofreien Upgrades. Sein Ziel ist konkreter und praxisnäher: Jedes Update soll ein nachvollziehbarer Prozess sein, bei dem ein Wiederherstellungspfad vorbereitet ist, bevor sich irgendetwas ändert.

## Ein Update ist eine kleine Migration

Früher habe ich mir ein Update so vorgestellt, dass man einfach ein Container-Image durch ein anderes ersetzt. Dieses Modell funktioniert, solange die Anwendung keinen persistenten Zustand hat.

Ein echtes Update kann mehrere Dinge gleichzeitig verändern:

- das Container-Image oder den Source-Commit;
- die erwarteten Umgebungsvariablen;
- das Datenbankschema;
- in Volumes gespeicherte Dateien;
- die Startzeit, bis die Anwendung einsatzbereit ist;
- das Verhalten des Health-Endpoints.

Der Befehl zum Starten des neuen Containers ist meistens der einfache Teil. Schwierig wird es bei der Entscheidung, ob das Update erfolgreich war – und beim Wissen, was zu tun ist, wenn es das nicht war.

Deshalb behandelt Nitrobase ein Update als eigenen Job und nicht als einen einzelnen Docker-Befehl.

## Den Rückweg vorbereiten, bevor es vorwärtsgeht

Der Standard-Update-Flow folgt einer klaren Reihenfolge:

1. die neuere Template-Version, das Datenbank-Image oder die Git-Revision erkennen;
2. ein Backup erstellen, bevor die laufende Anwendung verändert wird;
3. die ausgewählte Version deployen;
4. auf die Health-Checks warten;
5. die neue Version nur dann behalten, wenn diese Checks bestehen;
6. die konfigurierte Rollback-Strategie ausführen, falls Deployment oder Verifizierung fehlschlagen.

Der wichtigste Schritt passiert noch bevor das Update beginnt.

Wenn ich erst nach einem fehlgeschlagenen Deployment über Wiederherstellung nachdenke, stelle ich womöglich fest, dass die benötigten Daten bereits verändert wurden. Zuerst ein Backup anzulegen macht aus einem Rollback eine echte Option statt bloßer Hoffnung.

## „Der Container läuft“ reicht nicht

Docker kann einen Container als laufend melden, obwohl die Anwendung darin noch keine Anfragen beantworten kann.

Der Prozess wärmt sich vielleicht noch auf, wartet auf eine Datenbank, startet einen Worker neu oder liefert Fehler über seine API zurück. Traffic allein anhand des Container-Status umzuschalten kann daher aus einem technisch erfolgreichen Neustart einen Ausfall machen.

Nitrobase wartet nach dem Deployment der neuen Version auf den Health-Check der Anwendung. Wird die Anwendung innerhalb des erwarteten Zeitraums nicht healthy, gilt das Update als fehlgeschlagen.

Das ist ein feiner Unterschied, aber er verändert die Bedeutung des Update-Buttons. Erfolg bedeutet nicht „Docker hat den Befehl akzeptiert“. Erfolg bedeutet „Die neue Anwendung kann die Aufgabe erfüllen, für die sie deployed wurde“.

## Nicht jeder Rollback bedeutet dasselbe

Eine wichtige Erkenntnis beim Entwickeln dieses Workflows war, dass ein Anwendungs-Rollback und eine Datenwiederherstellung zwei verschiedene Operationen sind.

Bei manchen Updates bleibt das Datenformat kompatibel. In diesem Fall kann Nitrobase die vorherige Anwendungsversion erneut deployen und die Daten unangetastet lassen.

Andere Updates führen eine irreversible Datenbankmigration durch. Ein älteres Image gegen dieses neuere Schema zu starten kann die Lage noch verschlimmern. Für solche Anwendungen kann das Template vorschreiben, das vor dem Update erstellte Backup wiederherzustellen.

Nitrobase unterstützt drei Rollback-Ansätze:

- **Redeploy:** Zur vorherigen Anwendungsversion zurückkehren, ohne die Daten zu ersetzen.
- **Restore:** Das vor dem Update erstellte Backup wiederherstellen, wenn das Upgrade Daten möglicherweise inkompatibel verändert hat.
- **Manuell:** Die automatische Wiederherstellung stoppen und ein klares Protokoll für Fälle hinterlassen, die eine Entscheidung durch den Operator erfordern.

Die richtige Strategie hängt von der jeweiligen Anwendung ab. Nitrobase tut nicht so, als ließe sich jeder Fehler einfach durch das Starten des vorherigen Container-Images beheben.

## Auch automatische Updates brauchen Grenzen

Sobald manuelle Updates einen klaren Wiederherstellungspfad haben, verlieren automatische Updates ihren Schrecken – dennoch sollten sie klar eingegrenzt bleiben.

In Nitrobase lässt sich eine Anwendung so konfigurieren, dass Patch- oder Minor-Releases innerhalb eines Wartungsfensters eingespielt werden. Automatische Updates erstellen dabei immer zuerst ein Backup, und Versionen, die nicht sicher interpretiert werden können, werden nicht automatisch angewendet.

Ich bevorzuge dieses Modell gegenüber dem blinden Folgen von `latest`. Es gibt der Automatisierung einen klar definierten Rahmen:

- welche Release-Stufe angewendet werden darf;
- wann das Update laufen darf;
- wie der Erfolg überprüft wird;
- welche Wiederherstellungsmaßnahme im Fehlerfall greift.

Automatisierung ist nützlich, wenn sie eine Entscheidung wiederholbar macht. Gefährlich wird sie, wenn sie die Entscheidung wegnimmt, ohne deren Schutzmechanismen zu bewahren.

## Welches Problem dieses Feature lösen soll

Self-Hosting gibt mir die Kontrolle über Server und Daten, macht mich aber auch für den Moment verantwortlich, in dem ein Update schiefgeht.

Die schwierigen Fragen sind nicht kompliziert, lassen sich aber leicht aufschieben:

- Habe ich ein aktuelles Backup?
- Lässt sich die Anwendung mit diesem Backup tatsächlich wiederherstellen?
- Welche Version läuft gerade?
- Woran erkenne ich, ob die neue Version healthy ist?
- Reicht für den Rückweg das alte Image oder brauche ich auch die alten Daten?
- Was passiert, wenn das Deployment mittendrin fehlschlägt?

Nitrobase versucht, diese Antworten direkt in den Update-Workflow zu integrieren – mit einem Job-Log, expliziter Health-Prüfung und einer direkt an der Anwendung hinterlegten Rollback-Policy.

## Noch ein Beta-Feature

Dieser Workflow ist Teil der Nitrobase-Beta, und reale Anwendungen werden Fälle zutage fördern, die Templates und Testumgebungen nicht abdecken.

Eine Anwendung mit einer langwierigen Datenbankmigration, einem ungewöhnlichen Health-Check oder einem eigenen Release-Format erfordert möglicherweise eine andere Handhabung. Bei wichtigen Workloads würde ich dennoch mit einer Staging-Instanz beginnen, den Restore-Prozess testen und das erste Update in ein Wartungsfenster legen.

Das Ziel ist nicht, Updates harmlos zu machen. Das Ziel ist, Fehler erwartbar, beobachtbar und behebbar zu machen.

Genau so einen Update-Button habe ich mir gewünscht: keinen, der einfach nur nach vorn prescht, sondern einen, der zuerst den Rückweg vorbereitet.

Quellcode von Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
