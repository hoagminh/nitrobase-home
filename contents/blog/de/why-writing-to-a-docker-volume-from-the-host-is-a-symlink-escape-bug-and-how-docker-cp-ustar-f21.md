---
title: "Warum das Schreiben in ein Docker-Volume vom Host aus ein Symlink-Escape-Bug ist (und wie docker cp + ustar ihn behebt)"
description: "Angenommen, du entwickelst einen Edge-Functions-Editor für selbst gehostetes Supabase. Der Functions-Container..."
publishedAt: "2026-12-10"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "supabase"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F4r9u21tbtq5w0cqht0va.png"
featured: false
draft: false
---

Angenommen, du entwickelst einen Edge-Functions-Editor für selbst gehostetes Supabase. Der Functions-Container mountet `/srv/app/volumes/functions` unter `/home/deno/functions`.

Der einfachste Weg, eine Funktion über deine Control Plane bereitzustellen, besteht darin, sich per SSH auf dem Host anzumelden und die Dateien direkt in `/srv/app/volumes/functions/hello/index.ts` zu schreiben.

Genau diese Abkürzung ist ein klassischer **Container-to-Host-Symlink-Escape**:

1. Da `/home/deno/functions` dem Container gehört, kann Code innerhalb des Containers `hello` durch einen Symlink auf `/etc/cron.d` ersetzen – oder `hello/index.ts` durch einen Symlink auf `/root/.ssh/authorized_keys`.
2. Innerhalb des Containers zeigt dieser Symlink auf kein gefährliches Ziel.
3. Wenn deine hostseitige Control Plane das nächste Mal als `root` Dateien nach `/srv/app/volumes/functions/hello/index.ts` schreibt, **folgt der Host-Kernel dem vom Container platzierten Symlink auf dem Host-Dateisystem.**

In **Nitrobase** (`src/server/services/supabase/edge-functions.ts`) läuft jeder Lese-, Schreib-, Umbenennungs- und Löschvorgang für Edge-Function-Dateien **über den Container** (`docker cp` eines Tar-Archivs über `stdin` und `docker exec` für `rm`/`mv`), niemals direkt über den Host-Volume-Pfad.

So funktioniert das Pattern Ende-zu-Ende.

## 1. Ein deterministisches `ustar`-Tar über `stdin` an `docker cp -` streamen

Anstatt Host-Pfade anzufassen oder bei Binärdateien (Wasm, Bilder, Schriftarten) mit Shell-escapten Heredocs zu hantieren, erzeugt `buildTar()` direkt im Arbeitsspeicher ein minimales POSIX-`ustar`-Archiv:

- **Ausschließlich reguläre Dateien (`type '0'`) und Verzeichnisse (`type '5'`)** – niemals Symlinks, Device Nodes oder FIFOs.
- **Strenge Vorab-Pfadvalidierung (`assertFunctionFiles`):** Jedes Segment muss `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/` entsprechen (keine Dotfiles, kein `..`, normalisierter POSIX-Pfad), die Gesamtanzahl der Dateien sowie die Byte-Größe sind gedeckelt und Datei-gegen-Verzeichnis-Kollisionen (wie das gleichzeitige Hochladen von `utils` und `utils/hash.ts`) werden vorab abgewiesen.
- **Deterministische Ausgabe:** Verzeichnisse werden zuerst in sortierter Reihenfolge ausgegeben, gefolgt von sortierten Dateien, wobei lange Pfade auf die `ustar`-Header-Felder `prefix` (155 Bytes) und `name` (100 Bytes) aufgeteilt werden.

Dieser Tar-Puffer wird über SSH-`stdin` direkt in `docker cp - <container>:<dir>` geleitet. Jeder Symlink innerhalb des Containers wird ausschließlich im eigenen Mount-Namespace des Containers aufgelöst – niemals in dem des Hosts.

## 2. In ein verstecktes Verzeichnis stagen und dann atomar im Container austauschen

Das direkte Entpacken über einen aktiven Funktionsordner hinterlässt halb geschriebene Dateien auf der Festplatte, wenn der Upload mitten im Stream abbricht – und kann einem bereits vorhandenen, als Symlink angelegten Zielordner folgen.

`deployFunctionScript()` entpackt das Tar-Archiv in einen versteckten Staging-Ordner (`.nitrobase-staging-<id>`) und tauscht ihn innerhalb des Containers aus:

```sh
set -e
[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" = true ] || {
  echo "Container is not running" >&2
  exit 96
}
docker cp - "$container:$dir"
docker exec "$container" sh -c 'cd "$1" && rm -rf -- "$2" && mv -T -- "$3" "$2"' \
  sh "$dir" "$name" "$staging"
```

Drei kleine POSIX-Details leisten hier die Hauptarbeit:

- **Versteckte Staging-Verzeichnisse bleiben für Listings unsichtbar:** `eachFolderScript()` iteriert über `for d in ./*/;` (wodurch Dotfiles wie `.nitrobase-staging-*` übersprungen werden) und überspringt Symlinks explizit mit `[ -d "$n" ] && [ ! -L "$n" ]`.
- **`rm -rf -- "$2"` entfernt einen platzierten Symlink selbst:** Hat der Container `$name` durch einen Symlink ersetzt, löscht `rm -rf` den Symlink-Eintrag, ohne ihm zu folgen und sein Ziel zu löschen.
- **`mv -T -- "$3" "$2"` verhindert versehentliches Verschachteln:** Ohne `-T` (`--no-target-directory`) würde `mv`, falls `$2` aus irgendeinem Grund noch als Verzeichnis existierte, den Staging-Ordner *in* `$2/$staging` verschieben, statt `$2` zu ersetzen.

## 3. Defensives Lesen von Tar-Streams (`docker cp <c>:<dir>/. -`)

Das Zurücklesen des Funktions-Quellcodes in den Editor nutzt dieselbe Daemon-Grenze:

```sh
docker cp "$container:$dir/$folder/." - | base64
```

Auf der Control Plane parst `parseTarBytes()` den Stream defensiv:

- Berücksichtigt PAX- (`x`) und GNU-Header (`L`) für lange Dateinamen und entfernt dabei führende `./`.
- **Überspringt Symlinks, Devices, FIFOs und jeden unsicheren Pfad stillschweigend** (und protokolliert sie in `skipped[]`, statt sie einzulesen).
- Erzwingt die Obergrenzen `maxFiles` und `maxBytes` (`FUNCTION_SOURCE_LIMITS`), bevor unbegrenzte Puffer allokiert werden.

Und beim Auflisten von Ordnern in minimalen Containern (Alpine/BusyBox vs. Debian/Ubuntu) vermeidet `eachFolderScript()` das GNU-spezifische `find -printf`, indem es `stat -c %Y "$n" 2>/dev/null || stat -f %m "$n" 2>/dev/null` abfragt.

## Meine Checkliste für das Lesen und Schreiben von Dateien in einem Container-Volume

- Niemals direkt vom Host aus als `root` innerhalb eines dem Container gehörenden Bind-Mounts lesen oder schreiben – ein vom Container platzierter Symlink macht daraus einen Host-Escape
- Schreibvorgänge als `ustar`-Tar über `stdin` an `docker cp - <container>:<dir>` streamen (und Lesevorgänge über `docker cp <container>:<path>/. -`)
- Symlinks, Dotfiles, `..` sowie Datei-/Verzeichnispfad-Kollisionen ablehnen, bevor ein Tar-Archiv erstellt oder akzeptiert wird
- In ein verstecktes Staging-Verzeichnis entpacken und anschließend im Container `rm -rf -- "$target" && mv -T -- "$staging" "$target"` ausführen
- Symlinks (`[ ! -L "$n" ]`) und Dotfiles beim Auflisten von Ordnern im Container überspringen

Die Regel ist einfach: Wenn ein nicht vertrauenswürdiger oder nur teilweise vertrauenswürdiger Container in ein Verzeichnis schreiben kann, lass den eigenen Namespace des Containers jeden Pfad darin auflösen – niemals den Host-Kernel.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
