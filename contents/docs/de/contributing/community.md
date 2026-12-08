---
title: "Community & Mitwirken"
description: "Wie Sie Fehler melden, Funktionen vorschlagen, Marketplace-Templates beisteuern und die Nitrobase-Lizenz einsehen."
---

Beiträge, Fehlerberichte, Funktionsvorschläge und neue Marketplace-Templates sind herzlich willkommen!

## Möglichkeiten zum Mitwirken

- **GitHub-Repository:** Entdecken Sie den Quellcode und Releases unter [github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase).
- **Issues & Feature Requests:** Melden Sie Fehler oder schlagen Sie Funktionen über [GitHub Issues](https://github.com/AydenGroup/nitrobase/issues) vor.
- **App-Templates:** Um eine neue selbst gehostete App hinzuzufügen, reicht ein Ordner unter `templates/<id>/` mit `template.toml`, `docker-compose.yml` (oder Upstream `source.path`), `logo.svg` und einer Offline-Test-Fixture. Details finden Sie in der Anleitung **Template Specification**.
- **Übersetzungen:** Nitrobase verwendet Lingui (derzeit Englisch und Vietnamesisch). Das Hinzufügen einer neuen Sprache erfordert lediglich das Hinzufügen des entsprechenden Locales und das Übersetzen des JSON-Katalogs.

## Vor dem Eröffnen eines Pull Requests

1. Halten Sie sich bei Commit-Nachrichten an [Conventional Commits](https://www.conventionalcommits.org/).
2. Führen Sie `bun run typecheck`, `bun run check` und `bun run test` aus.
3. Wenn Sie UI- oder Template-Texte hinzugefügt oder geändert haben, führen Sie `bun run i18n:extract` aus, aktualisieren Sie die Übersetzungen und prüfen Sie diese mit `bun run i18n:check`.

## Lizenz

Nitrobase wird unter der **Functional Source License, Version 1.1, ALv2 Future License (`FSL-1.1-ALv2`)** veröffentlicht – kostenlos nutzbar, modifizierbar und selbst hostbar für persönliche, unternehmensinterne oder Kunden-Zwecke (ausgenommen konkurrierende Dienste), mit automatischer Umwandlung in **Apache 2.0** zwei Jahre nach jedem Release.
