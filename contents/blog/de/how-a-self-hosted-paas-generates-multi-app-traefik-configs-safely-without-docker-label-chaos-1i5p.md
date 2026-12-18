---
title: "Wie eine selbstgehostete PaaS Multi-App-Traefik-Konfigurationen sicher und ohne Docker-Label-Chaos generiert"
description: "Die meisten Single-Server-Docker-Setups konfigurieren Traefik über Container-Labels in der docker-compose.yml...."
publishedAt: "2026-12-12"
author: "nitrobase"
category: "engineering"
tags:
  - "traefik"
  - "docker"
  - "devops"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F3wsnyap1eth18ye2c7qm.png"
featured: false
draft: false
---

Die meisten Single-Server-Docker-Setups konfigurieren Traefik über Container-Labels in der `docker-compose.yml`. Für zwei oder drei persönliche Apps funktioniert das problemlos.

Sobald man jedoch eine selbstgehostete Multi-App-PaaS baut, werden Container-Labels zum Risiko:

- Eine vom Nutzer bereitgestellte Compose-Datei kann Labels deklarieren, die mit den Router- oder Middleware-Namen einer anderen App kollidieren – oder diese kapern.
- Das Hinzufügen einer Domain, das Umschalten von HTTPS oder das Verschieben eines Hostnamens hinter einen Cloudflare Tunnel zwingt dazu, laufende Anwendungscontainer neu zu erstellen, nur um ein Label zu ändern.
- Subtile Grenzfälle – etwa das Weiterleiten von `/`, ohne `POST /`-APIs zu zerstören, oder ein Fail-Closed-Verhalten bei fehlenden Basic-Auth-Zugangsdaten – lassen sich in flachen Label-Strings kaum sauber abbilden.

In **Nitrobase** wird das Traefik-Routing niemals über Container-Labels der Nutzer gesteuert. Stattdessen erhält jede App ihre eigene generierte **File-Provider-YAML-Datei** (`app-<appKey>.yml`), die von einer reinen, unit-getesteten TypeScript-Pipeline über `src/server/services/templates/route-auth.ts` und `src/server/services/templates/traefik-dynamic.ts` erzeugt wird.

So wandelt die Pipeline ein Template-Manifest und die Domains einer App in eine isolierte Traefik-Routing-Konfiguration um.

## Die 4-stufige Routing-Pipeline

```text
App domains + template.toml manifest
        |
        v
1. withPathRoutes() + withRootRedirects()   (expand sub-path routes & GET / redirects)
        |
        v
2. withRouteAuth()                          (fail-closed bcrypt Basic Auth per service)
        |
        v
3. servedThroughTunnel()                    (move tunnel hosts off public :80 -> `tunnel`)
        |
        v
4. generateTraefikDynamic()                 (validate & emit isolated `app-<key>.yml`)
```

Jede Stufe ist eine reine Transformation auf `RouteInput[]`, sodass jeder Grenzfall getestet werden kann, ohne Traefik hochfahren zu müssen.

## Stufe 1: Pfadrouten erweitern und reine `GET`-Root-Redirects (`route-auth.ts`)

Viele selbstgehostete Stacks stellen mehrere interne Services hinter einer einzigen Domain bereit – zum Beispiel eine Hauptanwendung unter `/` und eine Admin-Konsole oder API unter `/api` oder `/studio`.

`withPathRoutes()` liest `[[domains]].paths` aus dem Template-Manifest und erweitert jede primäre Route um zusätzliche `RouteInput`-Einträge mit derselben `host`- und `https`-Einstellung, die über `Host(\`...\`) && PathPrefix(\`...\`)` auf den jeweiligen `service` und `port` des Unterpfads verweisen.

Vor dem Erweitern der Unterpfade hängt `withRootRedirects()` ein etwaiges `root_redirect` aus dem Template an (z. B. eine Weiterleitung von `/` nach `/console`). Innerhalb von `generateTraefikDynamic()` trägt dieser Redirect-Router eine entscheidende Einschränkung:

```yaml
rule: "Host(`storage.example.com`) && Path(`/`) && Method(`GET`)"
```

Warum `Method('GET')` mit `permanent: false`? Weil APIs, die auf derselben Domain gehostet werden – wie etwa S3 STS –, `POST /`-Anfragen direkt an den Root-Pfad senden. Würde man jede HTTP-Methode auf `/` weiterleiten, würden API-Clients fehlschlagen; die Beschränkung des Redirects auf `GET` schickt Browser zur Konsole, während `POST /`-API-Aufrufe unberührt bleiben.

## Stufe 2: Fail-Closed Basic Auth und `removeHeader: true`

Templates können bestimmte Services als durch HTTP Basic Auth geschützt markieren (`domain.basic_auth`) und dabei auf die Umgebungsvariablen der App für Benutzername und Passwort verweisen.

`withRouteAuth()` erzwingt dabei drei strikte Regeln:

1. **Fail Closed (`ROUTE_AUTH_MISSING`):** Wenn ein Service laut Manifest Basic Auth erfordert und entweder die Benutzername- oder die Passwort-Variable fehlt, wirft die Pipeline einen Fehler, anstatt den Service jemals ungeschützt zu routen.
2. **Geringer bcrypt-Cost-Faktor (`bcryptHasher`):** Traefik verifiziert den bcrypt-Hash bei jeder eingehenden HTTP-Anfrage, weshalb der Cost-Faktor bewusst niedrig gehalten wird, damit Basic Auth nicht zum CPU-Flaschenhals wird.
3. **Zugangsdaten Richtung Upstream entfernen (`removeHeader: true`):** In `generateTraefikDynamic()` validiert jede `basicAuth`-Middleware `HTPASSWD_LINE` (bcrypt-Format `$2a$`/`$2b$`/`$2y$`) und setzt `removeHeader: true`, damit der Basic-Auth-Header des Proxys niemals an den Upstream-Container durchgereicht wird (wo er mit dem eigenen `Authorization`-Header der App kollidieren könnte).

## Stufe 3: Cloudflare-Tunnel-Hosts vom öffentlichen `:80` fernhalten (`servedThroughTunnel`)

Ein häufiger Reverse-Proxy-Fehler bei Cloudflare Tunnels besteht darin, `cloudflared` auf den öffentlichen `web`-Entrypoint (`:80`) von Traefik zeigen zu lassen und den Hostnamen dort auszuliefern.

Das verursacht gleich zwei Probleme auf einmal:

- Jeder, der die echte IP-Adresse des VPS herausfindet, kann `Host: app.example.com` direkt an `:80` senden und **Cloudflare Access sowie die WAF vollständig umgehen**.
- Wenn an `web` weiterhin ein HTTPS-Redirect hängt, trifft die unverschlüsselte HTTP-Anfrage des Cloudflare-Tunnels auf `:80` und landet in einer endlosen Weiterleitungsschleife.

`servedThroughTunnel()` markiert jeden Tunnel-Host mit `{ https: false, tunnel: true }`. In `generateTraefikDynamic()` binden Tunnel-Routen ausschließlich an den **nicht veröffentlichten internen `tunnel`-Entrypoint** von Traefik – niemals an `web`, ohne ACME-`certResolver` und ohne HTTPS-Redirect-Middleware.

## Stufe 4: Isolierte YAML-Datei pro App (`app-<appKey>.yml`)

Schließlich überführt `generateTraefikDynamic()` die validierte Routenliste in eine eigenständige Datei pro App (`traefikAppFileName(traefikAppKey(appId))` -> `app-<12-char-id>.yml`):

- **Keine App-übergreifenden Kollisionen:** Jeder Router-, Service- und Middleware-Name erhält das Präfix `app-<appKey>-` (`app-a1b2c3d4e5f6-0`, `app-a1b2c3d4e5f6-0-auth`, `app-a1b2c3d4e5f6-https-redirect`).
- **Validierung vor dem Schreiben:** Hostnamen (`assertHostname`), Container-Lookup (`ROUTE_SERVICE_UNKNOWN`), Ports (`1..65535`), Pfadpräfixe (`/^\/[A-Za-z0-9._~\-/]*$/`) und doppelte `host + pathPrefix`-Identitäten (`ROUTE_DUPLICATE`) werden allesamt geprüft, bevor auch nur ein einziges Byte YAML geschrieben wird.
- **Container-Namen als Upstreams:** Jeder Service verweist im gemeinsamen Proxy-Netzwerk direkt auf `http://<container>:<port>`. Das Ändern von Domains, Aktivieren von Basic Auth oder Wechseln zu einem Cloudflare Tunnel schreibt daher lediglich `app-<appKey>.yml` neu – Traefik lädt die Konfiguration im laufenden Betrieb ohne Container-Neustarts nach.

## Meine Checkliste für Multi-App-Traefik-Routing mit File-Provider

- [ ] Eine isolierte dynamische YAML-Datei pro App (`app-<key>.yml`) mit eigenen Namespaces für Router-, Service- und Middleware-IDs generieren, statt Nutzer-Container-Labels zu vertrauen
- [ ] Root-Redirects auf `Path('/') && Method('GET')` beschränken, damit `POST /`-API-Endpunkte (wie S3 STS) weiterhin funktionieren
- [ ] Bei fehlenden Basic-Auth-Zugangsdaten für einen geschützten Service per Fail Closed abbrechen und `removeHeader: true` bei `basicAuth`-Middlewares setzen
- [ ] Cloudflare-Tunnel-Hostnamen ausschließlich über einen nicht veröffentlichten internen Entrypoint routen – niemals über das öffentliche `:80` –, um WAF-Bypässe und Weiterleitungsschleifen zu verhindern
- [ ] Die Routen-Generierung als reine Funktionen (`RouteInput[] -> YAML`) modellieren, damit jede Sicherheitsinvariante durch schnelle Unit-Tests abgedeckt ist

Die Verlagerung des Traefik-Routings aus Docker-Labels in eine reine File-Provider-Pipeline pro App verwandelt Reverse-Proxy-Konfiguration von fragilem String-Templating in deterministischen, testbaren Infrastructure-Code.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
