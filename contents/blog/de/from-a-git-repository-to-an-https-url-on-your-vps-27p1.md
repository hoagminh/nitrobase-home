---
title: "Von einem Git-Repository zu einer HTTPS-URL auf deinem VPS"
description: "Wenn eine Anwendung auf meinem lokalen Rechner läuft, habe ich oft das Gefühl, dass der schwierigste Teil geschafft ist. Aber..."
publishedAt: "2026-11-08"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "git"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fushg1i15cdlxt9ofy599.png"
featured: false
draft: false
---

Wenn eine Anwendung auf meinem lokalen Rechner läuft, habe ich oft das Gefühl, dass der schwierigste Teil geschafft ist.

Doch bis sie auf einem VPS läuft und man jemandem einen funktionierenden HTTPS-Link schicken kann, sind immer noch einige Schritte nötig: das Repository klonen, die Umgebungsdatei anlegen, eine Build-Methode wählen, den Container starten, einen Reverse-Proxy konfigurieren, eine Domain darauf zeigen lassen und ein TLS-Zertifikat ausstellen.

Keine dieser Aufgaben ist wirklich neu. Das Problem ist vielmehr, dass sie sich bei fast jedem Projekt wiederholen.

Genau deshalb habe ich die Funktion **Deployment aus einem Git-Repository** in Nitrobase entwickelt. Das Produkt ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**; das Ziel dieser Funktion ist daher bewusst fokussiert: den Weg vom Quellcode bis zur erreichbaren Anwendung auf deinem eigenen VPS zu verkürzen.

## Ein Deployment beginnt mit vielen kleinen Entscheidungen

Angenommen, ich habe ein Repository mit einer Webanwendung. Bevor ich sie auf einem Server ausführen kann, muss ich mehrere Fragen klären:

- Welcher Branch soll deployt werden?
- Nutzt die Anwendung ein Dockerfile oder soll die verwendete Technologie automatisch erkannt werden?
- Auf welchem Port lauscht der Container?
- Welche Umgebungsvariablen werden benötigt?
- Welcher Dienst soll den Traffic für die Domain entgegennehmen?
- Wie soll ein neuer Commit ein weiteres Deployment auslösen?

Bei einem einzelnen Projekt kann ich den Ablauf in einer README oder einem Shell-Skript dokumentieren. Mit steigender Zahl der Anwendungen entwickelt jedoch jedes Projekt seine eigenen Abweichungen. Ein altes Skript passt nicht mehr ganz, die Proxy-Konfiguration liegt an einer anderen Stelle, und manchmal weiß nur noch die Person, die das Setup ursprünglich aufgesetzt hat, wie es sich aktualisieren lässt.

Nitrobase versucht nicht, Git oder Docker zu ersetzen. Es zielt darauf ab, die einzelnen Aufgaben drumherum in einem transparenten, wiederholbaren Prozess zusammenzuführen.

## Drei Build-Methoden für drei typische Ausgangslagen

Nicht alle Repositories sind gleich aufgebaut. Nitrobase Beta unterstützt daher drei primäre Build-Methoden.

### Dockerfile

Wenn ein Repository bereits ein Dockerfile enthält, möchte ich diese Definition weiterverwenden.

Ein Dockerfile gibt dem Projekt explizite Kontrolle über Base-Image, Abhängigkeiten, Build-Schritte und Startbefehl. In Nitrobase lassen sich der Pfad zum Dockerfile, das Build-Target sowie die benötigten Build-Argumente auswählen.

Diese Option eignet sich für Anwendungen, die bereits einen stabilen Container-Build besitzen oder eine spezielle Build-Umgebung erfordern.

### Railpack

Nicht jedes Projekt braucht ein handgeschriebenes Dockerfile.

Railpack kann ein Repository analysieren und auf Basis der erkannten Technologie einen Build-Plan erstellen. Dieser Ansatz ist praktisch für gängige Application-Stacks, wenn ich mich lieber auf den Quellcode konzentrieren möchte, statt eine weitere Build-Datei zu pflegen.

Das Ziel ist dabei nicht, den Build-Prozess komplett zu verbergen. Nitrobase muss weiterhin sowohl den Build-Plan als auch die Logs offenlegen, damit man im Fehlerfall genau sieht, an welcher Stelle der Vorgang abgebrochen ist.

### Statische Website

Eine statische Website hat einfachere Anforderungen: einen Build-Befehl ausführen, das Ausgabeverzeichnis einsammeln und die generierten Dateien ausliefern.

Da dies als eigene Option behandelt wird, muss niemand extra ein Dockerfile schreiben, nur um eine Dokumentation oder ein statisches Frontend auf einem VPS zu deployen.

Diese drei Methoden erheben nicht den Anspruch, jedes denkbare Repository abzudecken. Sie adressieren drei gängige Ausgangspunkte: ein Projekt mit vorhandenem Dockerfile, ein Projekt, das von automatischer Build-Erkennung profitiert, und eine Website, die lediglich statische Inhalte ausliefern muss.

## Ein erfolgreiches Deployment braucht auch eine öffentliche Adresse

Ein laufender Container bedeutet noch lange nicht, dass die Anwendung für Nutzer bereitsteht.

Wenn ich alles manuell einrichte, muss ich den Container erst noch mit einem Reverse-Proxy verbinden, eine Route anlegen, DNS vorbereiten und ein Zertifikat beziehen. Dieser Teil kostet oft mehr Zeit, als er eigentlich sollte – vor allem dann, wenn ich nur schnell einen Build auf einem VPS testen möchte.

Nitrobase verbindet daher den Deployment-Schritt direkt mit der Erstellung des Endpunkts. Eine neue Anwendung kann zum Testen eine `sslip.io`-Domain erhalten, ohne dass vorab eine eigene Domain nötig ist. Für den Produktivbetrieb lässt sich eine eigene Domain hinterlegen und mit einem Zertifikat von Let's Encrypt absichern.

Das Problem, das diese Funktion löst, ist nicht nur HTTPS selbst. Sie schließt die Lücke zwischen zwei Zuständen:

> „Mein Container läuft“ und „Ein Nutzer kann meine Anwendung über eine URL aufrufen.“

Auf einem Architekturdiagramm wirkt diese Lücke klein, doch in der Praxis verbirgt sich dahinter oft erstaunlich viel manuelle Konfiguration.

## Neuer Code per Push sollte den Prozess nicht wieder bei null starten

Nach dem ersten Deployment folgt unweigerlich die nächste Frage: Was passiert, wenn das Repository einen neuen Commit erhält?

Der einfachste Ansatz besteht darin, sich per SSH auf dem Server einzuloggen, den Code zu pullen und dieselbe Befehlsfolge erneut auszuführen. Das funktioniert zwar, hängt aber vom eigenen Gedächtnis ab und kann zu Abweichungen zwischen einzelnen Releases führen.

Anwendungen, die in Nitrobase aus Git erstellt wurden, erhalten einen eigenen Push-Webhook. Sobald der Webhook im Repository hinterlegt ist, löst ein Push auf den ausgewählten Branch einen neuen Build und ein weiteres Deployment aus.

Der Webhook wird über ein Secret verifiziert, anstatt jeder Anfrage an den Endpunkt blind zu vertrauen. Ziel ist es, das erneute Deployment zu einer kontrollierten Reaktion auf eine Änderung im Repository zu machen und gleichzeitig die Logs verfügbar zu halten, falls ein Build fehlschlägt.

Da sich Nitrobase noch in der Beta befindet, braucht gerade dieser Bereich Feedback aus echten Repositories. Jedes Build-Ökosystem hat seine eigenen Grenzfälle, und aussagekräftige Logs sind hier genauso wichtig wie die Automatisierung selbst.

## Umgebungsvariablen gehören nicht ins Repository

Eine Anwendung aus Git auf einen Server zu bringen, wirft ein weiteres bekanntes Problem auf: Quellcode lässt sich sauber versionieren, Secrets sollten jedoch niemals gemeinsam mit ihm gespeichert werden.

Datenbank-URLs, API-Keys und Signing-Secrets unterscheiden sich meist zwischen lokaler Entwicklung und Produktivumgebung. Sie müssen getrennt eingegeben, kontrolliert geändert und von Orten ferngehalten werden, an denen ihre Klartextwerte nichts zu suchen haben.

Nitrobase bietet eine Umgebungskonfiguration pro Anwendung und maskiert geheime Werte in der Oberfläche. Das entbindet zwar nicht von der Verantwortung für den sicheren Umgang mit Zugangsdaten, trennt aber die Laufzeitkonfiguration sauber vom Repository, statt dazu zu verleiten, eine `.env`-Datei zu committen.

Für mich ist das ein wesentlicher Bestandteil des Deployments aus Git. Den Code zu klonen und zu bauen, ist nur die halbe Miete. Erst die richtige Konfiguration für die Laufzeitumgebung entscheidet darüber, ob die Anwendung am Ende tatsächlich funktioniert.

## Welches Problem soll diese Funktion eigentlich lösen?

Aus Git zu deployen ist keine neue Idee. Viele Plattformen bieten dafür bereits eine hervorragende Nutzererfahrung.

Nitrobase geht der Frage nach, wie sich genau diese Erfahrung auf eigene Infrastruktur übertragen lässt. Der VPS, die Container und die Daten bleiben in deiner eigenen Umgebung; Nitrobase übernimmt die Schritte, die den Quellcode mit Build, Laufzeit und HTTPS-Endpunkt verbinden.

Der Workflow, den ich erreichen möchte, lässt sich in fünf Schritten zusammenfassen:

1. Repository und Branch auswählen;
2. Dockerfile, Railpack oder statische Website wählen;
3. Umgebungsvariablen eingeben;
4. deployen und eine HTTPS-URL erhalten;
5. einen Webhook einrichten, damit zukünftige Pushes die Anwendung neu deployen können.

Git, Docker, der Reverse-Proxy und TLS existieren hinter diesen Schritten natürlich weiterhin. Nitrobase lässt sie nicht verschwinden. Das Ziel besteht vielmehr darin, zu verhindern, dass man die gesamte Verknüpfung zwischen ihnen für jedes Projekt neu aufbauen muss.

## Eine Funktion in einem noch jungen Produkt

Nitrobase ist erst vor Kurzem in die Beta gestartet, daher muss das Deployment aus Git noch mit deutlich mehr Frameworks und Repository-Strukturen getestet werden.

Ich erwarte nicht, dass es jedes Projekt auf Anhieb richtig errät. Als Erstes soll es einen klaren, nachvollziehbaren Ablauf bieten: Nutzer sollten jederzeit sehen, welchen Commit Nitrobase klont, welche Build-Methode gewählt wurde, welche Konfiguration erforderlich ist und wo genau ein Fehler aufgetreten ist.

Wenn du eine kleine Anwendung in einem Git-Repository und einen leeren VPS hast, dann ist genau das die Strecke, die diese Funktion verkürzen möchte.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
