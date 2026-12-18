---
title: "Pourquoi les mises à jour automatiques d'applications ne se résument jamais à un simple « pull du dernier tag » : au cœur de la politique de mise à jour et de rollback de Nitrobase"
description: "Toute plateforme auto-hébergée finit par recevoir la même demande de fonctionnalité : \"Pouvez-vous ajouter les mises à jour automatiques..."
publishedAt: "2026-12-13"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "docker"
  - "architecture"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fuoxbespc2q7g8yqgqvc8.png"
featured: false
draft: false
---

Toute plateforme auto-hébergée finit par recevoir la même demande de fonctionnalité : *« Pouvez-vous ajouter les mises à jour automatiques pour mes applications ? »*

La version naïve tient en dix lignes de shell : surveiller un registre ou une branche Git, récupérer le dernier tag, exécuter `docker compose up -d`, et si le health check échoue, redéployer le tag précédent.

En production, cette boucle naïve échoue de quatre façons prévisibles :

1. **Les versions retirées (*yanked*) provoquent des rétrogradations silencieuses :** Si la version la plus récente est retirée en amont (`v1.4.2` est retirée, laissant `v1.4.1` en haut de la liste), comparer `latest !== current` *rétrograde* silencieusement une application qui tourne en `v1.4.2`.
2. **Les commits de branche ou tags non analysables appliquent automatiquement des changements cassants (*breaking changes*) :** Traiter un nouveau commit sur `main` ou un tag non-semver comme une version corrective (*patch*) pousse des changements incompatibles du jour au lendemain.
3. **Les moteurs de base de données sautent entre des versions majeures incompatibles :** Déployer `postgres:17` par-dessus un répertoire de données `postgres:16` échoue au démarrage à moins qu'un chemin de mise à niveau sur place n'existe réellement.
4. **Revenir en arrière en redéployant l'ancienne image corrompt les données migrées :** Si la `v2.0` a exécuté une migration de schéma irréversible avant d'échouer à son health check, redéployer la `v1.9` sur la base de données migrée aggrave la situation au lieu de l'arranger.

Dans **Nitrobase**, l'ensemble du moteur de détection des candidats et de décision de rollback réside dans deux modules TypeScript purs et couverts par des tests unitaires : `src/server/services/app-updates/candidates.ts` et `src/server/services/app-updates/policy.ts`.

Voici comment ces règles rendent les mises à jour automatiques prévisibles et récupérables.

## 1. Détection des candidats : ne proposer que ce qui est réellement plus récent et autorisé

Qu'une application provienne d'un template, d'un moteur de base de données autonome ou d'un dépôt Git, `candidates.ts` normalise chaque vérification sous une forme unique `UpdateCandidate` — et applique des garde-fous strictement unidirectionnels :

- **Garde-fou contre les versions retirées et les rétrogradations (`newerTemplateVersion`) :** Nitrobase ne vérifie jamais `latest !== current` aveuglément. Pour les tags semver, `updateKind(current, latest.ref)` doit renvoyer une montée de version valide (`patch`, `minor`, `major`) ; si aucun des deux côtés n'est au format semver, les deux doivent contenir des chiffres et `compareVersionNames(latest.ref, current) > 0`. Si la version en tête de liste est plus ancienne que celle en cours d'exécution, Nitrobase ne propose **rien**.
- **Cibles de mise à jour autorisées (`isTemplateTarget`) :** Même lors des mises à jour manuelles, la cible `target` demandée doit exister dans la liste `versions` mise en cache du template et être strictement plus récente que `current` — ce qui empêche une requête de faire passer clandestinement une référence Git arbitraire ou une rétrogradation via le point d'accès de mise à jour.
- **Limites de mise à niveau sur place des bases de données (`newerDatabaseVersion`) :** Les bases de données ne choisissent pas globalement le tag Docker Hub le plus élevé ; elles trient `upgradeTargets(engine, currentTag)` pour ne sélectionner que le tag le plus récent vers lequel le registre du moteur autorise explicitement une mise à niveau sur place.
- **Commits Git (`newerCommit` et `commitUrlTemplate`) :** Suit les SHA de commit exacts de 40 caractères (`branch@sha12`), tandis que `commitUrlTemplate()` refuse les URL SSH ou les URL HTTPS contenant des identifiants `username`/`password` intégrés avant de construire les liens vers les notes de version.

## 2. Verrous de politique : `notify`, `patch`, `minor` — et jamais `major` ni `commit`

Nitrobase limite intentionnellement `APP_UPDATE_POLICIES` à trois modes : `"notify"` (par défaut), `"patch"` et `"minor"`.

```ts
export function autoUpdateAllowed(
  policy: AppUpdatePolicy,
  kind: AppUpdateKind | null,
): boolean {
  if (policy === "notify" || !kind) return false;
  if (kind === "patch") return true;
  return policy === "minor" && kind === "minor";
}
```

Remarquez ce que `autoUpdateAllowed()` n'applique **jamais** automatiquement :

- **Versions `major` :** Les changements incompatibles (*breaking changes*) nécessitent toujours une approbation humaine explicite.
- **Mises à jour `commit` :** Les nouveaux commits sur une branche suivie ou un template basé sur des commits ne sont jamais déployés automatiquement sans surveillance.
- **Schémas de version `unknown` :** Si un tag de version ne peut pas être analysé comme du semver (même s'il se classe numériquement plus haut), Nitrobase se rabat sur le mode notification seule.

Les mises à jour automatiques s'exécutent également strictement à l'intérieur de la fenêtre de maintenance configurée par l'utilisateur (`windowOpen(start, now, minutes)`).

## 3. Décisions de rollback : pourquoi `redeploy` peut être pire que `manual`

Lorsqu'une mise à jour échoue, la bonne action de récupération dépend de **deux** facteurs : si l'application en cours d'exécution a déjà été modifiée ou non, et si les mises à jour de la stack migrent les données de manière irréversible (`mode` : `"redeploy"` | `"restore"` | `"manual"`).

`decideRollback()` modélise explicitement ces quatre issues :

| `appTouched` | `mode` | `backupTaken` | Décision (`RollbackDecision`) | Pourquoi |
|---|---|---|---|---|
| `false` | quelconque | quelconque | `{ action: "none" }` | Le build ou les vérifications préalables ont échoué avant la modification des fichiers/conteneurs ; l'ancienne application tourne toujours |
| `true` | `"manual"` | quelconque | `{ action: "manual", reason: "mode" }` | Le template ou le moteur délègue la récupération à l'opérateur |
| `true` | `"redeploy"` | quelconque | `{ action: "redeploy" }` | Il est sûr de réappliquer les fichiers, l'environnement et l'image de la version précédente |
| `true` | `"restore"` | `true` | `{ action: "restore" }` | La nouvelle version a peut-être migré les données de façon irréversible ; restaurer la sauvegarde d'avant mise à jour |
| `true` | `"restore"` | `false` | `{ action: "manual", reason: "no_backup" }` | **Ne jamais se rabattre sur `redeploy` :** démarrer l'ancien code sur des données migrées pourrait les corrompre |

Cette dernière ligne (`{ action: "manual", reason: "no_backup" }`) constitue l'invariant de sécurité le plus important du fichier. Lorsqu'un mode de mise à jour déclare des migrations irréversibles (`restore`) et qu'aucune sauvegarde préalable n'existe pour cette tâche, il est interdit de se rabattre sur `redeploy` : un humain doit inspecter l'état plutôt que de laisser l'automatisation aggraver la corruption.

Pour les rollbacks manuels, `downgradeRisk()` expose la même distinction dans l'interface utilisateur : elle renvoie `"irreversible"` lors du rollback d'une application en mode `restore`, contre `"downgrade"` pour les retours en arrière de version ordinaires.

## Ma check-list pour concevoir des mises à jour automatiques d'applications auto-hébergées

- Comparer les versions de manière directionnelle (comparaison semver ou tenant compte des valeurs numériques) afin qu'une version retirée en amont ne déclenche jamais une rétrogradation silencieuse
- Valider les cibles de mise à jour manuelle par rapport aux versions listées par la source plutôt que d'accepter des références arbitraires
- Restreindre les mises à jour automatiques aux versions `patch` / `minor` à l'intérieur d'une fenêtre de maintenance explicite — ne jamais appliquer automatiquement les tags `major`, les `commit` bruts de branche ou les tags `unknown`
- Distinguer les échecs survenus avant le basculement (`appTouched: false` -> `none`) des échecs survenus après le basculement
- Ne jamais se rabattre sur `redeploy` lorsqu'une mise à jour en mode `restore` échoue sans sauvegarde préalable ; escalader vers `manual`

Mettre à jour une application automatiquement est facile quand tout réussit. Séparer la détection des candidats, les verrous de politique et les décisions de rollback respectueuses des données en règles pures et testables est ce qui garantit la sûreté lorsqu'une mise à jour tourne mal.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
