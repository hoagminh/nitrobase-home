---
title: "Die versteckte Docker-Compose-DNS-Falle hinter gemeinsam genutzten Traefik-Netzwerken"
description: "Fast jedes Self-Hosting-Tutorial für Traefik und Docker Compose zeigt dasselbe Muster: Man erstellt ein..."
publishedAt: "2026-11-27"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "traefik"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fu2bd9ojgyiiawrmtuh9g.png"
featured: false
draft: false
---

Fast jedes Self-Hosting-Tutorial für Traefik und Docker Compose zeigt dasselbe Muster: Man erstellt ein externes `proxy`-Netzwerk und fügt es dann in die `docker-compose.yml` jeder App ein:

```yaml
services:
  kong:
    image: kong:2.8
    networks:
      - default
      - proxy
```

Bei der ersten App funktioniert das reibungslos. Selbst bei der zweiten App sieht noch alles gut aus – bis sich zwei getrennte Apps auf demselben VPS zufällig einen Compose-Servicenamen wie `kong`, `web`, `api`, `app` oder `db` teilen.

Was die meisten übersehen: **Docker Compose registriert den kurzen Servicenamen als DNS-Alias in *jedem* Netzwerk, das in dieser Compose-Datei deklariert ist** – nicht nur im privaten `default`-Netzwerk der App, sondern auch im gemeinsam genutzten `proxy`-Netzwerk.

Wenn sowohl App A als auch App B einen Service namens `kong` haben, der über `docker-compose.yml` an `proxy` angebunden ist, ordnet das integrierte DNS von Docker den Namen `kong` in `proxy` *beiden* Containern zu. Löst das interne Dashboard von App A nun `http://kong:8000` auf, kann die Anfrage auf dem **Container von App B** landen und den `service_role`-Key von App A direkt an das Gateway der falschen App senden.

Auf genau diese Klasse von App-übergreifenden DNS-Kollisionen sind wir bei der Entwicklung von **Nitrobase** gestoßen – und um sie zu lösen, mussten wir ändern, wie gemeinsam genutzte Netzwerke bei jedem einzelnen Container-Lifecycle-Befehl angebunden werden.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Dieses Muster ersetzt keine vollständige Kubernetes-Network-Policy und keine L7-Service-Mesh-Isolation. Sein Ziel ist enger gefasst und für einen einzelnen VPS praxisnah: sicherzustellen, dass Container, die sich ein Reverse-Proxy- oder Datenbank-Link-Netzwerk teilen, niemals versehentlich den Servicenamen einer anderen App auflösen können.

## Warum sich `docker network connect` anders verhält als Compose

Traefik, die Health-Probe von Nitrobase und Datenbank-Links benötigen in einem gemeinsam genutzten Netzwerk niemals bloße Servicenamen wie `kong` oder `web` – sie sprechen Container über ihren eindeutigen **Containernamen** an (zum Beispiel `myapp-kong`).

Anders als bei `docker compose` registriert ein schlichtes:

```bash
docker network connect <shared-network> <container-name>
```

ohne `--alias` in diesem Netzwerk **ausschließlich** den eigenen eindeutigen Namen des Containers und die kurze Container-ID. Auf der gemeinsam genutzten Bridge wird niemals ein bloßer Servicename (`kong`, `db`, `web`) registriert.

Daher gilt bei Nitrobase eine strikte Regel: **Generierte `docker-compose.yml`-Dateien deklarieren niemals das gemeinsam genutzte Proxy-Netzwerk oder Datenbank-Link-Netzwerke.** Stattdessen schreibt Nitrobase eine kleine Sidecar-Datei in den App-Ordner (`.nitrobase-networks`, ein `<container>\t<network>`-Paar pro Zeile, deren Bind-Mount in beliebige Container blockiert wird).

## Die Start-Race-Condition mit `up --no-start` -> `attach` -> `up` vermeiden

Die naheliegende, naive Lösung lautet:

1. `docker compose up -d` ausführen
2. Danach `docker network connect` ausführen

Das erzeugt sofort eine Startup-Race-Condition. Ein Container, der beim Hochfahren sein Datenbank-Link-Netzwerk benötigt – oder ab Sekunde null für Traefik erreichbar sein muss –, startet, *bevor* `docker network connect` gelaufen ist.

Stattdessen läuft jedes `compose up` in Nitrobase (`composeLifecycleCommand`) in drei Schritten ab:

```text
1. docker compose up --no-start [--force-recreate ...]
        |   Creates/recreates containers without booting them yet
        |   (strips start-only flags: -d, --detach, --wait)
        v
2. attachNetworksScript (.nitrobase-networks)
        |   Verifies container name starts with "<folder>-"
        |   AND label nitrobase.app == <appId> (blocks name squatting)
        |   Skips already-attached pairs -> docker network connect <net> <container>
        v
3. docker compose up -d [without --force-recreate]
            Boots every container ALREADY attached to its shared networks
```

Beachte zwei subtile Schutzmechanismen in diesem Ablauf:

- **`--force-recreate` wird vor Schritt 3 entfernt.** Würde man `--force-recreate` an beide Phasen übergeben, würde Schritt 3 die Container sofort ein zweites Mal neu erstellen – und damit die Netzwerkzuweisungen zunichtemachen, die gerade erst in Schritt 2 angewendet wurden!
- **Eigentumsprüfung vor dem Anhängen.** Bevor `docker network connect` ausgeführt wird, prüft das Skript, ob der Containername mit dem `<folder>-`-Präfix der App beginnt *und* ob sein Docker-Label `nitrobase.app` mit der erwarteten App-ID übereinstimmt. Belegt ein anderer Container einen vorhersehbaren Namen, schlägt der Attach-Schritt fehl, statt stillschweigend dem falschen Netzwerk beizutreten.

Bei `start` und `restart` hängt Nitrobase die Netzwerke *vor* dem Starten an (gestoppte Container behalten ihre Netzwerkzuweisungen). Bei `create` erfolgt das Anhängen direkt danach.

## Fremde Compose-Aliase erkennen und automatisch reparieren

Was passiert, wenn eine App bereitgestellt wurde, bevor diese Regel existierte, oder jemand manuell `docker compose up` mit einem in der YAML-Datei deklarierten gemeinsam genutzten Netzwerk ausgeführt hat?

Das Hintergrund-Monitoring von Nitrobase untersucht nur Container, die zur aktuellen Panel-Instanz gehören (`nitrobase.instance=<id>` und `nitrobase.app`), und liest die Aliase jedes Containers im Proxy-Netzwerk aus. Jeder Alias außer dem eigenen Namen des Containers und seiner kurzen Hex-ID wird als **fremder Alias** (`foreignAliases`) eingestuft.

`planNetworkRepairs` deckt anschließend zwei Self-Healing-Fälle ab:

| Erkannter Zustand | Reparaturaktion | Ausgeführte Befehle |
|---|---|---|
| Container befindet sich im Proxy-Netzwerk mit fremden Compose-Aliasen (`kong`, `<project>-<service>-1` usw.) | `realias` | `docker network disconnect`, unmittelbar gefolgt von `docker network connect` (Reconnect im Subsekundenbereich, der alle fremden Aliase entfernt) |
| Gerouteter Container (`nitrobase.routed=true`) fehlt im Proxy-Netzwerk | `attach` | `docker network connect` |

Um eine Endlosschleife aus Disconnect und Reconnect zu verhindern, falls etwas außerhalb von Nitrobase einen Container immer wieder mit Compose-Aliasen anhängt, ergänzt `guardNetworkRepairs` einen **Flap-Guard**: Benötigt derselbe Container dieselbe Reparatur über mehr als `maxAttempts` aufeinanderfolgende Monitoring-Ticks hinweg, hört Nitrobase auf, ihn bei jedem Tick neu zu verbinden, und löst stattdessen einen `network_flap`-Alert aus.

## Ein zusätzlicher Docker-`inspect`-Fallstrick, auf den wir gestoßen sind

Beim Bau des Netzwerk-Inspektors stießen wir auf eine überraschend subtile Eigenheit der Docker-CLI:

```text
{{.ID}}   <-- Go struct field name (stays on typed inspect result)
{{.Id}}   <-- JSON key name (fails typed lookup -> Docker falls back to raw JSON!)
```

Verwendet ein `docker inspect --format`-Template `.Id` statt `.ID`, schlägt die Auswertung des Go-Struct-Templates fehl und Docker weicht stillschweigend darauf aus, das Template gegen die rohe JSON-Map auszuwerten. Bei Containern *ohne* Healthcheck fehlt `State.Health` im rohen JSON komplett – was dazu führt, dass `{{if .State.Health}}` einen Fehler wirft und der Container stillschweigend aus der gesamten Inspect-Ausgabe herausfällt. Hält man sich strikt an die Go-Struct-Feldnamen (`.ID`, `.Name`, `.NetworkSettings.Networks`), bleibt die Auswertung auf dem typisierten Struct-Pfad und fehlende Zeilen werden vermieden.

## Was das Entfernen von Compose-Aliasen dennoch nicht isoliert

Das Entfernen gemeinsam genutzter Servicenamen-Aliase verhindert versehentliche App-übergreifende DNS-Kollisionen sowie Hostname-Hijacking zwischen Apps im selben Proxy-Netzwerk. Es blockiert jedoch **keinen** direkten IP-zu-IP-TCP-Traffic zwischen zwei Containern, die beide an dasselbe Bridge-Netzwerk angebunden sind – wird App A kompromittiert und scannt aktiv das Bridge-Subnetz, kann sie weiterhin den Port eines anderen Containers auf dieser Bridge erreichen, sofern man keine L3-Firewall-/Netzwerkisolation oder getrennte Hosts erzwingt.

## Meine Checkliste für Multi-App-Hosts mit Traefik + Docker Compose

- [ ] Deklariere niemals ein gemeinsam genutztes `proxy`-Netzwerk in den `docker-compose.yml`-Dateien einzelner Apps, wenn mehrere Apps dieselben Servicenamen (`web`, `api`, `app`, `kong`, `db`) verwenden können
- [ ] Binde nur die gerouteten Container per `docker network connect` (ohne `--alias`) an, sodass im gemeinsam genutzten Netzwerk ausschließlich eindeutige Containernamen aufgelöst werden
- [ ] Nutze `up --no-start` -> `attach` -> `up` (mit `--force-recreate` ausschließlich in Phase 1), damit Container bereits mit verbundenen Netzwerken starten
- [ ] Überprüfe bestehende Container in deinem gemeinsam genutzten Proxy-Netzwerk (`docker inspect --format '{{.Name}} -> {{with index .NetworkSettings.Networks "proxy"}}{{join .Aliases ","}}{{end}}'`), um zu sehen, welche kurzen Servicenamen aktuell kollidieren
- [ ] Füge einen Flap-Guard hinzu, wenn du automatisierte Netzwerkreparaturen ausführst, damit externer Drift einen Alert auslöst, statt in einer Endlosschleife zu laufen

Gemeinsam genutzte Docker-Netzwerke wirken harmlos, bis sich zwei Stacks das Wort `api` oder `kong` teilen. Container außerhalb von Compose anzubinden kostet nur ein paar zusätzliche Zeilen Lifecycle-Logik und eliminiert eine ganze Klasse stiller, App-übergreifender Datenlecks.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
