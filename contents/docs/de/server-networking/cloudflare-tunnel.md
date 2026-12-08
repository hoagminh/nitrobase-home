---
title: Cloudflare Tunnel-Integration
description: "Veröffentlichen Sie Apps ohne offene Ports 80 oder 443 über Cloudflare Tunnel und den isolierten Tunnel-Entrypoint von Traefik."
---

Ein verwalteter Server kann seine Apps über einen [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) veröffentlichen, anstatt die öffentlichen Ports `80` und `443` freizugeben. Nitrobase benötigt lediglich das Tunnel-Connector-Token – es ruft niemals die Cloudflare-API auf und speichert keine Cloudflare-Kontozugangsdaten.

## Einrichtungsschritte

1. Gehen Sie im **Cloudflare Zero Trust**-Dashboard zu **Networks → Tunnels**, erstellen Sie einen remote verwalteten Tunnel (`cloudflared`) und kopieren Sie dessen Connector-Token.
2. Öffnen Sie in Nitrobase **Server → Settings → Cloudflare Tunnel**:
   - Fügen Sie das Connector-Token ein (gespeichert in `/etc/nitrobase/tunnel/cloudflared.env` mit `0600`-Berechtigungen und verschlüsselt in PostgreSQL).
   - Aktivieren Sie den Tunnel.
   - Aktivieren Sie optional den Modus **Tunnel only**, sodass Traefik keine öffentlichen Ports `80`/`443` in der Host-Firewall bindet.
3. Fügen Sie in Cloudflare Zero Trust für jede Domain einen **Public Hostname** hinzu, der auf den folgenden Dienst zeigt:
   ```text
   http://nitrobase-traefik:8081
   ```
4. Markieren Sie die Domain in Nitrobase im Tab **Domains** der App als **Via Cloudflare Tunnel**.

## Netzwerkisolations-Architektur

Nitrobase isoliert den Tunnel-Datenverkehr in einem dedizierten privaten Docker-Netzwerk (`nitrobase-tunnel`, Standard-Subnetz `172.31.254.0/29`), das **nur** von `nitrobase-traefik` (gebunden an `172.31.254.2:8081`) und `nitrobase-cloudflared` gemeinsam genutzt wird:

- App-Container im Netzwerk `nitrobase-network` können den Tunnel-Entrypoint nicht erreichen.
- Über den Tunnel geleitete Domains sind ausschließlich an den privaten Entrypoint `:8081` gebunden, sodass niemand Cloudflare Access oder die WAF umgehen kann, indem Anfragen direkt an die öffentliche IP des Servers auf Port `80`/`443` gesendet werden.
- Nitrobase fragt den internen `/ready`-Metrik-Endpunkt von `cloudflared` ab (`CLOUDFLARED_METRICS_PORT`, Standard `20241`), um den Live-Status des Tunnel-Connectors anzuzeigen.

:::tip[Keine offenen Web-Ports]
Wenn **Tunnel only** aktiviert ist, können Sie die Ports `80` und `443` in Ihrer VPS-Firewall vollständig blockieren – es sind nur ausgehende Verbindungen von `cloudflared` erforderlich.
:::
