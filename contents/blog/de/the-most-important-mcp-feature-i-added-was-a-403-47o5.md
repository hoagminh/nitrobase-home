---
title: "Das wichtigste MCP-Feature, das ich hinzugefügt habe, war ein 403"
description: "MCP-Demos beginnen meist mit dem spannenden Teil. Man verbindet einen KI-Assistenten mit einem Dienst, stellt eine..."
publishedAt: "2026-11-18"
author: "nitrobase"
category: "engineering"
tags:
  - "mcp"
  - "supabase"
  - "selfhosted"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fdtwwf114mpb30j0av175.png"
featured: false
draft: false
---

MCP-Demos beginnen meist mit dem spannenden Teil.

Man verbindet einen KI-Assistenten mit einem Dienst, stellt eine Frage in natürlicher Sprache und sieht dabei zu, wie er Schemas inspiziert, Daten erkundet oder bei der Entwicklung hilft.

Als ich mir jedoch ansah, wie sich ein MCP-Pfad zum Supabase-Template in **Nitrobase** hinzufügen lässt, war meine erste Frage deutlich weniger spannend:

> Was soll passieren, wenn jemand aus dem öffentlichen Internet den Endpunkt entdeckt?

Vorerst fällt die Antwort bewusst unspektakulär aus:

```http
HTTP/1.1 403 Forbidden

Access is forbidden.
```

Genau dieser Standardwert ist das Feature, das mir am wichtigsten ist.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Die MCP-Unterstützung konzentriert sich derzeit auf Supabase-Deployments: Nitrobase hält eine dedizierte Route zum MCP-Endpunkt von Supabase Studio bereit, aber diese Route ist blockiert, sofern der Serverbetreiber sie nicht ausdrücklich für vertrauenswürdige lokale Adressen freigibt.

Hier geht es nicht darum, einer KI uneingeschränkte Kontrolle über einen VPS zu geben. Es geht darum, eine nützliche Schnittstelle bereitzustellen, ohne sie stillschweigend in eine öffentlich zugängliche Administrationsoberfläche zu verwandeln.

## Warum MCP hier nützlich ist

MCP – kurz für Model Context Protocol – bietet einem KI-Client eine strukturierte Möglichkeit, mit einem Tool oder einer Datenquelle zu kommunizieren.

Ohne MCP wird eine typische Unterhaltung rund um eine Datenbank schnell zu einer Endlosschleife aus Copy-and-Paste:

```text
Open terminal
    |
Run a schema command
    |
Copy the output
    |
Paste it into the assistant
    |
Receive a suggested query
    |
Copy it back to the terminal
```

Bei einer MCP-fähigen Supabase-Instanz kann der Client die von Supabase bereitgestellten Fähigkeiten direkt erkennen und im jeweiligen Kontext nutzen.

Das kann Aufgaben wie die folgenden deutlich verkürzen:

- ein unbekanntes Datenbankschema verstehen;
- untersuchen, warum eine Abfrage der Anwendung fehlschlägt;
- SQL vorbereiten und dabei das tatsächliche Schema im Blick behalten;
- ein Entwicklungsprojekt erkunden, ohne ständig Kontext exportieren zu müssen;
- einem Teammitglied helfen, sich in einem Self-Hosted-Supabase-Stack zurechtzufinden.

Der Reiz liegt auf der Hand: weniger manuelle Vermittlungsarbeit zwischen der Frage und dem System, das die Antwort enthält.

Das Risiko liegt ebenso auf der Hand: Das System, das die Antwort enthält, beherbergt möglicherweise auch Produktionsdaten.

## Eine Route ist immer auch eine Sicherheitsgrenze

Ein selbst gehosteter Supabase-Stack umfasst mehrere Dienste hinter einem einzigen öffentlichen Einstiegspunkt. Nitrobase nutzt eine Reverse-Proxy-Kette, um jeden Pfad an den passenden Dienst weiterzuleiten.

Der MCP-Pfad sieht grob so aus:

```text
MCP client
    |
    | HTTPS /mcp
    v
Application reverse proxy
    |
    v
Supabase gateway
    |
    | /api/mcp
    v
Supabase Studio MCP handler
```

Den Pfad im Proxy hinzuzufügen, ist technisch simpel. Die eigentliche Arbeit liegt in der Entscheidung, was ihn passieren darf.

Das Supabase-Template von Nitrobase definiert daher zwei Grenzen:

| Eingehender Pfad | Zweck | Standardverhalten |
|---|---|---|
| `/api/mcp` | Interner Studio-Pfad | Blockiert |
| `/mcp` | Vorgesehener MCP-Einstiegspunkt | Blockiert |

Der direkte interne Pfad wird verweigert, damit er nicht versehentlich als Umgehungsweg dient. Auch die sauberere `/mcp`-Route beginnt zunächst mit einer Request-Termination-Regel, die `403` zurückgibt.

Mit anderen Worten: Das Deployment von Supabase veröffentlicht die MCP-Funktionalität **nicht** automatisch.

```text
MCP code exists        yes
Proxy route exists     yes
Public access exists   no
```

Diese Unterscheidung geht leicht verloren, wenn ein Feature auf ein Kontrollkästchen namens „Enable MCP“ reduziert wird.

## Das Öffnen sollte eine bewusste Entscheidung sein

Das aktuelle Template enthält in seiner Gateway-Konfiguration eine explizite „Danger Zone“. Um MCP-Zugriff zu erlauben, muss der Betreiber die standardmäßige Termination-Regel entfernen, die IP-Beschränkung aktivieren und die vertrauenswürdigen lokalen Adressen hinzufügen.

Eine vereinfachte Version der vorgesehenen Policy sieht folgendermaßen aus:

```yaml
plugins:
  - name: ip-restriction
    config:
      allow:
        - 127.0.0.1
        - 10.0.0.24
```

Entscheidend ist nicht die YAML-Syntax, sondern die Entscheidung, für die jede einzelne Adresse steht.

```text
Who needs MCP access?
        |
        +-- AI client on the same machine -> loopback address
        |
        +-- Client over a private network -> private/VPN address
        |
        +-- Everyone on the internet      -> do not allow by default
```

Eine Allowlist ersetzt keine vollständige Authentifizierung und auch weder Transportsicherheit noch das eigene Autorisierungsmodell von Supabase. Sie ist eine zusätzliche Grenze, die die Anzahl der Rechner reduziert, die den Endpunkt überhaupt erreichen können.

Bei einem Beta-Produkt mache ich diese Grenze lieber sichtbar, anstatt so zu tun, als ließe sich jeder denkbare MCP-Client und jede Netzwerktopologie mit einem einzigen Universalschalter sicher konfigurieren.

## Warum ich den Endpunkt nach dem Deployment nicht öffentlich gemacht habe

Nitrobase weiß bereits, wie man einer Anwendung eine HTTPS-Route zuweist. Es wäre ein Leichtes gewesen, `/mcp` sofort erreichbar zu machen und das als reibungsloseres Onboarding zu verkaufen.

Doch Bequemlichkeit beim Deployment kann später für Unklarheit sorgen:

- Wurde der Endpunkt für die lokale Entwicklung oder für den Produktivbetrieb geöffnet?
- Läuft der Client auf dem VPS, einem Laptop oder einem gehosteten KI-Dienst?
- Welche Datenbankrolle verwendet der MCP-Server?
- Können die verfügbaren Tools den Zustand nur inspizieren oder auch verändern?
- Verlassen Prompts und Tool-Ergebnisse das Netzwerk des Betreibers?
- Bleibt der Endpunkt auch nach dem Ende des Experiments noch erreichbar?

Nitrobase kann diese Fragen nicht beantworten, nur weil es den Stack installiert hat.

Der sicherere Standard lautet daher:

```text
deploy capability -> keep it closed -> understand the client -> open the narrowest path
```

Das erfordert zwar einen manuellen Schritt mehr, verhindert aber, dass ein Infrastruktur-Template für jeden Nutzer pauschal eine Sicherheitsentscheidung trifft.

## MCP entbindet nicht davon, Berechtigungen zu verstehen

Strukturierte Tools sind besser, als einen Assistenten Shell-Befehle improvisieren zu lassen – doch „strukturiert“ bedeutet nicht automatisch „sicher“.

Dabei spielen mehrere getrennte Ebenen eine Rolle:

| Ebene | Zu beantwortende Frage |
|---|---|
| Netzwerk | Welche Clients können `/mcp` erreichen? |
| Transport | Ist die Verbindung während der Übertragung geschützt? |
| Authentifizierung | Woher weiß der Server, wer der Client ist? |
| Datenbankrolle | Auf welche Daten und Operationen darf die Session zugreifen? |
| Tool-Policy | Welche MCP-Tools darf der Assistent aufrufen? |
| Menschliche Freigabe | Welche Änderungen erfordern eine Bestätigung? |
| Logging | Können sensible Argumente oder Ergebnisse in den Logs landen? |

Eine IP-Allowlist beantwortet lediglich die erste Frage.

Wenn ein MCP-Server eine Operation ausführen kann, wird ein verbundener Client früher oder später möglicherweise versuchen, genau diese Operation auszuführen. Die Datenbankberechtigungen hinter der Verbindung bleiben die letzte Durchsetzungsinstanz – ein Entwicklungsassistent sollte also nicht nur deshalb eine Produktions-Superuser-Rolle erben, weil seine Oberfläche harmlos wirkt.

Ich nutze dafür folgendes mentales Modell:

```text
Assistant intention
      !=
MCP tool definition
      !=
Database permission
```

Jede Ebene sollte davon ausgehen, dass die Ebene darüber einen Fehler machen kann.

## Ein praxisnaher Workflow für ein Self-Hosted-Setup

Wenn ich die aktuelle MCP-Route für meine eigene Entwicklungsumgebung aktivieren würde, ginge ich in dieser Reihenfolge vor:

1. Festlegen, wo der MCP-Client ausgeführt wird.
2. Denselben Host oder ein privates Netzwerk gegenüber einer öffentlichen Quelladresse bevorzugen.
3. In der Gateway-Konfiguration von Supabase ausschließlich diese Quelle zulassen.
4. Auch bei einer Allowlist konsequent HTTPS verwenden.
5. Der zugrunde liegenden Datenbank-Identität nur die Berechtigungen geben, die für die Aufgabe nötig sind.
6. Die vom Server bereitgestellten Tools prüfen, bevor Aufrufe freigegeben werden.
7. Zuerst mit Nicht-Produktionsdaten testen.
8. Den Allowlist-Eintrag entfernen, sobald die Integration nicht mehr genutzt wird.

Der resultierende Pfad sollte so schmal wie möglich bleiben:

```text
One known client
      |
Private or restricted network
      |
HTTPS /mcp
      |
Supabase authorization
      |
Least-privileged database access
```

Wenn auch nur einer dieser Punkte unklar ist, ist es völlig legitim, den standardmäßigen `403`-Status einfach beizubehalten.

## Was Nitrobase derzeit tut – und was nicht

Der Funktionsumfang in der aktuellen Beta ist bewusst schlank gehalten.

Was Nitrobase tut:

- einen selbst gehosteten Supabase-Stack deployen;
- einen dedizierten `/mcp`-Proxy-Pfad vorhalten;
- den direkten `/api/mcp`-Pfad blockieren;
- `/mcp` standardmäßig blockieren;
- ein Konfigurationsmuster bereitstellen, um den Zugriff auf vertrauenswürdige IPs zu beschränken.

Nitrobase macht derzeit nicht das gesamte Control Panel zu einem MCP-Server. Ein Assistent erhält kein Nitrobase-Tool, mit dem er Anwendungen deployen, Volumes löschen, Secrets rotieren oder jeden verbundenen VPS steuern könnte.

Ebenso wenig entscheidet es automatisch, ob ein bestimmter KI-Client, eine Datenbankrolle oder ein Netzwerk vertrauenswürdig ist. Diese Entscheidungen liegen weiterhin beim Serverbetreiber.

Ich halte es für wichtig, diese Grenze klar zu benennen. „Nitrobase unterstützt MCP“ sollte nicht als „KI anschließen und Root-Rechte vergeben“ verstanden werden. In der aktuellen Implementierung bedeutet es lediglich, dass das Supabase-Deployment von Nitrobase die MCP-Route kennt und standardmäßig mit einer geschlossenen Netzwerk-Policy startet.

## Meine Checkliste für die MCP-Freigabe

Bevor ich diesen `403` entferne, möchte ich klare Antworten auf die folgenden Fragen haben:

- Handelt es sich um eine Entwicklungs-, Staging- oder Produktionsdatenbank?
- Wo läuft der MCP-Client?
- Kann er sich über Loopback, ein VPN oder ein privates Netzwerk verbinden?
- Ist `/api/mcp` als direkter Pfad weiterhin blockiert?
- Ist `/mcp` auf explizit angegebene Quelladressen beschränkt?
- Ist die Verbindung per HTTPS geschützt?
- Welche Identität und welche Datenbankrolle nutzt die MCP-Session?
- Welche Operationen darf diese Rolle ausführen?
- Fragt der Client vor schreibenden oder destruktiven Operationen nach?
- Könnten Tool-Eingaben oder -Ergebnisse Secrets oder personenbezogene Daten enthalten?
- Gibt es einen Plan, den Zugriff wieder zu entfernen, wenn er nicht mehr benötigt wird?

Die Checkliste ist bewusst länger als das Konfigurations-Snippet. Die Zeile, die den Zugriff freischaltet, ist kurz – die Vertrauensentscheidung dahinter nicht.

## Welches Problem dieses Feature lösen soll

Ich möchte, dass Self-Hosting mit modernen Entwickler-Tools zusammenspielt, ohne dass man jeden neuen Protokoll-Endpunkt sofort öffentlich ins Netz stellen muss, sobald er auftaucht.

MCP kann das Verstehen und Bedienen einer Datenbank über einen KI-gestützten Workflow erleichtern. Nitrobase kann das Deployment des zugrunde liegenden Supabase-Stacks auf eigener Infrastruktur vereinfachen.

Die sinnvolle Kombination lautet nicht einfach:

```text
self-hosted Supabase + AI = convenience
```

Sondern:

```text
self-hosted Supabase
        +
an explicit MCP route
        +
a closed-by-default boundary
        +
permissions chosen by the owner
        =
convenience with a place to apply control
```

Es gibt noch einiges zu tun. Ich möchte, dass Nitrobase die Einrichtung vertrauenswürdiger Clients künftig erleichtert, aktive Freigaben klar anzeigt und Betreibern hilft, die Berechtigungen hinter einer MCP-Verbindung zu verstehen, ohne das Sicherheitsmodell zu verstecken.

Vorerst ist die ehrlichste erste Version ein Endpunkt, der existiert, eine Route, die das System versteht – und eine Standardantwort, die Nein sagt.

Manchmal besteht der beste Weg, ein mächtiges Feature auszuliefern, darin, mit einem soliden `403` zu beginnen.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
