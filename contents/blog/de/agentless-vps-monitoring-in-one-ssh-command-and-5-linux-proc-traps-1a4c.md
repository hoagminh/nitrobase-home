---
title: "Agentenloses VPS-Monitoring in einem einzigen SSH-Befehl (und 5 Linux-/proc-Fallen)"
description: "Wenn man Remote-VPS über SSH überwacht, ohne einen eigenen Agent-Daemon zu installieren, sieht die erste Version..."
publishedAt: "2026-12-07"
author: "nitrobase"
category: "engineering"
tags:
  - "linux"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Foi6w6yx2omu6grhd4sf9.png"
featured: false
draft: false
---

Wenn man Remote-VPS über SSH überwacht, ohne einen eigenen Agent-Daemon zu installieren, sieht die erste Version fast immer wie eine Schleife aus Shell-Befehlen aus: ein SSH-Aufruf für `top`, einer für `free`, einer für `df`, einer für `docker ps` und einer für `docker stats`.

Auf einem einzelnen Server im Leerlauf funktioniert das. Bei einer ganzen Server-Flotte mit kurzem Polling-Intervall sorgt das Öffnen von 6 bis 8 SSH-Exec-Kanälen pro Tick jedoch für zusätzliche Latenz, verbraucht auf beiden Seiten CPU und macht partielle Ausfälle zu einem unübersichtlichen Timeout-Handling.

In **Nitrobase** (`src/server/services/monitoring/commands.ts` und `parsers.ts`) führt jeder Monitoring-Tick **einen einzigen SSH-Befehl pro Server** aus – dabei werden `/proc`-Statistiken, Festplattenauslastung, Container-Health, OOM-Flags, Proxy-Netzwerkstatus und Live-Containerauslastung in einem einzigen Round-Trip erfasst, ohne jemals einen Agent zu installieren oder Container-Secrets über das Netzwerk zu ziehen.

So funktioniert der Single-Command-Multiplexer – und das sind fünf subtile Linux- und Docker-Fallen, die deine Messwerte stillschweigend verfälschen, wenn du sie naiv parst.

## 1. Collectors in einen einzigen SSH-Round-Trip multiplexen

`combineCollectorCommands()` kapselt jeden Collector in einer eigenen isolierten Subshell, der ein strukturierter Delimiter (`@@nitrobase-collector <id>`) vorangestellt ist:

```sh
printf '\n@@nitrobase-collector %s\n' server
(
  printf '\n@@nitrobase-section %s\n' stat; head -n 1 /proc/stat
  printf '\n@@nitrobase-section %s\n' loadavg; cat /proc/loadavg
  printf '\n@@nitrobase-section %s\n' meminfo; cat /proc/meminfo
  printf '\n@@nitrobase-section %s\n' netdev; cat /proc/net/dev
  printf '\n@@nitrobase-section %s\n' uptime; cat /proc/uptime
  printf '\n@@nitrobase-section %s\n' df; df -kPT
) 2>/dev/null

printf '\n@@nitrobase-collector %s\n' containers
(
  command -v docker >/dev/null 2>&1 || exit 0
  ids=$(docker ps -aq --no-trunc)
  [ -n "$ids" ] || exit 0
  printf '\n@@nitrobase-section %s\n' inspect; docker inspect --format '...' $ids
  printf '\n@@nitrobase-section %s\n' stats; docker stats --no-stream --no-trunc --format '{{json .}}'
) 2>/dev/null
```

Zwei kleine Details machen diesen Ansatz in der Produktion robust:

- **Subshell-Isolation `( ... ) 2>/dev/null`:** Wenn Docker auf einem frisch eingerichteten VPS noch nicht installiert ist (`command -v docker || exit 0`) oder keine Container laufen (`[ -n "$ids" ] || exit 0`), beendet sich nur diese eine Subshell – die `/proc`-Metriken des Hosts kommen trotzdem vollständig in derselben SSH-Antwort an.
- **Zweistufiges Marker-Parsing (`splitCollectorOutput` + `splitSections`):** Jeder Parser ist pure und defensiv aufgebaut – unbekannte Zeilen werden übersprungen und fehlende Felder werden zu `null`, anstatt eine Exception zu werfen und den gesamten Tick zu verwerfen.

## 2. Fünf Linux-`/proc`-, `df`- und Docker-Fallen, in die naive Parser tappen

`/proc` direkt auszulesen ist deutlich sauberer, als die von der Locale abhängige Ausgabe von `top` oder `free` zu scrapen, doch rohe Kernel-Zähler haben ihre Tücken:

### Falle 1: Doppelzählung von `guest`-CPU-Jiffies in `/proc/stat`

Die erste `cpu `-Zeile in `/proc/stat` enthält bis zu 10 numerische Felder:

```text
user  nice  system  idle  iowait  irq  softirq  steal  [guest  guest_nice]
```

Summierst du alle 10 Felder für `total`, stimmt die CPU-Auslastung auf virtualisierten Hosts nicht – denn Linux **rechnet `guest` und `guest_nice` bereits in `user` und `nice` mit ein**.

`parseCpuStat()` schneidet strikt auf die ersten 8 Spalten zu (`fields.slice(0, 8)`) und berechnet `idle = fields[3] + (fields[4] ?? 0)` (`idle + iowait`). Zwischen zwei Ticks schützt `cpuPercent()` zudem vor Zähler-Resets nach einem Reboot (`if (total <= 0 || idle < 0) return null`).

### Falle 2: `MemFree` statt `MemAvailable` verwenden

Linux nutzt freien RAM aggressiv für Page-Cache und Buffer. Berechnet man `MemTotal - MemFree`, sieht ein völlig gesunder Server schnell so aus, als läge seine RAM-Auslastung bei 95 %.

`parseMeminfo()` berechnet `MemTotal - MemAvailable` (analog zu modernem `free`) und greift nur dann auf `MemFree + Buffers + Cached` zurück, wenn `MemAvailable` auf einem älteren Kernel fehlt.

### Falle 3: Doppelzählung von Docker-Traffic in `/proc/net/dev`

Jedes Paket, das einen Container erreicht, durchläuft die Host-NIC (`eth0`/`ens3`) **und** eine Docker-Bridge (`docker0`/`br-*`) **und** ein `veth*`-Paar. Summiert man einfach jedes Interface in `/proc/net/dev`, wird die zwei- bis dreifache tatsächliche Server-Bandbreite gemeldet.

`parseNetDev()` filtert `ignorePrefixes` (Loopback `lo`, Docker-Bridges und `veth*`-Interfaces) heraus, bevor `rx` (Spalte 0) und `tx` (Spalte 8) summiert werden, und `rate()` gibt `null` zurück, wenn ein Zähler überläuft oder zurückgesetzt wird (`delta < 0`).

### Falle 4: Bind-Mount- und Overlay-Spam in `df`

Auf einem Docker-Host liefert `df -kPT` Pseudo-Dateisysteme (`tmpfs`, `overlay`, `squashfs`), Container-Mounts sowie exakt dasselbe Root-Blockgerät per Bind-Mount unter mehreren Pfaden (etwa `/etc/hosts` oder Container-Volumes).

`parseDf()` verwirft Pseudo-Dateisysteme sowie ignorierte Mount-Präfixe (`isReportedMount()`) und dedupliziert identische zugrundeliegende Dateisysteme – dabei bleibt nur der **kürzeste Mount-Pfad** (z. B. `/`) erhalten, sodass eine volle Festplatte nicht fünf doppelte Alerts auslöst.

### Falle 5: Versehentliches Leaken von Container-Secrets über `docker inspect`

Ein einfaches `docker inspect $ids` liefert bei jedem einzelnen Monitoring-Tick die komplette JSON-Konfiguration jedes Containers zurück – einschließlich `.Config.Env` mit sämtlichen Datenbankpasswörtern, API-Keys und JWT-Secrets auf dem Server.

Stattdessen fragt `INSPECT_FORMAT` **ausschließlich** tabulatorgetrennte Betriebsfelder ab:

```text
{{.Name}}  <app-label>  <service-label>  {{.State.Status}}  {{.State.Health.Status}}
{{.RestartCount}}  <compose-project>  {{.State.OOMKilled}}  {{.State.ExitCode}}
```

Umgebungsvariablen und Secrets der Container verlassen den Remote-VPS während des Monitorings erst gar nicht.

## Meine Checkliste für agentenloses SSH-Monitoring

- [ ] Alle Host- und Container-Collectors pro Server und Tick mithilfe von Subshells `( ... )` und strukturierten Markern in einem einzigen SSH-Befehl bündeln
- [ ] `/proc/stat` auf die ersten 8 Spalten zuschneiden, damit `guest`- / `guest_nice`-Zeit nicht doppelt gezählt wird
- [ ] `MemAvailable` (nicht `MemFree`) aus `/proc/meminfo` verwenden und alle Zähler-Deltas gegen negative Überläufe bzw. Reboots absichern
- [ ] `lo`, Docker-Bridges und `veth*` in `/proc/net/dev` ausschließen und per Bind-Mount eingebundene Geräte in `df -kPT` auf ihren kürzesten Mount-Pfad deduplizieren
- [ ] Eine explizite Allowlist für `docker inspect --format` verwenden, damit `.Config.Env`-Secrets niemals über das Monitoring-Netzwerk übertragen werden

Man braucht auf jedem VPS keinen schwergewichtigen Monitoring-Agent, um zuverlässig CPU-, Speicher-, Festplatten-, Netzwerk- und Container-Health-Daten zu erhalten – es genügt ein gut strukturierter SSH-Befehl mit Parsern, die respektieren, wie Linux seine Zähler tatsächlich meldet.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
