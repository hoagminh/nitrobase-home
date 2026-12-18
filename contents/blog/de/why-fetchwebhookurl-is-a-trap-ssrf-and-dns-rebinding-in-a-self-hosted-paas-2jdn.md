---
title: "Warum fetch(webhookUrl) eine Falle ist: SSRF und DNS-Rebinding in einem selbstgehosteten PaaS"
description: "Früher oder später muss eine selbstgehostete Control Plane ausgehende Requests an URLs senden, die von..."
publishedAt: "2026-11-21"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "webdev"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0tgxmjyxjejqu194r50u.png"
featured: false
draft: false
---

Früher oder später muss eine selbstgehostete Control Plane ausgehende Requests an URLs stellen, die von ihren Nutzern angegeben wurden.

Ein Team konfiguriert einen Discord- oder benutzerdefinierten Webhook für Benachrichtigungen. Jemand trägt einen S3-kompatiblen Endpunkt für nächtliche Backups ein. Ein anderer Nutzer fügt die URL eines Git-Repositories ein oder bindet ein Cloud-Sync-Ziel an.

Die naive Implementierung passt in eine einzige Zeile:

```ts
await fetch(userProvidedUrl, { method: "POST", body });
```

Das Problem liegt darin, wo dieser Request ausgeführt wird.

Er läuft innerhalb des Management-Panels – auf einer Maschine, die häufig Zugriff auf `127.0.0.1`, interne Docker-Netzwerke, private VPN-Interfaces, lokale Datenbanken oder Metadaten-Endpunkte von Cloud-Anbietern unter `169.254.169.254` hat.

Wenn ein Nutzer eine URL angibt und das Panel blind `fetch()` aufruft, kann dieser Nutzer die Control Plane unter Umständen als Proxy in das private Netzwerk des Servers missbrauchen.

Genau dieses Problem adressieren **ausgehende SSRF-Schutzmechanismen und gepinntes HTTP** in Nitrobase.

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta**. Diese Schutzmechanismen beseitigen nicht jedes Risiko beim Betrieb von Workloads Dritter auf einem VPS. Ihre enger gefasste Aufgabe besteht darin, zu verhindern, dass vom Nutzer angegebene ausgehende URLs stillschweigend interne Adressen erreichen – es sei denn, der Zugriff auf private Netzwerke wird ausdrücklich aktiviert.

## Warum String-Prüfungen und `startsWith("127.")` sofort versagen

Der erste Reflex beim Absichern von URLs ist meist eine schnelle String-Prüfung:

```ts
// Fragile: misses mapped, encoded, and alternate IP representations
if (host === "localhost" || host.startsWith("127.") || host.startsWith("192.168.")) {
  throw new Error("blocked");
}
```

Reiner Textabgleich ignoriert, wie Betriebssysteme und Netzwerk-Stacks IP-Adressen tatsächlich parsen.

Man muss sich nur ansehen, auf wie viele Arten eine Adresse dennoch Loopback- oder Link-Local-Metadaten erreichen kann:

- `localhost.` mit nachgestelltem Punkt oder `sub.localhost`;
- IPv4-mapped IPv6 wie `[::ffff:127.0.0.1]` oder `[::ffff:169.254.169.254]`;
- SIIT-Übersetzungsadressen wie `[::ffff:0:127.0.0.1]`;
- IPv4-kompatible IPv6-Notation (`[::127.0.0.1]`);
- NAT64- (`64:ff9b::/96`) und 6to4-Kodierungen (`2002::/16`) mit eingebetteten IPv4-Bits;
- der CGNAT-Bereich (`100.64.0.0/10`), `0.0.0.0/8` („this network“) sowie IPv6 Unique Local (`fc00::/7`) oder Link Local (`fe80::/10`).

Statt Textmuster abzugleichen, parst Nitrobase IPv4-Strings in vier Bytes und expandiert IPv6-Strings – einschließlich `::`-Komprimierung, eingebetteter IPv4-Endungen und `%zone`-IDs – in acht 16-Bit-Hextetts. Jede in ein Übergangsformat eingebettete IPv4-Adresse wird ebenfalls extrahiert und gegen die blockierten IPv4-CIDR-Bereiche geprüft.

```text
User hostname string
        |
        v
Normalize brackets, trailing dot, zone ID
        |
        +--> Parse IPv4 bytes -----> check private/CGNAT/metadata CIDRs
        |
        +--> Parse IPv6 hextets ---> unwrap mapped/NAT64/6to4 IPv4 ---> check CIDRs
```

Das Parsen von Adressen anstelle von Regex-Abfragen auf Strings schließt eine ganze Klasse trivialer Bypasses, noch bevor überhaupt eine DNS-Abfrage stattfindet.

## Die URL beim Speichern zu prüfen reicht nicht aus

Selbst wenn jeder literale IP-Bereich abgedeckt ist, öffnet ein Hostname eine zeitliche Lücke:

```text
Time 0 (Save webhook):    evil.example.com  ──DNS──►  93.184.216.34 (public: allowed)

Time 1 (Send alert):      evil.example.com  ──DNS──►  127.0.0.1     (private: danger!)
```

Das nennt sich **DNS-Rebinding**.

Ein Angreifer kontrolliert den autoritativen Nameserver der Domain und setzt eine kurze TTL. Wenn Nitrobase den Webhook oder S3-Endpunkt beim Speichern der Konfiguration validiert, liefert das DNS eine reguläre öffentliche IP zurück. Später, wenn ein Backup-Job oder eine Benachrichtigung ausgelöst wird, gibt das DNS `127.0.0.1` oder `169.254.169.254` zurück.

Eine ähnliche Falle entsteht durch rotierende DNS-Einträge: Eine einzelne Domain ist mit zwei A-Records konfiguriert – einem öffentlichen und einem internen. Prüft die Validierung nur `addresses[0]`, wählt die Verbindungsphase möglicherweise `addresses[1]` aus.

Nitrobase geht dabei zweistufig vor:

| Phase | Zweck | Was geprüft wird |
|---|---|---|
| Beim Speichern | Schnelles Feedback in der UI | Lehnt private Literale, nicht auflösbare Hosts und jede DNS-Antwort ab, die eine private IP enthält |
| Beim Senden / Verbinden | Verhindert TOCTOU & Rebinding | Löst neu auf, lehnt ab, wenn *irgendeine* Adresse privat ist, und pinnt die Verbindung auf eine geprüfte IP |

Ein Endpunkt, der eine Mischung aus öffentlichen und privaten DNS-Einträgen zurückgibt, wird vollständig abgelehnt, solange Private Networking deaktiviert ist.

## Den Socket pinnen – und warum Runtimes die Sache verkomplizieren

Einen Hostnamen einmal im Anwendungscode aufzulösen hindert den HTTP-Client nicht automatisch daran, ihn beim Öffnen des TCP-Sockets ein zweites Mal aufzulösen.

```text
Naive check-then-fetch:
  1. dns.lookup(host)  -> 93.184.216.34 (ok!)
  2. fetch(url)        -> OS calls dns.lookup(host) AGAIN -> 127.0.0.1 (rebound!)
```

Der ausgehende HTTP-Client von Nitrobase vermeidet `fetch()` für von Nutzern beeinflussbare Hosts und nutzt stattdessen `node:http` / `node:https` mit drei strikten Einstellungen:

1. **Eigener `lookup`-Callback (`pinnedLookup`):** Zwingt den Socket, sich strikt mit der einzelnen vorab verifizierten IP-Adresse zu verbinden, statt erneut das DNS abzufragen.
2. **Kein Connection-Pooling (`agent: false`):** Stellt eine frische Socket-Prüfung pro Request sicher, sodass keine veralteten gepoolten Verbindungen über Konfigurationsänderungen hinweg bestehen bleiben können.
3. **Socket-Peer-Verifizierung bei `connect`:** Prüft `socket.remoteAddress`, sobald die TCP-Verbindung steht.

Diese dritte Prüfung existiert aufgrund einer subtilen Runtime-Realität: Alternative JavaScript-Runtimes (wie die Node-Kompatibilitätsschicht von Bun) respektieren eine benutzerdefinierte `lookup`-Option nicht immer genauso wie Node – manche Runtimes führen intern weiterhin ihre eigene Namensauflösung durch.

Die Überprüfung der tatsächlich verbundenen `socket.remoteAddress` fängt ein Rebinding selbst dann ab, wenn die zugrunde liegende Socket-Schicht `pinnedLookup` umgangen hat, und baut den Socket sofort ab, bevor HTTP-Daten ausgetauscht werden:

```text
resolvePinned(host) -> 93.184.216.34 (verified public)
        |
        v
http.request(..., { lookup: pinnedLookup, agent: false })
        |
        v
on socket connect -> check socket.remoteAddress
        |
        +-- matches public IP  --> send request
        +-- private / empty    --> request.destroy("blocked")
```

## Redirects und unverschlüsseltes HTTP gehören zur selben Schutzgrenze

DNS-Rebinding beim ersten Hop zu stoppen hilft wenig, wenn der entfernte Server mit einem Redirect antworten kann:

```http
HTTP/1.1 302 Found
Location: http://169.254.169.254/latest/meta-data/iam/security-credentials/
```

Standard-HTTP-Clients wie `fetch()` folgen Redirects standardmäßig automatisch (`redirect: "follow"`). Jeder Hop verlässt stillschweigend die eigene SSRF-Validierung, sofern nicht jedes Redirect-Ziel erneut durch dieselbe Pipeline validiert wird.

Nitrobase behandelt Redirects bei geschützten ausgehenden Requests als explizite Fehler statt als Hops, denen man folgt:

- **Keine automatischen Redirects:** Durch die Verwendung von `http.request` / `https.request` werden `3xx`-Antworten direkt zurückgegeben und als nicht wiederholbare Redirect-Ablehnung eingestuft.
- **HTTPS als Standard:** Unverschlüsselte `http://`-URLs werden blockiert, sofern der Nutzer nicht ausdrücklich die Option für **private Netzwerke** für einen internen, selbstgehosteten Endpunkt aktiviert hat.
- **Begrenztes Einlesen der Antwort:** Selbst ein gültiger Remote-Server kann versuchen, den Arbeitsspeicher des Panels durch das Zurückstreamen von Gigabyte an Daten zu erschöpfen. Nitrobase begrenzt das Lesen von Responses (`maxResponseBytes`) – indem Diagnose-Bodies bei Webhooks auf 64 KiB gekürzt oder übergroße Cloud-Sync-Downloads sauber abgebrochen werden.

## Wo Nitrobase diese Schutzgrenze anwendet

SSRF-Schutz funktioniert nur dann, wenn jede vom Nutzer beeinflussbare ausgehende Schnittstelle ihn konsequent verwendet – nicht nur Webhooks:

- **Benachrichtigungs-Webhooks & Chat-Kanäle:** Discord, Slack, Telegram, benutzerdefinierte signierte Webhooks und SMTP-Hosts.
- **Backup-Ziele & Cloud-Sync:** Benutzerdefinierte S3-kompatible Endpunkte, Cloudflare R2, Backblaze B2 sowie Appwrite/externe Sync-Anbieter.
- **Klonen von Git-Repositories:** Selbst bei Git-URLs wird der Host zuerst über `resolveGitHost()` aufgelöst; dabei werden Hostnamen abgewiesen, die öffentliche und private Einträge mischen, sowie nicht standardmäßiges Credential-Smuggling in Repository-URLs abgelehnt.

Gleichzeitig muss ein selbstgehostetes PaaS oft tatsächlich mit einer internen MinIO-Instanz in einem privaten VLAN oder einem lokalen Gitea-Server über VPN kommunizieren.

Deshalb macht Nitrobase `allowPrivate` zu einer expliziten Einstellung pro Ziel, statt Prüfungen global zu deaktivieren. Öffentliche Endpunkte bleiben geschützt; gewollte interne Endpunkte werden klar als Verbindungen im privaten Netzwerk gekennzeichnet.

## Wovor SSRF-Schutzmechanismen weiterhin nicht schützen

Ein Schutz für ausgehendes HTTP schränkt ein, was ein Panel-Nutzer die Control Plane abrufen lassen kann. Eine vollständige Egress-Firewall ist er nicht.

Er schränkt weder ein, was beliebige auf einem verwalteten VPS bereitgestellte Anwendungs-Container aus ihren eigenen Docker-Netzwerken heraus anfragen, noch macht er einen nicht vertrauenswürdigen Webhook-Endpunkt sicher, wenn ein Administrator dafür bewusst den Private-Network-Modus aktiviert. Die Netzwerksegmentierung auf dem Host bleibt der eigentliche äußere Perimeter.

## Meine Checkliste für ausgehende URLs

Bevor ich eine externe URL aus einer Control Plane oder einem API-Backend heraus aufrufe, möchte ich diese Punkte geklärt haben:

- [ ] Werden IPv4-mapped IPv6, NAT64, 6to4 und CGNAT-Bereiche numerisch geparst statt per Regex geprüft?
- [ ] Lehnt die Validierung Hostnamen ab, deren DNS-Antworten öffentliche und private IPs mischen?
- [ ] Wird die aufgelöste IP beim Verbindungsaufbau gepinnt, statt ein zweites DNS-Lookup innerhalb von `fetch()` auszuführen?
- [ ] Prüft der `connect`-Listener des Sockets `socket.remoteAddress` erneut gegen private IP-Bereiche?
- [ ] Werden HTTP-`3xx`-Redirects blockiert, statt ihnen stillschweigend zu folgen?
- [ ] Wird unverschlüsseltes `http://` für öffentliche Endpunkte abgelehnt?
- [ ] Ist der Response-Body zusätzlich zu einem strikten Request-Timeout in Bytes begrenzt?
- [ ] Ist der Zugriff auf private Netzwerke pro Konfiguration als Opt-in geregelt statt ein unsichtbarer Fallback zu sein?

Ein einzelnes `fetch(url)` verbirgt jede einzelne dieser Entscheidungen hinter Bequemlichkeit. Es durch einen gepinnten Client zu ersetzen macht aus einem impliziten Netzwerkrisiko expliziten Infrastruktur-Code.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
