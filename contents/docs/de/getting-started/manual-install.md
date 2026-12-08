---
title: Manuelle Docker-Compose-Installation
description: Nitrobase manuell mit Release-Artefakten oder einem lokalen Git-Checkout über Docker Compose v2 installieren.
---

Wenn Sie vollständige Kontrolle über Ihre Compose-Dateien wünschen oder aus einem lokalen Checkout bauen, können Sie Nitrobase direkt mit Docker Compose v2 ausführen.

## Voraussetzungen

- Docker Engine mit Docker Compose v2 (`docker compose`).
- OpenSSL CLI (`openssl`) zum Generieren zufälliger Geheimnisse.

## Option A: Offizielle Release-Artefakte

Laden Sie in einem leeren Verzeichnis `docker-compose.prod.yml` und `.env.example` aus demselben Release auf [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) herunter:

```bash
mkdir nitrobase && cd nitrobase
VERSION=0.2.0
BASE=https://github.com/AydenGroup/nitrobase/releases/download/v$VERSION
curl -fsSL -o compose.yaml "$BASE/docker-compose.prod.yml"
curl -fsSL -o .env "$BASE/env.example"

for key in ENCRYPTION_KEY SESSION_SECRET POSTGRES_PASSWORD; do
  sed -i.bak "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env
done
sed -i.bak "s|^NITROBASE_VERSION=.*|NITROBASE_VERSION=$VERSION|" .env
rm -f .env.bak && chmod 600 .env

# Für Pre-Releases Pre-Release-Update-Prüfungen aktivieren:
case "$VERSION" in *-*) echo "RELEASE_CHANNEL=prerelease" >> .env ;; esac

docker compose up -d
docker compose logs app | grep "Setup token"
```

## Option B: Aus einem lokalen Git-Checkout bauen

```bash
git clone https://github.com/AydenGroup/nitrobase.git && cd nitrobase
cp .env.example .env
for key in ENCRYPTION_KEY SESSION_SECRET POSTGRES_PASSWORD; do
  sed -i "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env
done
sed -i 's|^NITROBASE_IMAGE=.*|NITROBASE_IMAGE=nitrobase|; s|^NITROBASE_VERSION=.*|NITROBASE_VERSION=local|' .env
chmod 600 .env

docker compose -f docker-compose.prod.yml -f docker-compose.build.yml up -d --build
```

:::caution[ENCRYPTION_KEY sichern]
Speichern Sie `.env` – insbesondere `ENCRYPTION_KEY` – in einem Passwort-Manager außerhalb des Servers. Ohne `ENCRYPTION_KEY` können gespeicherte Zugangsdaten, SSH-Schlüssel und verschlüsselte Backups nicht entschlüsselt werden.
:::

## Zentrale Umgebungsvariablen

Jede in `src/config/server.ts` definierte Laufzeiteinstellung kann in `.env` eingetragen werden (wird über `env_file` in `docker-compose.prod.yml` geladen). Der Server verweigert den Start, wenn ein erforderliches Geheimnis fehlt, kürzer als 32 Zeichen ist oder ein bekannter Platzhalter ist.

| Variable | Erforderlich | Beschreibung |
| :--- | :--- | :--- |
| `DATABASE_URL` | **Ja** | PostgreSQL-Verbindungszeichenfolge (in `docker-compose.prod.yml` automatisch aus `POSTGRES_PASSWORD` erstellt). |
| `ENCRYPTION_KEY` | **Ja** | Mindestens 32 zufällige Zeichen. Verschlüsselt alle Geheimnisse im Ruhezustand (AES-256-GCM + HKDF). |
| `ENCRYPTION_KEY_PREVIOUS` | Nein | Kommagetrennte vorherige Verschlüsselungsschlüssel (neuester zuerst), die nach einer Schlüsselrotation behalten werden, damit ältere Backups wiederherstellbar bleiben. |
| `SESSION_SECRET` | **Ja** | Mindestens 32 zufällige Zeichen. Versiegelt Session-Cookies. |
| `POSTGRES_PASSWORD` | **Ja*** | Wird von `docker-compose.prod.yml` für den gebündelten Container `postgres:16-alpine` verwendet (Hex verwenden). |
| `NITROBASE_VERSION` | **Ja*** | Auszuführendes Image-Tag (z. B. `0.2.0`). Wird bei Upgrades im Panel automatisch aktualisiert. |
| `NITROBASE_IMAGE` | Nein | Panel-Image ohne Tag (Standard `ghcr.io/aydengroup/nitrobase`). |
| `PANEL_BIND` | Nein | Host-Bind-Adresse und Port (Standard `0.0.0.0:3000`). Nach Einrichtung von HTTPS auf `127.0.0.1:3000` setzen. |
| `APP_URL` | Nein | Öffentliche URL des Panels (z. B. `https://panel.example.com`). Session-Cookies werden nur dann als `Secure` markiert, wenn diese mit `https://` beginnt. |
| `TRUST_PROXY` | Nein | Auf `true` setzen, wenn das Panel hinter Traefik oder einem anderen Reverse-Proxy läuft, damit Rate-Limits und Audit-Logs echte Client-IPs sehen (`TRUSTED_PROXY_HOPS`, Standard `1`). |
| `ACME_EMAIL` | Nein | Registrierungs-E-Mail für Let's Encrypt (standardmäßig die E-Mail-Adresse des Administrators). |
| `GITHUB_TOKEN` | Nein | Optionales GitHub-Token zur Erhöhung der API-Rate-Limits beim Auflisten von Vorlagenversionen. |
| `SETUP_TOKEN` | Nein | Einmaliges Token (mind. 16 Zeichen) für die erste Admin-Registrierung oder die Ersteinrichtung per Wiederherstellung. Wenn weggelassen, generiert Nitrobase eines und gibt es in den Logs aus. |
| `RELEASE_CHANNEL` | Nein | `stable` (Standard) oder `prerelease`, um Benachrichtigungen über Beta-/Pre-Release-Upgrades zu erhalten. |

\* Erforderlich bei Verwendung von `docker-compose.prod.yml`.
