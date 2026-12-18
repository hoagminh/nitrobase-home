---
title: "Pourquoi régénérer un fichier .env casse la production (et comment conserver, figer et renouveler les secrets en toute sécurité)"
description: "Générer un fichier .env lors du premier déploiement d'une stack Docker Compose est simple. Vous renseignez le domaine,..."
publishedAt: "2026-12-08"
author: "nitrobase"
category: "tutorial"
tags:
  - "devops"
  - "docker"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fm89nmtaljihazgkk0ym0.png"
featured: false
draft: false
---

Générer un fichier `.env` lors du premier déploiement d'une stack Docker Compose est simple. Vous renseignez le domaine, générez quelques mots de passe aléatoires et secrets JWT, écrivez `.env`, puis exécutez `docker compose up -d`.

Les problèmes commencent au **deuxième** déploiement — lorsque l'utilisateur modifie le domaine, met à jour le template, édite une variable dans l'interface ou clique sur « Réinitialiser par défaut » :

- Si vous relancez le rendu du template depuis zéro, vous régénérez `POSTGRES_PASSWORD` ou `JWT_SECRET` et cassez immédiatement la base de données en cours d'exécution ainsi que toutes les sessions signées.
- Si vous figez aveuglément chaque variable après le premier déploiement, un changement de domaine laisse `SITE_URL`, `API_URL` et `JWKS` pointer indéfiniment vers des valeurs obsolètes.
- Si un utilisateur édite un fichier `.env` masqué (`********`), une sauvegarde naïve risque d'écraser de vrais secrets par des astérisques littéraux — ou de laisser un onglet de navigateur obsolète écraser un secret dont la rotation vient d'être effectuée.

C'est le modèle d'état qui sous-tend **`src/server/services/apps/env-state.ts`** dans **Nitrobase**. Au lieu de traiter `.env` comme une simple table clé-valeur de chaînes de caractères, Nitrobase sépare chaque variable selon des règles de cycle de vie distinctes afin que les nouveaux rendus, changements de domaine, éditions, réinitialisations et rotations se comportent tous de manière prévisible.

## 1. Conserver les secrets générés — recalculer les valeurs dérivées

Les variables de template se répartissent en deux catégories de base : les **générateurs aléatoires** et les **dérivations déterministes**.

Dans `env-state.ts`, `GENERATORS` répertorie chaque expression produisant une sortie non reproductible :

```ts
const GENERATORS = new Set([
  "password", "base64", "hex", "uuid", "jwt",
  "bcrypt", "opaque_key", "signing_keys", "jwt_es256",
]);
```

À chaque rendu ultérieur, `carryOverValues()` conserve la valeur précédemment stockée **uniquement** lorsqu'une variable est générée (ou explicitement figée). Tout le reste — comme les URL construites à partir de `${domain}` ou `${url}`, ou encore `jwks` — est recalculé proprement.

Deux détails subtils permettent ici d'éviter de véritables bugs :

- **`jwks` est volontairement absent de `GENERATORS` :** comme un document JSON JWKS est dérivé de manière déterministe des `signing_keys` (`JWT_KEYS`) conservées, l'omettre de `GENERATORS` garantit qu'il reste stable lors des déploiements normaux *et* se met à jour automatiquement dès que `JWT_KEYS` fait l'objet d'une rotation.
- **Les valeurs précédentes vides ne sont jamais conservées (`previous[name] !== ""`) :** si un template en amont fournissait initialement un espace réservé vide et qu'une mise à jour ultérieure bascule cette variable vers un générateur, une chaîne vide est traitée comme non définie afin que le nouveau secret soit généré lors de la mise à niveau.

## 2. Figer les variables `initial_only` *après* le premier `compose up`

De nombreuses images Docker (Postgres, Appwrite, Supabase) ne lisent certaines variables d'environnement **qu'une seule fois** lors de l'initialisation du répertoire de données et les ignorent à jamais par la suite — par exemple, une adresse e-mail d'administrateur initiale dérivée de `${domain}` ou un mot de passe d'initialisation.

Si l'utilisateur modifie plus tard le domaine de l'application et que vous recalculez cette variable `initial_only` dans `.env`, l'interface affiche alors un identifiant administrateur qui n'existe pas réellement dans la base de données.

Nitrobase suit `initialised` (la liste des noms de variables `initial_only` présentes lorsqu'un déploiement atteint `compose up` pour la première fois) :

- **Avant le premier `compose up` (`initialised === null`) :** `frozenInitialValues()` renvoie un ensemble vide, ce qui permet à l'utilisateur d'éditer ou de changer de domaine librement avant le premier démarrage de l'application.
- **Après le premier `compose up` :** `keepFrozenValues()` refuse toute modification directe, suppression ou réinitialisation d'une variable `initial_only` figée (`ENV_INITIAL_ONLY`). Même si une variable parente change et déclenche une suppression transitive, `keepFrozenValues()` restaure la valeur figée afin que `.env` corresponde toujours à ce avec quoi le conteneur s'est initialisé.

## 3. Rotation transitive via des graphes de dépendances inverses

Modifier `JWT_SECRET` dans une stack comme Supabase est inutile — voire casse carrément l'authentification — si `ANON_KEY` et `SERVICE_ROLE_KEY` conservent leurs anciennes signatures.

`dependentsOf()` analyse chaque expression du template (`referencedVariables()`), construit un graphe de dépendances inverses et le parcourt transitivement par recherche en largeur (BFS) :

```text
JWT_SECRET (rotated)
  ├─> ANON_KEY (dropped -> re-signed on next render)
  └─> SERVICE_ROLE_KEY (dropped -> re-signed on next render)
```

`rotationDrops()` renvoie `[name, ...dependentsOf(definitions, [name])]` filtré pour exclure les valeurs `initial_only` figées. Ces clés sont supprimées de l'environnement stocké afin que le rendu suivant régénère le secret renouvelé et redérive chaque jeton en aval en une seule passe atomique.

## 4. Édition masquée sécurisée, sauvegardes par delta et réinitialisations non destructives

Quatre garde-fous protègent les utilisateurs lors de l'édition de `.env` depuis l'interface ou l'API :

| Opération | Fonction | Règle de sécurité |
|---|---|---|
| **Collage en masse de `.env`** | `applyEnvEdit()` | `********` (`SECRET_MASK`) conserve le secret stocké ; omettre une variable *du template* la conserve (impossible de supprimer les clés requises du template) ; omettre une variable *personnalisée* la supprime |
| **Éditeur d'interface structuré** | `applyEnvChanges()` | N'envoie que les deltas `{ set, remove }` — les clés non modifiées ne sont jamais renvoyées, empêchant un onglet obsolète d'écraser un secret nouvellement renouvelé ; soumettre `********` comme valeur lève `ENV_VALUE_MASKED` |
| **Réinitialisation par défaut du template** | `applyEnvReset()` | Supprimer une surcharge sur une variable *générée* conserve sa valeur stockée actuelle (`keepStored`) au lieu de régénérer silencieusement un nouveau mot de passe — une **Rotation** explicite est le seul moyen de remplacer un secret |
| **Environnement secret propre au service** | `editServiceEnv()` | Rejette toute variable déjà définie dans le bloc `environment:` Compose du service (`ENV_TEMPLATE_OWNED`), car `environment:` dans Docker Compose surcharge silencieusement `env_file` |

## Ma check-list pour gérer l'état de `.env` d'un déploiement à l'autre

- Séparer les générateurs non reproductibles des dérivations déterministes (`${domain}`, `jwks`) afin que les nouveaux rendus gardent les secrets stables tout en recalculant la configuration dérivée
- Suivre les variables `initial_only` et ne les figer *qu'après* le premier vrai `compose up`, en refusant les modifications que le conteneur en cours d'exécution ignorerait
- Parcourir un graphe de dépendances inverses lors des modifications et des rotations afin que les clés dérivées en aval (comme les JWT) soient automatiquement re-signées
- Envoyer des deltas `{ set, remove }` depuis les éditeurs structurés au lieu de blocs `.env` complets, et ne jamais laisser « Réinitialiser la surcharge » renouveler silencieusement un secret actif
- Rejeter les clés `env_file` qui entrent en collision avec des entrées `environment:` de Compose afin que les utilisateurs ne soient jamais surpris par des surcharges de priorité silencieuses

Un fichier `.env` est facile à écrire une première fois. Le traiter comme un graphe de dépendances typé doté de règles de conservation, de gel et de rotation est ce qui permet de l'écrire en toute sécurité la cinquantième fois.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
