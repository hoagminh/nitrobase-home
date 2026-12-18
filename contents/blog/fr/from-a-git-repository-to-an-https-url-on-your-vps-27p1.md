---
title: "D'un dépôt Git à une URL HTTPS sur votre VPS"
description: "Quand une application fonctionne sur ma machine locale, j'ai souvent l'impression que le plus dur est fait. Mais..."
publishedAt: "2026-11-08"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "git"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fushg1i15cdlxt9ofy599.png"
featured: false
draft: false
---

Quand une application fonctionne sur ma machine locale, j'ai souvent l'impression que le plus dur est fait.

Mais la mettre sur un VPS et envoyer à quelqu'un un lien HTTPS fonctionnel demande encore plusieurs étapes : cloner le dépôt, créer le fichier d'environnement, choisir une méthode de build, lancer le conteneur, configurer un reverse proxy, faire pointer un domaine et émettre un certificat TLS.

Aucune de ces tâches n'est particulièrement nouvelle. Le problème est qu'elles se répètent pour presque chaque projet.

C'est pourquoi j'ai conçu la fonctionnalité de **déploiement depuis un dépôt Git** dans Nitrobase. Le produit vient tout juste d'être lancé et est encore en **Beta**, l'objectif de cette fonctionnalité est donc volontairement ciblé : raccourcir le chemin entre le code source et une application accessible sur votre propre VPS.

## Un déploiement commence par une multitude de petites décisions

Supposons que j'aie un dépôt contenant une application web. Avant de pouvoir l'exécuter sur un serveur, je dois répondre à plusieurs questions :

- Quelle branche doit être déployée ?
- L'application utilise-t-elle un Dockerfile, ou sa technologie doit-elle être détectée automatiquement ?
- Sur quel port le conteneur écoute-t-il ?
- Quelles variables d'environnement sont requises ?
- Quel service doit recevoir le trafic pour le domaine ?
- Comment un nouveau commit doit-il déclencher un autre déploiement ?

Pour un seul projet, je peux documenter le processus dans un README ou un script shell. À mesure que le nombre d'applications augmente, chaque projet finit toutefois par développer ses propres variantes. Un ancien script ne convient plus tout à fait, la configuration du proxy se trouve ailleurs et, parfois, seule la personne qui a créé le système sait comment le mettre à jour.

Nitrobase ne cherche pas à remplacer Git ou Docker. Son objectif est de réunir les tâches distinctes qui les entourent au sein d'un processus unique, visible et reproductible.

## Trois méthodes de build pour trois situations courantes

Tous les dépôts ne sont pas préparés de la même manière. Nitrobase Beta prend donc en charge trois méthodes de build principales.

### Dockerfile

Si un dépôt contient déjà un Dockerfile, je veux continuer à utiliser cette définition.

Un Dockerfile donne au projet un contrôle explicite sur son image de base, ses dépendances, ses étapes de build et sa commande de démarrage. Dans Nitrobase, l'utilisateur peut sélectionner le chemin du Dockerfile, la cible de build et les arguments de build requis.

Cette option convient aux applications qui disposent déjà d'un build de conteneur stable ou qui nécessitent un environnement de build spécialisé.

### Railpack

Tous les projets n'ont pas besoin d'un Dockerfile écrit à la main.

Railpack peut analyser un dépôt et produire un plan de build basé sur la technologie qu'il reconnaît. Cette approche est utile pour les stacks applicatives courantes lorsque je veux me concentrer sur le code source plutôt que de maintenir un fichier de build supplémentaire.

L'objectif n'est pas de masquer complètement le processus de build. Nitrobase doit tout de même exposer le plan et les logs afin que, lorsqu'une erreur survient, l'utilisateur puisse voir où le processus s'est arrêté.

### Site statique

Un site web statique a des besoins plus simples : exécuter une commande de build, récupérer le répertoire de sortie et servir les fichiers générés.

Traiter cela comme une option distincte évite aux utilisateurs de devoir créer un Dockerfile uniquement pour déployer de la documentation ou un frontend statique sur un VPS.

Ces trois méthodes n'ont pas vocation à couvrir tous les dépôts possibles. Elles répondent à trois points de départ courants : un projet doté d'un Dockerfile, un projet qui bénéficie de la détection automatique du build et un site web qui a seulement besoin de servir du contenu statique.

## Un déploiement réussi a encore besoin d'une adresse publique

Un conteneur en cours d'exécution ne signifie pas nécessairement que l'application est prête pour les utilisateurs.

Lorsque l'on configure tout manuellement, il faut encore connecter le conteneur à un reverse proxy, créer une route, préparer le DNS et obtenir un certificat. Cette partie prend souvent plus de temps qu'elle ne semble le mériter, surtout lorsque je veux simplement tester un build sur un VPS.

Nitrobase vise à relier l'étape de déploiement à la création du point d'accès. Une nouvelle application peut recevoir un domaine `sslip.io` pour les tests sans nécessiter de domaine personnalisé au préalable. Pour la production, l'utilisateur peut ajouter un domaine personnalisé et utiliser un certificat Let's Encrypt.

Le problème auquel répond cette fonctionnalité ne se limite pas au HTTPS. Elle comble l'écart entre deux états :

> « Mon conteneur tourne » et « Un utilisateur peut ouvrir mon application via une URL. »

Cet écart paraît minime sur un schéma d'architecture, mais il renferme souvent une quantité surprenante de configuration manuelle.

## Pousser du nouveau code ne devrait pas obliger à tout recommencer de zéro

Après le premier déploiement, la question suivante est toujours la même : que se passe-t-il lorsque le dépôt reçoit un nouveau commit ?

L'approche la plus simple consiste à se connecter au serveur en SSH, récupérer le code et relancer la même séquence de commandes. Cela fonctionne, mais cela repose sur la mémoire et peut introduire des différences entre les versions.

Les applications créées depuis Git dans Nitrobase disposent de leur propre webhook de push. Une fois le webhook ajouté au dépôt, un push sur la branche sélectionnée peut déclencher un nouveau build et un nouveau déploiement.

Le webhook est vérifié à l'aide d'un secret plutôt que de faire confiance à chaque requête envoyée au point d'accès. L'objectif est de faire du redéploiement une réponse contrôlée à une modification du dépôt, tout en conservant les logs disponibles lorsqu'un build échoue.

Comme Nitrobase est encore en Beta, cette partie a particulièrement besoin de retours sur de vrais dépôts. Chaque écosystème de build a ses propres cas limites, et des logs clairs comptent tout autant que l'automatisation.

## Les variables d'environnement ne doivent pas vivre dans le dépôt

Passer une application de Git à un serveur soulève un autre problème bien connu : le code source peut être versionné, mais les secrets ne doivent pas y être stockés.

Les URL de base de données, les clés d'API et les secrets de signature diffèrent généralement entre les environnements locaux et de production. Ils doivent être saisis séparément, modifiés de manière contrôlée et tenus à l'écart des endroits où leurs valeurs brutes sont inutiles.

Nitrobase propose une configuration d'environnement par application et masque les valeurs secrètes dans l'interface. Cela ne supprime pas la responsabilité de gérer les identifiants, mais cela sépare la configuration d'exécution du dépôt au lieu d'inciter les utilisateurs à committer un fichier `.env`.

Pour moi, c'est un aspect essentiel du déploiement depuis Git. Cloner et builder le code ne représente que la première moitié du travail. Fournir la bonne configuration pour l'environnement d'exécution est ce qui détermine si l'application fonctionne réellement.

## Quel problème cette fonctionnalité cherche-t-elle à résoudre ?

Déployer depuis Git n'est pas une idée nouvelle. De nombreuses plateformes offrent déjà une excellente expérience autour de ce principe.

Ce que Nitrobase explore, c'est comment apporter cette expérience sur une infrastructure qui appartient à l'utilisateur. Le VPS, les conteneurs et les données restent dans l'environnement de l'utilisateur ; Nitrobase gère les étapes qui relient le code source au build, à l'exécution et au point d'accès HTTPS.

Le flux de travail que je souhaite atteindre peut se résumer en cinq étapes :

1. choisir un dépôt et une branche ;
2. sélectionner Dockerfile, Railpack ou site statique ;
3. saisir les variables d'environnement ;
4. déployer et recevoir une URL HTTPS ;
5. configurer un webhook pour que les prochains pushs puissent redéployer l'application.

Git, Docker, le reverse proxy et TLS existent toujours derrière ces étapes. Nitrobase ne les fait pas disparaître. Son objectif est d'éviter aux utilisateurs de devoir reconstruire toute la chaîne qui les relie pour chaque projet.

## Une fonctionnalité dans un produit encore jeune

Nitrobase vient tout juste d'entrer en Beta, le déploiement depuis Git doit donc encore être testé sur davantage de frameworks et de structures de dépôts.

Je ne m'attends pas à ce qu'il devine chaque projet correctement. Ce que je veux avant tout qu'il fasse bien, c'est fournir un parcours clair : les utilisateurs doivent savoir quel commit Nitrobase clone, quelle méthode de build a été sélectionnée, quelle configuration est requise et où une erreur s'est produite.

Si vous avez une petite application dans un dépôt Git et un VPS vide, c'est cette distance que la fonctionnalité cherche à raccourcir.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
