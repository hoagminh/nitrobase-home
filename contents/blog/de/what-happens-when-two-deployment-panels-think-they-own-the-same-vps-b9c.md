---
title: "Was passiert, wenn zwei Deployment-Panels glauben, denselben VPS zu besitzen?"
description: "Ein Deployment-Panel mit einem VPS zu verbinden, ist einfach. Man gibt ihm eine Adresse, einen SSH-Schlüssel und die Berechtigung..."
publishedAt: "2026-11-20"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fcrfy4sz2hoswr9i9ca0z.png"
featured: false
draft: false
---

Ein Deployment-Panel mit einem VPS zu verbinden, ist einfach.

Man gibt ihm eine Adresse, einen SSH-Schlüssel und die Berechtigung, Docker zu installieren. Wenige Minuten später kann das Panel Anwendungen deployen, Traefik konfigurieren, Netzwerke anlegen und Volumes verwalten.

Die unangenehme Frage kommt später:

> Was passiert, wenn sich ein zweites Panel mit demselben Server verbindet und glaubt, dieselbe Infrastruktur gehöre ihm?

Das ist kein gewöhnlicher Mehrbenutzer-Konflikt. Beide Panels können Root-Zugriff haben. Beide können davon ausgehen, dass ihre Datenbank den gewünschten Zielzustand abbildet. Beide können in der Lage sein, den Server zu „reparieren“, bis er diesem Zustand entspricht.

Ein Panel aktualisiert Traefik. Das andere ändert es wieder zurück. Eines entfernt einen Container, den es in seiner Datenbank nicht findet. Das andere erstellt ihn neu. Eine Bereinigungsansicht entdeckt ein unbekanntes Volume und bietet an, es zu löschen.

Die einzelnen Befehle mögen korrekt sein. Die Annahme über die Eigentümerschaft ist es nicht.

Dieses Problem hat den Server-Ownership-Mechanismus in **Nitrobase** geprägt.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**-Phase. Das Ziel dieses Features ist klein, aber wichtig: Bevor ein verwalteter VPS verändert wird, soll festgestellt werden, welche Nitrobase-Instanz dort agieren darf – und die Aktion verweigern, wenn die Antwort auf eine andere Instanz verweist.

## Die gefährliche Variante des „Desired State“

Ein Deployment-Panel arbeitet normalerweise mit zwei Sichtweisen auf die Welt:

```text
Panel database                 Actual VPS
--------------                 ----------
App A should run        <-->   containers
domain.example.com      <-->   Traefik routes
database volume exists  <-->   Docker volumes
backup runs nightly     <-->   files and schedules
```

Das Panel vergleicht beide und führt Aufgaben aus, um den Server in seinen gewünschten Zielzustand zu bringen.

Dieses Modell funktioniert, solange genau eine Control Plane maßgeblich ist.

Fügt man nun ein weiteres Panel hinzu:

```text
Panel Alpha ---------\
                      >---- Same VPS
Panel Beta ----------/
```

Alpha weiß nicht, was Beta deployed hat. Beta weiß nicht, welche Ressourcen Alpha noch benötigt. Dass eine Ressource in einer Datenbank fehlt, bedeutet nicht, dass sie verwaist ist.

Daraus ergibt sich eine Regel, die ich inzwischen für grundlegend halte:

> „Ich erkenne diese Ressource nicht“ ist kein Beweis dafür, dass ich sie löschen darf.

## Eine SSH-Verbindung beweist keine Eigentümerschaft

Sich erfolgreich als Root anzumelden beweist Handlungsfähigkeit, nicht Befugnis.

Ein SSH-Schlüssel sagt Nitrobase, dass es Befehle ausführen *kann*. Er sagt Nitrobase nicht, ob bereits eine andere Installation den Server verwaltet.

```text
SSH authentication answers:  “May I enter this machine?”

Ownership answers:           “May this panel manage these resources?”
```

Das sind zwei getrennte Fragen, daher braucht Nitrobase eine eigene Identität.

Jede Panel-Installation besitzt eine Instanz-ID. Ressourcen, die von diesem Panel erstellt oder übernommen werden, tragen diese ID an mehreren Stellen auf dem Server.

## Eigentümerschaft braucht mehr als eine einzige Markierung

Eine einzelne Markierung ist fragil, weil Infrastruktur unterschiedliche Lebenszyklen hat.

Ein Container kann neu erstellt werden. Ein Anwendungsordner kann bestehen bleiben, nachdem seine Container entfernt wurden. Traefik kann existieren, während die Panel-Datenbank vorübergehend nicht erreichbar ist. Ältere Installationen können Ressourcen enthalten, die entstanden sind, bevor es überhaupt ein Ownership-Tracking gab.

Nitrobase erfasst die Eigentümerschaft auf drei Ebenen:

| Ressource | Eigentumsnachweis |
|---|---|
| Verwaltetes Server-Root | `instance-id`-Marker-Datei |
| Traefik- und App-Container | Docker-Label `nitrobase.instance` |
| Anwendungsordner | Reservierter Marker `.nitrobase-instance` |

Das Ergebnis ist kein perfektes verteiltes Konsenssystem. Es ist eine Reihe beständiger Signale, die direkt neben den Dingen abgelegt werden, die das Panel später ändern oder löschen könnte.

```text
/etc/nitrobase/
├── instance-id                 -> panel instance
└── apps/
    └── my-app-ab12cd34/
        ├── .nitrobase-instance -> app-folder owner
        ├── compose.yml
        └── data/

Docker container labels:
nitrobase.instance=<instance-id>
```

Die Dateinamen der Marker sind reserviert, damit ein Anwendungs-Template sie nicht versehentlich ersetzen oder übermounten kann.

## Die Prüfung erfolgt vor der Änderung

Eine Ownership-Warnung, die erst angezeigt wird, nachdem ein Bootstrap bereits die Proxy-Konfiguration überschrieben hat, käme zu spät.

Bevor Nitrobase einen Server initialisiert (Bootstrap), prüft es den Marker im verwalteten Root-Verzeichnis sowie das Traefik-Ownership-Label. Enthält eines von beiden eine andere Instanz-ID, wird der Vorgang noch vor dem ersten serververändernden Schritt abgelehnt.

```text
Connect to VPS
     |
Read root marker + Traefik label
     |
     +-- no foreign owner --> continue
     |
     +-- foreign owner ----> refuse
```

Dieselbe Eigentumsgrenze gilt auch für spätere Vorgänge, die den Server verändern können, einschließlich Deployments und Routing-Anpassungen.

Dieses Detail ist wichtig, weil Eigentümerschaft nicht nur beim erstmaligen Hinzufügen eines Servers geprüft werden darf. Ein Server kann aus einem Snapshot wiederhergestellt, zwischen Umgebungen verschoben oder nach dem ersten Bootstrap mit einem anderen Panel verbunden werden.

Der Server bleibt die maßgebliche Quelle dafür, wer aktuell Anspruch auf sein von Nitrobase verwaltetes Root-Verzeichnis erhebt.

## Wie die Ablehnung aussieht

Angenommen, Panel Alpha hat die Instanz-ID `alpha-01` und hat einen VPS bereits gebootstrapt.

Panel Beta verbindet sich mit einem vollkommen gültigen Root-SSH-Schlüssel.

```text
Panel Beta expects:  beta-07
Server marker says:  alpha-01

Result: deployment refused
```

Nitrobase meldet, dass eine andere Instanz den Server verwaltet, anstatt zu versuchen, zwei Control-Plane-Zustände zusammenzuführen.

Während einer Migration mag sich das unpraktisch anfühlen, doch eine stille Koexistenz wäre schlimmer. Wenn beide Panels unabhängig voneinander den Reverse-Proxy, Routen, Netzwerke und Anwendungsordner aktualisieren können, gibt es keine verlässliche Definition von „aktuell“.

Die Ablehnung macht aus einem mehrdeutigen Infrastrukturzustand eine explizite administrative Entscheidung.

## Eine Übernahme darf kein zufälliger Nebeneffekt sein

Es gibt legitime Gründe, die Zuständigkeit zu übertragen:

- das alte Panel ist verloren gegangen;
- seine Datenbank wurde in einer frischen Installation wiederhergestellt;
- ein Staging-Panel wird hochgestuft;
- ein Administrator ersetzt eine Control Plane bewusst durch eine andere.

Aber „Ich habe den SSH-Schlüssel“ reicht noch immer nicht als Nachweis, um eine Übernahme automatisch durchzuführen.

Die sichere Reihenfolge sieht eher so aus:

```text
1. Stop the old panel permanently
2. Recover or verify its desired state
3. Confirm which applications exist on the VPS
4. Explicitly transfer ownership
5. Let the new panel converge the server
```

Nitrobase unterstützt einen expliziten Übernahmepfad während des Bootstraps. Das ist eine bewusste Ausnahme von der regulären Ablehnung – kein Fallback, der einfach ausgelöst wird, weil das neue Panel den alten Marker nicht versteht.

Diese Unterscheidung schützt vor einem häufigen Betriebsfehler: Ein frisches Panel zur „Inspektion“ eines bestehenden Servers zu verwenden und diese Inspektion versehentlich in Kontrolle zu verwandeln.

## Auch App-Ressourcen brauchen eine eigene Identität

Der Marker auf Server-Ebene beantwortet, wer das Nitrobase-Root-Verzeichnis und Traefik verwaltet. Für die Bereinigung braucht es jedoch eine genauere Antwort: Wer hat diesen Anwendungsordner und seine Container erstellt?

Nitrobase fügt den Containern das Instanz-Label über die Compose-Transformation hinzu, die es ohnehin beim Deployment anwendet. Außerdem schreibt es den Instanz-Marker direkt in die oberste Ebene jedes Anwendungsordners.

Dadurch kann ein Orphan-Scan Ressourcen in drei Gruppen klassifizieren:

| Klassifizierung | Bedeutung | Automatisches Löschen erlaubt? |
|---|---|---:|
| `self` | Im Besitz dieser Panel-Instanz | Nur mit weiteren Sicherheitsprüfungen |
| `foreign` | Eine andere Instanz-ID ist vorhanden | Nein |
| `unknown` | Kein gültiger Eigentümer hinterlegt | Standardmäßig nein |

Die Kategorie `unknown` ist besonders wichtig.

Unbekannt kann bedeuten:

- die App wurde erstellt, bevor es Ownership-Marker gab;
- der Ordner wurde manuell kopiert;
- ein Marker wurde entfernt;
- ein anderes Tool hat ähnliche Ressourcen angelegt;
- dem aktuellen Panel liegen nur unvollständige Nachweise vor.

Keine dieser Bedeutungen besagt „sicher zum Löschen“.

```text
Known to be mine      -> potentially manageable
Known to be foreign   -> leave it alone
Unknown               -> also leave it alone
```

Unsicherheit wird als Grund behandelt, Daten zu bewahren.

## Warum Volumes ihre Eigentümerschaft vom Projekt erben

Es könnte einfacher erscheinen, direkt auf jedem Docker-Volume ein Instanz-Label zu setzen.

Nitrobase vermeidet es bewusst, sich darauf zu verlassen.

Docker-Volume-Labels sind im von Compose erwarteten Lebenszyklus faktisch unveränderlich. Sie zu ändern kann dazu führen, dass Compose eine Neuerstellung des Volumes anfordert – genau das Verhalten, das eine Ownership-Migration vermeiden muss, wenn das Volume Anwendungsdaten enthält.

Stattdessen wird ein benanntes Volume seinem Compose-Projekt zugeordnet, und die Eigentümerschaft des Projekts wird aus dem Anwendungsordner und den gelabelten Containern abgeleitet.

```text
App folder marker ----\
                       >---- Compose project ---- named volumes
Container labels -----/
```

Das ist visuell weniger direkt, als jedes Objekt einzeln zu labeln, verhindert aber, dass eine Metadaten-Reparatur zu einer Datenverlust-Operation wird.

Das sicherste Ownership-System ist nicht das mit den meisten Labels. Es ist dasjenige, das keine Daten zerstört, während es versucht, seine Labels zu verbessern.

## Bei der Bereinigung wird Eigentümerschaft konkret

Ownership-Metadaten lassen sich beim Deployen leicht beschreiben. Ihr Wert wird beim Löschen sichtbar.

Die Orphan-Ansicht von Nitrobase erkennt Anwendungsordner, gelabelte Container und Volumes, die keiner App mehr in der aktuellen Panel-Datenbank entsprechen.

Doch sie setzt „nicht in meiner Datenbank“ nicht gleich mit „darf von mir gelöscht werden“.

Bevor Nitrobase eine verwaiste Ressource entfernt, prüft es erneut:

1. Die Ressource fehlt weiterhin in den bekannten Anwendungen des Panels;
2. ihre Eigentümer-Klassifizierung ist zulässig;
3. kein Container in diesem Projekt läuft aktuell;
4. der Administrator hat die erforderliche Bestätigung eingegeben;
5. der Zustand hat sich zwischen der Vorschau und dem eigentlichen Job nicht verändert.

Fremde Ressourcen werden abgelehnt.

Ressourcen ohne hinterlegten Eigentümer erfordern einen strengeren Pfad, der ausschließlich Instanz-Administratoren vorbehalten ist, sowie eine explizite Bestätigungsphrase. Die Oberfläche warnt davor, dass sie möglicherweise zu einem anderen Panel gehören oder vor der Einführung von Ownership-Markern erstellt wurden.

Selbst dann bleibt dies eine menschliche Risikoentscheidung – kein von der Software erzeugter Beweis.

## Labels sind keine Sicherheitsgrenze gegen Root

Es ist wichtig, diesen Mechanismus nicht zu überhöhen.

Ein Administrator mit Root-Zugriff kann Marker-Dateien bearbeiten, Container neu erstellen oder Docker-Labels ändern. Ein böswilliges zweites Panel mit uneingeschränktem Root-Zugriff könnte jedes Ownership-Signal ignorieren.

Der Mechanismus ist darauf ausgelegt, versehentliche Control-Plane-Konflikte und unsichere Bereinigungen zwischen kooperativen Nitrobase-Installationen zu verhindern.

Er schützt einen Server nicht vor einem Angreifer, der den Host bereits kontrolliert.

```text
Protects against:
  ✓ accidental double management
  ✓ mistaken cleanup by another Nitrobase panel
  ✓ treating unknown resources as disposable

Does not protect against:
  ✗ malicious root access
  ✗ manual deletion outside Nitrobase
  ✗ forged or edited ownership markers
```

Die Sicherheitsgrenze bleiben der VPS und seine Root-Zugangsdaten. Ownership-Marker schaffen betriebliche Sicherheit innerhalb dieser Grenze.

## Wiederherstellung und Eigentümerschaft hängen zusammen

Dieses Feature erklärt auch, warum die Wiederherstellung einer Control Plane mehr ist als nur der Import einer Datenbank.

Das wiederhergestellte Panel muss wissen, ob es die Fortsetzung der alten Instanz ist oder eine neue Instanz, die eine Übernahme versucht. Wenn zwei Kopien desselben Panels aktiv werden, verfügen möglicherweise beide über denselben Desired State und dieselben Zugangsdaten.

Das führt zu einem Split-Brain-Problem, selbst wenn ihre Datenbankinhalte anfangs übereinstimmen.

Der Wiederherstellungsprozess sollte daher Folgendes umfassen:

```text
old panel stopped
        +
restored control-plane state
        +
verified instance identity
        +
explicit resume on the new machine
        =
one active authority
```

Server-Ownership ist eine Ebene dieses Prozesses. Sie verhindert, dass eine unbeteiligte frische Instanz stillschweigend dieselbe Infrastruktur beansprucht, während Wiederherstellungskontrollen verhindern, dass zwei Kopien derselben Instanz gleichzeitig handeln.

## Meine Checkliste vor dem Verbinden eines bestehenden VPS

- [ ] Läuft noch ein anderes Nitrobase-Panel?
- [ ] Enthält der Server bereits Daten unter `/etc/nitrobase`?
- [ ] Wer hat den aktuellen Traefik-Container erstellt?
- [ ] Sind die Anwendungsordner in der Panel-Datenbank abgebildet?
- [ ] Stelle ich das alte Panel wieder her oder richte ich ein wirklich neues ein?
- [ ] Habe ich die alte Control Plane vor einer Übernahme gestoppt?
- [ ] Stehen vor einer Änderung der Eigentümerschaft Off-Site-Backups zur Verfügung?
- [ ] Haben irgendwelche Ressourcen einen unbekannten Eigentümer?
- [ ] Habe ich unbekannte Volumes überprüft, bevor ich eine Bereinigung in Betracht ziehe?
- [ ] Handelt es sich um eine reine Inspektion oder um eine Berechtigung zur Verwaltung?

Diese letzte Frage übersieht man leicht. Sich mit einem Server zu verbinden darf nicht automatisch bedeuten, alles darauf zu übernehmen.

## Welches Problem dieses Feature lösen soll

Self-Hosting gibt Nutzern Kontrolle über ihre Server und Daten. Ein Management-Panel sollte wiederkehrende Aufgaben reduzieren, ohne stillschweigend anzunehmen, dass ihm jedes über SSH sichtbare Objekt gehört.

Die Ownership-Marker von Nitrobase versuchen, diese Annahme explizit zu machen:

```text
Panel identity
      |
      +-- marks server root
      +-- labels containers
      +-- marks app folders
      |
      v
future operations can ask:
“Is this actually mine to change?”
```

Während der Beta gibt es noch weitere Grenzfälle zu testen – ältere Installationen, unvollständig abgeschlossene Übernahmen, manuell kopierte Anwendungsordner, Server-Snapshots und die Wiederherstellung nach einem verlorenen Control-Plane-Zustand.

Doch das Prinzip, das ich bewahren möchte, ist einfach:

> Infrastrukturzugriff ist keine Eigentümerschaft an der Infrastruktur, und Unsicherheit ist keine Erlaubnis zum Löschen.

Manchmal ist das sicherste Deployment-Feature dasjenige, das das Deployment verweigert.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
