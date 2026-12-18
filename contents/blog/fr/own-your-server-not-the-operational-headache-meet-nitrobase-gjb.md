---
title: "Maîtrisez votre serveur, sans les tracas opérationnels : découvrez Nitrobase"
description: "Louer un VPS est facile. Assurer la fiabilité de tout ce qui y tourne, c'est là que le vrai travail commence. Vous commencez..."
publishedAt: "2026-11-06"
author: "nitrobase"
category: "announcement"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "webdev"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fpwwzo2fiz85s6qdek77m.png"
featured: false
draft: false
---

Louer un VPS est facile. Assurer la fiabilité de tout ce qui y tourne, c'est là que le vrai travail commence.

Vous commencez avec une petite application et une base de données. Très vite, vous vous retrouvez à maintenir des fichiers Docker Compose, configurer un reverse proxy, renouveler des certificats, planifier des sauvegardes, surveiller l'utilisation disque et espérer que la prochaine mise à jour de conteneur ne cassera pas la production.

Les plateformes managées résolvent une grande partie de ces problèmes, mais elles contrôlent aussi l'infrastructure, les tarifs et parfois la localisation de vos données.

Et si vous pouviez conserver votre propre serveur tout en bénéficiant d'un workflow proche d'une plateforme managée ?

C'est précisément le problème que **Nitrobase** est conçu pour résoudre.

## Un PaaS pour une infrastructure que vous contrôlez

Nitrobase est une plateforme en tant que service (PaaS) en fair-source qui s'exécute sur votre propre infrastructure. Elle se connecte à un VPS Linux via SSH, prépare le serveur et vous offre une interface web pour déployer et exploiter vos applications.

L'expérience de base est volontairement simple :

1. Connectez un VPS à l'aide d'une clé SSH.
2. Choisissez un modèle d'application, un dépôt Git ou un projet Docker Compose.
3. Cliquez sur déployer et obtenez un endpoint HTTPS.

Derrière ces trois étapes, Nitrobase prend en charge les tâches opérationnelles répétitives : configuration Docker et Traefik, routage, certificats, secrets, contrôles de santé, sauvegardes, monitoring, mises à jour et workflows de reprise.

Vous gardez le contrôle de la machine et de ses données. Nitrobase rend son exploitation moins manuelle.

## Déployez un backend complet en un clic

Nitrobase inclut des modèles pour les logiciels auto-hébergés et services backend les plus populaires, notamment :

- Supabase
- Appwrite
- PocketBase
- PostgreSQL, MySQL, MariaDB, MongoDB et Valkey
- n8n
- Plausible et Umami
- RustFS

Ces modèles sont bien plus que de simples raccourcis pour lancer une image de conteneur. Ils peuvent générer les secrets requis, configurer les routes, exposer la bonne interface d'administration et décrire comment les données de l'application doivent être sauvegardées.

Vous pouvez également déployer votre propre application directement depuis un dépôt Git. Nitrobase prend en charge les Dockerfiles, les builds Railpack et les sites statiques, avec redéploiement lorsqu'une branche configurée est mise à jour.

Vous avez déjà un fichier `docker-compose.yml` ? Vous pouvez aussi l'utiliser.

## HTTPS sans avoir à reconstruire la même configuration de proxy

Chaque nouveau projet sur VPS semble commencer par la même checklist :

- configurer un reverse proxy ;
- créer des enregistrements DNS ;
- demander un certificat ;
- rediriger le trafic vers le bon conteneur ;
- se souvenir de la façon dont tout a été configuré six mois plus tard.

Nitrobase utilise Traefik pour le routage et peut fournir gratuitement une adresse `sslip.io` avec HTTPS pour tester immédiatement. Les applications en production peuvent utiliser des domaines personnalisés avec des certificats Let's Encrypt automatisés.

Cloudflare Tunnel est également pris en charge pour les déploiements où les ports 80 et 443 ne doivent pas être exposés directement.

Résultat : un workflow de gestion de domaines reproductible plutôt qu'une collection de configurations serveur ponctuelles.

## Des sauvegardes qui comprennent les bases de données

Copier le volume d'un conteneur pendant qu'une base de données est en train d'écrire n'équivaut pas à disposer d'une sauvegarde fiable.

Nitrobase prend en charge les sauvegardes applicatives adaptées aux bases de données. Il peut arrêter les processus d'écriture, créer un dump propre de la base de données, capturer les volumes nécessaires et envoyer le résultat vers :

- Amazon S3 ou un stockage compatible ;
- Cloudflare R2 ;
- Backblaze B2 ;
- un dossier local ou sur un serveur distant.

Les sauvegardes peuvent suivre des planifications et des politiques de rétention. Elles peuvent être restaurées sur place ou utilisées pour créer une application distincte.

Nitrobase peut également créer une auto-sauvegarde chiffrée de l'état de son propre panneau, offrant ainsi un chemin de reprise si le serveur d'administration doit être reconstruit.

## Les mises à jour devraient toujours offrir une porte de sortie

Mettre à jour un conteneur ne devrait pas vous obliger à choisir entre rester vulnérable et risquer une interruption de service.

Nitrobase peut vérifier les mises à jour de modèles, d'images de bases de données et de branches Git. Avant d'appliquer une mise à jour, il peut effectuer une sauvegarde. Après le déploiement, il exécute des contrôles de santé. Si la nouvelle version échoue, Nitrobase peut automatiquement effectuer un rollback de l'application.

Les équipes peuvent également planifier les mises à jour correctives ou mineures dans une fenêtre de maintenance.

Cela n'élimine pas tous les risques liés aux déploiements, mais transforme les mises à jour en un processus visible et reproductible, doté d'un mécanisme de reprise.

## Déplacer une application vers un autre VPS

Les serveurs évoluent. Un projet peut devenir trop à l'étroit sur sa première machine, nécessiter une autre région ou changer d'hébergeur.

Nitrobase intègre un workflow pour déplacer une application entre serveurs gérés. Il sauvegarde l'application, la restaure sur la destination, vérifie le nouveau déploiement et ne supprime la source qu'une fois la destination opérationnelle.

Si la migration échoue, Nitrobase nettoie la cible incomplète et redémarre l'application d'origine.

La migration devient ainsi une opération maîtrisée plutôt qu'une succession de commandes manuelles tard dans la nuit.

## Monitoring et alertes intégrés

Un déploiement réussi n'est que le début de l'exploitation d'une application.

Nitrobase suit l'état de santé du serveur et des conteneurs, notamment le CPU, la mémoire, l'utilisation disque, les boucles de redémarrage, les services arrêtés et les événements de saturation mémoire (OOM).

Les alertes peuvent être envoyées par e-mail, Telegram, Discord, Slack ou via un webhook personnalisé. L'objectif est de rendre les pannes visibles avant qu'un utilisateur ne les signale.

## Des garde-fous pour les charges de travail personnalisées

Accepter des fichiers Compose arbitraires est puissant, mais peut aussi s'avérer dangereux. Un conteneur privilégié ou un montage hôte sans restriction peut compromettre l'ensemble du serveur.

Nitrobase applique des contrôles de sécurité aux modèles de la marketplace ainsi qu'aux projets Compose fournis par les utilisateurs. Il rejette les conteneurs privilégiés, les montages hôte non sécurisés en dehors du répertoire de l'application, ainsi que les configurations réseau ou de routage réservées.

Les identifiants, clés SSH et secrets de sauvegarde sont chiffrés au repos. Pour les équipes, Nitrobase inclut un contrôle d'accès basé sur les rôles, l'authentification à deux facteurs, des journaux d'audit et des jetons API à portée limitée.

## À qui s'adresse Nitrobase ?

Nitrobase s'adresse à celles et ceux qui souhaitent garder la propriété de leur infrastructure sans avoir à bâtir à la main une plateforme d'exploitation :

- les développeurs indépendants qui hébergent leurs produits sur des instances VPS abordables ;
- les startups qui ont besoin de maîtriser les coûts d'infrastructure ou la localisation des données ;
- les agences qui gèrent des applications sur plusieurs serveurs clients ;
- les équipes qui auto-hébergent Supabase, Appwrite, PocketBase, des bases de données ou des outils internes ;
- les développeurs qui apprécient l'auto-hébergement mais ne veulent pas que chaque déploiement se transforme en projet de scripts shell.

Nitrobase ne prétend pas que l'infrastructure a disparu. Vous restez propriétaire des machines et devez comprendre votre plan de reprise. L'objectif est de rendre les opérations courantes plus claires, reproductibles et sûres.

## Essayer Nitrobase Beta

Nitrobase prend actuellement en charge les serveurs Linux AMD64 et ARM64. Environ 2 Go de RAM sont recommandés pour le panneau.

Le projet utilise la licence fair-source FSL-1.1-ALv2. Vous pouvez l'utiliser, le modifier et l'auto-héberger pour vos propres projets, votre entreprise ou vos clients, sauf pour proposer un produit ou un service concurrent. Chaque version passe sous licence Apache License 2.0 après deux ans.

- GitHub : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)

Si Nitrobase répond à un problème que vous avez rencontré en auto-hébergeant vos applications, essayez la bêta, ouvrez une issue ou ajoutez une étoile au projet sur GitHub. Les retours issus de véritables déploiements sur VPS sont particulièrement précieux à ce stade.
