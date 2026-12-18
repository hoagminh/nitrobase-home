---
title: "Un conteneur en cours d'exécution ne signifie pas que l'application est saine"
description: "Pendant longtemps, ma première réaction face à un problème sur une application auto-hébergée a toujours été la..."
publishedAt: "2026-11-10"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fj2mxvd2vkjdn7lqxd7nm.png"
featured: false
draft: false
---

Pendant longtemps, ma première réaction face à un problème sur une application auto-hébergée a toujours été la même :

```bash
docker ps
```

Si le conteneur apparaissait dans la liste, j'étais rassuré. L'application tournait — ou du moins, c'est ce qu'indiquait Docker.

Cette distinction compte plus que je ne le pensais.

Un conteneur peut être en cours d'exécution alors que son application n'arrive pas à joindre la base de données. Il peut redémarrer toutes les quelques minutes, renvoyer des erreurs depuis son API, consommer la quasi-totalité de la mémoire disponible ou continuer de tourner pendant que le disque approche lentement des 100 %.

Au moment où un utilisateur me signale qu'une page est indisponible, le problème sous-jacent peut déjà durer depuis des heures.

C'est précisément ce problème qui motive la fonctionnalité de **monitoring et d'alertes** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Son objectif ici n'est pas de remplacer une stack d'observabilité complète. Il s'agit de répondre à une question plus simple, mais essentielle pour celles et ceux qui font tourner des applications sur leur propre VPS :

> Se passe-t-il quelque chose sur ce serveur qui nécessite mon attention dès maintenant ?

## « Up » ne reflète qu'une partie de l'état

Docker fournit des informations utiles sur le cycle de vie, mais l'état d'un conteneur n'est pas celui du service qui s'y exécute.

Aujourd'hui, j'envisage la santé d'une application selon plusieurs couches :

1. Le VPS est-il joignable ?
2. Le conteneur est-il en cours d'exécution ?
3. Reste-t-il actif, ou redémarre-t-il en boucle ?
4. L'application répond-elle à son health check ?
5. Le serveur dispose-t-il encore de suffisamment de CPU, de mémoire et d'espace disque ?

Chaque couche peut tomber en panne indépendamment des autres.

Un serveur peut être en ligne alors qu'un service est arrêté. Un conteneur peut tourner alors que son endpoint HTTP renvoie une erreur. Une application peut répondre correctement tandis que le serveur dispose de si peu d'espace disque libre que la prochaine écriture en base de données échouera.

Ne regarder qu'un seul signal donne une image rassurante, mais incomplète.

## Les boucles de redémarrage sont des pannes qui ressemblent à de l'activité

Une politique de redémarrage est utile parce qu'elle relance un processus après une défaillance transitoire. Elle peut aussi masquer un problème persistant.

Imaginez un service qui démarre, échoue à se connecter à sa base de données, s'arrête, puis redémarre. Un rapide `docker ps` peut tomber pendant l'une de ses brèves périodes d'exécution. De l'extérieur, il semble vivant. En réalité, il n'est jamais resté stable assez longtemps pour servir l'application de manière fiable.

Nitrobase suit les redémarrages des conteneurs et traite les redémarrages répétés comme une anomalie à remonter. Lors d'un déploiement, il attend également que les services restent prêts pendant une période de stabilité plutôt que de considérer le premier démarrage réussi comme la preuve que la mise en production a fonctionné.

Le problème résolu ici n'est pas que le nombre de redémarrages soit difficile à obtenir. Le problème est de penser à le vérifier, de le comprendre dans son contexte et de repérer le schéma avant qu'il ne se transforme en panne.

## Les OOM kills méritent une meilleure explication que le code de sortie 137

L'une des expériences les moins utiles dans l'exploitation de conteneurs est de découvrir qu'un processus s'est arrêté avec le code 137.

Ce numéro peut être un indice, mais il n'indique pas immédiatement si le noyau a tué le conteneur parce qu'il a dépassé sa limite de mémoire ou si le processus s'est arrêté pour une autre raison.

Nitrobase inspecte l'état du conteneur et les événements mémoire des cgroups pour identifier les arrêts par manque de mémoire (OOM kill). Lorsqu'un tel événement survient, l'alerte peut désigner le service concerné ainsi que sa limite de mémoire configurée.

Ce contexte change la suite des opérations.

Sans lui, je risque de redémarrer le conteneur et d'attendre que la même erreur se reproduise. Avec lui, je peux décider s'il faut augmenter la limite de mémoire du service, si une charge de travail a augmenté de façon inattendue, ou si l'application présente une fuite mémoire à investiguer.

Le monitoring est d'autant plus utile lorsqu'il ne se contente pas de dire « quelque chose a échoué », mais aide à cerner pourquoi.

## L'espace disque s'épuise lentement, puis tout cède d'un coup

Les pics CPU sont visibles et la pression mémoire provoque souvent un symptôme immédiat. L'utilisation du disque est plus facile à ignorer.

Une base de données grossit. D'anciennes images s'accumulent. Les logs s'alourdissent. Des sauvegardes sont stockées en local sans jamais être purgées. Le serveur continue de fonctionner, il n'y a donc aucun moment évident qui attire l'attention.

Puis une écriture échoue.

À ce stade, le symptôme applicatif peut sembler très éloigné de sa cause. Une erreur de base de données, un déploiement raté et une sauvegarde incomplète peuvent tous avoir la même origine : un système de fichiers plein.

Nitrobase surveille l'utilisation du disque et de la mémoire du serveur et peut déclencher une alerte lorsque les seuils configurés sont franchis. La valeur ajoutée n'est pas un graphique sophistiqué : c'est la possibilité d'agir tant que le serveur dispose encore de suffisamment de marge pour récupérer sans risque.

## Les alertes doivent arriver là où je regarde déjà

Un tableau de bord de monitoring n'aide que lorsque je pense à l'ouvrir.

Pour un petit nombre d'applications auto-hébergées, je n'ai pas envie de garder une page de plus ouverte toute la journée. Je veux que les changements d'état importants arrivent sur un canal que je consulte déjà.

Nitrobase peut envoyer des notifications via :

- e-mail ;
- Slack ;
- Discord ;
- Telegram ;
- un webhook signé pour des automatisations sur mesure.

Cela permet de garder une boucle de monitoring simple :

1. Nitrobase vérifie le serveur et ses conteneurs.
2. Un état passe de normal à quelque chose qui requiert de l'attention.
3. Une alerte est enregistrée et envoyée vers le canal choisi.
4. J'ouvre le panneau ou je me connecte au serveur avec une raison précise d'investiguer.

La notification n'est pas le diagnostic. C'est le pont entre l'apparition d'un problème et le fait qu'une personne en soit informée.

## Je ne veux pas une alerte pour chaque métrique

Plus de notifications ne signifie pas automatiquement un meilleur monitoring.

Si chaque bref pic CPU génère un message, je finirai par ignorer le canal. Si une alerte se répète sans cesse tant que le même problème reste actif, le signal utile devient du bruit.

Les alertes qui m'importent sont les changements d'état ayant un sens opérationnel :

- le serveur est devenu injoignable ;
- un service censé tourner en continu s'est arrêté ;
- un conteneur est entré dans une boucle de redémarrage ;
- un OOM kill s'est produit ;
- la pression disque ou mémoire a franchi un seuil significatif ;
- le health check de l'application ne passe plus.

C'est l'orientation que je souhaite donner au monitoring de Nitrobase : chaque métrique ne mérite pas une interruption, mais chaque interruption doit expliquer ce qui a changé et où regarder.

## Ce que le monitoring de Nitrobase n'est pas

Je veux être clair sur le périmètre de cette fonctionnalité en Bêta.

Nitrobase ne cherche pas à remplacer Prometheus, Grafana, Loki, OpenTelemetry ou une plateforme de gestion d'incidents. Ces outils permettent des requêtes approfondies, des analyses sur le long terme, du traçage distribué, des tableaux de bord personnalisés et un routage d'alertes complexe.

Pour un système plus vaste, ce niveau d'observabilité est nécessaire.

Nitrobase se concentre sur la base opérationnelle des applications qui tournent sur l'infrastructure VPS qu'il gère déjà. Il sait à quel serveur appartient une application, quels conteneurs sont censés rester actifs, quel health check le template définit et quelle équipe doit recevoir la notification.

Ce contexte lui permet d'offrir des paramètres par défaut pertinents sans imposer un projet de monitoring distinct avant même de déployer la première application.

## Le problème que cette fonctionnalité cherche à résoudre

Le plus difficile dans l'auto-hébergement à petite échelle n'est souvent pas de corriger un problème. C'est de le détecter suffisamment tôt pour que le correctif reste simple.

Je veux être informé d'une boucle de redémarrage avant que les utilisateurs ne subissent des pannes intermittentes. Je veux voir un OOM kill avant de redémarrer plusieurs fois le même conteneur. Je veux une alerte disque tant qu'il est encore temps de supprimer d'anciennes données ou d'étendre le volume.

Par-dessus tout, je veux que « tout semble normal » signifie plus que « le nom du conteneur est apparu dans `docker ps` ».

Le monitoring de Nitrobase vise à transformer des signaux serveur épars en un petit ensemble d'états exploitables, visibles dans une seule interface et envoyés sur les canaux qu'une équipe utilise déjà.

Il s'agit encore d'une fonctionnalité en Bêta qui nécessite davantage de tests sur différents fournisseurs de VPS, charges de travail et stacks de conteneurs. Des seuils adaptés à une application peuvent générer du bruit pour une autre, et les health checks ne valent que par le comportement qu'ils vérifient réellement.

Mais le principe reste le même :

> Une bonne plateforme d'auto-hébergement ne doit pas seulement aider à déployer une application. Elle doit aussi vous prévenir lorsque cette application cesse silencieusement d'être en bonne santé.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
