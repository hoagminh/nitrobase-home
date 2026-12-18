---
title: "Private Docker-APIs über SSH aufrufen, ohne Ports freizugeben oder Secrets in argv preiszugeben"
description: "Angenommen, deine Control Plane verwaltet einen Remote-VPS über SSH und muss einen HTTP-Endpunkt in einem..."
publishedAt: "2026-12-09"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F379khyzkistufjum0yw0.png"
featured: false
draft: false
---

Angenommen, deine Control Plane verwaltet einen Remote-VPS über SSH und muss einen HTTP-Endpunkt in einem laufenden Container aufrufen – etwa um eine Supabase Edge Function aus einer Testkonsole anzustoßen, ein RPC auszuführen oder einen Import zu starten.

Die beiden naheliegenden Ansätze haben jeweils unschöne Nachteile:

1. **Die öffentliche URL aufrufen:** Schlägt fehl, wenn die App noch keine öffentliche Domain hat, hinter Cloudflare Access/WAF liegt oder über eine Firewall geroutet wird, die die IP des Panels blockiert.
2. **`curl -H "Authorization: Bearer $SECRET" -d "$BODY" ...` über SSH ausführen:** Macht jeden API-Key und jeden Payload in der Prozessliste des Remote-Hosts (`ps aux` / `/proc/<pid>/cmdline`) sichtbar, provoziert Shell-Quoting-Bugs und lässt bei einem riesigen Response-Body den Arbeitsspeicher überlaufen.

In **Nitrobase** (`src/server/services/gateway.ts`) verlassen serverseitige HTTP-Aufrufe an das Gateway einer App niemals den verwalteten Host, geben keinen öffentlichen Port frei und schreiben keinen einzigen Header, kein Token und keinen Request-Body in `argv`.

So funktioniert das Wegwerf-Pattern mit `curl -K -`.

## 1. Einen Wegwerf-`curl`-Container im privaten Docker-Netzwerk starten

Anstatt interne Ports auf `0.0.0.0` zu veröffentlichen, startet `gatewayCommand()` einen ephemeren Container, der direkt mit dem privaten Proxy-Netzwerk des Hosts verbunden ist:

```sh
docker run --rm -i \
  --network <proxy-network> \
  <curl-image> \
  -s -S -i --no-progress-meter \
  --max-time <seconds> \
  -w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n' \
  -K - \
  | head -c <maxResponseBytes + 1>
```

Da der Container `<proxy-network>` beitritt, erreicht er `http://<container>:<port><path>` direkt über Docker-DNS – ohne TLS-Umweg, ohne öffentlichen Port, und `--rm` entfernt den Container sofort, sobald der Request abgeschlossen ist.

## 2. URL, Header und Body strikt über `stdin` übergeben (`-K -`)

Das Flag `-K -` weist `curl` an, seine Konfigurationsdatei über `stdin` statt über Kommandozeilenargumente einzulesen.

`curlConfig()` erstellt diese Konfiguration nach strenger Validierung rein im Arbeitsspeicher:

```text
url = "http://app-kong:8000/functions/v1/hello?mode=test"
request = "POST"
header = "Authorization: Bearer eyJ..."
header = "Content-Type: application/json"
data-binary = "{\"name\":\"nitrobase\"}"
```

Jeder Teil wird validiert, *bevor* er serialisiert wird:

- **URL-Bestandteile sind niemals vom Nutzer vorgegebene Hosts:** `gatewayUrl()` validiert `container` gegen `/^[a-z0-9][a-z0-9_.-]*$/`, `port` im Bereich `1..65535`, `path` gegen `/^\/[A-Za-z0-9._~\-/]*$/` (wobei `..` explizit abgelehnt wird) und `query` separat gegen eine prozentkodierte Allowlist.
- **Schutz für Header & NUL-Bytes:** Header-Namen müssen `/^[A-Za-z0-9-]{1,64}$/` entsprechen, Header-Werte dürfen weder `\r` noch `\n` enthalten (was CRLF-Injection blockiert), und `curlConfigString()` lehnt `\0`-NUL-Bytes ab, während `\`, `"`, `\n`, `\r`, `\t` und `\v` escaped werden.
- **Nichts Sensibles in `ps`:** Auf dem Remote-VPS sieht `ps aux` lediglich `curl ... -K -`. Tokens, Cookies und JSON-Payloads wandern ausschließlich über die SSH-stdin-Pipe.

## 3. `stdout` mit `head -c` begrenzen – und Status + Timing nach `stderr` schreiben

Ein fehlerhafter interner Endpunkt kann leicht einen 200-MB-JSON-Blob oder einen endlosen Stream zurückliefern. Das Weiterleiten von `stdout` durch `| head -c <maxResponseBytes + 1>` begrenzt Speicherverbrauch und Bandbreite sauber (durch das `+ 1`-Byte kann `parseGatewayResponse()` `truncated = Buffer.byteLength(stdout, "utf8") > maxResponseBytes` exakt erkennen).

Es gibt jedoch einen Haken: Wenn die `-w`-Write-out-Metadaten von `curl` auf `stdout` landen, **schneidet `head -c` sie ab, sobald eine Antwort gekürzt wird!**

Indem `-w` mit einem eindeutigen Marker nach `stderr` umgeleitet wird:

```text
-w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n'
```

bleibt `stdout` zu 100 % eine reine HTTP-Antwort (`curl -i`-Header + Body), während `stderr` selbst bei abgeschnittenem `stdout` den exakten HTTP-Statuscode und die Gesamtlatenz liefert – und `gatewayError()` entfernt die Marker-Zeile, falls `curl` selbst einen Transportfehler meldet.

## 4. `HTTP/1.1 100 Continue`-Blöcke nicht vergessen

Beim Senden eines `POST`-Bodys mit `curl -i` geben Upstream-Gateways häufig vor der eigentlichen Antwort einen vorläufigen `1xx`-Header-Block aus:

```http
HTTP/1.1 100 Continue

HTTP/1.1 200 OK
Content-Type: application/json

{"ok":true}
```

Ein naiver Parser, der beim ersten `\r\n\r\n` trennt, hält `100 Continue` fälschlicherweise für den finalen Status und behandelt die eigentlichen `200 OK`-Header als Body. `parseGatewayResponse()` iteriert über führende `HTTP/x.y <status>`-Blöcke, bis `status >= 200 || status < 100` gilt, sodass vorläufige `1xx`-Antworten sauber übersprungen werden.

## Meine Checkliste für den Aufruf privater Docker-HTTP-Services über SSH

- Einen Wegwerf-Container mit `docker run --rm -i --network <private-net>` nutzen, statt interne Service-Ports freizugeben
- URL, Methode, Header und `data-binary` per `curl -K -` über `stdin` übergeben, damit Secrets niemals in `argv` oder `ps` auftauchen
- Container-Namen, Port, Pfad (kein `..`), Query, Header-Namen/-Werte (kein `\r`/`\n`) sowie NUL-Bytes validieren, bevor die curl-Konfiguration geschrieben wird
- `stdout` mit `head -c <max + 1>` begrenzen und `-w '%{stderr}<marker>%{http_code} %{time_total}\n'` ausgeben, damit beim Abschneiden weder Status noch Timing verloren gehen
- Führende `1xx`-Header-Blöcke (`100 Continue`) beim Parsen der `curl -i`-Ausgabe überspringen

Die Ausführung von `curl -K -` in einem ephemeren Container im privaten Netzwerk macht aus einem unübersichtlichen, Secrets preisgebenden SSH-Einzeiler einen begrenzten, nachvollziehbaren internen Gateway-Aufruf ohne einen einzigen freigegebenen Port.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
