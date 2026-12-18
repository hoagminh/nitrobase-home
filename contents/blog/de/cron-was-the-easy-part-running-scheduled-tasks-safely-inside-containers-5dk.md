---
title: "Cron war der einfache Teil: Geplante Aufgaben sicher in Containern ausführen"
description: "Ich wollte Nitrobase um geplante Aufgaben erweitern, weil fast jede echte Anwendung irgendwann..."
publishedAt: "2026-11-19"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "containers"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F27jkv5mwsgdnrv73zor5.png"
featured: false
draft: false
---

Ich wollte Nitrobase um geplante Aufgaben erweitern, weil fast jede echte Anwendung irgendwann eine braucht.

Eine Laravel-App bereinigt alte Sessions. Ein Node.js-Service verschickt eine Zusammenfassung. Ein datenbankgestütztes Produkt erstellt Rechnungen. Ein kleines internes Tool importiert jede Nacht eine CSV-Datei.

Anfangs klang das Feature fast trivial:

```text
cron expression + command = scheduled task
```

Dann begann ich mich zu fragen, was passieren soll, wenn der Befehl während eines Deployments startet, endlos läuft, den Arbeitsspeicher volllaufen lässt, ein Passwort ausgibt oder auf einen Container abzielt, der gar nicht mehr läuft.

Der Cron-Parser war der einfache Teil.

Das eigentliche Feature bestand darin, zu entscheiden, wie sich geplante Aufgaben im Zusammenspiel mit dem Rest der Anwendung verhalten sollen.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**-Phase. Das Feature für geplante Aufgaben soll ein praktisches Problem lösen: wiederkehrende Anwendungsbefehle genau von dem Ort aus auszuführen, der bereits weiß, wo die App läuft, welcher Service sie ausführen soll und ob die App gerade sicher angefasst werden kann.

## Dem klassischen Cron-Eintrag fehlt der Kontext

Auf einem einzelnen VPS kann ich mich jederzeit per SSH einloggen und so etwas schreiben:

```cron
0 3 * * * docker exec my-app php artisan reports:daily
```

Das funktioniert, aber die Zeile verlässt sich stillschweigend auf Wissen, das nur in meinem Kopf existiert:

- den richtigen Server;
- den aktuellen Containernamen;
- den Service, der den Befehl enthält;
- den Deployment-Zeitplan;
- die maximal akzeptable Laufzeit;
- wohin stdout und stderr geleitet werden sollen;
- wer bei einem Fehlschlag benachrichtigt werden soll.

Sechs Monate später ist die Anwendung vielleicht auf einen anderen VPS umgezogen, während der alte Cron-Eintrag zurückbleibt. Der Container wurde möglicherweise umbenannt. Ein Teammitglied führt um 03:00 Uhr ein Redeploy der App durch, ohne zu wissen, dass ein Report-Job gerade zur Hälfte durchgelaufen ist.

Der Befehl ist automatisiert, sein betrieblicher Kontext jedoch nicht.

```text
System cron knows:       "run this text at 03:00"

Nitrobase also knows:    which app
                         which server
                         which service
                         whether the app is running
                         whether deploy or backup is active
                         who may inspect the output
```

Genau bei diesem zusätzlichen Kontext kann eine Control Plane nützlich sein.

## Eine Aufgabe läuft im Service, niemals auf dem Host

Die erste Grenze, die ich ziehen wollte, war simpel: Eine Anwendungsaufgabe darf kein getarnter Root-Befehl auf dem VPS werden.

Aufgaben in Nitrobase laufen über `docker exec` innerhalb eines ausgewählten Service-Containers. Sie werden nicht direkt auf dem Host ausgeführt.

```text
Nitrobase scheduler
        |
        | docker exec
        v
Selected app service
        |
        v
Application command

Host shell access: no
```

Das entspricht genau der Art, wie Entwickler bereits über Anwendungsbefehle denken.

```text
php artisan queue:prune-batches
bin/rails runner "Report.generate"
node scripts/send-digest.js
python manage.py clearsessions
```

Der Befehl läuft mit dem Dateisystem, der Umgebung, den Paketen, dem Benutzer und den Ressourcenlimits dieses Containers. Wenn das Anwendungs-Image ein Programm nicht enthält, kann die geplante Aufgabe nicht auf magische Weise auf die Version des Hosts zugreifen.

Diese Einschränkung ist beabsichtigt. Die Aufgabe gehört zur Anwendung, also sollte sie innerhalb der Laufzeitgrenze der Anwendung leben.

## Direkte Argumente und Shell-Skripte sind verschiedene Werkzeuge

Nitrobase unterstützt zwei Befehlsmodi.

Der sicherere, einfachere Modus ist eine Argumentliste:

```text
Program: php
Argument: artisan
Argument: reports:daily
Argument: --quiet
```

Konzeptionell wird daraus:

```text
["php", "artisan", "reports:daily", "--quiet"]
```

Jeder Eintrag bleibt ein einzelnes Argument. Es gibt keine Shell-Expansion, keine Pipes, keine Umleitungen und keine versehentliche Interpretation von Zeichen wie `;` und `$()`.

Der Shell-Modus existiert für Aufgaben, die tatsächlich Shell-Funktionalität benötigen:

```sh
php artisan cache:prune && php artisan reports:daily
```

| Modus | Am besten geeignet für | Shell-Interpretation |
|---|---|---:|
| Argumentliste | Ein Programm mit expliziten Argumenten | Nein |
| Shell-Skript | Pipes, Umleitungen, Variablen, mehrere Befehle | Ja |

Ich bevorzuge den Argumentlisten-Modus wann immer sich der Job damit ausdrücken lässt. Der Shell-Modus ist nützlich, macht aber auch Quoting, Expansion und den Umgang mit Secrets zur Verantwortung des Betreibers.

## Was passiert, wenn gleichzeitig ein Deployment startet?

Das war die erste Frage, die aus „Cron hinzufügen“ ein echtes Operations-Feature gemacht hat.

Stell dir vor, eine Aufgabe beginnt mit dem Neuaufbau eines Suchindex, während ein Deployment ihren Container ersetzt. Oder ein Backup stoppt Schreibzugriffe auf die Datenbank, während ein geplanter Import gerade Zeilen einfügt.

Beides gleichzeitig auszuführen ist unberechenbar. Nitrobase verfügt bereits über Locks für Operationen auf Servern und Anwendungen, daher nutzen geplante Aufgaben dieselbe Koordinationsschicht.

```text
03:00 scheduled task becomes due
              |
              v
     Is the app/server busy?
          /           \
        no             yes
        |               |
        v          task policy
      run          /          \
                 skip         queue
                  |             |
            record reason   wait for idle
```

Jede Aufgabe kann eine Kollisionsrichtlinie wählen:

- **Skip** protokolliert, dass der Lauf nicht stattgefunden hat, weil der Server belegt war.
- **Queue** wartet, bis die konkurrierende Operation ihren Lock freigibt, maximal bis zur konfigurierten Wartezeit.

Keine der beiden Richtlinien ist universell richtig.

Bei einer fünfminütigen Cache-Aktualisierung ist das Überspringen eines Laufs vielleicht völlig in Ordnung. Bei einem täglichen Rechnungslauf ist Warten möglicherweise sicherer, als die Arbeit des ganzen Tages stillschweigend zu verlieren.

Entscheidend ist, dass die Kollision zu einem sichtbaren Zustand wird – und nicht zu einer Race Condition zwischen zwei unabhängigen Shell-Prozessen.

## „Skipped“ ist nicht dasselbe wie „failed“

Ursprünglich dachte ich, ein Lauf bräuchte nur drei Zustände: running, success und failed.

Das reichte nicht aus, um zu erklären, was tatsächlich passiert war.

Nitrobase erfasst diese Ergebnisse:

| Status | Bedeutung |
|---|---|
| `success` | Der Befehl wurde regulär mit Exit-Code 0 beendet |
| `failed` | Der Befehl wurde mit einem Exit-Code ungleich 0 beendet |
| `skipped` | Die App war nicht verfügbar oder eine Lock-Richtlinie hat den Lauf verhindert |
| `timeout` | Der Befehl hat seine erlaubte Laufzeit überschritten |
| `oom` | Der Container wurde wegen Überschreitung des Speicherlimits beendet |
| `killed` | Ein Signal hat den Befehl aus einem anderen Grund beendet |

Diese Unterscheidungen verändern die Reaktion darauf.

```text
failed  -> inspect application error
timeout -> inspect workload or raise the time limit
oom     -> inspect memory use and container limit
skipped -> inspect scheduling and lock policy
killed  -> inspect signals and container lifecycle
```

Alle fünf einfach als „Cron fehlgeschlagen“ zu behandeln, würde genau die Informationen verbergen, die zur Behebung nötig sind.

## Timeouts brauchen zwei Grenzen

Ein wiederkehrender Befehl darf nicht einfach ewig laufen, nur weil gerade niemand zusieht.

Nitrobase setzt ein Timeout innerhalb des Containers, sofern das Image die nötige Shell und das `timeout`-Werkzeug bereitstellt. Zusätzlich hält es eine hostseitige Frist um die Docker-Ausführung herum ein.

```text
Application command
        |
        +-- in-container timeout
        |
        +-- host-side Docker execution timeout
```

Das innere Timeout kann den Anwendungsprozess sauber beenden. Das äußere Timeout stellt sicher, dass der Job in der Control Plane selbst nicht hängen bleibt, falls sich der Docker-Client oder der Container unerwartet verhält.

Images ohne Shell funktionieren im Modus für direkte Argumente trotzdem; sie verlassen sich dann einfach auf die äußere Ausführungsgrenze.

Das Standard-Laufzeitlimit beträgt fünf Minuten, und die Installation kann ihr Maximum selbst konfigurieren. Eine Aufgabe, die berechtigterweise länger braucht, kann innerhalb dieses Limits mehr Zeit anfordern.

Das Ziel ist nicht, die perfekte Laufzeit zu erraten. Sondern „unbegrenzt“ zu einer bewussten Entscheidung zu machen statt zu einem versehentlichen Standardwert.

## Ein Exit-Code kann einen OOM-Kill nicht immer erklären

Ein Prozess, der wegen Speichermangel beendet wurde, kann wie ein gewöhnlicher Signal-Fehler aussehen. Docker hat zwar ein `OOMKilled`-Flag, aber dieses Flag kann nach einem früheren Vorfall gesetzt bleiben, bis der Container neu gestartet wird.

Um nicht den falschen Lauf verantwortlich zu machen, prüft Nitrobase vor und nach dem Befehl den cgroup-OOM-Kill-Zähler des Containers, sofern cgroup v2 diesen bereitstellt.

```text
OOM counter before run:  4
OOM counter after run:   5
                         ^
                         this run caused an OOM kill
```

Wenn der Zähler nicht verfügbar ist, greift es auf den Zustandsübergang von Docker zurück.

Es ist ein kleines Implementierungsdetail, liefert aber eine deutlich hilfreichere Meldung als „Prozess mit 137 beendet“.

## Output ist nützlich – bis er zum Secret-Leak wird

Wenn eine Aufgabe nachts fehlschlägt, ist ihr Output morgens meistens das Erste, was ich brauche.

Nitrobase streamt den Aufgaben-Output in das normale Job-Log und speichert einen begrenzten Tail zusammen mit der Lauf-Historie. Die Historie zeigt, ob die Aufgabe manuell oder geplant gestartet wurde, wann sie begann, wie lange sie lief, ihren Exit-Code und ihren finalen Status.

Doch der Output einer Anwendung kann sensible Werte enthalten:

```text
Connecting with DATABASE_URL=postgres://user:password@db/app
```

Bevor der Aufgaben-Output dauerhaft gespeichert wird, maskiert Nitrobase bekannte Secret-Werte der Anwendung. Der Maskierer berücksichtigt dabei auch Werte, die über mehrere gestreamte Output-Chunks verteilt sind, statt davon auszugehen, dass jeder Chunk eine vollständige Zeile enthält.

Das ist eine zusätzliche Schutzschicht, keine Garantie.

Eine Anwendung kann ein Secret umwandeln, nur Fragmente ausgeben, es kodieren oder zur Laufzeit Zugangsdaten abrufen, die Nitrobase nicht kennt. Ein sicherer geplanter Befehl sollte es daher von vornherein vermeiden, Zugangsdaten auszugeben.

```text
Best:       command never prints the secret
Fallback:   known secret is masked from captured output
Still bad:  relying on redaction as the only protection
```

Der Output ist außerdem begrenzt. Das Aufbewahren des Tails verhindert, dass eine gesprächige Aufgabe die Panel-Datenbank endlos aufbläht, und erhält gleichzeitig den Teil, der am ehesten den abschließenden Fehler enthält.

## Manuelle Läufe machen den Zeitplan testbar

Bis 03:00 Uhr zu warten, um einen Tippfehler zu entdecken, ist kein guter Workflow.

Jede Aufgabe lässt sich auch manuell auslösen. Der manuelle Lauf nutzt dieselbe Container-Grenze, Lock-Koordination, dasselbe Timeout, Output-Handling und dieselbe Statusklassifizierung wie ein geplanter Lauf.

Damit ergibt sich ein praktischer Einrichtungs-Ablauf:

1. Den Service auswählen.
2. Den Befehl im Argumentlisten- oder Shell-Modus eingeben.
3. Timeout und Richtlinie für belegte Server festlegen.
4. Die Aufgabe manuell ausführen.
5. Output und Exit-Status prüfen.
6. Den Cron-Zeitplan aktivieren.

Der manuelle Test kann nicht beweisen, dass die Aufgabe immer erfolgreich sein wird, fängt aber die häufigsten Konfigurationsfehler ab, ohne einen zweiten Ausführungspfad zu schaffen.

## Zeitpläne haben bewusst Grenzen

Nitrobase validiert Cron-Ausdrücke mit fünf Feldern und lehnt Zeitpläne ab, die häufiger laufen als das konfigurierte Minimum. Standardmäßig liegt dieses Minimum bei fünf Minuten.

Außerdem begrenzt es die Anzahl der Aufgaben pro Anwendung und behält nur eine konfigurierte Anzahl der letzten Läufe.

Diese Grenzen sollen Nitrobase gar nicht erst zu einer High-Volume-Job-Queue machen.

```text
Scheduled tasks are good for:
  - nightly cleanup
  - periodic reports
  - regular application maintenance
  - small imports and synchronizations

They are not a replacement for:
  - millisecond scheduling
  - distributed queues
  - thousands of concurrent jobs
  - workflow orchestration with dependencies
```

Wenn eine Anwendung Retries, Concurrency-Steuerung, Job-Prioritäten und eine persistente Verarbeitung pro Element benötigt, gehört diese Logik in ein richtiges Queue- oder Workflow-System innerhalb der Anwendung.

Nitrobase übernimmt den wiederkehrenden Trigger und dessen betriebliche Grenze. Es gibt nicht vor, dass Cron eine verteilte Job-Plattform sei.

## Ein Neustart des Schedulers ist eine weitere Grenze

Der Scheduler läuft im Nitrobase-Prozess und registriert aktivierte Aufgaben beim Start des Panels. Verpasste Läufe von Anwendungsaufgaben werden nach einer Downtime nicht nachgeholt.

Ich finde, dieses Verhalten sollte man klar benennen.

Automatisches Nachholen klingt hilfreich, aber mehrere verpasste Wartungsbefehle nach einem Serverausfall auf einmal abzuspielen, kann schlimmer sein, als sie zu überspringen. Manche Befehle sind nicht idempotent. Andere sind nach ihrem vorgesehenen Zeitfenster nicht mehr relevant.

Wenn eine Aufgabe trotz Downtime genau einmal laufen muss, sollte ihre Anwendung einen persistenten Zustand führen und selbst entscheiden, welche Arbeit noch offen ist. Der Scheduler sollte nicht raten.

## Meine Checkliste für wiederkehrende Container-Aufgaben

Bevor ich eine neue Aufgabe aktiviere, stelle ich mir jetzt folgende Fragen:

- [ ] Läuft der Befehl im richtigen Service?
- [ ] Kann er direkte Argumente statt eines Shell-Skripts verwenden?
- [ ] Ist er sicher bei mehrfacher Ausführung?
- [ ] Soll er überspringen oder warten, wenn gerade ein Deployment oder Backup aktiv ist?
- [ ] Was ist ein realistisches Timeout?
- [ ] Was passiert, wenn der Prozess das Speicherlimit des Containers überschreitet?
- [ ] Gibt er Zugangsdaten, Tokens oder personenbezogene Daten aus?
- [ ] Ist sein Output kompakt genug, um nützlich zu sein?
- [ ] Wer erhält eine Benachrichtigung, wenn er fehlschlägt oder übersprungen wird?
- [ ] War ein manueller Testlauf erfolgreich?
- [ ] Ist ein verpasster Lauf akzeptabel, wenn das Panel offline ist?

Der Cron-Ausdruck ist nur ein einziger Punkt, weil er selten der schwierigste ist.

## Das Problem, das dieses Feature lösen soll

Ich habe geplante Aufgaben nicht gebaut, weil das Schreiben eines Crontab-Eintrags schwierig wäre.

Ich habe sie gebaut, weil ein Crontab-Eintrag außerhalb der Anwendungsplattform nicht weiß, wann die App umzieht, ein Deployment läuft, gesichert, gestoppt oder umbenannt wird oder wegen Speichermangel abstürzt.

Nitrobase besitzt diesen betrieblichen Kontext bereits. Wiederkehrende Befehle in dasselbe Modell zu integrieren bedeutet, dass die Aufgabe der App folgen und an denselben Sicherheitsgrenzen teilnehmen kann.

```text
schedule
   + container identity
   + app/server locks
   + timeout
   + classified outcome
   + bounded, masked output
   + run history and notifications
   = an operational task, not just a cron line
```

Dies ist noch eine Beta-Implementierung, und reale Workloads werden Fälle ans Licht bringen, die mir noch nicht begegnet sind. Besonders interessiert bin ich an Feedback zu Kollisionsrichtlinien, dem Verhalten bei verpassten Läufen, langlaufenden Wartungsbefehlen und der Menge an Output, die aufbewahrt werden sollte.

Die wichtigste Erkenntnis bisher ist einfach:

> Einen Befehl zu planen ist einfach. Ihn zu planen, ohne alles um den Befehl herum zu vergessen, ist das eigentliche Feature.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
