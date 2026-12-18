---
title: "Warum das Schließen eines SSH-Kanals den darin laufenden Befehl nicht beendet"
description: "Wenn man ein selbst gehostetes PaaS entwickelt, läuft fast alles Wichtige über SSH. Docker-Bootstrapping..."
publishedAt: "2026-11-23"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "ssh"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F77huezqmh11sc4nwygf4.png"
featured: false
draft: false
---

Wenn man ein selbst gehostetes PaaS entwickelt, läuft fast alles Wichtige über SSH.

Docker-Bootstrapping. Eine Compose-Datei hochladen. Ein Backup-Archiv streamen. Einen Build abbrechen, der zu lange dauert.

Am Anfang ist es verlockend, `ssh2` einfach in eine kleine Hilfsfunktion zu verpacken:

```ts
conn.exec(command, (err, stream) => {
  // collect stdout and stderr
});
```

Diese Abstraktion trägt so lange, bis ein Nutzer zum ersten Mal während eines langsamen `docker compose build` auf **Abbrechen** klickt, ein Befehl in einem defekten Container hängen bleibt oder ein Schreibvorgang auf ein per Symlink verknüpftes Verzeichnis auf dem Zielhost trifft.

Das Schließen des SSH-Kanals stoppt den entfernten Prozessbaum nicht zwangsläufig.

Genau diese Probleme haben den **SSH-Executor und die Skripte für verwaltete Dateien** in Nitrobase geprägt.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Die SSH-Automatisierung verlässt sich weiterhin auf vertrauenswürdige Server-Zugangsdaten und das Verhalten des Betriebssystems; daher konzentriert sich der Executor darauf, Abbrüche, Host-Verifizierung und Schreibvorgänge auf entfernten Systemen vorhersehbar zu machen, statt so zu tun, als wäre SSH eine Sandbox.

## OpenSSH beachtet Kanal-Signale nicht immer

Das SSH-Protokoll enthält eine `signal`-Nachricht, mit der ein Client den Server bitten kann, `SIGTERM` oder `SIGKILL` an den im Kanal laufenden Befehl zu senden.

In der Praxis hat dieser Mechanismus jedoch zwei Haken:

1. **OpenSSH lehnt Signal-Anfragen auf Kanalebene bei `root`-Sitzungen ab** ("requires privilege separation") oder ignoriert sie je nach Serverkonfiguration und Subsystem.
2. **Das Schließen des Client-Streams lässt Enkelprozesse weiterlaufen**, wenn eine Shell einen Build, `docker` oder eine Backup-Pipeline ohne Koordination der Prozessgruppe gestartet hat.

Wenn das Panel "Job abgebrochen" meldet, während `docker build` auf dem VPS noch zehn Minuten lang weiter CPU und Speicherplatz verbraucht, sind Control Plane und Server nicht mehr synchron.

## Den Befehl markieren, damit ein anderer Kanal den Prozessbaum findet

Nitrobase geht entfernte Timeouts und Abbrüche in `withRemoteTimeout()` und `SshExecutor` von zwei Seiten an:

```text
Channel 1 (command):
  exec timeout --kill-after=10s 300s sh -c ': nitrobase-job-<tag>; <command>'

Cancel / Timeout fires:
  |
  +--> Channel 2 (signal): pkill -TERM -f nitrobase-job-<tag>
  |       |
  |       +--> grace period expires? --> pkill -KILL -f nitrobase-job-<tag>
  |
  +--> stream.resume() if paused for backpressure
```

Drei kleine Details machen das in der Praxis zuverlässig:

1. **GNU `timeout` in der Shell:** Das Umschließen des Befehls mit `timeout --kill-after=10s` platziert den Job in einer Prozessgruppe, die Kindprozesse sauber signalisiert, sobald die Frist abläuft – mit einem lokalen Puffer-Timer als Fallback, falls `timeout` auf dem Host fehlt.
2. **Ein harmloser `argv`-Marker (`: nitrobase-job-<tag>;`):** Das Doppelpunkt-Builtin in POSIX-`sh` ist ein No-op, dennoch bleibt das Tag in den Prozessargumenten von `sh -c` eingebettet. Bricht ein Nutzer den Job ab, öffnet Nitrobase einen zweiten Kanal über dieselbe SSH-Verbindung und führt `pkill -TERM -f` (und nach einer Schonfrist `KILL`) gezielt für das eindeutige Tag genau dieses Laufs aus.
3. **Pausierte Streams beim Abbruch wieder freigeben:** Beim Streamen großer binärer Ausgaben wie Backups kann Backpressure den SSH-Kanal pausieren (`stream.pause()`). Bei einem Abbruch ruft `SshExecutor` `channel.resume()` auf, damit ein blockierter schreibender Prozess auf dem Zielsystem beim Eintreffen von `SIGTERM` nicht auf volle Puffer wartend hängen bleibt.

Die Shell-Argumente selbst bleiben POSIX-konform gequotet (`shellQuote`), und Job-Tags werden strikt validiert (`[a-z0-9]{8,32}`), sodass der Marker niemals zu einem weiteren Befehl expandieren kann.

## Dateien auf entfernten Systemen schreiben, ohne Symlinks zu folgen

Das Hochladen einer `.env`- oder `compose.yml`-Datei über SSH wird oft so umgesetzt:

```sh
cat > /etc/nitrobase/apps/my-app/compose.yml
```

Das geht auf drei Arten stillschweigend schief:

- Wenn ein übergeordnetes Verzeichnis oder die Zieldatei durch einen Symlink ersetzt wurde, der auf `/etc/passwd` oder das Verzeichnis einer anderen Anwendung zeigt, folgt `cat >` dem Symlink und überschreibt das Ziel außerhalb von `/etc/nitrobase`.
- Wenn die SSH-Verbindung mitten im Stream abbricht, bleibt die Zieldatei halb geschrieben zurück.
- Führende oder nachfolgende Leerzeichen in gelesenen Dateien gehen verloren, wenn man einfach `.trim()` auf die `stdout`-Ausgabe des Befehls anwendet.

Nitrobase lädt und liest verwaltete Dateien über `managedWriteScript()` und `managedReadScript()`, die strikt auf `/etc/nitrobase/` beschränkt sind:

```text
stdin bytes
    |
    v
1. assertManagedPath()        reject "..", relative paths, outside /etc/nitrobase/
    |
    v
2. realpath -m "$dir"         refuse if any parent component is a symlink
    |
    v
3. mkdir -p && realpath -e    re-verify resolved directory still matches
    |
    v
4. mktemp -> cat -> chmod     write safely to a temp file in the same dir
    |
    v
5. mv -fT "$tmp" "$target"    atomic swap; -T replaces target symlink instead of following
```

Schauen wir uns Schritt 5 (`mv -fT`) genauer an: Ohne `-T` verschiebt `mv` die temporäre Datei *in* das Zielverzeichnis, falls `$target` zufällig ein Symlink auf ein Verzeichnis ist, statt den Pfad selbst zu ersetzen. Und beim Lesen prüft `managedReadScript()`, ob `realpath -e` dem Pfad entspricht, überprüft `-f` (reguläre Datei) und gibt `base64` aus, sodass jeder abschließende Zeilenumbruch das Trimmen von `stdout` unbeschadet übersteht.

## Host-Key-Verifizierung ist nicht `() => true`

Viele SSH-Client-Beispiele enthalten eine fatale Abkürzung:

```ts
// Silent MITM vulnerability
hostVerifier: () => true
```

Das Deaktivieren von Host-Key-Prüfungen macht jedes automatisierte Deployment zu einer unauthentifizierten Verbindung, die anfällig für Man-in-the-Middle-Angriffe ist — selbst dann, wenn der VPS sauber mit einer brandneuen Identität neu provisioniert wurde, deren Prüfung der Administrator eigentlich erwartet.

Nitrobase nutzt **Trust On First Use (TOFU)** über `openClient()`:

- Bei der allerersten Verbindung zu einem neuen Server (`expected` nicht vorhanden) berechnet `hostVerifier` den SHA-256-Fingerprint und speichert ihn über `onFirstSeen`, *bevor* die Verbindung als bereit aufgelöst wird.
- Jeder nachfolgende Befehl, Test oder jede Shell-Sitzung vergleicht den beobachteten Schlüssel mit dem gespeicherten Fingerprint.
- Wenn sich der Schlüssel eines VPS unerwartet ändert, wirft Nitrobase einen `HostKeyMismatchError` und lehnt die Verbindung ab, statt dem neuen Schlüssel stillschweigend zu vertrauen.

## Eine SSH-Verbindung pro Job, mit sauberem UTF-8 und Flow-Control

Für jeden kleinen `docker inspect`- oder `mkdir`-Aufruf einen neuen SSH-TCP-Handshake und Schlüsselaustausch durchzuführen, verlangsamt Deployments und löst bei OpenSSH das `MaxStartups`-Rate-Limit aus.

`SshExecutor` öffnet bei Bedarf genau eine SSH-Verbindung pro Job, nutzt sie über mehrere Kanäle hinweg (`exec`, `upload`, `readFile`), verwirft das gecachte Promise bei `close` sofort, damit sich der nächste Schritt bei Verbindungsabbruch neu verbindet, und kombiniert jeden Stream mit:

- **`StringDecoder("utf8")`:** Verhindert, dass Multibyte-UTF-8-Zeichen in Logs über TCP-Paketgrenzen hinweg in Ersetzungszeichen aufgespalten werden.
- **Expliziter Flusskontrolle (`onFlowControl`):** Stellt Aufrufern wie Streaming-Backups `pause()`- und `resume()`-Hooks bereit, sodass der Speicherverbrauch konstant niedrig bleibt, wenn das S3- oder Datenträger-Ziel langsamer ist als die Netzwerkschnittstelle des VPS.

## Was ein SSH-Executor weiterhin voraussetzt

Ein Executor garantiert, wie Nitrobase Befehle sendet, sie abbricht, Dateien unter `/etc/nitrobase` schreibt und Host-Keys prüft.

Er schränkt nicht ein, welche Befehle nach der Authentifizierung als SSH-Benutzer zulässig sind — kompromittiert ein Angreifer die Datenbank der Control Plane samt Verschlüsselungsschlüssel oder besitzt bereits Root-Rechte auf dem VPS, können weder Host-Key-Pinning noch `managedWriteScript` einen gezielten Missbrauch verhindern. Die Sicherheit auf dieser Ebene hängt weiterhin vom Schutz der Control Plane und der VPS-Zugangsdaten ab.

## Meine Checkliste für das Ausführen entfernter Befehle über SSH

Bevor ich mich in der Produktion auf eine automatisierte SSH-Ausführungsschicht verlasse, prüfe ich diese Randfälle:

- Werden Host-Keys gegen einen gespeicherten SHA-256-Fingerprint geprüft, statt jeden Schlüssel zu akzeptieren?
- Beendet der Job-Abbruch auch Enkelprozesse auf dem VPS, statt nur den lokalen Socket zu schließen?
- Gibt es ein Fallback-Timeout direkt auf dem entfernten Host, falls die Netzwerkverbindung mitten im Befehl abbricht?
- Werden Pfade auf dem Zielsystem normalisiert und mit `realpath` geprüft, um Ausbrüche über Symlinks zu verhindern?
- Werden Schreibvorgänge auf entfernten Systemen zunächst in eine temporäre Datei geschrieben und dann atomar mit `mv -T` ausgetauscht?
- Bieten lange Binär-Streams Backpressure über `pause()` / `resume()`, damit große Backups auf dem Server keinen OOM-Absturz verursachen?
- Werden UTF-8-Log-Streams über Paketgrenzen hinweg mit einem zustandsbehafteten Decoder dekodiert?

`conn.exec("docker compose up -d")` auszuführen funktioniert am ersten Tag. Der Umgang mit Timeouts, Symlinks, Abbrüchen und MITM-Schutz ist das, was aus einem SSH-Wrapper echte Infrastruktur-Software macht.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
