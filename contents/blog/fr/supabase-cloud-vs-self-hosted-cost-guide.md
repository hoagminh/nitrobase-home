---
title: "Coût Supabase Cloud vs Auto-hébergé (2026) : Calculs réels par charge & Guide de migration"
description: "Analyse honnête des coûts entre Supabase Cloud (Pro, Team, add-ons Compute, Egress, PITR) et Supabase auto-hébergé sur un VPS à 10–48 $/mois — incluant les coûts cachés et un playbook de migration sûr avec Nitrobase Cloud Sync."
publishedAt: "2026-12-22"
author: "nitrobase"
category: "engineering"
tags:
  - "supabase"
  - "self-hosting"
  - "vps"
  - "cloud-cost"
  - "migration"
  - "postgresql"
coverImage: "/uploads/blog-supabase-cloud-vs-self-hosted-cost-cover.jpg"
featured: true
draft: false
---

**En bref (TL;DR) :** Pour un MVP unique à faible trafic sur Supabase Cloud Pro (25 $/mois de base avec un crédit Compute de 10 $), l'offre managée reste souvent plus rentable une fois le temps d'ingénierie pris en compte. L'équation bascule dès que vous ajoutez des add-ons Dedicated Compute (60–210+ $/mois par projet), des environnements staging séparés, un egress non mis en cache élevé (0,09 $/Go) ou le plan Team (599 $/mois). À ce stade, un VPS à 10–48 $/mois piloté par Nitrobase (plus ~2–10 $/mois de sauvegardes externes S3 ou R2) absorbe plusieurs piles de production à coût matériel fixe.

La plupart des comparaisons sur le coût de Supabase auto-hébergé vs Cloud tombent dans l'un de ces deux excès : des posts affirmant que *« l'auto-hébergement coûte 90 % moins cher »* en oubliant sauvegardes, SMTP et temps d'exploitation, ou des simulateurs cloud qui minimisent la vitesse à laquelle les add-ons Compute par projet et l'egress s'accumulent en production.

Vous trouverez ci-dessous les calculs ligne par ligne sur quatre profils courants, les coûts annexes à prévoir en auto-hébergement, ce qu'un VPS unique ne remplace pas, et la procédure de migration depuis Supabase Cloud avec [Supabase Cloud Sync de Nitrobase](/fr/docs/guides/supabase-cloud-sync).

## Comparatif réel des coûts : Supabase Cloud vs VPS auto-hébergé

*Les calculs reposent sur les tarifs publics en décembre 2026 ([Tarifs Supabase](https://supabase.com/pricing), [Hetzner Cloud](https://www.hetzner.com/cloud), [DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets)). Supabase Pro (25 $/mois) et Team (599 $/mois) incluent un crédit Compute de 10 $/mois par organisation, 8 Go de disque base de données par projet (0,125 $/Go au-delà), 100 Go de stockage fichiers (0,0213 $/Go au-delà) et 250 Go d'egress non mis en cache (0,09 $/Go au-delà). Les tarifs Hetzner UE s'entendent hors TVA sur la base des taux EUR/USD courants ; les nœuds Hetzner US sont plus chers avec moins de bande passante incluse.*

| Profil de charge | Calcul mensuel Supabase Cloud | Calcul mensuel VPS + Nitrobase | Verdict |
| --- | --- | --- | --- |
| **1. MVP unique / Projet perso**<br>1 app, 2 Go RAM, 10 Go BDD, 20 Go Storage, 100 Go egress | **~30,25 $/mois**<br>Pro (25 $) + Compute Small (15 $) − 10 $ crédit + 2 Go disque (0,25 $) | **~12–26 $/mois**<br>Hetzner EU CPX21 4 Go (~10–11 $) ou DO 4 Go (24 $) + sauvegardes R2/B2 (~1–2 $) | **Restez sur le Cloud**, sauf si vous hébergez 2+ projets ou souhaitez le contrôle complet du VPS |
| **2. SaaS en croissance**<br>1 prod (4 Go Dédié) + 1 staging (Micro), 40 Go BDD, 80 Go Storage, 400 Go egress non caché | **~102,50 $/mois** *(~202,50 $/mois avec PITR 7 jours)*<br>Pro (25 $) + Medium (60 $) + Micro (10 $) − 10 $ crédit + 32 Go disque (4 $) + 150 Go egress (13,50 $) | **~21–73 $/mois**<br>Hetzner EU CPX31 8 Go (~19–22 $) ou DO 8 Go (48 $) + sauvegardes R2/B2 (~2–5 $) + SMTP (0–20 $) | **L'auto-hébergement devient rentable**, surtout si l'egress ou les environnements staging augmentent |
| **3. Agence / Studio multi-projets**<br>3 apps prod (2× 4 Go + 1× 8 Go), 100 Go BDD total, 250 Go Storage, 1 To egress non caché | **~325 $/mois** *(sans PITR)*<br>Pro (25 $) + 2× Medium (120 $) + Large (110 $) − 10 $ crédit + 76 Go disque (9,50 $) + 150 Go stockage (3,20 $) + 750 Go egress (67,50 $) | **~60–75 $/mois**<br>2× Hetzner EU CPX31 ou 1× VPS 16 Go (~35–45 $) + sauvegardes R2/B2 (~5–10 $) + SMTP (20 $) | **Avantage net à l'auto-hébergement.** Le matériel fixe absorbe plusieurs piles et des téraoctets de trafic |
| **4. Entreprise régulée / SOC2**<br>SOC2 Type II, SAML SSO, 8 Go CPU Dédié, PITR 7 jours | **~799+ $/mois**<br>Team (599 $) + Large (110 $) − 10 $ crédit + PITR 7 jours (100 $) | **Coût VPS + conformité & astreinte SRE**<br>Matériel ~25–65 $/mois, mais audits, SSO et astreinte 24/7 coûtent bien davantage | **Restez sur Supabase Team**, sauf si vous exploitez déjà une infrastructure auditée SOC2/ISO |

### Les trois postes qui font grimper la facture Supabase Cloud

Trois mécanismes de facturation surprennent souvent les équipes en phase de montée en charge :

1. **Dedicated Compute par projet :** Le crédit de 10 $ couvre une seule instance Micro à CPU partagé (1 Go RAM). Passer une base de production sur CPU dédié démarre à Medium (60 $/mois) ou Large (110 $/mois) par projet, et ajouter un projet de staging facture une seconde instance Compute.
2. **Egress non mis en cache (0,09 $/Go) :** Trafic base de données, requêtes API, Auth, Edge Functions et téléchargements Storage hors cache partagent le quota de 250 Go. Servir 1 To d'egress non caché ajoute 67,50 $/mois de dépassement, alors que la plupart des VPS à 10–48 $/mois incluent 4 To à 20 To de transfert mensuel.
3. **Point-in-Time Recovery (PITR) & Plan Team :** Activer le PITR sur 7 jours ajoute ~100 $/mois (0,137 $/heure), et passer au plan Team pour SSO/SOC2 fait passer l'abonnement de base de 25 $ à 599 $/mois. Les add-ons Compute et PITR ne sont pas plafonnés par le Spend Cap par défaut du plan Pro.

## Les coûts cachés de l'auto-hébergement Supabase

Comparer une facture cloud de 100 $ à un VPS à 12 $ oublie les services périphériques que vous devrez quand même payer. En auto-hébergement, prévoyez quatre postes complémentaires :

| Poste caché | Coût mensuel réaliste | Pourquoi c'est indispensable |
| --- | --- | --- |
| **Stockage de sauvegardes hors VPS (S3 / R2 / B2)** | **1–10 $/mois** | Une sauvegarde sur le même VPS disparaît avec le serveur. Cloudflare R2 (0,015 $/Go, egress gratuit) ou Backblaze B2 (0,006 $/Go) conservent vos archives `.tar.zst` chiffrées hors site. |
| **E-mails transactionnels (SMTP)** | **0–20 $/mois** | GoTrue Auth auto-hébergé exige un relais SMTP fiable (Resend, Postmark, AWS SES) pour les inscriptions, liens magiques et réinitialisations. N'envoyez jamais d'e-mails Auth directement depuis l'IP d'un VPS. |
| **Empreinte du panneau & monitoring** | **0 $ licence** (Nitrobase est gratuit à auto-héberger) + marge RAM | Faire tourner Nitrobase et une pile Supabase complète sur le même hôte demande 4 Go de RAM en production (2 Go RAM + 2 Go swap conviennent pour du staging). |
| **Temps d'ingénierie & maintenance** | **1–3 heures/mois** (avec automatisation) | Mises à jour de sécurité OS, hygiène pare-feu, suivi des rapports Restore Drill et planification des montées de version Postgres restent sous votre responsabilité. |

:::note[Pourquoi l'outillage opérationnel change le coût total (TCO)]
L'auto-hébergement brut avec Docker Compose échoue souvent au test du TCO, car les ingénieurs passent leurs week-ends à réparer des scripts `pg_dump`, des rotations `.env` cassées ou des certificats TLS expirés. Les PaaS généralistes comme Coolify et Dokploy facilitent le déploiement d'applications. Nitrobase se concentre sur l'exploitation sûre de backends auto-hébergés : versions Supabase épinglées (`v1.YY.MM`), orchestration de sauvegardes cohérentes, [Restore Drills automatisés](/fr/docs/backup-recovery/restore-drills) et gestion de secrets AES-256-GCM maintiennent la maintenance mensuelle à un niveau bas. Consultez le comparatif complet dans [Nitrobase vs Coolify vs Dokploy pour auto-héberger Supabase](/fr/blog/nitrobase-vs-coolify-vs-dokploy-supabase).
:::

## Ce que l'auto-hébergement (et Nitrobase) ne remplace pas

Avant de quitter Supabase Cloud, listez clairement les garanties managées que vous cédez :

- **Point-in-Time Recovery (PITR) continu basé sur les WAL :** Nitrobase réalise des sauvegardes par snapshot cohérent (`pg_dumpall` + volumes Storage + `env.enc` en `.tar.zst`), et non un archivage WAL continu à la seconde. Votre RPO correspond à la fréquence de vos sauvegardes planifiées.
- **Haute disponibilité multi-AZ managée :** Nitrobase pilote plusieurs VPS en SSH, mais chaque pile Supabase tourne sur un nœud unique sans bascule automatique multi-région.
- **Certifications de conformité clés en main :** En auto-hébergement, le périmètre d'audit SOC2, ISO 27001 ou HIPAA repose sur votre organisation et votre fournisseur VPS.
- **Durcissement système sans intervention :** Les correctifs Linux automatiques, la gestion des clés SSH, le filtrage UFW/Cloudflare Tunnel et les tests de reprise sur matériel vierge restent à votre charge.

## Migrer de Supabase Cloud vers un VPS avec Nitrobase Cloud Sync

Si les calculs penchent en faveur de l'auto-hébergement, l'étape la plus délicate consiste à transférer la production sans corrompre les schémas, perdre des objets Storage ni déclencher deux fois vos tâches `pg_cron`.

Nitrobase intègre [Supabase Cloud Sync](/fr/docs/guides/supabase-cloud-sync). Cloud Sync est un moteur d'import/export guidé ponctuel, pas une réplication CDC bidirectionnelle continue. Pour une bascule en production avec interruption minimale, effectuez d'abord un import à blanc (dry-run) en staging, puis planifiez une courte fenêtre de gel des écritures (généralement 5 à 15 minutes selon la taille de la base) pour l'import final et le changement d'endpoint client.

![Schéma d'architecture du flux de migration Nitrobase Supabase Cloud Sync de Supabase Cloud vers un VPS auto-hébergé](/uploads/blog-supabase-cloud-sync-migration-flow.jpg)

### Étape 1 : Provisionner un VPS et installer Nitrobase proprement

Démarrez sur un VPS Ubuntu 22.04/24.04 ou Debian 12 propre. Prévoyez au moins 4 Go de RAM en production pour Supabase + Nitrobase, ainsi qu'un espace disque libre d'au moins 2,5× la taille cumulée de votre base et de votre Storage Supabase Cloud.

Téléchargez et inspectez le script d'installation avant de l'exécuter (ou consultez sa source versionnée dans [scripts/install.sh sur GitHub](https://github.com/AydenGroup/nitrobase/blob/main/scripts/install.sh)) :

```bash
curl -fsSL https://nitrobase.app/install.sh -o install.sh
less install.sh
sudo bash install.sh
```

Si vous préférez éviter tout script shell sur l'hôte, utilisez l'image Docker officielle d'installation (`ghcr.io/aydengroup/nitrobase-installer:latest`) détaillée dans le [Guide de démarrage rapide VPS](/fr/docs/getting-started/quickstart-vps).

### Étape 2 : Configurer les certificats Root CA Supabase (TLS `verify-full`)

Nitrobase refuse les connexions base de données non vérifiées pendant Cloud Sync et se connecte au session pooler de Supabase en `sslmode=verify-full`. Placez les certificats root CA officiels de Supabase (`prod-ca-2021.crt` et `prod-ca-2025.crt` issus de [`supabase/cli`](https://github.com/supabase/cli)) dans `certs/supabase-root-ca.pem`, pointez `CLOUD_SYNC_SUPABASE_CA_FILE` vers votre bundle CA, ou collez le PEM directement dans le formulaire de connexion.

### Étape 3 : Connecter votre projet Supabase Cloud

Dans le tableau de bord Nitrobase, ouvrez **Settings → Cloud connections → Add connection**, sélectionnez **Supabase** et renseignez :

- **Project reference :** L'identifiant à 20 caractères issu de `https://<reference>.supabase.co`.
- **Personal access token :** Depuis Supabase Account → Access tokens (lit les métadonnées projet, la configuration du pooler et les Edge Functions via la Management API).
- **Database password :** Depuis Project Settings → Database.
- **Storage S3 access key ID & secret (optionnel) :** Depuis Project Settings → Storage → S3 access keys. Nécessaire pour copier les fichiers Storage en parallèle via `rclone`.
- **Pooler host (optionnel) :** Détecté automatiquement s'il reste vide.

Cliquez sur **Test connection** pour vérifier l'accès Management API, le session pooler PostgreSQL (TLS `verify-full`) et Storage S3 avant tout transfert.

### Étape 4 : Lancer les vérifications préalables et l'import guidé

Allez dans **Apps → New App → Import from Supabase cloud** (permission `app.sync` requise). Avant toute copie, Nitrobase exécute des contrôles automatisés (pre-flight) :

- Compte les tables, lignes, buckets Storage et Edge Functions sources.
- Vérifie la compatibilité de la version majeure PostgreSQL.
- Confirme la présence d'au moins `>= 2,5×` d'espace disque libre par rapport au volume total source.

Une fois ces contrôles validés, Nitrobase déploie une version officielle épinglée de Supabase (`v1.YY.MM`) avec des clés cryptographiques fraîchement générées (dont les clés asymétriques ES256 à partir de `v1.26.04+`) et lance le transfert :

1. **Base de données :** Dump et restauration via une image client PostgreSQL alignée sur la version majeure (intégrant le correctif de sécurité CVE-2025-8714 `\restrict`), en gérant schémas, rôles et extensions sans les pièges exposés dans [Pourquoi `pg_dump` seul casse les sauvegardes Supabase](/fr/blog/why-pgdump-alone-breaks-supabase-migrations-roles-pgcron-storage-owners-and-vault-1k3k).
2. **Objets Storage :** Copie de tous les fichiers de buckets via des workers `rclone` en parallèle.
3. **Edge Functions :** Importation des fonctions dans votre pile auto-hébergée.
4. **Sécurité `pg_cron` :** Recrée les tâches `pg_cron` en état `paused` par défaut (`CLOUD_SYNC_CRON_JOBS=paused`) pour éviter tout double déclenchement de webhooks ou facturations durant la bascule.

### Étape 5 : Exécuter la bascule et configurer les sauvegardes

Suivez cette checklist pour limiter l'interruption à une seule courte fenêtre :

1. **Test à blanc d'abord :** Réalisez les étapes 3–4 sur un domaine de staging, pointez un frontend de staging vers vos nouvelles clés et `SUPABASE_URL`, et vérifiez Auth, politiques RLS, URLs Storage et Edge Functions.
2. **Bascule avec court gel des écritures :** Passez l'application de production en mode maintenance ou lecture seule, lancez l'import Cloud Sync final, puis mettez à jour vos variables d'environnement (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` / `ANON_KEY`, `SUPABASE_SECRET_KEY` / `SERVICE_ROLE_KEY`) et la configuration SMTP externe.
3. **Réactiver `pg_cron` et vérifier :** Inspectez les tâches `pg_cron` importées dans le SQL Runner de Nitrobase, mettez à jour les URLs codées en dur si nécessaire, puis sortez-les de pause.
4. **Activer les sauvegardes hors site & Restore Drills :** Planifiez immédiatement des sauvegardes S3/R2/B2 et activez les [Restore Drills automatisés](/fr/docs/backup-recovery/restore-drills) afin que Nitrobase restaure périodiquement vos archives `.tar.zst` dans un conteneur base de données isolé et vérifie le nombre de lignes et les volumes. Découvrez l'architecture dans [Une sauvegarde non testée n'est qu'un vœu](/fr/blog/an-untested-backup-is-just-a-wish-how-nitrobase-030-runs-automated-restore-drills-without-4fe8).
5. **Garder le Cloud en filet de sécurité :** Conservez votre projet Supabase Cloud intact pendant 48 à 72 heures avant de le mettre en pause ou de le supprimer. Nitrobase Cloud Sync prend aussi en charge l'**Export** vers un projet Supabase Cloud vide si vous souhaitez revenir en arrière.

Pour configurer Traefik v3 HTTPS, Cloudflare Tunnel et les paramètres durcis après l'import, consultez [Auto-héberger Supabase sur n'importe quel VPS en 5 minutes](/fr/blog/how-to-self-host-supabase-on-vps) et la [Documentation Supabase auto-hébergé](/fr/docs/guides/supabase-self-hosting).

## Foire aux questions (FAQ)

### À partir de quelle facture mensuelle l'auto-hébergement de Supabase devient-il rentable ?
Pour la majorité des équipes, le seuil se situe autour de 75–100+ $/mois sur Supabase Cloud, généralement dès que vous passez sur un add-on Dedicated Compute (Medium à 60 $/mois ou Large à 110 $/mois), que vous séparez staging et production, ou que vous dépassez les 250 Go d'egress non mis en cache. Sous ~30–50 $/mois pour un projet unique, Supabase Cloud Pro reste souvent plus avantageux en comptant le temps d'ingénierie.

### Supabase Cloud Sync dans Nitrobase est-il une réplication continue sans temps d'arrêt ?
Non. Cloud Sync est un moteur d'import/export guidé ponctuel, et non une réplication CDC continue. En production, réalisez d'abord un essai en staging puis planifiez une courte fenêtre de gel des écritures pour le snapshot final et la bascule DNS/clés.

### Quelle configuration VPS faut-il pour auto-héberger Supabase ?
Une pile Supabase complète consomme environ 1 à 1,5 Go de RAM au repos. Pour du staging ou des tests, 2 Go de RAM + 2 Go de swap suffisent au minimum. En production avec Nitrobase et Supabase sur le même hôte, 4 Go de RAM (2–4 vCPU, 80 Go+ NVMe) constituent la base recommandée.

### Puis-je revenir sur Supabase Cloud plus tard si mon équipe grandit ?
Oui. Nitrobase Cloud Sync prend en charge l'**Import** (Supabase Cloud → auto-hébergé) comme l'**Export** (auto-hébergé → projet Supabase Cloud vide), avec la possibilité d'arrêter les services d'écriture durant l'export pour obtenir un snapshot cohérent.

### L'auto-hébergement Supabase inclut-il les sauvegardes automatiques et le PITR ?
L'auto-hébergement n'inclut pas nativement le PITR continu sur WAL de Supabase Cloud. Avec Nitrobase, vous bénéficiez de sauvegardes snapshot planifiées adaptées à Supabase (`pg_dumpall`, rôles, volumes Storage et secrets chiffrés) vers S3, Cloudflare R2 ou Backblaze B2, complétées par des Restore Drills automatisés qui vérifient continuellement l'intégrité de vos restaurations.
