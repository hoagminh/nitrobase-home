---
title: "Warum Docker deine fehlende Konfigurationsdatei stillschweigend in ein leeres Verzeichnis verwandelt"
description: "Fast jeder, der Docker Compose einsetzt, hat sich mindestens einmal an genau dieser Abfolge die Finger verbrannt..."
publishedAt: "2026-12-02"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "linux"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7jhj5tf8miffclirieby.png"
featured: false
draft: false
---

Fast jeder, der Docker Compose einsetzt, hat sich mindestens einmal an genau dieser Abfolge die Finger verbrannt:

```yaml
services:
  clickhouse:
    image: clickhouse/clickhouse-server:24
    volumes:
      - ./clickhouse-init.sh:/docker-entrypoint-initdb.d/init.sh
```

Du vergisst, `clickhouse-init.sh` auf den VPS zu laden oder zu kopieren, bevor du `docker compose up -d` ausführst.

Docker gibt **keinen** „File not found“-Fehler zurück. Stattdessen legt es auf dem Host stillschweigend ein **leeres Verzeichnis** namens `clickhouse-init.sh` an und hängt dieses Verzeichnis per Bind-Mount in den Container ein. Der Container gerät sofort in eine Crash-Loop mit einer kryptischen Fehlermeldung:

```text
/docker-entrypoint-initdb.d/init.sh: Is a directory
```

Schlimmer noch: Sobald Docker dieses leere Verzeichnis auf der Festplatte angelegt hat, schlägt auch dein *nächstes* Deployment fehl, wenn es versucht, die eigentliche Datei `clickhouse-init.sh` an diesen Pfad zu schreiben – solange, bis du das leere Verzeichnis vorher explizit löschst.

Genau in diesen Fehler sind wir bei einem Upstream-Update auf Appwrite 2.4.0 gelaufen (`./clickhouse-init.sh` war im Upstream-Compose als Bind-Mount eingebunden, fehlte aber in der Dateiliste des Templates). Das Problem in **Nitrobase** sauber zu lösen, entwickelte sich zu einer kleinen, überraschend subtilen Validierungspipeline für Bind-Mounts.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Sein Bind-Source-Checker ist keine vollständige Sicherheits-Sandbox für Container-Runtimes; sein Ziel ist enger gefasst: verhindern, dass Docker fehlende Konfigurationsdateien stillschweigend in leere Verzeichnisse verwandelt, Symlink-Path-Escapes innerhalb von App-Volumes blockieren und verwaiste leere Verzeichnisse selbstständig bereinigen, ohne jemals echte Daten zu gefährden.

## 1. Jeden Bind-Mount im App-Ordner klassifizieren

Nicht jeder noch nicht geschriebene Pfad in einer `volumes:`-Liste ist ein Fehler. Eine Compose-Datei mischt Konfigurationsdateien (`./nginx.conf`, `./clickhouse-init.sh`) mit Laufzeit-Datenordnern (`./pb_data`, `./volumes/db/data`), die anfangs leer sein *sollen*.

Nitrobase löst jede Bind-Source innerhalb des App-Verzeichnisses (`templates/bind-sources.ts`) auf und ordnet sie einer von vier Kategorien zu:

| Bind-Source-Kategorie | Wie Nitrobase sie erkennt | Verhalten vor & nach `compose up` |
|---|---|---|
| **Gerenderte Dateien (`required`)** | Dateien, die direkt beim Deployment geschrieben werden (`files`) | **Harte Prüfung:** muss vor und nach `up` als reguläre Datei (`[ -f ]`) existieren (Exit-Code `97`: `BIND_FILE_MISSING_EXIT`) |
| **Deklarierte Laufzeitdaten** | Template-`data_binds` sowie `[backup] paths` / `reset` | Bleiben als von der App verwaltete Verzeichnisse unberührt (werden bei Bedarf mit `mkdir -p` erstellt) |
| **Fehlende Upstream-Dateien** | Nicht geschriebene Bind-Sources, die im Upstream-Template-Repo als Dateien existieren | **Werden bereits zur Render-Zeit abgewiesen** (`TEMPLATE_BIND_SOURCE_MISSING`), noch bevor SSH angefasst wird |
| **Sonstige Pfade mit Dateinamen (`named`)** | Nicht geschriebene, nicht deklarierte Pfade, deren Name wie eine Datei aussieht (`looksLikeFile`) | **Weiche Prüfung:** wird niemals per `mkdir` angelegt; gibt vor `up` eine Warnung aus und **schlägt nach `up` fehl**, falls Docker ein leeres Verzeichnis daraus gemacht hat |

Beachte, warum die **Upstream-Dateiprüfung** (`assertBindSourcesFetched`) nur dann greift, wenn `needsUpstreamListing` `true` zurückgibt: Wenn jede nicht geschriebene Bind-Source ein endungsloser Ordner wie `volumes/db/data` ist, überspringt Nitrobase den zusätzlichen Aufruf für das Upstream-Listing komplett. Sobald jedoch eine wie eine Datei aussieht, prüft es, ob Upstream an diesem Pfad tatsächlich eine Datei mitliefert – so wird ein fehlerhaftes Template-Manifest bereits zur Render-Zeit abgewiesen, statt auf dem VPS des Nutzers abzustürzen.

## 2. Warum `.db` und `.sqlite` bewusst *nicht* als Konfigurationsdateien behandelt werden

Die Heuristik „Soll dieser Pfad eine Datei sein?“ anhand der Dateiendung führt schnell zu Fehlern, wenn man zu großzügig matcht (`config/bind-files.ts`):

- **Eingeschlossen (`BIND_FILE_EXTENSIONS` & `BIND_FILE_NAMES`):** Konfigurationsformate (`conf`, `cfg`, `cnf`, `ini`, `toml`, `yml`, `yaml`, `json`, `xml`, `properties`, `env`, `exs`, `lua`, `tpl`), Startskripte (`sh`, `bash`, `js`, `mjs`, `cjs`, `ts`, `py`, `rb`, `php`, `sql`), TLS/Schlüssel (`pem`, `crt`, `cert`, `key`, `p12`, `pfx`), statische Dokumente (`html`, `txt`) sowie Standarddateien ohne Endung (`Caddyfile`, `Dockerfile`, `htpasswd`, `.htpasswd`).
- **Bewusst ausgeschlossen:** Dateiendungen für Laufzeitdatenbanken und Zustandsdateien (`db`, `sqlite`, `sqlite3`, `rdb`, `aof`, `log`, `lock`, `pid`, `sock`, `bin`, `dat`).

Warum `.db` und `.sqlite` ausschließen? Weil Anwendungen diese Dateien häufig selbst zur Laufzeit anlegen – und mehrere Docker-Images tatsächlich einen *Ordner* mit einem Punkt im Namen wie `./data.db/` erwarten. Das Ausschließen von Laufzeit-Zustandsendungen verhindert Fehlwarnungen und kaputte Deployments, während weiterhin jede fehlende Konfigurationsdatei und jedes fehlende Init-Skript zuverlässig abgefangen wird.

## 3. Zweistufige Symlink-Prüfungen und Selbstheilung ausschließlich mit `rmdir`

Die Validierung von Bind-Mounts auf dem VPS bringt zwei zusätzliche Randfälle mit sich (`apps/commands.ts`):

```text
1. emptyDirsAtFilesScript (before writing rendered files)
        └─ If target file path is a real, non-symlink empty directory:
           rmdir -- "$p"   (NEVER rm -rf! Non-empty dirs stay intact and fail safely)
        v
2. Write rendered files to app folder
        v
3. bindSourcesCheckScript (before compose up)
        ├─ realpath -m == expected path? (if not -> exit 98: symlink escape!)
        ├─ required file -> must pass [ -f ] (else exit 97)
        ├─ named file    -> never mkdir; warn if missing or empty dir
        ├─ data dir      -> mkdir -p if missing
        └─ realpath -e == expected path? (re-verify no symlink created/followed)
        v
4. docker compose up -d
        v
5. bindSourcesCheckScript (after compose up, after: true)
        └─ Any `named` file that is now an empty dir (Docker created it!) -> exit 97
```

Schauen wir uns zwei defensive Details in dieser Shell-Pipeline genauer an:

- **Schutz vor durch Container angelegten Symlinks (`BIND_ESCAPE_EXIT = 98`):** Da ein laufender Container in ein per Bind-Mount eingebundenes Verzeichnis schreiben kann, könnte ein kompromittierter Container eine Pfadkomponente durch einen Symlink ersetzen, der aus dem App-Ordner herauszeigt (etwa auf `/etc` oder die `.env` einer anderen App). Die Prüfung von `realpath -m` *vor* dem Zugriff auf den Pfad und `realpath -e` *danach* stellt sicher, dass Nitrobase niemals einem Symlink außerhalb von `appRoot` folgt.
- **Selbstheilung mit `rmdir`, niemals `rm -rf` (`emptyDirsAtFilesScript`):** Wenn Docker bei einem früheren fehlerhaften Deployment ein leeres Verzeichnis dort angelegt hat, wo `clickhouse-init.sh` hingehört, entfernt Nitrobase es automatisch vor dem Hochladen der echten Datei – und verwendet `rmdir` erst nach der Bestätigung `[ -d ] && [ ! -L ] && realpath -m == path`. Falls dort aus irgendeinem Grund echte Dateien abgelegt wurden, verweigert `rmdir` das Löschen und der Upload bricht lautstark ab, statt Daten zu vernichten.

## Was die Bind-Source-Validierung dennoch nicht abfangen kann

Die Prüfung, ob eine per Bind-Mount eingebundene Konfigurationsdatei als reguläre Datei existiert, bestätigt, dass Docker eine Datei statt eines leeren Verzeichnisses einhängt. Sie kann jedoch weder die *Syntax* innerhalb von `nginx.conf` oder `clickhouse-config.xml` validieren noch Bind-Sources prüfen, die vor der Expansion durch Compose dynamisch über Shell-Variablen (`$VAR`) aufgelöst werden (wobei `resolvedBindSources` die expandierten Pfade vor `up` aus `docker compose config --format json` ausliest).

## Meine Checkliste für Bind-Mount-Dateien in Docker Compose

- Führe `mkdir -p` niemals blind für jeden Bind-Mount-Pfad aus – sonst machst du fehlende Konfigurationsdateien selbst zu Verzeichnissen
- Prüfe vor `docker compose up`, ob gerenderte Konfigurations- und Skript-Bind-Sources als reguläre Dateien (`[ -f ]`) vorliegen
- Schließe Laufzeit-Zustandserweiterungen (`.db`, `.sqlite`, `.sock`, `.pid`, `.log`) aus „Muss eine Datei sein“-Heuristiken aus
- Prüfe `realpath` vor und nach dem Erstellen/Validieren von Bind-Pfaden, damit von Containern beschreibbare Volumes keine Symlinks außerhalb des App-Verzeichnisses einschleusen können
- Bereinige verwaiste leere Verzeichnisse aus früheren fehlgeschlagenen Deployments ausschließlich mit `rmdir` – niemals mit `rm -rf`
- Prüfe Bind-Sources mit Dateinamen *nach* `docker compose up` erneut, um jedes leere Verzeichnis abzufangen, das Docker stillschweigend angelegt hat

Dockers automatisches Anlegen von Verzeichnissen ist praktisch für Daten-Volumes und stillschweigend destruktiv für Konfigurationsdateien. Ein paar Zeilen Klassifizierung sowie `realpath`- und `rmdir`-Prüfungen verwandeln eine kryptische `Is a directory`-Crash-Loop in eine klare Fehlermeldung, noch bevor der Container überhaupt startet.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
