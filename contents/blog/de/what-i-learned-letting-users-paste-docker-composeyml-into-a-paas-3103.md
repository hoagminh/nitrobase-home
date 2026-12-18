---
title: "Was ich gelernt habe, als ich Nutzern erlaubte, docker-compose.yml in eine PaaS einzufügen"
description: "Benutzerdefiniertes Docker Compose zu unterstützen klang zunächst einfach: den Nutzer eine..."
publishedAt: "2026-11-12"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "selfhosted"
  - "devops"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ftrofaslqzhflg25uk97q.png"
featured: false
draft: false
---

Benutzerdefiniertes Docker Compose zu unterstützen klang zunächst einfach:

1. den Nutzer eine `docker-compose.yml` einfügen lassen;
2. sie auf dem VPS speichern;
3. `docker compose up -d` ausführen;
4. feiern. 🎉

Das Problem ist, dass eine Compose-Datei nicht bloß eine Liste von Containern ist.

Sie kann das Host-Dateisystem einbinden, dem Host-Netzwerk beitreten, auf Geräte zugreifen, Linux-Capabilities hinzufügen, das Netzwerk einer anderen Anwendung mitnutzen, beliebige Ports veröffentlichen oder den Docker-Socket mounten – was faktisch der vollständigen Kontrolle über den Docker-Host entspricht.

Der eigentliche Ablauf darf also nicht so aussehen:

```text
Compose file ──────────────────────────► Docker daemon
```

Er braucht eine klare Grenze in der Mitte:

```text
Compose file
     │
     ▼
┌──────────────────────────────┐
│ Parse → Normalize → Inspect  │
│ Transform → Resolve → Check  │
└──────────────────────────────┘
     │                    │
     │ accepted           └────► refused with a reason
     ▼
Docker daemon
```

Genau dieses Problem adressiert die **Compose-Sicherheitsrichtlinie** in Nitrobase.

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta**. Die Richtlinie ist keine Container-Sandbox und macht beliebige Images auch nicht vertrauenswürdig. Ihre enger gefasste Aufgabe besteht darin, zu verhindern, dass eine eingefügte oder aus einem Upstream-Repo übernommene Compose-Datei stillschweigend die Infrastrukturgrenzen überschreitet, die Nitrobase eigentlich schützen soll.

## Die harmlos wirkende Datei

Betrachten wir diese vereinfachte Anwendung:

```yaml
services:
  web:
    image: example/app:latest
    ports:
      - "8080:8080"
    volumes:
      - ./data:/app/data
```

Sie hat einen Service, einen öffentlichen Port und ein lokales Datenverzeichnis. Hier gibt es nichts Überraschendes.

Vergleichen wir das nun mit dieser Datei:

```yaml
services:
  web:
    image: example/app:latest
    privileged: true
    network_mode: host
    volumes:
      - /:/host
      - /var/run/docker.sock:/var/run/docker.sock
```

Beide Dateien sind gültiges Compose. Ihre Auswirkungen sind völlig unterschiedlich.

Der zweite Service kann das Host-Dateisystem sehen, direkt mit Docker kommunizieren, die reguläre Netzwerktrennung umgehen und mit erhöhten Rechten laufen. Wenn eine Plattform beide Dateien als gleichermaßen harmlose Eingabe behandelt, hat sie die Sicherheit des Servers an die jeweils eingefügte Compose-Datei delegiert.

## Meine Grundregel: Für eigenes Compose gibt es keine Ausnahmen

Nitrobase unterstützt im Wesentlichen zwei Quellen für Compose-Dateien:

- gepflegte Anwendungsvorlagen;
- eine eigene, vom Server-Inhaber eingefügte Datei.

Gepflegte Vorlagen benötigen mitunter erhöhte Berechtigungen. Wenn das der Fall ist, muss diese Berechtigung explizit in der Vorlage deklariert, mit einer Begründung versehen, als Warnung angezeigt und vor dem Deployment bestätigt werden.

Bei benutzerdefiniertem Compose ist das anders. Hier gibt es keine versteckte Allowlist.

Der Sicherheitsabschnitt bleibt leer, sodass folgende Funktionen abgelehnt werden:

| Compose-Funktion | Warum eine Prüfung nötig ist |
|---|---|
| `privileged: true` | Hebt einen Großteil der Container-Isolation auf |
| Docker-Socket-Mount | Gibt dem Container Kontrolle über den Docker-Daemon |
| `network_mode: host` | Umgeht das isolierte Netzwerk der Anwendung |
| Host-PID/IPC/UTS-Namespaces | Legt Prozess- oder Namespace-Zustände auf Host-Ebene offen |
| `cap_add` und `devices` | Fügt Kernel-Capabilities oder direkten Gerätezugriff hinzu |
| Host-Pfade außerhalb des App-Ordners | Ermöglicht es einer App, fremde Host-Daten zu lesen oder zu ändern |
| Externe Netzwerke und Volumes | Kann Besitzgrenzen zwischen Anwendungen überschreiten |

Das ist bewusst restriktiv. Eine PaaS kann keine Trennung zwischen Anwendungen versprechen und gleichzeitig stillschweigend eine Konfiguration akzeptieren, die genau diese Trennung aufhebt.

## Veröffentlichte Ports werden umgewandelt, nicht übernommen

Eine eingefügte Compose-Datei kann Folgendes enthalten:

```yaml
ports:
  - "8080:8080"
```

Nitrobase entfernt regulär veröffentlichte Ports aus der generierten Compose-Datei der Anwendung. HTTP-Traffic wird über Traefik mithilfe des beim Setup gewählten Service- und Container-Ports geroutet.

```text
Internet
   │
   ▼
Traefik :443
   │  route: app.example.com
   ▼
web:8080 on a private Docker network
```

So wird vermieden, dass jede Anwendung neben der verwalteten Domain-Route noch einen weiteren, unkontrollierten öffentlichen Einstiegspunkt erhält.

Wenn eine Anwendung tatsächlich einen direkten TCP-Port benötigt – etwa für eine Datenbankverbindung –, muss dieser Port explizit deklariert und freigegeben werden. Nitrobase prüft anschließend auf reservierte Ports, auf Ports, die bereits von einer anderen Anwendung genutzt werden, sowie auf Ports, auf denen auf dem Server schon ein Dienst lauscht.

Diese Unterscheidung ist hilfreich:

```text
“The Compose file contains a port”
                 ≠
“That port should be exposed on the public host”
```

## Relative Pfade müssen relativ zur Anwendung bleiben

Relative Bind-Mounts sind praktisch:

```yaml
volumes:
  - ./config:/app/config:ro
  - ./data:/app/data
```

Nitrobase fixiert diese Pfade innerhalb des eigenen Ordners der Anwendung. Ein Pfad, der mit `..` ausbricht, wird abgelehnt.

```yaml
# refused
volumes:
  - ../../another-app/data:/app/data
```

Die Prüfung muss außerdem Symlinks berücksichtigen. Ein Pfad kann auf den ersten Blick so aussehen, als bliebe er im Anwendungsverzeichnis, während ein Symlink auf dem Host auf ein ganz anderes Ziel verweist.

Deshalb prüft Nitrobase die Richtlinie zweimal:

1. vor dem Deployment anhand des ursprünglichen Compose-Modells;
2. anhand des vollständig aufgelösten `docker compose config --format json`-Modells und verifiziert anschließend die Bind-Quellen auf dem Server.

```text
./data ──► /opt/apps/my-app/data          ✅
./data ──► symlink ──► /etc               ❌
```

Eine reine Textprüfung reicht nicht aus, wenn der endgültige Pfad vom Ziel-Dateisystem abhängt.

## Reservierte Labels gehören nicht der Anwendung

Das Routing über Traefik basiert auf Docker-Labels. Könnten benutzerdefinierte Anwendungen dieselben reservierten Labels setzen, die Nitrobase verwendet, ließe sich damit das Routing für eine andere Anwendung stören.

Aus diesem Grund werden Labels unter reservierten Namespaces wie `traefik.*` und `com.docker.*` entfernt. Nitrobase erzeugt seine eigene Routing-Konfiguration aus den im Panel definierten Domains.

```yaml
labels:
  # removed from custom Compose
  - traefik.http.routers.catch-all.rule=HostRegexp(`{host:.+}`)
```

Die Anwendung behält weiterhin die Kontrolle über ihre eigenen anwendungsspezifischen Labels. Über die Routing-Ebene der Plattform hat sie jedoch keine Kontrolle.

## Warum eine einmalige YAML-Prüfung nicht ausreicht

Compose unterstützt Umgebungsvariablen-Interpolation, mehrere Schreibweisen für dieselbe Einstellung sowie einen Auflösungsschritt, der die Struktur des Dokuments verändert.

Zum Beispiel:

```yaml
volumes:
  - ${DATA_PATH}:/app/data
```

Ob dieser Mount sicher ist, hängt vom Wert von `DATA_PATH` ab und nicht von dem Text, der direkt bei `volumes` steht.

Eine verlässliche Prüfung muss daher sowohl die Absicht als auch das Ergebnis untersuchen:

```text
Raw YAML
   │
   ├─► reject unsafe fields and interpolation locations
   │
   ▼
Resolved Compose model
   │
   ├─► verify the final networks, mounts, namespaces and ports
   │
   ▼
Host filesystem checks
```

Nitrobase wendet die Richtlinie zum Deployment-Zeitpunkt erneut auf das aufgelöste JSON-Modell von Docker Compose an. Dieser zweite Durchlauf ist nicht redundant; er fängt ab, was in der ersten Darstellung noch nicht offensichtlich war.

## Die Richtlinie nimmt auch kleinere betriebliche Anpassungen vor

Bei Sicherheit geht es nicht nur darum, gefährliche Privilegien zu blockieren.

Wenn ein langlebiger Service keine Restart-Policy hat, ergänzt Nitrobase eine, damit der Container nach einem Neustart des VPS wieder startet. Ein einmaliger Migrations- oder Initialisierungs-Service muss explizit Folgendes angeben:

```yaml
restart: "no"
```

Andernfalls könnte ein Init-Container, der nur einmal laufen sollte, immer wieder neu gestartet werden.

Die Deployment-Vorschau meldet Transformationen wie entfernte Ports, entfernte reservierte Labels oder eine ergänzte Restart-Policy. Ich möchte, dass diese Änderungen sichtbar sind, statt die Infrastruktur des Nutzers stillschweigend umzuschreiben.

## Was die Richtlinie nicht garantieren kann

Diese Grenze ist wichtig, hat aber auch ihre Grenzen.

Eine akzeptierte Compose-Datei kann immer noch Folgendes deployen:

- ein Image mit einer Sicherheitslücke;
- eine Anwendung, die ihre eigenen Secrets leakt;
- eine Datenbank mit einem schwachen Passwort;
- einen Service, der zu viel CPU verbraucht;
- ein Image, dessen Entrypoint nicht vertrauenswürdigen Code herunterlädt und ausführt.

Die Richtlinie steuert, wie Container mit dem Host und der Plattform interagieren. Sie beweist jedoch nicht, dass die Software in diesen Containern sicher ist.

```text
Compose policy protects the infrastructure boundary.
Image trust protects the software supply chain.
Application security protects the data and users.
```

Das sind verwandte Ebenen, keine austauschbaren Versprechen.

## Meine Checkliste vor der Annahme von eigenem Compose

Bei der Überprüfung dieses Workflows komme ich immer wieder auf folgende Fragen zurück:

- Kann der Service den Docker-Socket mounten?
- Kann ein Bind-Pfad aus dem Anwendungsordner ausbrechen?
- Kann er dem Host-Netzwerk oder dem Netzwerk einer anderen Anwendung beitreten?
- Kann er einen Port ohne explizite Entscheidung veröffentlichen?
- Kann er Plattform-Routing-Labels überschreiben?
- Kann Interpolation den endgültigen Wert eines sicherheitskritischen Feldes verbergen?
- Wird das aufgelöste Compose-Modell vor der Ausführung erneut geprüft?
- Werden automatische Transformationen dem Nutzer angezeigt?

Die Checkliste ist weniger aufregend als ein Ein-Klick-Deploy-Button, aber genau sie macht diesen Button erst möglich.

## Welches Problem dieses Feature lösen soll

Die Unterstützung für eigenes Compose ist wertvoll, weil Nutzer damit Anwendungen mitbringen können, für die es noch keine Vorlage gibt. Aber Flexibilität ohne Grenzen macht den VPS zu einer gemeinsam genutzten Root-Shell in YAML-Form.

Die Richtlinie von Nitrobase versucht, beide Seiten zu wahren:

```text
Bring your own application     ✅
Bring arbitrary host control   ❌
```

Sie bleibt Bestandteil von Nitrobase Beta. Compose hat einen großen Funktionsumfang, Docker entwickelt sich weiter, und ungewöhnliche Dateien aus der Praxis werden immer wieder Fälle aufdecken, die klarere Fehlermeldungen oder zusätzliche Prüfungen erfordern.

Das Grundprinzip dürfte sich jedoch kaum ändern:

> Eine Deployment-Plattform sollte die Infrastruktur verstehen, die sie gleich ausführt – und sie nicht einfach an Docker durchreichen und auf das Beste hoffen.

Quellcode von Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
