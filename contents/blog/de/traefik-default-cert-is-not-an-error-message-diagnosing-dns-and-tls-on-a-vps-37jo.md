---
title: "TRAEFIK DEFAULT CERT ist keine Fehlermeldung: DNS und TLS auf einem VPS diagnostizieren"
description: "Fast jeder, der schon einmal eine Anwendung hinter Traefik selbst gehostet hat, hat genau diesen Browser-..."
publishedAt: "2026-11-24"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "selfhosted"
  - "networking"
  - "tls"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fx37p6kqx1rz9k7d621au.png"
featured: false
draft: false
---

Fast jeder, der schon einmal eine Anwendung hinter Traefik selbst gehostet hat, hat genau diesen Browser-Bildschirm schon gesehen:

```text
Your connection is not private
NET::ERR_CERT_AUTHORITY_INVALID
Issuer: TRAEFIK DEFAULT CERT
```

Der Browser teilt dir mit, dass das Zertifikat nicht vertrauenswürdig ist. Er verrät dir aber nicht, *warum* Let's Encrypt keines ausstellen konnte.

Vielleicht hat die Domain noch keinen DNS-Eintrag. Vielleicht verweist der `A`-Record auf den richtigen VPS, während ein vergessener `AAAA`-Record noch auf einen alten Server zeigt. Vielleicht blockiert eine Firewall Port `443`. Vielleicht liegt die Domain hinter einem Cloudflare Tunnel, bei dem ein `A`-Record überhaupt keinen Sinn ergibt. Oder das Zertifikat wurde zwar ausgestellt – allerdings über die Staging-CA von Let's Encrypt.

Wenn man nur ein generisches rotes „HTTPS fehlgeschlagen“-Badge anzeigt, sieht jedes dieser Probleme völlig identisch aus.

Genau dieses Problem adressiert die **Domain- und TLS-Diagnose** in Nitrobase.

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta-Phase**. Die Domain-Checker-Registry ersetzt kein vollständiges externes Uptime-Monitoring und kann auch keine DNS-Einträge bei deinem Registrar korrigieren. Ihre Aufgabe ist gezielter: Sie prüft den tatsächlichen DNS- und TLS-Zustand, damit Self-Hoster in Sekundenschnelle erkennen, *welche Schicht* ausgefallen ist, statt raten zu müssen.

## DNS, Tunnel und TLS in unabhängige Prüfungen aufteilen

Eine Domain-Route in Nitrobase durchläuft eine kompakte Registry von Checkern (`dns`, `tunnel`, `cert`), wobei jeder Checker selbst deklariert, ob er für eine bestimmte Route zuständig ist:

| Checker | Wann er ausgeführt wird | Was er prüft |
|---|---|---|
| `dns` | Öffentliche VPS-Routen (`!viaTunnel`) | Löst sowohl `A`-Records (IPv4) als auch `AAAA`-Records (IPv6) auf und gleicht sie mit den öffentlichen IPs des Servers ab |
| `tunnel` | Cloudflare Tunnel-Routen (`viaTunnel`) | Meldet den Live-Status des `cloudflared`-Connectors, anstatt einen VPS-`A`-Record zu erwarten |
| `cert` | Jede Route mit aktiviertem HTTPS | Führt einen Live-TLS-Handshake auf Port `443` durch und inspiziert das Peer-Zertifikat |

Diese Aufteilung über `appliesTo` verhindert einen häufigen Fehlalarm. Eine Domain, die über Cloudflare Tunnel geroutet wird, nutzt einen CNAME auf die Edge von Cloudflare – sie wird niemals auf die öffentliche IP des VPS aufgelöst. Würde man für einen Tunnel-Hostnamen eine Standardprüfung des `A`-Records ausführen, gäbe es dauerhaft einen falschen „DNS mismatch“-Fehler. Deshalb tauscht Nitrobase den `dns`-Check gegen `tunnel` (`connected`, `connecting`, `failing`, `stopped`) aus.

## Die Falle mit dem veralteten `AAAA`-Record (`dns_partial`)

Einer der heimtückischsten Let's-Encrypt-Fehler tritt auf, wenn man eine Domain von einem alten Host auf einen neuen VPS umzieht.

Du aktualisierst den `A`-Record auf die neue IPv4-Adresse. Du führst `ping app.example.com` von deinem Laptop aus und siehst die neue IP. Alles sieht richtig aus – und trotzdem schlägt die ACME-Zertifikatsausstellung immer wieder fehl.

Der Übeltäter ist oft ein alter `AAAA`-Record (IPv6), der beim Registrar vergessen wurde. Let's Encrypt bevorzugt IPv6, sobald ein `AAAA`-Record existiert, sodass die HTTP-01-Challenge beim alten Server landet, während dein IPv4-`ping` den neuen erreicht.

Nitrobase löst IPv4 und IPv6 parallel auf (`dns.resolve4` und `dns.resolve6`) und vergleicht *jede* zurückgegebene Adresse mit den bekannten öffentlichen IPs des VPS:

```text
Resolved DNS records vs. VPS public IPs:
  - 0 records returned            -> error:   dns_no_record
  - All records match server IPs  -> ok:      dns_ok
  - Some match, some don't        -> warning: dns_partial  (classic stale AAAA / old IP!)
  - None match server IPs         -> error:   dns_mismatch (shows resolved vs. expected)
```

Indem `dns_partial` sowohl die aufgelöste Liste als auch die übereinstimmende Teilmenge ausgibt, wird aus einem dreißigminütigen Rätsel ein Fix von zehn Sekunden.

## Warum die TLS-Prüfung bewusst `rejectUnauthorized: false` verwendet

Wenn du HTTPS mit einem normalen `fetch("https://app.example.com")` oder einem strikten `tls.connect()` testest, wirft Node sofort einen undurchsichtigen Handshake-Fehler, sobald ein Zertifikat selbstsigniert oder abgelaufen ist. Du erfährst zwar, dass TLS fehlgeschlagen ist, verlierst aber den Zugriff auf das Zertifikat selbst.

Der `certChecker` von Nitrobase öffnet einen rohen `tls.connect()`-Socket auf Port `443`, bei dem SNI (`servername`) auf den Hostnamen und `rejectUnauthorized: false` gesetzt sind – ausschließlich zur schreibgeschützten Zertifikatsprüfung, niemals zum Senden von Anwendungs-Requests oder Zugangsdaten:

```text
tls.connect({ host, port: 443, servername, rejectUnauthorized: false })
        |
        v
Read socket.getPeerCertificate() + socket.authorized
        |
        +--> validTo < now                           -> error:   cert_expired
        +--> !authorized && /TRAEFIK DEFAULT CERT/   -> error:   cert_default
        +--> !authorized (other issuer/error)        -> error:   cert_untrusted
        +--> /STAGING|Fake LE/i.test(issuer)         -> warning: cert_staging
        +--> expires within warningDays              -> warning: cert_expiring
        +--> authorized & healthy                    -> ok:      cert_ok
```

Alleine diese Unterscheidung zwischen `cert_default` und `cert_untrusted` spart enorm viel Zeit:

- **`cert_default` (`TRAEFIK DEFAULT CERT`):** Traefik ist auf Port `443` erreichbar, Firewall und Routing funktionieren also – ACME hat das Let's-Encrypt-Zertifikat nur noch nicht fertig ausgestellt (oder konnte es nicht validieren).
- **`cert_untrusted`:** Auf Port `443` hat etwas anderes geantwortet (ein falsch konfigurierter Proxy, ein selbstsigniertes Origin-Zertifikat oder ein falscher Host).
- **`cert_unreachable`:** Die TCP/TLS-Verbindung ist in ein Timeout gelaufen oder wurde komplett abgelehnt – prüfe die Firewall-Regeln für Port `443` oder ob Traefik überhaupt läuft.
- **`cert_staging`:** HTTPS scheint in manchen Tools zu funktionieren, das Zertifikat stammt aber von der Staging-CA von Let's Encrypt (`Fake LE`) und wird von Browsern abgelehnt.
- **`cert_expiring`:** Das Zertifikat ist heute noch gültig, nähert sich aber dem Ablaufdatum – eine Frühwarnung, falls die automatische Erneuerung nicht mehr funktioniert.

## Echtes HTTPS testen, noch bevor man eine Domain kauft

Manchmal möchte man einfach nur eine App auf einem frischen VPS deployen und HTTPS End-to-End verifizieren, ohne vorher einen Registrar anzufassen.

Nitrobase unterstützt Zero-Setup-Wildcard-DNS-Anbieter (`sslip.io` für IPv4/IPv6 und `nip.io` für IPv4) und wandelt eine Server-IP wie `203.0.113.10` automatisch in einen auflösbaren Hostnamen (`my-app.203-0-113-10.sslip.io`) um. In Kombination mit einer echten ACME-E-Mail (`ACME_EMAIL`, mit Fallback auf die Konto-E-Mail des Admins statt Platzhalter-Domains wie `example.com`, die Let's Encrypt ablehnt) kannst du Live-TLS-Zertifikate sofort auf einem brandneuen Server testen.

## Was Domain-Prüfungen weiterhin nicht sehen können

Die DNS-Propagierung erfolgt global und wird von rekursiven Resolvern zwischengespeichert. Eine Prüfung aus der Nitrobase-Control-Plane sieht das, was *ihr* Resolver sieht – dein lokaler ISP oder die Multi-Perspective-Validierungsserver von Let's Encrypt halten möglicherweise noch einige Minuten lang einen gecachten Eintrag vor.

Ebenso verifiziert `certChecker` das auf Port `443` präsentierte Zertifikat, nicht aber, ob der Anwendungscontainer hinter Traefik HTTP `200` zurückgibt (das fällt in den Bereich der Anwendungs-Health-Checks).

## Meine Checkliste, wenn HTTPS auf einem VPS nicht ausgestellt wird

- [ ] Verweisen *sowohl* der `A`- als auch der `AAAA`-Record ausschließlich auf diesen VPS (kein vergessener IPv6-Eintrag)?
- [ ] Wird die Domain über Cloudflare Tunnel geroutet statt über direkte öffentliche Ports?
- [ ] Ist Port `443` (und `80` für HTTP-01-Challenges) in der Host- und Cloud-Firewall geöffnet?
- [ ] Liefert Traefik `TRAEFIK DEFAULT CERT` zurück (ACME ausstehend/fehlgeschlagen) oder antwortet ein anderer Dienst?
- [ ] Ist das ACME-Konto mit einer echten E-Mail-Adresse ohne Platzhalter konfiguriert?
- [ ] Stammt das ausgestellte Zertifikat aus der Produktionsumgebung von Let's Encrypt statt vom `Fake LE`-Staging?
- [ ] Wirst du es *vor* dem Ablauf bemerken, falls die Erneuerung in 60 Tagen fehlschlägt?

Gute Diagnosefunktionen machen TLS nicht magisch. Sie ersetzen einfach „Verbindung ist nicht privat“ durch den genauen Grund, damit du weißt, welchen Bereich du als Nächstes öffnen musst.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
