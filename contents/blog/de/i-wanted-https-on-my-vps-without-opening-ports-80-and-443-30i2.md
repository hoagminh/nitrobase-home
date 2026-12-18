---
title: "Ich wollte HTTPS auf meinem VPS, ohne die Ports 80 und 443 zu öffnen"
description: "Das Deployment einer Anwendung auf meinem eigenen VPS endet normalerweise mit derselben Checkliste: eine Domain auf den..."
publishedAt: "2026-11-11"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "cloudflare"
  - "docker"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7pilbedcqdcaxjmxgy28.png"
featured: false
draft: false
---

Das Deployment einer Anwendung auf meinem eigenen VPS endet normalerweise mit derselben Checkliste:

- eine Domain auf den Server zeigen lassen;
- die Ports `80` und `443` öffnen;
- den Reverse Proxy konfigurieren;
- ein HTTPS-Zertifikat ausstellen;
- prüfen, dass die Firewall die Anfrage nicht blockiert.

Keiner dieser Schritte ist ungewöhnlich. Manchmal möchte ich aber gar nicht, dass der Server überhaupt öffentlichen Web-Traffic annimmt.

Vielleicht befindet sich der VPS hinter einem NAT. Vielleicht erlaubt das Netzwerk keine eingehenden Ports. Vielleicht sollen Anfragen erst durch Cloudflare Access laufen, bevor sie ein internes Dashboard erreichen können. Oder ich möchte schlicht nicht, dass die öffentliche IP-Adresse des Servers einen zweiten Weg um den vorgelagerten Schutz herum eröffnet.

Genau dieses Problem adressiert die **Unterstützung für Cloudflare Tunnel** in Nitrobase.

Nitrobase wurde erst vor Kurzem veröffentlicht und befindet sich noch in der **Beta**. Dieses Feature versucht nicht zu verbergen, wie Netzwerke funktionieren. Sein Zweck ist es, einen alternativen Deployment-Pfad reproduzierbar zu machen: vom VPS aus eine ausgehende Verbindung aufbauen, den Traffic über einen privaten Proxy-Entrypoint leiten und die Ports `80` und `443` geschlossen halten, wenn der Server sie nicht benötigt.

## Vorher und nachher

Bei einer klassischen öffentlichen Route verbindet sich der Browser direkt mit dem VPS:

```text
🌍 Browser
    │
    │ HTTPS :443
    ▼
┌──────────────────── VPS ────────────────────┐
│  Public port 443                            │
│       │                                     │
│       ▼                                     │
│    Traefik ───────────────► Application     │
└─────────────────────────────────────────────┘
```

Bei einer reinen Tunnel-Route kehrt sich die Richtung der ersten Verbindung um:

```text
🌍 Browser
    │
    ▼
☁️ Cloudflare edge
    │
    │ Existing outbound tunnel
    ▼
┌──────────────────── VPS ────────────────────┐
│  cloudflared                                │
│       │ private Docker network              │
│       ▼                                     │
│  Traefik :8081 ──────────► Application      │
│                                             │
│  Public :80 / :443  ✕ closed                │
└─────────────────────────────────────────────┘
```

Der VPS wartet auf keinem öffentlichen Web-Port auf neue eingehende Verbindungen. Der auf dem Server laufende `cloudflared`-Connector baut eine ausgehende Verbindung zu Cloudflare auf, und Anfragen fließen über diese Verbindung zurück.

Das ist die Grundidee. Die Details rund um den privaten Hop machen das Ganze in der Praxis erst richtig nützlich.

## Warum den Tunnel nicht einfach direkt auf jeden Container richten?

Eine Anwendung kann aus mehreren Services bestehen. Supabase, Appwrite und viele Docker-Compose-Projekte bestehen nicht nur aus einem einzigen Container und einem einzelnen Port.

Nitrobase nutzt bereits Traefik, um zu entscheiden, welche Domain zu welchem Service gehört. Diese Routing-Logik für jeden Tunnel-Hostnamen nachzubauen, würde bedeuten, zwei getrennte Routing-Konfigurationen pflegen zu müssen.

Stattdessen gibt Nitrobase Traefik einen privaten Tunnel-Entrypoint. Cloudflare leitet einen Hostnamen weiter an:

```text
http://nitrobase-traefik:8081
```

Traefik wendet anschließend die zur angefragten Domain gehörende Route an und leitet die Anfrage an den richtigen Anwendungs-Service weiter.

Der Pfad sieht damit so aus:

```text
hostname → Cloudflare Tunnel → private Traefik route → application
```

Der öffentliche Pfad und der Tunnel-Pfad können daher dasselbe Routing-Modell auf Anwendungsebene verwenden, ohne den Tunnel-Entrypoint auf dem Host freizugeben.

## Das Isolationsdetail, das mir am wichtigsten ist

Der `cloudflared`-Container muss nicht dem Docker-Netzwerk jeder einzelnen Anwendung beitreten.

Er tritt lediglich einem dedizierten privaten Netzwerk bei, das er sich mit Traefik teilt. Von dort aus übernimmt Traefik den letzten Hop zur Anwendung.

| Komponente | Was sie erreichen kann |
|---|---|
| Cloudflare Edge | Den registrierten Tunnel-Connector |
| `cloudflared` | Den privaten Traefik-Tunnel-Entrypoint |
| Traefik | Anwendungen mit konfigurierten Routen |
| Anwendungs-Container | Nur die dieser Anwendung zugewiesenen Netzwerke |

Durch diese Trennung bleibt der Connector auf eine einzige Aufgabe beschränkt. Er transportiert Anfragen zum Proxy und wird nicht zu einem Container mit direktem Zugriff auf jeden Backend-Service.

## Der Tunnel-only-Modus schließt die zweite Tür

Cloudflare Access kann einen Hostnamen absichern, doch dieser Schutz greift nur für Traffic, der auch tatsächlich über Cloudflare läuft.

Bleibt dieselbe Anwendung weiterhin über die öffentliche IP des VPS erreichbar, kann ein Besucher diese Schutzschicht unter Umständen umgehen, indem er direkt den Origin anspricht. Das genaue Risiko hängt von der Domain, den Proxy-Regeln und der Firewall ab, aber die Architektur hat nun zwei mögliche Türen:

```text
Door A: Cloudflare → Access policy → Tunnel → Application
Door B: Public VPS IP → Traefik → Application
```

Für Server, die ausschließlich Tür A nutzen sollen, bietet Nitrobase die Option **Tunnel only**. In diesem Modus behält Traefik den privaten Tunnel-Entrypoint bei, veröffentlicht die Ports `80` und `443` jedoch nicht auf dem Host.

```text
Door A: ✅ available
Door B: 🔒 not published
```

Das ist deutlich konsequenter, als einfach einen Tunnel hinzuzufügen und den ursprünglichen öffentlichen Pfad unangetastet zu lassen.

## Was Nitrobase konfiguriert – und was bewusst nicht

Ich habe mich für einen Connector-Token-Flow entschieden, statt Nitrobase weitreichenden Zugriff auf das Cloudflare-Konto zu gewähren.

Die Einrichtung teilt sich auf beide Systeme auf:

### In Cloudflare

1. Einen Remote-verwalteten Tunnel erstellen.
2. Dessen Connector-Token kopieren.
3. Einen öffentlichen Hostnamen für die Anwendungs-Domain hinzufügen.
4. Dessen Service auf `http://nitrobase-traefik:8081` setzen.

### In Nitrobase

1. **Server → Settings → Cloudflare Tunnel** öffnen.
2. Das Connector-Token einfügen.
3. Den Tunnel aktivieren.
4. Optional **Tunnel only** aktivieren.
5. Die Anwendungs-Domain als **Via Cloudflare Tunnel** markieren.

Nitrobase ruft nicht die Cloudflare-API auf, um Tunnel, DNS-Einträge oder Access-Richtlinien anzulegen. Es speichert das Connector-Token verschlüsselt, startet den `cloudflared`-Container und konfiguriert den privaten Routing-Pfad auf dem VPS.

Mir gefällt diese klare Abgrenzung, weil die Berechtigung eng gefasst ist: Das Token verbindet genau einen Tunnel. Es ist kein API-Key mit Kontrolle über den Rest des Kontos.

## Ein kleiner, aber wichtiger Status-Check

Ein laufender `cloudflared`-Container bedeutet nicht zwangsläufig, dass der Tunnel sich erfolgreich verbunden hat.

Bei einem widerrufenen oder falschen Token läuft der Prozess möglicherweise weiter, scheitert aber wiederholt daran, sich bei der Cloudflare Edge zu registrieren. Das ähnelt dem Monitoring-Problem, über das ich bereits früher geschrieben habe: **Running ist nicht dasselbe wie Healthy**.

Nitrobase prüft den Readiness-Endpunkt des Connectors und stellt Statuswerte bereit wie:

- connecting;
- connected;
- failing;
- stopped;
- not configured.

Das hilft dabei, zwischen „der Container existiert“ und „die Edge kann tatsächlich Traffic darüber leiten“ zu unterscheiden.

## Öffentliche Ports oder ein Tunnel?

Keine der beiden Optionen ist pauschal besser.

| Frage | Öffentliche Traefik-Ports | Cloudflare Tunnel |
|---|---:|---:|
| Erfordert eingehende Ports `80/443` | Ja | Nein |
| Funktioniert ohne Cloudflare | Ja | Nein |
| Kann die Origin-Web-Ports verbergen | Nein | Ja, im Tunnel-only-Modus |
| Fügt eine externe Netzwerkabhängigkeit hinzu | Nein | Ja |
| Passt zu Cloudflare Access | Möglich, erfordert aber Schutz vor Origin-Bypass | Passt von Natur aus |
| Einfachster Weg für eine öffentliche Website | Meistens | Nicht immer |

Für eine öffentliche Website, bei der direkte Kontrolle und möglichst wenige Abhängigkeiten im Vordergrund stehen, bleibt klassisches HTTPS über Traefik meist die einfachere Wahl.

Für ein internes Dashboard, ein Homelab hinter einem NAT oder einen Server, auf dem öffentlich eingehende Ports unerwünscht sind, löst der Tunnel-Pfad ein ganz konkretes Problem sauber.

## Meine Checkliste vor dem Umschalten

Bevor ich eine Anwendung in den Tunnel-only-Modus umstelle, prüfe ich diese Punkte:

- Der Tunnel meldet **Connected**.
- Der öffentliche Hostname zeigt auf `http://nitrobase-traefik:8081`.
- Die Domain ist in Nitrobase als **Via Cloudflare Tunnel** markiert.
- Die Anwendung antwortet korrekt über ihren öffentlichen Hostnamen.
- Jede Cloudflare-Access-Richtlinie verhält sich wie erwartet.
- Ich habe einen weiteren Zugangsweg zum VPS, in der Regel SSH.
- Erst danach deaktiviere ich die öffentlichen Web-Ports.

Diese Reihenfolge ist entscheidend. Wer die ursprüngliche Route schließt, bevor der Tunnel verifiziert wurde, verwandelt eine Netzwerk-Verbesserung in einen vermeidbaren Ausfall.

## Welches Problem dieses Feature lösen soll

Bei diesem Feature geht es nicht darum, Tunnel pauschal für sicherer als jeden öffentlichen Reverse Proxy zu erklären. Sicherheit hängt von der gesamten Konfiguration ab, nicht von der Existenz einer einzelnen Komponente.

Das Problem ist konkreter:

> Wie kann ich eine Anwendung auf meinem eigenen VPS veröffentlichen, wenn direkter eingehender Web-Traffic nicht möglich oder nicht erwünscht ist – ohne für jeden Container einen zweiten Satz an Routen pflegen zu müssen?

Nitrobase nutzt Cloudflare Tunnel als Transportweg, einen privaten Traefik-Entrypoint als Routing-Grenze und den Tunnel-only-Modus, um den öffentlichen Web-Pfad zu entfernen, sobald er nicht mehr gebraucht wird.

Es handelt sich noch um ein Beta-Feature. Unterschiedliche Firewalls, VPS-Netzwerke, Cloudflare-Richtlinien und Anwendungsverhalten werden Grenzfälle aufdecken, die weitere Tests erfordern.

Doch das Ergebnis, das ich erreichen möchte, ist einfach: Die Anwendung bleibt auf einer Infrastruktur unter meiner Kontrolle, während der Zugangsweg genau der Netzwerkgrenze entspricht, die ich tatsächlich haben will.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
