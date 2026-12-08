---
title: "Cloud Sync (Supabase et Appwrite)"
description: Importer des projets depuis et exporter des applications vers Supabase Cloud et Appwrite Cloud avec vérification TLS et contrôles préalables.
---

Le moteur **Cloud Sync** de Nitrobase prend en charge les **importations** ponctuelles (cloud → auto-hébergé) et les **exportations** (auto-hébergé → projet cloud vide) pour **Supabase Cloud** et **Appwrite Cloud**.

## Supabase Cloud Sync

### 1. Configurer les certificats CA racines (TLS `verify-full`)

Nitrobase se connecte au pooler de session de Supabase avec `sslmode=verify-full`. Placez les certificats CA racines de Supabase (`prod-ca-2021.crt` et `prod-ca-2025.crt` depuis [`supabase/cli`](https://github.com/supabase/cli)) dans `certs/supabase-root-ca.pem`, faites pointer `CLOUD_SYNC_SUPABASE_CA_FILE` vers votre bundle CA, ou collez un certificat PEM supplémentaire dans le formulaire de connexion.

### 2. Ajouter une connexion cloud

Allez dans **Paramètres → Connexions cloud → Ajouter une connexion** et sélectionnez **Supabase** :

- **Référence du projet :** La référence à 20 lettres issue de `https://<reference>.supabase.co`.
- **Jeton d'accès personnel :** Depuis Supabase Account → Access tokens (lit les métadonnées du projet, les paramètres du pooler et les edge functions via l'API Management).
- **Mot de passe de la base de données :** Depuis Project Settings → Database.
- **ID de clé d'accès S3 Storage et secret (optionnel) :** Depuis Project Settings → Storage → S3 access keys (requis pour copier les fichiers Storage via `rclone`).
- **Hôte du pooler (optionnel) :** Détecté automatiquement à partir des paramètres du pooler de session du projet s'il est laissé vide.

Cliquez sur **Tester la connexion** pour vérifier l'accès à l'API Management, à la base de données (pooler) et au Storage (S3).

### 3. Importer ou Exporter

- **Importer :** Allez dans **Applications → Nouvelle application → Importer depuis Supabase Cloud** (permission `app.sync`). Nitrobase exécute un contrôle préalable (comptage des tables, lignes, buckets, fonctions, compatibilité de version Postgres et vérification d'un espace disque libre ≥ `2,5×` la taille totale), déploie une nouvelle application Supabase auto-hébergée et copie :
  - **Base de données** (à l'aide d'une image cliente Postgres de version majeure correspondante incluant le correctif CVE-2025-8714 `\restrict`)
  - **Fichiers Storage** (transferts `rclone` parallèles)
  - **Edge Functions**
  - **Tâches pg_cron :** Recréées à l'état `paused` par défaut (`CLOUD_SYNC_CRON_JOBS=paused`) afin d'éviter d'appeler d'anciennes URL par accident, ou choisissez `active` / `skip`.
- **Exporter :** Depuis l'onglet **Cloud Sync** d'une application Supabase auto-hébergée existante, exportez la base de données, les fichiers Storage et les edge functions vers un projet Supabase hébergé vide (avec la possibilité d'arrêter les écritures pendant la copie pour obtenir un instantané exact).

## Appwrite Cloud Sync

Sous **Paramètres → Connexions cloud**, vous pouvez également connecter un projet **Appwrite Cloud** (`https://<region>.cloud.appwrite.io/v1`, ID du projet et une clé API temporaire à portée limitée) pour :

- **Importer depuis Appwrite Cloud :** Crée une application Appwrite auto-hébergée avec le **même ID de projet** (afin que les applications clientes n'aient qu'à changer le point de terminaison) et migre **les utilisateurs et équipes**, **les bases de données**, **les fichiers Storage**, **les paramètres et variables de fonctions** ainsi que **les plateformes**.
- **Exporter vers Appwrite Cloud :** Exporte ces mêmes ressources vers un projet Appwrite Cloud vide (nécessite les portées `migrations.read` et `migrations.write` sur la clé API cloud).
