---
title: "Reverse Proxy & Vertrauenswürdige Header"
description: "Konfiguration von TRUST_PROXY, TRUSTED_PROXY_HOPS, APP_URL und HSTS-Sicherheitsheadern hinter Traefik oder Cloudflare."
---

Wenn Nitrobase hinter einem Reverse Proxy läuft – etwa der eigenen Traefik-v3-Panel-Route, einem externen Proxy oder Cloudflare – stammen eingehende TCP-Verbindungen vom Proxy und nicht direkt vom Endbenutzer.

## `TRUST_PROXY` und `TRUSTED_PROXY_HOPS` konfigurieren

Damit Anmelde-Rate-Limiting, API-Rate-Limits, Audit-Logs und Sicherheitswarnungen (`security.new_login`) die tatsächliche Client-IP-Adresse erfassen:

```bash
APP_URL=https://panel.example.com
TRUST_PROXY=true
TRUSTED_PROXY_HOPS=1
```

- **`TRUST_PROXY` (Standard `false`):** Aktivieren Sie dies nur, wenn **jede** Anfrage an Nitrobase über einen vertrauenswürdigen Reverse Proxy eintrifft (z. B. nach dem Setzen von `PANEL_BIND=127.0.0.1:3000`). Bei offenem direktem Zugriff könnten Clients `X-Forwarded-For` fälschen.
- **`TRUSTED_PROXY_HOPS` (Standard `1`, Bereich `1–5`):** Die Anzahl der vertrauenswürdigen Proxys vor Nitrobase, die Einträge an `X-Forwarded-For` anhängen. Nitrobase liest die IP entsprechend viele Einträge von **rechts** aus und ignoriert alles weiter links, was vom Client gesendet wurde.
  - Nur hinter der eigenen Traefik-Panel-Route von Nitrobase: `TRUSTED_PROXY_HOPS=1`.
  - Hinter Cloudflare + Traefik: `TRUSTED_PROXY_HOPS=2`.
- **`APP_URL`:** Auf die öffentliche `https://`-URL Ihres Panels setzen. Nitrobase markiert Session-Cookies nur dann als `Secure`, wenn `APP_URL` mit `https://` beginnt, und verwendet die URL für absolute Links in Einladungs-URLs, Benachrichtigungen und der OpenAPI-Server-URL.

## Sicherheitsheader-Middleware (Traefik)

Nitrobase verwaltet eine gemeinsame `secure-headers`-Middleware in `/etc/nitrobase/traefik/dynamic/middlewares.yml` für geroutete Apps, einschließlich HTTP Strict Transport Security (HSTS):

- `TRAEFIK_HSTS_SECONDS` (Standard `31536000` — 1 Jahr)
- `TRAEFIK_HSTS_PRELOAD` (Standard `true`; auf `false` setzen, falls App-Domains in Zukunft unverschlüsseltes HTTP benötigen könnten, da Einträge in Browser-HSTS-Preload-Listen schwer rückgängig zu machen sind)
