---
title: "Le bouton de mise à jour que je voulais avant d'auto-héberger en production"
description: "Le premier déploiement est rarement le moment qui me rend nerveux. L'application est nouvelle, il y a..."
publishedAt: "2026-11-09"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "docker"
  - "webdev"
  - "saas"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F61dj3b2nkjijmxznkpei.png"
featured: false
draft: false
---

Le premier déploiement est rarement le moment qui me rend nerveux.

L'application est nouvelle, il y a peu de données et, en cas de problème, je peux généralement repartir de zéro. Le moment délicat arrive des mois plus tard, lorsque l'application est déjà utile et qu'une nouvelle version est disponible.

À ce stade, « récupérer la dernière image et redémarrer le conteneur » ne ressemble plus vraiment à un plan de mise à jour complet.

Et si le nouveau conteneur démarre mais ne devient jamais sain ? Et si une variable d'environnement a changé ? Et si la mise à jour a migré la base de données et que l'image précédente ne peut plus la lire ? Et si je dois revenir en arrière, vers quelle version et quel état des données dois-je retourner ?

C'est précisément le problème auquel répondent les **mises à jour plus sûres** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Cette fonctionnalité ne promet pas des mises à niveau sans risque. Son objectif est plus ciblé et plus pratique : faire de chaque mise à jour un processus visible, avec un chemin de reprise préparé avant que quoi que ce soit ne change.

## Une mise à jour est une petite migration

Auparavant, je voyais une mise à jour comme le simple remplacement d'une image de conteneur par une autre. Ce modèle fonctionne tant que l'application n'a pas d'état persistant.

Une vraie mise à jour peut modifier plusieurs éléments à la fois :

- l'image de conteneur ou le commit source ;
- les variables d'environnement attendues ;
- le schéma de la base de données ;
- les fichiers stockés dans les volumes ;
- le temps dont l'application a besoin avant d'être prête ;
- le comportement du endpoint de santé.

La commande qui démarre le nouveau conteneur est généralement la partie facile. La partie difficile consiste à déterminer si la mise à jour a réussi et à savoir quoi faire en cas d'échec.

C'est pourquoi Nitrobase traite une mise à jour comme un job plutôt que comme une simple commande Docker.

## Préparer le retour en arrière avant d'avancer

Le flux de mise à jour par défaut suit un ordre simple :

1. détecter la version plus récente du template, l'image de base de données ou la révision Git ;
2. créer une sauvegarde avant de modifier l'application en cours d'exécution ;
3. déployer la version sélectionnée ;
4. attendre ses contrôles de santé (*health checks*) ;
5. conserver la nouvelle version uniquement lorsque ces contrôles réussissent ;
6. exécuter la stratégie de rollback configurée lorsque le déploiement ou la vérification échoue.

L'étape la plus importante a lieu avant même le début de la mise à jour.

Si je ne pense à la reprise qu'après un déploiement raté, je risque de découvrir que les données dont j'ai besoin ont déjà été modifiées. Effectuer la sauvegarde en premier transforme le rollback d'une idée optimiste en une véritable option.

## « Le conteneur est en cours d'exécution » ne suffit pas

Docker peut signaler qu'un conteneur est en cours d'exécution alors même que l'application qu'il héberge est incapable de servir des requêtes.

Le processus peut encore être en phase de démarrage, en attente d'une base de données, en train de redémarrer un worker ou de renvoyer des erreurs depuis son API. Basculer le trafic uniquement sur la base de l'état du conteneur peut donc transformer un redémarrage techniquement réussi en une panne.

Nitrobase attend le contrôle de santé de l'application après le déploiement de la nouvelle version. Si l'application ne devient pas saine dans le délai imparti, la mise à jour est considérée comme un échec.

La nuance est subtile, mais elle change tout le sens du bouton de mise à jour. Le succès ne veut pas dire « Docker a accepté la commande ». Le succès veut dire « la nouvelle application est capable de remplir le rôle pour lequel elle a été déployée ».

## Tous les rollbacks ne signifient pas la même chose

Une leçon que j'ai retenue en concevant ce workflow est que le rollback de l'application et la récupération des données sont deux opérations distinctes.

Pour certaines mises à jour, le format des données reste compatible. Dans ce cas, Nitrobase peut redéployer la version précédente de l'application sans toucher aux données.

D'autres mises à jour effectuent une migration de base de données irréversible. Démarrer une image plus ancienne sur ce nouveau schéma pourrait aggraver la situation. Pour ces applications, le template peut exiger la restauration de la sauvegarde effectuée avant la mise à jour.

Nitrobase prend en charge trois approches de rollback :

- **Redéploiement :** revenir à la version précédente de l'application sans remplacer ses données.
- **Restauration :** récupérer la sauvegarde d'avant la mise à jour lorsque la montée de version a pu modifier les données de façon incompatible.
- **Manuel :** arrêter la reprise automatique et laisser une trace claire pour les cas qui nécessitent la décision d'un opérateur.

La bonne stratégie dépend de l'application. Nitrobase ne prétend pas que chaque panne peut être résolue en relançant simplement l'image de conteneur précédente.

## Les mises à jour automatiques ont toujours besoin de limites

Une fois que les mises à jour manuelles disposent d'un chemin de reprise, les mises à jour automatiques deviennent moins intimidantes — mais elles doivent tout de même rester encadrées.

Dans Nitrobase, une application peut être configurée pour appliquer les versions correctives (*patch*) ou mineures pendant une fenêtre de maintenance. Les mises à jour automatiques créent toujours une sauvegarde au préalable, et les versions qui ne peuvent pas être interprétées de manière sûre ne sont pas appliquées automatiquement.

Je préfère ce modèle au fait de suivre aveuglément `latest`. Il donne à l'automatisation un périmètre défini :

- quel niveau de version peut être appliqué ;
- quand la mise à jour peut s'exécuter ;
- comment le succès est vérifié ;
- quelle action de reprise doit être lancée en cas d'échec.

L'automatisation est utile lorsqu'elle rend une décision reproductible. Elle devient dangereuse lorsqu'elle supprime la décision sans préserver ses garde-fous.

## Le problème que cette fonctionnalité cherche à résoudre

L'auto-hébergement me donne le contrôle sur le serveur et les données, mais il me rend également responsable le jour où une mise à jour tourne mal.

Les questions difficiles ne sont pas compliquées, et pourtant il est facile de les remettre à plus tard :

- Ai-je une sauvegarde à jour ?
- Cette sauvegarde permet-elle réellement de restaurer l'application ?
- Quelle version tourne actuellement ?
- Comment vais-je déterminer si la nouvelle version est saine ?
- Revenir en arrière nécessite-t-il uniquement l'ancienne image, ou aussi les anciennes données ?
- Que se passe-t-il si le déploiement échoue en plein milieu ?

Nitrobase cherche à intégrer ces réponses directement dans le workflow de mise à jour, avec un journal d'exécution (*job log*), une vérification de santé explicite et une politique de rollback associée à l'application.

## Une fonctionnalité encore en Bêta

Ce workflow fait partie de Nitrobase Beta, et des applications réelles mettront en lumière des cas que les templates et les environnements de test ne couvrent pas.

Une application avec une migration de base de données longue, un contrôle de santé inhabituel ou un format de version personnalisé peut nécessiter un traitement différent. Pour les charges de travail importantes, je continuerais tout de même à commencer par une instance de préproduction (*staging*), à vérifier le processus de restauration et à planifier la première mise à jour pendant une fenêtre de maintenance.

L'objectif n'est pas de rendre les mises à jour inoffensives. Il est de rendre l'échec prévisible, observable et récupérable.

C'est le bouton de mise à jour que je voulais : pas un bouton qui se contente d'avancer, mais un bouton qui prépare d'abord le chemin du retour.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
