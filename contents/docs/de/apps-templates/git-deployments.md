---
title: Git-Repository-Deployments
description: "Anwendungen aus Git-Branches mit Dockerfile-, Railpack- oder Static-Site-Buildern und Push-Webhooks bauen und bereitstellen."
---

Stellen Sie Ihre eigenen Web-Apps, APIs und statischen Websites direkt aus jedem Git-Repository (GitHub, GitLab, Gitea/Forgejo oder benutzerdefinierte Git-Server) mit automatischen Builds bei Push bereit.

## Unterstützte Builder

Nitrobase kann Ihren Builder bei der Inspektion im Assistenten automatisch erkennen (**Repository prüfen**) oder Sie lassen die Wahl explizit treffen:

| Builder | Standardport | Funktionsweise |
| :--- | :---: | :--- |
| **Dockerfile** | `3000` | Baut das `Dockerfile` in Ihrem Repository mit konfigurierbarem Dockerfile-Pfad, Build-Target und Build-Argumenten. |
| **Railpack** | `3000` | Erkennt Sprache und Framework (Node, Python, Go, PHP, Ruby, Java, Rust usw.) mithilfe von [Railpack](https://railpack.com) (`v0.40.1` + BuildKit-Frontend) und baut ein Produktions-Container-Image ohne erforderliches `Dockerfile`. |
| **Static site** | `80` | Führt Ihren Build-Befehl in einem Build-Container (standardmäßig `node:22-alpine`) aus und stellt den Ausgabeordner mit einem schlanken statischen Webserver (`joseluisq/static-web-server`) bereit. |

## Aus Git bereitstellen

1. Gehen Sie zu **Apps → Neue App → Aus Git-Repository**.
2. Geben Sie Ihre Repository-URL (HTTPS oder SSH) ein. Für private Repositories über SSH kann Nitrobase einen dedizierten **Deploy Key** generieren, den Sie bei Ihrem Git-Host hinterlegen können.
3. Klicken Sie auf **Repository prüfen**, um Branches zu untersuchen und den Builder automatisch zu erkennen.
4. Wählen Sie den Ziel-**Branch**, **Builder**, den freigegebenen Container-Port, Umgebungsvariablen und eine optionale benutzerdefinierte Domain.
5. Klicken Sie auf **Bereitstellen**. Nitrobase klont den Branch in einem isolierten Wegwerf-Container (`alpine/git`), baut das Image über einen dedizierten BuildKit-Builder pro Server (`nitrobase-builder`) mit konfigurierbaren Speicher-/CPU-/Timeout-Limits (Standard `2048 MB` RAM, `2` CPUs, `20 min` Timeout) und rollt den neuen Container mit Health-Checks aus.

## Push-Webhooks (Auto-Deploy bei Push)

Jede Git-App kann einen **Push-Webhook** (`/api/hooks/git/<hookId>`) aktivieren, der GitHub, GitLab, Gitea/Forgejo sowie generische HMAC-signierte Webhooks unterstützt:

- **Debounce:** Schnelle Pushes werden entprellt (`WEBHOOK_DEBOUNCE_MS`, Standard `10s`), sodass nur der neueste Commit gebaut wird.
- **Replay- & Raten-Schutz:** Delivery-IDs werden gegen Replays geprüft (7 Tage TTL) und ratenbegrenzt (`30` Anfragen/Min. pro IP und Hook).
- **Build-Verlauf & Rollback:** Nitrobase behält standardmäßig die letzten `5` erfolgreichen Images pro App (`GIT_KEEP_IMAGES`, konfigurierbar bis `50`), damit Sie schnell zu einem vorherigen Commit zurückkehren können.
- **Cache-Bereinigung:** Der BuildKit-Cache wird nach jedem Build automatisch bereinigt, um innerhalb von `BUILD_CACHE_KEEP_MB` (Standard `4096 MB`) zu bleiben.
