---
title: "Pourquoi docker compose up laisse votre API connectée à une base de données morte"
description: "Supposons que vous augmentiez la limite de mémoire de votre service postgresql (ou que vous modifiiez une variable d'environnement sur..."
publishedAt: "2026-12-04"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "postgres"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0zjild2sw1jtxgjgoe8l.png"
featured: false
draft: false
---

Supposons que vous augmentiez la limite de mémoire de votre service `postgresql` (ou que vous modifiiez une variable d'environnement sur Redis) et que vous redéployiez :

```bash
docker compose up -d
```

Docker Compose détecte que `postgresql` a changé et recrée son conteneur. Tous les autres services — `api`, `worker`, `scheduler` — n'ayant pas été modifiés, Compose affiche `Running` à côté d'eux et se termine avec le code `0`.

Puis la première requête réelle arrive sur `api` et échoue avec `ECONNRESET`, `connection terminated unexpectedly`, ou une adresse IP de conteneur obsolète mise en cache dans un pool de connexions.

À moins que le fichier Compose en amont ne définisse explicitement `depends_on.<service>.restart: true`, **`docker compose up` recrée une dépendance modifiée tout en laissant ses dépendants actifs attachés à l'ancien conteneur mort.**

La solution de contournement paresseuse consiste à exécuter `docker compose restart` sur toute la stack — ce qui redémarre inutilement des services sans rapport (comme le stockage objet, l'analytique ou un cache séparé) et provoque une interruption de service évitable.

C'est ce bug (`BUG-023`) qui est à l'origine des **redémarrages ciblés des dépendants** dans Nitrobase (`services/apps/dependents.ts` et `features/apps/app-jobs.server.ts`).

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Ce mécanisme n'est ni un service mesh ni un proxy de drainage de connexions ; son rôle est pratique et chirurgical : identifier *exactement* quels conteneurs `compose up` a recréés, parcourir `depends_on` de manière transitive et redémarrer uniquement les dépendants actifs qui pointent encore vers l'ancien conteneur — dans l'ordre des dépendances.

## 1. Prendre l'empreinte des conteneurs avant et après `compose up`

Plutôt que de deviner à partir de diffs YAML ce que Compose *pourrait* recréer, Nitrobase lit la vérité terrain directement depuis Docker juste avant et juste après `docker compose up` (`composeIdentityCommand`) :

```text
docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}\t{{.Id}}\t{{.State.StartedAt}}\t{{.State.Status}}'
```

L'identité de chaque service est résumée sous forme d'une liste triée de `<id>@<startedAt>` sur l'ensemble de ses conteneurs (`parseContainerIdentities`) :

- **Même empreinte avant et après `up` :** Compose a laissé ce service tourner sans y toucher.
- **Empreinte différente :** Compose a recréé ou (re)démarré ce service.
- **Rien avant `up` (premier déploiement) :** Rien ne tournait au préalable, donc aucun redémarrage ultérieur n'est nécessaire.

Comme cela compare les véritables identifiants de conteneurs et leurs horodatages de démarrage, les cas limites où Compose a *déjà* redémarré un dépendant via `depends_on.restart: true` sont automatiquement gérés — l'empreinte de ce dépendant a également changé, donc Nitrobase ne le redémarrera pas une seconde fois.

## 2. Parcourir `depends_on` de manière transitive — mais ignorer les tâches one-shot

Toutes les relations `depends_on` ne représentent pas une connexion réseau active :

```yaml
services:
  migrate:
    command: ["prisma", "migrate", "deploy"]
    restart: "no"
  api:
    depends_on:
      postgresql:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
  worker:
    depends_on:
      - api
```

Si `postgresql` est recréé, `api` (dépendant direct) et `worker` (dépendant transitif via `api`) doivent tous deux se reconnecter.

En revanche, `docker compose up` relance le conteneur one-shot `migrate` à chaque déploiement — son empreinte change *toujours*, même si `api` ne maintient aucune connexion active vers un conteneur de migration terminé.

`dependentsToRestart` gère ces deux cas proprement :

| Type de relation / service | Inclus dans le graphe de redémarrage ? | Pourquoi |
|---|---|---|
| `depends_on: [postgresql]` ou `condition: service_healthy` / `service_started` | **Oui** (parcouru transitivement, protégé contre les cycles) | Les services dépendants conservent des pools actifs ou des IP DNS en cache vers le service recréé |
| `condition: service_completed_successfully` (`runtimeOnly: true`) | **Non** | Étape d'initialisation ou de migration one-shot ; les dépendants ne maintiennent pas de connexions actives vers elle |
| Services `oneShot` (conteneurs qui s'exécutent une fois puis se terminent) | **Non** (jamais une cause de redémarrage) | Relancer une migration lors d'un déploiement ne doit pas redémarrer des services longue durée sains |
| Services sans rapport et inchangés (ex. `minio`, `redis`) | **Non** | Non atteignables depuis un service modifié dans `depends_on` ; zéro interruption inutile |
| Services déjà recréés/redémarrés | **Non** | Déjà reconnectés à leurs dépendances pendant `compose up` |

La liste finale de redémarrage est triée topologiquement avec les dépendances en premier (`orderByDependencies`), ce qui correspond à l'ordre dans lequel `docker compose restart <services...>` les relance.

## 3. Attendre que la nouvelle base de données soit saine *avant* de redémarrer les dépendants

Le timing compte tout autant que le choix des services (`restartDependents` dans `app-jobs.server.ts`) :

```text
1. Snapshot container identities (`before`)
        v
2. Run `docker compose up -d`
        v
3. Wait until the app is healthy (`waitUntilHealthy` #1)
        └─ Ensures recreated `postgresql` is actually accepting connections first!
        v
4. Snapshot container identities (`after`) -> `dependentsToRestart(before, after, dependsOn)`
        v
5. Restart ONLY the affected running dependents (`composeRestartServicesCommand`)
        v
6. Run a fresh `waitUntilHealthy` #2 (its own full timeout budget)
```

Deux détails évitent ici des instabilités subtiles au déploiement :

- **Redémarrer *après* la première vérification de disponibilité** garantit que `api` et `worker` n'entrent pas immédiatement en boucle de crash en essayant de se connecter alors que la base de données recréée est encore en phase de récupération.
- **Accorder au second `waitUntilHealthy` son propre budget de timeout** garantit qu'un redémarrage lent de la base de données ne consomme pas le temps imparti aux conteneurs d'API redémarrés pour démarrer proprement.
- **Désactivation pour les stacks auto-réparatrices :** Les modèles dont les services se reconnectent déjà proprement sans redémarrage peuvent désactiver cette étape avec `restart_dependents = false`.

## Ce que l'analyse de `depends_on` ne peut toujours pas voir

Cette approche s'appuie sur le graphe `depends_on` déclaré dans le fichier Compose. Si une application se connecte à `postgresql` ou `redis` sans le déclarer dans `depends_on` — par exemple, un fichier Compose personnalisé qui repose uniquement sur des boucles de réessai — Nitrobase ne saura pas que ce service dépend du conteneur recréé. De même, les applications externes connectées entre des projets Compose distincts via des liens de base de données partagés sortent du graphe `depends_on` d'un projet unique.

## Ma checklist pour mettre à jour des dépendances dans Docker Compose

- Rappelez-vous que `docker compose up -d` ne redémarre *pas* les dépendants d'un service recréé, sauf si `depends_on.<svc>.restart: true` est configuré
- Prenez l'empreinte des conteneurs (`Id` + `StartedAt`) avant et après `up` au lieu de deviner ce que Compose a recréé
- Parcourez `depends_on` de manière transitive, mais excluez les conteneurs one-shot et les relations `condition: service_completed_successfully`
- Attendez que les bases de données recréées passent les health checks *avant* de redémarrer leurs dépendants
- Revérifiez la disponibilité avec un nouveau budget de timeout après le redémarrage des dépendants

Redémarrer aveuglément toute la stack revient à échanger un problème contre une interruption de service inutile. Comparer les identités des conteneurs avant et après `compose up` permet de ne redémarrer que les services qui ont réellement perdu leur service en amont — et de laisser tout le reste tourner.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
