---
title: "Destinations de stockage (S3, R2, B2 & Local)"
description: "Configurez des destinations de stockage de sauvegarde hors site avec rclone pour Amazon S3, Cloudflare R2, Backblaze B2 et les dossiers locaux du serveur."
---

Nitrobase téléverse et télécharge les sauvegardes via un conteneur `rclone` épinglé (`rclone/rclone:1.71.1`), prenant en charge à la fois le stockage objet hors site et les dossiers locaux du serveur. Stocker les sauvegardes hors site garantit que vous pourrez restaurer même en cas de perte complète d'un serveur.

## Pilotes de destination pris en charge

| Pilote | Description | Champs de configuration clés |
| :--- | :--- | :--- |
| **Cloudflare R2** | Stockage objet compatible S3 sans frais de sortie (recommandé). | Cloudflare Account ID (32 caractères hex), Bucket, Prefix (optionnel), Access Key ID, Secret Access Key. |
| **S3-compatible** | Amazon S3, MinIO, RustFS, Wasabi, DigitalOcean Spaces et autres API S3. | Endpoint URL, Region (optionnel), Bucket, Prefix, Access Key ID, Secret Access Key, Path-style URLs (activé par défaut), bascule Private/plain-HTTP endpoint. |
| **Backblaze B2** | API native Backblaze B2. | Bucket, Prefix (optionnel), Application Key ID, Application Key. |
| **Server folder (`local`)** | Dossier sur le serveur de l'application sous `BACKUP_LOCAL_ROOT` (par défaut `/var/backups/nitrobase`). | Chemin de sous-dossier optionnel. Simple pour des restaurations locales rapides, mais perdu si le serveur tombe en panne — à associer avec une destination hors site. |

## Ajouter et tester une destination

1. Accédez à **Data → Destinations → Add destination** (permission `destination.manage`).
2. Choisissez un pilote et saisissez les identifiants (tous les champs secrets sont chiffrés au repos avec AES-256-GCM Format v3).
3. Pour les points de terminaison compatibles S3, HTTPS sur un hôte public est requis par défaut (protection SSRF) ; n'activez **Private or plain-HTTP endpoint** que lorsque vous ciblez un S3 privé sur réseau local/auto-hébergé (tel que MinIO ou RustFS sur votre réseau).
4. Cliquez sur **Test** pour vérifier la destination de bout en bout : Nitrobase exécute trois vérifications — **Écrire un fichier de test**, **Le relire** et **Le supprimer** — et signale des catégories d'erreurs spécifiques (`auth`, `not_found`, `permission`, `network`, `tls`).
