---
title: "J'ai sauvegardé chaque application et oublié le plan de contrôle"
description: "Je pensais que mon plan de reprise était complet parce que chaque application disposait d'une sauvegarde. La base de données..."
publishedAt: "2026-11-13"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "backups"
  - "disasterrecovery"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ff8t0xvkqi7g3obmeieuh.png"
featured: false
draft: false
---

Je pensais que mon plan de reprise était complet parce que chaque application disposait d'une sauvegarde.

Les dumps de bases de données étaient stockés hors site. Les volumes étaient archivés. Les règles de rétention étaient configurées. Je pouvais consulter la liste des tâches de sauvegarde réussies et me sentir raisonnablement en sécurité.

Puis je me suis posé une autre question :

> Que se passe-t-il si la machine qui héberge le panneau d'administration disparaît ?

Les applications continuent peut-être de tourner sur leurs VPS, mais c'est le panneau qui contient la carte expliquant comment tout s'articule :

- quels serveurs existent et comment y accéder ;
- les clés SSH et identifiants chiffrés ;
- les variables d'environnement des applications ;
- les domaines et les routes ;
- les destinations et planifications de sauvegarde ;
- les paramètres de supervision et de notification ;
- les membres de l'équipe et leurs permissions ;
- l'historique des tâches et d'audit.

Perdre une application est un type de panne. Perdre le système qui sait comment chaque application est gérée en est un autre.

C'est précisément le problème auquel répondent **l'auto-sauvegarde Nitrobase et la restauration du plan de contrôle**.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Ce mécanisme de reprise ne dispense pas de tester les sauvegardes ni de documenter son infrastructure. Son objectif est plus ciblé : faire du panneau lui-même un composant restaurable plutôt qu'un point de défaillance unique non documenté.

## Deux éléments distincts doivent être protégés

Une sauvegarde d'application et une sauvegarde du plan de contrôle répondent à des questions différentes.

| Sauvegarde | La question à laquelle elle répond |
|---|---|
| Sauvegarde d'application | Puis-je restaurer les données et la configuration de cette application ? |
| Auto-sauvegarde Nitrobase | Puis-je restaurer le panneau qui connaît tous les serveurs et toutes les applications ? |

La relation entre les deux ressemble à ceci :

```text
┌───────────────── Panneau Nitrobase ─────────────────┐
│ Serveurs · Apps · Secrets · Domaines · Planifs      │
│ Supervision · Équipes · Tâches · Destinations       │
└────────────────────────┬────────────────────────────┘
                         │ gère
             ┌───────────┴───────────┐
             ▼                       ▼
      VPS applicatif A        VPS applicatif B
      base + volumes          base + volumes
             │                       │
             ▼                       ▼
     sauvegarde app A        sauvegarde app B

           État du panneau ──► auto-sauvegarde
```

Si je ne conserve que les deux sauvegardes d'applications, j'ai toujours les données. Ce que je perds, c'est l'état opérationnel nécessaire pour les gérer de la même manière.

## Que contient l'auto-sauvegarde ?

Nitrobase stocke son état souhaité dans PostgreSQL. L'auto-sauvegarde génère :

1. un `pg_dump` de la base de données du panneau ;
2. un manifeste décrivant l'archive ;
3. une archive tar compressée ;
4. le chiffrement de cette archive à l'aide de `ENCRYPTION_KEY`.

```text
PostgreSQL + manifeste
          │
          ▼
     archive tar.gz
          │
          ▼  chiffrée avec ENCRYPTION_KEY
   *.tar.gz.enc + somme de contrôle SHA-256
```

Le fichier chiffré peut être stocké dans les mêmes destinations que les sauvegardes d'applications, notamment un stockage compatible S3, Cloudflare R2, Backblaze B2 ou un dossier sur un serveur.

En matière de reprise après sinistre, le stockage hors site est essentiel. Une sauvegarde conservée uniquement sur le serveur défaillant du panneau ne constitue pas un plan de reprise pour ce serveur.

## Le fichier de sauvegarde ne suffit volontairement pas

La base de données du panneau contient des identifiants SSH chiffrés, des secrets applicatifs et des identifiants de destinations de sauvegarde. Nitrobase chiffre ces valeurs au repos à l'aide de `ENCRYPTION_KEY`, et l'archive d'auto-sauvegarde est également protégée par cette clé.

Cela impose une règle de restauration importante :

```text
sauvegarde chiffrée + clé de chiffrement = état restaurable
sauvegarde chiffrée − clé de chiffrement = archive illisible
```

La clé ne doit pas être stockée uniquement sur la même machine que la source de la sauvegarde.

Mon kit de reprise minimal contient donc :

- la dernière auto-sauvegarde chiffrée ;
- sa somme de contrôle SHA-256 ;
- la variable `ENCRYPTION_KEY` correspondante ;
- les instructions d'installation ou la version déployée ;
- l'accès à la destination de sauvegarde ;
- un moyen distinct d'accéder aux VPS gérés si la restauration échoue.

L'auto-sauvegarde protège la base de données. Une copie séparée de la clé protège la capacité de la lire.

## Déroulé d'une restauration

Imaginons que le VPS qui exécute Nitrobase devienne indisponible, tandis que les serveurs applicatifs restent en ligne.

La procédure de restauration est la suivante :

```text
Le VPS du panneau tombe en panne
      │
      ▼
Installer une nouvelle instance Nitrobase
      │
      ▼
Choisir « Restaurer depuis une sauvegarde » lors de l'installation
      │
      ▼
Téléverser l'archive + la somme de contrôle + l'ancienne ENCRYPTION_KEY
      │
      ▼
Vérification → déchiffrement → import → migration → rechiffrement
      │
      ▼
Le panneau restauré démarre EN PAUSE
      │
      ▼
Arrêter définitivement l'ancien panneau, vérifier le nouveau
      │
      ▼
Confirmer « Cette base de données a été déplacée — reprendre ici »
```

Le processus de restauration vérifie d'abord la somme de contrôle avant de faire confiance à l'archive. Il charge le SQL via un rôle de base de données sans privilèges, applique les migrations requises par la version de Nitrobase installée et rechiffre les secrets stockés avec la clé de la nouvelle installation.

Cette dernière étape est précieuse : restaurer l'ancien état n'oblige pas le nouveau panneau à conserver l'ancienne clé de chiffrement indéfiniment. L'ancienne clé sert à déverrouiller la sauvegarde, puis les secrets importés sont protégés par la clé de la nouvelle installation.

## Pourquoi le panneau restauré démarre-t-il en pause ?

C'est l'aspect de la conception que j'avais initialement sous-estimé.

Un panneau de contrôle n'est pas qu'une simple interface de consultation de base de données. Il exécute activement des tâches :

- sauvegardes planifiées ;
- contrôles de supervision ;
- mises à jour automatiques ;
- tâches de déploiement et de restauration ;
- envoi de notifications.

Si le panneau d'origine est toujours actif et qu'une copie restaurée se met à exécuter les mêmes planifications, deux plans de contrôle risquent d'agir sur les mêmes serveurs.

```text
                 ┌────► tâche de sauvegarde
Ancien panneau ──┤
                 └────► déploiement/mise à jour
                         ▲
                         │ même VPS
                 ┌────► déploiement/mise à jour
Nouveau panneau ─┤
                 └────► réparation supervision
```

C'est un problème de *split-brain*. Même si les deux panneaux contiennent des données identiques, leurs verrous en mémoire et leurs planificateurs sont indépendants.

Nitrobase stocke un identifiant d'instance dans la base de données et conserve un marqueur correspondant dans le volume de données du panneau. Après la restauration de la base sur une autre machine, les identifiants ne correspondent plus. Le nouveau panneau démarre donc en état de pause :

- aucune tâche planifiée ;
- aucune action de supervision ;
- aucune nouvelle tâche de déploiement ;
- aucune tentative de prise en charge des serveurs connectés.

Ce n'est qu'une fois que l'administrateur a arrêté l'installation d'origine et confirmé explicitement le déplacement que le panneau restauré reprend le contrôle.

Cette mise en pause n'est pas un désagrément dans le flux de reprise. C'est la barrière de sécurité qui empêche la restauration elle-même de provoquer un second incident.

## Qu'advient-il des applications en cours d'exécution ?

Les applications vivent sur leurs VPS gérés, et non à l'intérieur du conteneur du panneau Nitrobase.

Si seul le serveur du panneau tombe en panne, les conteneurs applicatifs existants peuvent continuer à fonctionner. Ce qui s'interrompt temporairement, c'est la gestion centralisée, la supervision et les opérations planifiées.

```text
Panneau indisponible   ❌ déploiements, planifications, supervision
VPS applicatif         ✅ les conteneurs existants peuvent continuer à tourner
Application publique   ✅ reste disponible si son propre serveur est sain
```

Cette séparation fait gagner du temps, mais ne doit pas inciter au relâchement. Une fenêtre de sauvegarde manquée, une alerte disque non signalée ou une panne applicative passera inaperçue tant que le panneau ne sera pas revenu ou qu'un autre système de supervision ne l'aura pas détectée.

## La rotation des clés ajoute une responsabilité supplémentaire

Les clés de chiffrement doivent pouvoir faire l'objet d'une rotation, mais les anciennes sauvegardes restent chiffrées avec la clé en vigueur au moment de leur création.

Supposons que la clé passe de `K1` à `K2` :

```text
anciennes sauvegardes ─── chiffrées avec K1
nouvelles données ─────── chiffrées avec K2
nouvelles sauvegardes ─── chiffrées avec K2
```

Supprimer `K1` rend immédiatement illisibles les anciens points de restauration.

Nitrobase prend en charge les anciennes clés de chiffrement afin que les anciennes archives d'applications et auto-sauvegardes puissent toujours être déchiffrées pendant la période de rétention. L'ancienne clé doit rester disponible jusqu'à ce que toutes les sauvegardes créées avec elle aient expiré ou été remplacées.

La rotation comporte donc deux conditions d'achèvement :

1. les secrets actuels ont bien été rechiffrés ;
2. chaque sauvegarde conservée est soit lisible avec une ancienne clé disponible, soit arrivée à expiration.

Changer une clé est un événement ponctuel. Mener à bien une rotation de clé est un cycle de vie.

## Sauvegarder avant de mettre à niveau le gestionnaire de sauvegardes

Nitrobase impose également une auto-sauvegarde avant toute mise à niveau de son propre panneau.

La séquence de mise à niveau est la suivante :

```text
attendre la fin des tâches actives
        ↓
auto-sauvegarde obligatoire
        ↓
télécharger et démarrer la nouvelle version du panneau
        ↓
contrôle de santé (health check)
   ↙          ↘
sain          échec
le garder     revenir à l'image précédente
```

Revenir à l'image précédente n'annule pas nécessairement une migration de base de données. C'est pourquoi l'auto-sauvegarde préalable à la mise à niveau reste indispensable même lorsque l'image du conteneur peut être restaurée.

Le retour arrière d'une version applicative et la restauration de base de données sont deux outils différents. Il en va de même pour le plan de contrôle lui-même.

## Une sauvegarde n'est pas vérifiée tant que la restauration n'a pas été répétée

Un badge vert « sauvegarde terminée » prouve qu'un fichier a été écrit. Il ne prouve pas que je possède la clé, que je peux accéder à la destination depuis une nouvelle machine, que je maîtrise l'étape de bascule ou que je peux restaurer dans un délai acceptable.

Mon test pratique ressemble à ceci :

1. créer une auto-sauvegarde manuelle ;
2. télécharger l'archive chiffrée et noter sa somme de contrôle ;
3. vérifier que la clé de chiffrement existe en dehors du serveur du panneau ;
4. installer une instance Nitrobase temporaire ;
5. restaurer l'archive sans reprendre le contrôle des serveurs ;
6. confirmer que les serveurs, applications, domaines et planifications sont bien présents ;
7. supprimer l'instance de restauration temporaire.

L'état de pause rend ce type d'inspection plus sûr, car le panneau restauré ne commence pas immédiatement à piloter l'infrastructure réelle.

## Le problème que cette fonctionnalité cherche à résoudre

L'auto-hébergement concentre souvent la connaissance dans un ensemble de fichiers, de secrets et dans la mémoire d'un seul administrateur. Un panneau d'administration rend cette connaissance plus exploitable, mais il devient lui-même un état qui nécessite sa propre procédure de reprise.

L'auto-sauvegarde Nitrobase est conçue pour préserver cette carte opérationnelle. La somme de contrôle détecte une archive endommagée ou erronée. Le chiffrement protège les identifiants stockés. L'exigence d'une clé distincte évite que l'archive ne devienne un simple condensé en clair des secrets de l'infrastructure. La restauration en pause empêche deux panneaux de gérer les mêmes serveurs.

Aucun de ces mécanismes ne remplace une répétition générale de la reprise.

Mais ensemble, ils répondent à la question que j'avais initialement oublié de poser :

> Si l'outil chargé de tout restaurer disparaît, comment restaurer l'outil lui-même ?

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
