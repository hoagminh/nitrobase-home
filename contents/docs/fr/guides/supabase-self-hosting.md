---
title: "Approfondissement : auto-héberger Supabase"
description: Comment Nitrobase déploie, sécurise, sauvegarde et exploite le stack complet Supabase auto-hébergé.
---

Nitrobase offre une prise en charge de premier ordre pour l'auto-hébergement du stack complet **Supabase** directement à partir des versions mensuelles officielles `supabase/supabase` (`v1.YY.MM`), qui épinglent un ensemble testé d'images de conteneurs.

## Ce que Nitrobase provisionne

- **PostgreSQL + pgvector + Supavisor :** Moteur Postgres complet avec extensions et pooling de connexions.
- **Kong API Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions et Supabase Studio.**
- **Zéro secret de démo :** Le fichier `.env.example` en amont fournit des valeurs par défaut, et Nitrobase remplace chaque secret de démo non sécurisé par des valeurs générées cryptographiquement — y compris `POSTGRES_PASSWORD`, `JWT_SECRET`, HS256 `ANON_KEY`/`SERVICE_ROLE_KEY` et les identifiants Studio.
- **Clés API asymétriques ES256 (v1.26.04+) :** Pour Supabase `v1.26.04` et versions ultérieures, Nitrobase génère automatiquement les nouvelles clés `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`), `SUPABASE_SECRET_KEY` (`sb_secret_...`), ES256 `JWT_KEYS`/`JWT_JWKS` et `ANON_KEY_ASYMMETRIC`/`SERVICE_ROLE_KEY_ASYMMETRIC`, et applique `overlay-api-keys.yml` pour activer la vérification JWT asymétrique tout en conservant le fonctionnement des clés héritées.

## Plugin fournisseur Supabase intégré

Le plugin Supabase de Nitrobase ajoute des onglets de gestion dédiés directement sur la page de votre application Supabase :

- **Edge Functions :** Téléversez, modifiez et déploiez des edge functions (jusqu'à `50` fichiers et `1 Mo` par fonction par défaut) et gérez les secrets chiffrés des edge functions (`service-env/functions.env`, mode `0600`, jusqu'à `100` variables). Inclut un testeur d'invocation HTTP via la passerelle API de l'application.
- **SQL Runner :** Exécutez du SQL directement dans le conteneur Postgres (permission `app.database`, délai d'expiration de requête de `30s`, audité).
- **Réparation du stockage :** Vérifiez et réparez par lots les métadonnées des fichiers Storage (`SUPABASE_STORAGE_REPAIR_BATCH=1000`).
- **Sauvegardes :** Dumps de base de données `pg_dumpall` cohérents (effectués après l'arrêt des services d'écriture) combinés avec les volumes de stockage dans une seule archive `.tar.zst`.

## Recommandations de ressources

Un stack Supabase complet consomme généralement **1 à 1,5 Go de RAM** au repos ; un VPS avec **2 Go+ de RAM** (avec swap activé) est donc recommandé.
