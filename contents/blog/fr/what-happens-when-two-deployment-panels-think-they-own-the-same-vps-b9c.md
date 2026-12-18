---
title: "Que se passe-t-il lorsque deux panneaux de déploiement pensent posséder le même VPS ?"
description: "Connecter un panneau de déploiement à un VPS est facile. Donnez-lui une adresse, une clé SSH et l'autorisation de..."
publishedAt: "2026-11-20"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fcrfy4sz2hoswr9i9ca0z.png"
featured: false
draft: false
---

Connecter un panneau de déploiement à un VPS est facile.

Donnez-lui une adresse, une clé SSH et l'autorisation d'installer Docker. Quelques minutes plus tard, le panneau peut déployer des applications, configurer Traefik, créer des réseaux et gérer des volumes.

La question embarrassante arrive plus tard :

> Que se passe-t-il lorsqu'un second panneau se connecte au même serveur et pense que la même infrastructure lui appartient ?

Il ne s'agit pas d'un conflit multi-utilisateur ordinaire. Les deux panneaux peuvent disposer d'un accès root. Les deux peuvent croire que leur base de données contient l'état souhaité. Les deux peuvent être capables de « réparer » le serveur jusqu'à ce qu'il corresponde à cet état.

Un panneau met à jour Traefik. L'autre annule la modification. L'un supprime un conteneur qu'il ne trouve pas dans sa base de données. L'autre le recrée. Un écran de nettoyage repère un volume inconnu et propose de le supprimer.

Les commandes prises individuellement peuvent être correctes. L'hypothèse de propriété, elle, ne l'est pas.

Ce problème a façonné le mécanisme de propriété du serveur dans **Nitrobase**.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. L'objectif de cette fonctionnalité est modeste mais crucial : avant de modifier un VPS géré, déterminer quelle instance Nitrobase est autorisée à y intervenir — et refuser l'opération lorsque la réponse pointe ailleurs.

## La version dangereuse de l'« état souhaité »

Un panneau de déploiement travaille normalement à partir de deux visions du monde :

```text
Panel database                 Actual VPS
--------------                 ----------
App A should run        <-->   containers
domain.example.com      <-->   Traefik routes
database volume exists  <-->   Docker volumes
backup runs nightly     <-->   files and schedules
```

Le panneau les compare et effectue des opérations pour rapprocher le serveur de son état souhaité.

Ce modèle fonctionne tant qu'un seul plan de contrôle fait autorité.

Ajoutez maintenant un autre panneau :

```text
Panel Alpha ---------\
                      >---- Same VPS
Panel Beta ----------/
```

Alpha ne sait pas ce que Beta a déployé. Beta ne sait pas de quelles ressources Alpha a encore besoin. L'absence dans une base de données ne signifie pas qu'une ressource est abandonnée.

Cela donne naissance à une règle que je considère désormais comme fondamentale :

> « Je ne reconnais pas cette ressource » ne prouve pas que j'ai le droit de la supprimer.

## Une connexion SSH ne prouve pas la propriété

Réussir à se connecter en tant que root prouve une capacité d'action, pas une autorité.

Une clé SSH indique à Nitrobase qu'il *peut* exécuter des commandes. Elle ne lui indique pas si une autre installation gère déjà le serveur.

```text
SSH authentication answers:  “May I enter this machine?”

Ownership answers:           “May this panel manage these resources?”
```

Ce sont deux questions distinctes ; Nitrobase a donc besoin d'une identité distincte.

Chaque installation du panneau possède un identifiant d'instance. Les ressources créées ou adoptées par ce panneau portent cet identifiant à plusieurs endroits sur le serveur.

## La propriété nécessite plus d'un seul marqueur

Un marqueur unique est fragile car l'infrastructure suit plusieurs cycles de vie.

Un conteneur peut être recréé. Un dossier d'application peut subsister après la suppression de ses conteneurs. Traefik peut exister alors que la base de données du panneau est temporairement indisponible. Des installations plus anciennes peuvent contenir des ressources créées avant l'existence du suivi de propriété.

Nitrobase enregistre la propriété à trois niveaux :

| Ressource | Enregistrement de propriété |
|---|---|
| Racine du serveur géré | Fichier marqueur `instance-id` |
| Conteneurs Traefik et applicatifs | Label Docker `nitrobase.instance` |
| Dossier de l'application | Marqueur réservé `.nitrobase-instance` |

Le résultat n'est pas un système de consensus distribué parfait. C'est un ensemble de signaux durables placés à côté des éléments que le panneau pourrait modifier ou supprimer par la suite.

```text
/etc/nitrobase/
├── instance-id                 -> panel instance
└── apps/
    └── my-app-ab12cd34/
        ├── .nitrobase-instance -> app-folder owner
        ├── compose.yml
        └── data/

Docker container labels:
nitrobase.instance=<instance-id>
```

Les noms de fichiers marqueurs sont réservés afin qu'un modèle d'application ne puisse pas les remplacer ou monter un volume par-dessus par inadvertance.

## La vérification a lieu avant la modification

Un avertissement de propriété affiché après qu'un bootstrap a déjà réécrit la configuration du proxy arriverait trop tard.

Avant que Nitrobase n'initialise (bootstrap) un serveur, il sonde le marqueur de la racine gérée et le label de propriété Traefik. Si l'un des deux contient un autre identifiant d'instance, l'opération est refusée avant la toute première étape modifiant le serveur.

```text
Connect to VPS
     |
Read root marker + Traefik label
     |
     +-- no foreign owner --> continue
     |
     +-- foreign owner ----> refuse
```

La même frontière de propriété est utilisée pour les opérations ultérieures susceptibles de modifier le serveur, y compris le déploiement et la configuration du routage.

Ce détail a son importance, car la propriété ne doit pas être vérifiée uniquement lors du premier ajout d'un serveur. Un serveur peut être restauré depuis un snapshot, déplacé entre environnements ou connecté à un autre panneau après son bootstrap initial.

Le serveur reste la source de vérité pour savoir qui revendique actuellement sa racine gérée par Nitrobase.

## À quoi ressemble le refus

Supposons que le panneau Alpha possède l'identifiant d'instance `alpha-01` et ait déjà initialisé un VPS.

Le panneau Beta se connecte à l'aide d'une clé SSH root parfaitement valide.

```text
Panel Beta expects:  beta-07
Server marker says:  alpha-01

Result: deployment refused
```

Nitrobase signale qu'une autre instance gère le serveur au lieu de tenter de fusionner deux états de plans de contrôle.

Cela peut sembler contraignant lors d'une migration, mais une coexistence silencieuse serait pire. Si les deux panneaux peuvent mettre à jour indépendamment le reverse proxy, les routes, les réseaux et les dossiers d'application, il n'existe plus aucune définition fiable de l'état « actuel ».

Le refus transforme un état d'infrastructure ambigu en une décision administrative explicite.

## La prise de contrôle ne doit pas être un effet secondaire accidentel

Il existe des raisons légitimes de transférer l'autorité :

- l'ancien panneau a été perdu ;
- sa base de données a été restaurée dans une nouvelle installation ;
- un panneau de staging est en train d'être promu ;
- un administrateur remplace intentionnellement un plan de contrôle par un autre.

Mais « j'ai la clé SSH » ne constitue toujours pas une preuve suffisante pour effectuer une prise de contrôle automatiquement.

La séquence sûre ressemble plutôt à ceci :

```text
1. Stop the old panel permanently
2. Recover or verify its desired state
3. Confirm which applications exist on the VPS
4. Explicitly transfer ownership
5. Let the new panel converge the server
```

Nitrobase prend en charge un parcours explicite de prise de contrôle lors du bootstrap. Il s'agit d'une exception délibérée au refus normal, et non d'un mécanisme de repli déclenché simplement parce que le nouveau panneau ne comprend pas l'ancien marqueur.

Cette distinction protège contre une erreur opérationnelle fréquente : utiliser un nouveau panneau pour « inspecter » un serveur existant et transformer accidentellement cette inspection en prise de contrôle.

## Les ressources applicatives ont aussi besoin de leur propre identité

Le marqueur au niveau du serveur indique qui gère la racine Nitrobase et Traefik. Le nettoyage nécessite une réponse plus précise : qui a créé ce dossier d'application et ses conteneurs ?

Nitrobase ajoute le label d'instance aux conteneurs via la transformation Compose qu'il applique déjà lors du déploiement. Il écrit également le marqueur d'instance à la racine de chaque dossier d'application.

Cela permet à une analyse des ressources orphelines de classer les ressources en trois catégories :

| Classification | Signification | Suppression automatique autorisée ? |
|---|---|---:|
| `self` | Appartient à cette instance du panneau | Uniquement avec d'autres contrôles de sécurité |
| `foreign` | Un autre identifiant d'instance est présent | Non |
| `unknown` | Aucun propriétaire valide n'est enregistré | Non par défaut |

La catégorie `unknown` est particulièrement importante.

Inconnu (`unknown`) peut signifier :

- l'application a été créée avant l'existence des marqueurs de propriété ;
- le dossier a été copié manuellement ;
- un marqueur a été supprimé ;
- un autre outil a créé des ressources similaires ;
- le panneau actuel dispose de preuves incomplètes.

Aucune de ces significations n'implique qu'il est « sûr de supprimer ».

```text
Known to be mine      -> potentially manageable
Known to be foreign   -> leave it alone
Unknown               -> also leave it alone
```

L'incertitude est traitée comme une raison de préserver les données.

## Pourquoi les volumes héritent de la propriété du projet

Il pourrait sembler plus simple de placer un label d'instance directement sur chaque volume Docker.

Nitrobase évite délibérément de s'appuyer sur cela.

Les labels de volume Docker sont en pratique immuables dans le cycle de vie attendu par Compose. Les modifier peut amener Compose à demander la recréation du volume — précisément le comportement qu'une migration de propriété doit éviter lorsque le volume contient des données d'application.

À la place, un volume nommé est associé à son projet Compose, et la propriété du projet est déduite du dossier de l'application et des conteneurs étiquetés.

```text
App folder marker ----\
                       >---- Compose project ---- named volumes
Container labels -----/
```

C'est visuellement moins direct que d'étiqueter chaque objet, mais cela évite de transformer une réparation de métadonnées en une opération de perte de données.

Le système de propriété le plus sûr n'est pas celui qui possède le plus de labels. C'est celui qui ne détruit pas de données en essayant d'améliorer ses labels.

## Le nettoyage est le moment où la propriété devient concrète

Les métadonnées de propriété sont faciles à décrire au moment du déploiement. Leur valeur devient visible au moment de la suppression.

La vue des ressources orphelines de Nitrobase peut détecter les dossiers d'application, les conteneurs étiquetés et les volumes qui ne correspondent plus à une application dans la base de données actuelle du panneau.

Mais il n'assimile pas « absent de ma base de données » à « à moi de le supprimer ».

Avant de supprimer une ressource orpheline, Nitrobase vérifie à nouveau :

1. la ressource est toujours absente des applications connues du panneau ;
2. la classification de son propriétaire est autorisée ;
3. aucun conteneur de ce projet n'est actuellement en cours d'exécution ;
4. l'administrateur a saisi la confirmation requise ;
5. l'état n'a pas changé entre l'aperçu et l'exécution réelle de la tâche.

Les ressources étrangères (`foreign`) sont refusées.

Les ressources sans propriétaire enregistré exigent un parcours renforcé, réservé à l'administrateur de l'instance, ainsi qu'une phrase explicite. L'interface avertit qu'elles peuvent appartenir à un autre panneau ou être antérieures aux marqueurs de propriété.

Même dans ce cas, il s'agit d'une décision de risque humaine — et non d'une preuve fabriquée par le logiciel.

## Les labels ne constituent pas une frontière de sécurité face à root

Il est important de ne pas survendre ce mécanisme.

Un administrateur disposant d'un accès root peut modifier les fichiers marqueurs, recréer des conteneurs ou changer les labels Docker. Un second panneau malveillant doté d'un accès root illimité pourrait ignorer chaque signal de propriété.

Ce mécanisme est conçu pour prévenir les conflits accidentels entre plans de contrôle et les nettoyages dangereux entre installations Nitrobase coopératives.

Il ne défend pas un serveur contre un attaquant qui contrôle déjà l'hôte.

```text
Protects against:
  ✓ accidental double management
  ✓ mistaken cleanup by another Nitrobase panel
  ✓ treating unknown resources as disposable

Does not protect against:
  ✗ malicious root access
  ✗ manual deletion outside Nitrobase
  ✗ forged or edited ownership markers
```

La frontière de sécurité reste le VPS et ses identifiants root. Les marqueurs de propriété ajoutent une sécurité opérationnelle à l'intérieur de cette frontière.

## Récupération et propriété sont liées

Cette fonctionnalité explique également pourquoi restaurer un plan de contrôle ne se résume pas à importer une base de données.

Le panneau restauré doit savoir s'il est la continuité de l'ancienne instance ou une nouvelle autorité tentant de prendre le contrôle. Si deux copies du même panneau deviennent actives, toutes deux peuvent disposer du même état souhaité et des mêmes identifiants.

Cela crée un problème de split-brain même lorsque le contenu de leurs bases de données correspond initialement.

Le processus de récupération doit donc inclure :

```text
old panel stopped
        +
restored control-plane state
        +
verified instance identity
        +
explicit resume on the new machine
        =
one active authority
```

La propriété du serveur constitue une couche de ce processus. Elle empêche une nouvelle instance sans lien de revendiquer silencieusement la même infrastructure, tandis que les contrôles de récupération empêchent deux copies d'une même instance d'agir simultanément.

## Ma checklist avant de connecter un VPS existant

- [ ] Un autre panneau Nitrobase est-il toujours en cours d'exécution ?
- [ ] Le serveur contient-il déjà des données `/etc/nitrobase` ?
- [ ] Qui a créé le conteneur Traefik actuel ?
- [ ] Les dossiers d'application sont-ils représentés dans la base de données du panneau ?
- [ ] Suis-je en train de restaurer l'ancien panneau ou d'en créer un véritablement nouveau ?
- [ ] Ai-je arrêté l'ancien plan de contrôle avant une prise de contrôle ?
- [ ] Des sauvegardes hors site sont-elles disponibles avant de modifier la propriété ?
- [ ] Certaines ressources ont-elles un propriétaire inconnu ?
- [ ] Ai-je vérifié les volumes inconnus avant d'envisager un nettoyage ?
- [ ] S'agit-il d'une tâche d'inspection ou d'une autorisation de gestion ?

Cette dernière question est facile à négliger. Se connecter à une machine ne devrait pas signifier automatiquement adopter tout ce qui s'y trouve.

## Le problème que cette fonctionnalité cherche à résoudre

L'auto-hébergement redonne aux utilisateurs le contrôle de leurs serveurs et de leurs données. Un panneau de gestion devrait réduire les opérations répétitives sans supposer silencieusement que chaque objet visible via SSH lui appartient.

Les marqueurs de propriété de Nitrobase tentent de rendre cette hypothèse explicite :

```text
Panel identity
      |
      +-- marks server root
      +-- labels containers
      +-- marks app folders
      |
      v
future operations can ask:
“Is this actually mine to change?”
```

Il reste encore des cas limites à tester durant la Beta — d'anciennes installations, des prises de contrôle partiellement terminées, des dossiers d'application copiés manuellement, des snapshots de serveur et la récupération après perte de l'état du plan de contrôle.

Mais le principe que je veux préserver est simple :

> L'accès à l'infrastructure ne vaut pas propriété de l'infrastructure, et l'incertitude ne donne pas la permission de supprimer.

Parfois, la fonctionnalité de déploiement la plus sûre est celle qui refuse de déployer.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
