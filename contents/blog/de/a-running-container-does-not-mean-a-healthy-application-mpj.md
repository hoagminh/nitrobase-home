---
title: "Ein laufender Container bedeutet noch keine gesunde Anwendung"
description: "Lange Zeit war meine erste Reaktion auf ein Problem bei einer selbst gehosteten Anwendung immer..."
publishedAt: "2026-11-10"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fj2mxvd2vkjdn7lqxd7nm.png"
featured: false
draft: false
---

Lange Zeit war meine erste Reaktion auf ein Problem mit einer selbst gehosteten Anwendung immer dieselbe:

```bash
docker ps
```

Wenn der Container in der Liste erschien, war ich beruhigt. Die Anwendung lief – oder zumindest sagte Docker das.

Dieser Unterschied ist wichtiger, als ich erwartet hatte.

Ein Container kann laufen, während die Anwendung darin die Datenbank nicht erreichen kann. Er kann alle paar Minuten neu starten, Fehler über seine API ausliefern, nahezu den gesamten verfügbaren Arbeitsspeicher verbrauchen oder weiterlaufen, während der Festplattenspeicher langsam gegen 100 % geht.

Bis mir ein Nutzer mitteilt, dass eine Seite nicht erreichbar ist, besteht das zugrunde liegende Problem unter Umständen schon seit Stunden.

Genau dieses Problem adressiert das Feature **Monitoring und Alerts** in Nitrobase.

Nitrobase wurde erst vor Kurzem veröffentlicht und befindet sich noch in der **Beta**. Das Ziel dabei ist nicht, einen vollständigen Observability-Stack zu ersetzen. Es geht darum, eine kleinere Frage zu beantworten, die für Menschen wichtig ist, die Anwendungen auf ihrem eigenen VPS betreiben:

> Passiert auf diesem Server gerade etwas, das meine Aufmerksamkeit erfordert?

## „Up“ ist nur ein Teil des Zustands

Docker liefert uns nützliche Lifecycle-Informationen, aber der Zustand eines Containers ist nicht dasselbe wie der Zustand des darin laufenden Dienstes.

Ich betrachte den Zustand einer Anwendung mittlerweile in mehreren Ebenen:

1. Ist der VPS erreichbar?
2. Läuft der Container?
3. Bleibt er stabil am Laufen oder startet er wiederholt neu?
4. Reagiert die Anwendung auf ihren Health-Check?
5. Hat der Server noch genügend CPU, Arbeitsspeicher und Festplattenspeicher?

Jede Ebene kann unabhängig von den anderen ausfallen.

Ein Server kann online sein, während ein einzelner Dienst gestoppt ist. Ein Container kann laufen, während sein HTTP-Endpoint einen Fehler zurückgibt. Eine Anwendung kann korrekt antworten, während auf dem Server so wenig freier Speicherplatz übrig ist, dass der nächste Schreibvorgang der Datenbank fehlschlägt.

Sich nur auf ein einzelnes Signal zu verlassen, erzeugt ein beruhigendes, aber unvollständiges Bild.

## Restart-Loops sind Fehler, die wie Aktivität aussehen

Eine Restart-Policy ist nützlich, weil sie einen Prozess nach einem vorübergehenden Fehler wieder hochfährt. Sie kann aber auch ein dauerhaftes Problem verbergen.

Stellen wir uns einen Dienst vor, der startet, keine Verbindung zu seiner Datenbank herstellen kann, sich beendet und wieder neu startet. Ein schneller Check mit `docker ps` erwischt ihn vielleicht genau in einer seiner kurzen Laufphasen. Von außen wirkt er lebendig. In Wirklichkeit ist er aber nie lange genug stabil geblieben, um die Anwendung zuverlässig bereitzustellen.

Nitrobase erfasst Container-Neustarts und behandelt wiederholte Neustarts als einen Zustand, der sichtbar gemacht werden sollte. Während eines Deployments wartet es außerdem darauf, dass Dienste über einen stabilen Zeitraum hinweg bereit bleiben, statt schon den ersten erfolgreichen Start als Beleg dafür zu werten, dass das Release funktioniert hat.

Das Problem, das dadurch gelöst wird, besteht nicht darin, dass Neustart-Zähler schwer abzurufen wären. Das Problem besteht darin, daran zu denken, sie zu prüfen, sie im Kontext zu verstehen und das Muster zu erkennen, bevor daraus ein Ausfall wird.

## OOM-Kills brauchen eine bessere Erklärung als Exit-Code 137

Zu den am wenigsten hilfreichen Erfahrungen im Container-Betrieb gehört die Erkenntnis, dass sich ein Prozess mit Code 137 beendet hat.

Diese Zahl kann ein Hinweis sein, beantwortet aber nicht sofort, ob der Kernel den Container beendet hat, weil er sein Speicherlimit überschritten hat, oder ob der Prozess aus einem anderen Grund gestoppt wurde.

Nitrobase prüft den Container-Status und cgroup-Memory-Events, um Out-of-Memory-Kills zu erkennen. Tritt ein solcher auf, kann der Alert direkt auf den betroffenen Dienst und das für ihn konfigurierte Speicherlimit hinweisen.

Dieser Kontext verändert den nächsten Schritt.

Ohne ihn starte ich vielleicht einfach den Container neu und warte auf denselben Fehler. Mit ihm kann ich entscheiden, ob der Dienst ein höheres Speicherlimit benötigt, ob eine Workload unerwartet gewachsen ist oder ob die Anwendung ein Memory-Leak hat, das untersucht werden muss.

Monitoring ist dann am nützlichsten, wenn es nicht nur „etwas ist fehlgeschlagen“ meldet, sondern hilft einzugrenzen, warum.

## Speicherplatz geht langsam zur Neige – und dann alles auf einmal

CPU-Spitzen sind sichtbar und Speicherdruck verursacht oft sofortige Symptome. Die Festplattenauslastung lässt sich leichter ignorieren.

Eine Datenbank wächst. Alte Images sammeln sich an. Logs werden größer. Backups werden lokal gespeichert und nie gelöscht. Der Server arbeitet weiter, sodass es keinen offensichtlichen Moment gibt, der Aufmerksamkeit einfordert.

Und dann schlägt ein Schreibvorgang fehl.

Zu diesem Zeitpunkt wirkt das Anwendungsproblem möglicherweise weit entfernt von seiner eigentlichen Ursache. Ein Datenbankfehler, ein fehlgeschlagenes Deployment und ein unvollständiges Backup können alle mit demselben vollen Dateisystem beginnen.

Nitrobase überwacht die Festplatten- und Arbeitsspeicherauslastung des Servers und kann einen Alert auslösen, wenn konfigurierte Schwellenwerte überschritten werden. Der Wert liegt nicht in einem aufwendigen Graphen. Er liegt in der Möglichkeit zu handeln, solange der Server noch genug Spielraum für eine sichere Wiederherstellung hat.

## Alerts sollten dorthin gelangen, wo ich ohnehin hinschaue

Ein Monitoring-Dashboard hilft nur, wenn ich daran denke, es zu öffnen.

Für eine überschaubare Anzahl selbst gehosteter Anwendungen möchte ich nicht den ganzen Tag eine weitere Seite geöffnet halten. Ich möchte, dass wichtige Zustandsänderungen in einem Kanal ankommen, den ich ohnehin im Blick habe.

Nitrobase kann Benachrichtigungen über folgende Wege senden:

- E-Mail;
- Slack;
- Discord;
- Telegram;
- einen signierten Webhook für eigene Automatisierungen.

So bleibt der Monitoring-Kreislauf einfach:

1. Nitrobase prüft den Server und seine Container.
2. Ein Zustand wechselt von normal zu etwas, das Aufmerksamkeit erfordert.
3. Ein Alert wird erfasst und an den ausgewählten Kanal gesendet.
4. Ich öffne das Panel oder verbinde mich mit einem klaren Grund zur Analyse mit dem Server.

Die Benachrichtigung ist nicht die Diagnose. Sie ist die Brücke zwischen dem Auftreten eines Problems und dem Moment, in dem jemand davon erfährt.

## Ich will keinen Alert für jeden einzelnen Messwert

Mehr Benachrichtigungen bedeuten nicht automatisch besseres Monitoring.

Wenn jede kurze CPU-Spitze eine Nachricht auslöst, werde ich den Kanal irgendwann ignorieren. Wenn sich ein Alert ununterbrochen wiederholt, während dasselbe Problem bestehen bleibt, wird aus einem nützlichen Signal bloßes Rauschen.

Die Alerts, auf die es mir ankommt, sind Zustandsänderungen mit betrieblicher Bedeutung:

- der Server ist nicht mehr erreichbar;
- ein dauerhaft laufender Dienst wurde gestoppt;
- ein Container ist in einen Restart-Loop geraten;
- ein OOM-Kill ist aufgetreten;
- die Festplatten- oder Speicherauslastung hat einen aussagekräftigen Schwellenwert überschritten;
- der Health-Check der Anwendung schlägt fehl.

Das ist die Richtung, die ich mit dem Nitrobase-Monitoring verfolgen möchte: Nicht jede Metrik verdient eine Unterbrechung, aber jede Unterbrechung sollte erklären, was sich geändert hat und wo man nachsehen muss.

## Was Nitrobase-Monitoring nicht ist

Ich möchte die Grenzen dieses Beta-Features klar benennen.

Nitrobase versucht nicht, Prometheus, Grafana, Loki, OpenTelemetry oder eine Incident-Management-Plattform zu ersetzen. Diese Tools bieten tiefere Abfragen, Langzeitanalysen, Distributed Tracing, benutzerdefinierte Dashboards und komplexes Alert-Routing.

Für größere Systeme ist dieses Maß an Observability notwendig.

Nitrobase konzentriert sich auf die betriebliche Grundversorgung für Anwendungen, die auf einer VPS-Infrastruktur laufen, die es ohnehin bereits verwaltet. Es weiß, zu welchem Server eine Anwendung gehört, welche Container dauerhaft laufen sollen, welchen Health-Check das Template definiert und welches Team die Benachrichtigung erhalten soll.

Dieser Kontext ermöglicht sinnvolle Standardwerte, ohne dass ein separates Monitoring-Projekt aufgesetzt werden muss, bevor überhaupt die erste Anwendung deployed wird.

## Welches Problem dieses Feature lösen soll

Der schwierigste Teil beim Self-Hosting im kleineren Maßstab ist oft nicht das Beheben eines Problems. Es ist, das Problem früh genug zu entdecken, solange die Lösung noch einfach ist.

Ich möchte von einem Restart-Loop erfahren, bevor Nutzer sporadische Ausfälle erleben. Ich möchte einen OOM-Kill sehen, bevor ich denselben Container wiederholt neu starte. Ich möchte eine Speicherplatz-Warnung erhalten, solange noch Zeit bleibt, alte Daten zu entfernen oder das Volume zu vergrößern.

Vor allem aber möchte ich, dass „alles sieht gut aus“ mehr bedeutet als „der Containername erschien in `docker ps`“.

Nitrobase-Monitoring versucht, verstreute Serversignale in eine kleine Menge handlungsrelevanter Zustände zu überführen – sichtbar in einer einzigen Oberfläche und zugestellt in den Kanälen, die ein Team ohnehin nutzt.

Es ist noch ein Beta-Feature und braucht weitere Tests über verschiedene VPS-Anbieter, Workloads und Container-Stacks hinweg. Schwellenwerte, die für eine Anwendung passen, können bei einer anderen zu viel Rauschen erzeugen, und Health-Checks sind immer nur so aussagekräftig wie das Verhalten, das sie tatsächlich prüfen.

Aber an diesem Grundsatz möchte ich festhalten:

> Eine gute Self-Hosting-Plattform sollte nicht nur dabei helfen, eine Anwendung zu deployen. Sie sollte dir auch Bescheid geben, wenn diese Anwendung still und leise aufhört, gesund zu sein.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
