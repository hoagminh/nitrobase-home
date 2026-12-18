---
title: "Déplacer une application vers un autre VPS sans perdre le moyen de revenir en arrière"
description: "Un VPS est rarement le foyer permanent d'une application. À terme, je peux avoir besoin d'une machine plus puissante..."
publishedAt: "2026-11-09"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "vps"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fxtbwjvn3szkvfszqb6zl.png"
featured: false
draft: false
---

Un VPS est rarement le foyer permanent d'une application.

À terme, je peux avoir besoin d'une machine plus puissante, d'une région plus proche de mes utilisateurs, ou simplement d'un autre fournisseur. Choisir un nouveau serveur est généralement la partie facile. C'est y déplacer une application en cours d'exécution qui me fait hésiter.

Je dois sauvegarder les données, recréer les conteneurs, transférer les variables d'environnement, configurer le domaine et vérifier que tout fonctionne réellement. Si quelque chose échoue à mi-parcours, la question la plus importante est de savoir si l'ancien serveur est toujours dans un état permettant de redémarrer l'application.

C'est le problème que la fonctionnalité **Déplacer vers un autre serveur** de Nitrobase vise à résoudre.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Cette fonctionnalité ne promet pas de transformer un changement de serveur en une migration sans interruption de service. Son objectif, plus pragmatique, est de faire du déplacement un processus ordonné, doté de vérifications et d'un mécanisme de retour en arrière lorsque la destination n'est pas prête.

## Un déplacement manuel classique de VPS

Lorsque je déplace une application Docker Compose à la main, mon processus ressemble généralement à ceci :

1. préparer le nouveau VPS ;
2. copier le fichier Compose et `.env` ;
3. transférer la base de données ou les volumes ;
4. démarrer les conteneurs sur le nouveau serveur ;
5. mettre à jour les DNS ;
6. tester l'application ;
7. supprimer les données de l'ancien serveur.

La liste paraît raisonnable. Le risque réside dans le moment où chaque étape est exécutée.

Si je supprime l'ancienne copie trop tôt, je perds toute possibilité de revenir en arrière. Si les deux copies continuent d'accepter des écritures, leurs états risquent de diverger. Si je mets à jour les DNS avant de vérifier l'état de santé de l'application, les utilisateurs risquent d'être redirigés directement vers un déploiement défaillant.

Un déplacement ne consiste donc pas uniquement à copier des données. Il s'agit de transférer la responsabilité du serveur source vers le serveur de destination au bon moment.

## La règle la plus importante : ne pas basculer avant que l'application ne soit saine

Lors de la conception du flux de déplacement dans Nitrobase, j'ai opté pour une règle simple :

> L'application n'est considérée comme déplacée qu'une fois que la copie sur le serveur de destination a passé avec succès son contrôle de santé.

Le processus comporte quatre grandes étapes :

1. créer une sauvegarde sur le serveur source ;
2. restaurer l'application, ses données et sa configuration sur la destination ;
3. la déployer et exécuter les contrôles de santé sur la destination ;
4. uniquement après la réussite de ces contrôles, basculer l'état géré et supprimer la copie source.

C'est la dernière étape qui compte. L'ancienne copie n'est pas supprimée simplement parce que le transfert de données est terminé ou que les nouveaux conteneurs ont démarré. Nitrobase attend que l'application signale un état sain.

Si la restauration, le déploiement ou le contrôle de santé échoue, la copie incomplète sur la destination est supprimée et l'application est redémarrée sur le serveur source.

Ce n'est pas une technique de migration nouvelle ou inhabituelle. Sa valeur vient du fait d'appliquer systématiquement l'ordre le plus sûr plutôt que de se fier à sa mémoire lors d'un changement de serveur.

## La sauvegarde sert de passerelle entre deux serveurs

Nitrobase s'appuie sur son workflow de sauvegarde et de restauration pour déplacer une application.

Le serveur source crée une copie contenant les données, la configuration et les informations nécessaires à la récupération. La destination lit cette copie pour recréer l'application avec la même identité et les mêmes variables d'environnement.

Comme les deux serveurs doivent avoir accès à la sauvegarde, celle-ci doit résider sur un stockage partagé tel que :

- Amazon S3 ou un autre service compatible S3 ;
- Cloudflare R2 ;
- Backblaze B2.

Un dossier qui n'existe que sur le serveur source ne peut pas être utilisé pour ce workflow, car la destination n'a aucun moyen de le lire.

Cette exigence renforce un principe que je trouve utile même lorsque je ne change pas de fournisseur VPS : une sauvegarde importante doit exister en dehors du serveur qui exécute l'application.

## Ce n'est pas une migration sans interruption de service

Je tiens à être explicite sur cette limitation, car l'expression « migration en un clic » peut facilement créer de fausses attentes.

Pendant un déplacement, Nitrobase crée une sauvegarde et arrête l'application source afin qu'aucune nouvelle donnée ne soit écrite après le point de sauvegarde. L'application reste arrêtée pendant que la copie est téléchargée, déployée et vérifiée sur la destination.

Cela signifie qu'il y aura une interruption. Sa durée dépend de :

- la taille de la base de données et des volumes ;
- la vitesse d'envoi et de téléchargement du stockage de sauvegarde ;
- le temps nécessaire pour télécharger les images des conteneurs ;
- le temps de démarrage de l'application ;
- la durée de ses contrôles de santé.

En contrepartie, les données sources ne continuent pas d'évoluer après la création de la sauvegarde. Pour de nombreuses petites applications auto-hébergées, une fenêtre de maintenance maîtrisée est plus facile à accepter que d'essayer de synchroniser deux copies actives.

Si une charge de travail exige véritablement zéro interruption de service, elle nécessite une architecture spécialisée pour la réplication, le basculement du trafic et la synchronisation des données. Nitrobase Beta ne cherche pas à remplacer ces systèmes.

## Qu'advient-il du domaine ?

Une fois l'application en cours d'exécution sur le nouveau serveur, son domaine doit également pointer vers la bonne destination.

Pour un domaine `sslip.io` gratuit, l'adresse inclut l'IP du serveur, de sorte que Nitrobase peut la mettre à jour pour suivre la destination lors du déplacement.

Pour un domaine personnalisé, le système ne peut pas modifier les enregistrements DNS d'un compte qu'il ne contrôle pas. Une fois l'application prête sur le nouveau serveur, le journal de la tâche liste les enregistrements que l'utilisateur doit mettre à jour.

J'apprécie cette séparation, car Nitrobase automatise ce qu'il contrôle sans prétendre avoir l'autorisation de modifier des DNS externes.

## Que se passe-t-il si Nitrobase redémarre en cours de route ?

Un déplacement de serveur peut prendre du temps. Pendant cette période, le panneau Nitrobase lui-même peut redémarrer ou rencontrer une défaillance.

Avant d'entrer dans la phase de la tâche susceptible de devoir être annulée, Nitrobase persiste l'état de récupération. Si le processus est interrompu avant que l'application ne bascule officiellement vers la destination, la récupération au démarrage rétablit les domaines et l'état géré sur la source, supprime la copie incomplète sur la destination et redémarre les services qui avaient été arrêtés.

Ce détail n'est pas mis en avant dans l'interface, mais il compte pour moi. Un workflow fiable ne doit pas seulement gérer les erreurs attendues ; il doit aussi savoir où il en était lorsque le coordinateur lui-même a été interrompu.

## Vérifications effectuées avant le début du déplacement

Toutes les applications ne peuvent pas être déplacées immédiatement. Nitrobase refuse de démarrer lorsqu'il détecte des conditions non sûres telles que :

- le serveur de destination n'est pas à l'état Ready ou est inaccessible ;
- une autre tâche utilise déjà l'application ;
- l'application n'a jamais été déployée ;
- la destination contient un dossier d'application portant la même identité ;
- la destination de sauvegarde sélectionnée est locale à un seul serveur ;
- la source et la destination n'appartiennent pas à la même équipe.

Ces vérifications ne rendent pas le déplacement plus rapide. Elles garantissent que les échecs prévisibles apparaissent avant que Nitrobase n'arrête l'application source.

## Le problème que cette fonctionnalité vise à résoudre

Je n'ai pas développé la migration de VPS parce que copier des fichiers est trop difficile. Je l'ai développée parce que la frontière entre « copier » et « déplacé avec succès » est souvent floue.

Un processus de migration fiable doit pouvoir répondre aux questions suivantes :

- Quelle copie des données est la copie finale ?
- Quand l'application source est-elle arrêtée ?
- La destination est-elle réellement saine ?
- Quand est-il sûr de supprimer la copie source ?
- Comment le système revient-il à la source si quelque chose échoue ?

Nitrobase s'efforce d'intégrer ces réponses dans une tâche dotée de journaux visibles, d'un suivi d'état et d'un comportement de retour en arrière.

## Une fonctionnalité Beta qui a besoin de tests en conditions réelles

Le workflow de déplacement fait toujours partie de Nitrobase Beta. Chaque application présente des caractéristiques de données et des temps de démarrage différents, la fonctionnalité a donc besoin de davantage de retours issus d'environnements réels.

Pour la tester, je commencerais tout de même par une application non critique, je vérifierais que la sauvegarde peut être restaurée et je choisirais une fenêtre de maintenance adaptée. L'automatisation rend le processus plus cohérent, mais elle ne remplace pas la compréhension de vos propres données ni de votre plan de reprise.

Le résultat que je souhaite est simple : lorsqu'un VPS ne convient plus, le quitter ne devrait pas ressembler à un pari risqué.

Code source de Nitrobase : https://github.com/AydenGroup/nitrobase
