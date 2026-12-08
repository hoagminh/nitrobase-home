---
title: "Speicherziele (S3, R2, B2 & Lokal)"
description: "Konfigurieren Sie Off-Site-Backup-Speicherziele mit rclone für Amazon S3, Cloudflare R2, Backblaze B2 und lokale Server-Ordner."
---

Nitrobase lädt Backups über einen gepinnten `rclone`-Container (`rclone/rclone:1.71.1`) hoch und herunter und unterstützt sowohl Off-Site-Objektspeicher als auch lokale Server-Ordner. Das Speichern von Backups außerhalb des Servers stellt sicher, dass Sie selbst bei einem vollständigen Serververlust wiederherstellen können.

## Unterstützte Ziel-Treiber

| Treiber | Beschreibung | Wichtige Konfigurationsfelder |
| :--- | :--- | :--- |
| **Cloudflare R2** | S3-kompatibler Objektspeicher ohne Egress-Gebühren (empfohlen). | Cloudflare Account ID (32 Hex-Zeichen), Bucket, Prefix (optional), Access Key ID, Secret Access Key. |
| **S3-compatible** | Amazon S3, MinIO, RustFS, Wasabi, DigitalOcean Spaces und weitere S3-APIs. | Endpoint URL, Region (optional), Bucket, Prefix, Access Key ID, Secret Access Key, Path-style URLs (standardmäßig aktiviert), Umschalter für Private/plain-HTTP endpoint. |
| **Backblaze B2** | Native Backblaze B2-API. | Bucket, Prefix (optional), Application Key ID, Application Key. |
| **Server folder (`local`)** | Ordner auf dem Server der App unter `BACKUP_LOCAL_ROOT` (Standard `/var/backups/nitrobase`). | Optionaler Unterordner-Pfad. Einfach für schnelle lokale Rollbacks, geht aber bei Serverausfall verloren – mit einem Off-Site-Ziel kombinieren. |

## Ein Ziel hinzufügen & testen

1. Navigieren Sie zu **Data → Destinations → Add destination** (`destination.manage`-Berechtigung).
2. Wählen Sie einen Treiber und geben Sie die Zugangsdaten ein (alle geheimen Felder werden im Ruhezustand mit AES-256-GCM Format v3 verschlüsselt).
3. Für S3-kompatible Endpunkte ist standardmäßig HTTPS auf einem öffentlichen Host erforderlich (SSRF-Schutz); aktivieren Sie **Private or plain-HTTP endpoint** nur dann, wenn Sie ein privates LAN-/selbstgehostetes S3 (wie MinIO oder RustFS in Ihrem Netzwerk) ansprechen.
4. Klicken Sie auf **Test**, um das Ziel Ende-zu-Ende zu überprüfen: Nitrobase führt drei Prüfungen durch – **Testdatei schreiben**, **zurücklesen** und **löschen** – und meldet spezifische Fehlerkategorien (`auth`, `not_found`, `permission`, `network`, `tls`).
