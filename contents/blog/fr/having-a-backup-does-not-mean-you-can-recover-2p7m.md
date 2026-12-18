---
title: "Avoir une sauvegarde ne signifie pas que vous pouvez restaurer"
description: "Pendant un temps, ma définition d'une sauvegarde réussie était simple : une archive était créée comme prévu, sa..."
publishedAt: "2026-11-07"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "database"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmycd87eexi4jgey40gtz.png"
featured: false
draft: false
---

Pendant un temps, ma définition d'une sauvegarde réussie était simple : une archive était créée comme prévu, sa taille semblait cohérente et la tâche ne signalait aucune erreur.

Si le tableau de bord affichait une coche verte, je me sentais en sécurité.

J'ai fini par comprendre que cela prouvait seulement qu'un fichier avait bien été créé. Cela ne prouvait pas que les données qu'il contenait étaient cohérentes, et cela ne garantissait certainement pas que je pourrais l'utiliser pour remettre une application en ligne.

Lorsque j'ai commencé à travailler sur Nitrobase, j'ai dû réfléchir à ce problème plus sérieusement. Une sauvegarde n'est pas qu'une simple tâche exécutée à 2 h du matin. C'est un processus complet : savoir quoi sauvegarder, où le stocker et comment le restaurer lorsqu'un VPS tombe en panne.

Nitrobase vient tout juste d'être lancé et est actuellement en version **Beta**. À ce stade, je ne veux pas mettre l'accent sur une longue liste de fonctionnalités. Je veux me concentrer sur le problème que le produit vise à résoudre : offrir aux personnes qui pratiquent l'auto-hébergement un processus de sauvegarde et de restauration plus clair, plutôt que de les laisser avec des fichiers de sauvegarde qu'elles risquent de ne pas pouvoir utiliser.

## Copier un volume ne suffit pas toujours à sauvegarder une base de données

La première méthode de sauvegarde à laquelle beaucoup pensent — moi le premier — consiste à archiver le volume d'un conteneur et à le copier ailleurs.

Cela peut suffire pour des fichiers statiques. Les bases de données sont différentes.

PostgreSQL, MySQL ou MongoDB peuvent être en train d'écrire des données, de mettre à jour des index ou de traiter des transactions pendant que l'outil de sauvegarde lit le volume. Les fichiers copiés peuvent donc refléter des instants différents dans le temps.

La tâche de sauvegarde réussit tout de même. La taille de l'archive semble toujours correcte. Le problème n'apparaît que lorsque la base de données refuse de démarrer après une restauration, ou pire, démarre avec des données incohérentes.

C'est pourquoi Nitrobase adapte la sauvegarde au type d'application au lieu de traiter tous les conteneurs de la même façon. Un processus fiable peut nécessiter de :

1. mettre en pause les tâches qui écrivent des données ;
2. créer un dump cohérent de la base de données ;
3. rassembler les volumes et les fichiers de configuration nécessaires ;
4. préserver les métadonnées indispensables à la restauration ;
5. déplacer la sauvegarde hors du serveur qui exécute l'application.

L'objectif des templates Nitrobase est de décrire quelles données doivent être sauvegardées et comment une base de données doit être préparée. Pour moi, résoudre ce problème compte bien plus que d'ajouter simplement un bouton « Sauvegarder » dans un tableau de bord.

## Une sauvegarde doit se trouver hors de la zone de panne

Conserver une sauvegarde sur le VPS source est pratique. C'est rapide, simple à configurer et cela ne nécessite aucun service supplémentaire.

Mais si le disque tombe en panne, si le VPS est supprimé par erreur ou si l'ensemble du serveur devient indisponible, cette sauvegarde disparaît en même temps que les données d'origine.

Le processus sur lequel travaille Nitrobase permet d'envoyer les sauvegardes vers un stockage externe, comme des services compatibles S3, Cloudflare R2 ou Backblaze B2. L'important n'est pas le nombre d'options de stockage, mais d'éviter que les données d'origine et leur copie de secours ne disparaissent lors du même incident.

La planification et les politiques de rétention doivent également être prises en compte. Conserver trop peu de sauvegardes limite les points de restauration disponibles. Tout garder indéfiniment finit par saturer tout l'espace de stockage disponible.

Pour un petit projet, je commence généralement par un plan simple :

- créer une sauvegarde chaque jour ;
- conserver au moins les sept copies les plus récentes ;
- stocker une copie en dehors du VPS de production ;
- restaurer périodiquement une sauvegarde dans une application distincte.

Les chiffres exacts importent moins que leur adéquation avec la quantité de données que vous pouvez vous permettre de perdre et le délai que vous pouvez tolérer pour remettre l'application en service.

## Le vrai problème apparaît au moment de restaurer

C'est sans doute la leçon la plus importante que j'aie apprise : si je n'ai jamais testé une restauration, je ne sais pas vraiment si j'ai une sauvegarde.

Un incident en cours est le pire moment pour découvrir qu'il manque des variables d'environnement dans une archive, qu'elle attend une version d'image différente ou qu'elle exige un mot de passe dont personne ne se souvient.

Nitrobase est conçu pour qu'une sauvegarde puisse être restaurée dans l'application existante ou utilisée pour en créer une nouvelle. Cette seconde option permet de tester la copie restaurée sans toucher à la production.

Le processus que je souhaite est direct :

1. créer une application distincte à partir de la sauvegarde ;
2. confirmer que ses conteneurs démarrent ;
3. vérifier les données et les fonctionnalités critiques ;
4. basculer le trafic uniquement une fois l'application restaurée prête.

Un test de restauration périodique m'en apprend généralement plus que des dizaines de notifications « sauvegarde réussie ».

## Les mises à jour d'applications nécessitent aussi un retour en arrière

Tous les incidents ne commencent pas par une panne matérielle. Beaucoup démarrent par un changement banal : une nouvelle image de conteneur, une mise à jour de configuration ou un commit fraîchement déployé.

L'un des problèmes que Nitrobase vise à résoudre est d'intégrer la sauvegarde au processus de mise à jour :

1. créer un point de restauration avant d'apporter une modification ;
2. déployer la nouvelle version ;
3. exécuter un contrôle de santé ;
4. revenir en arrière si la nouvelle version ne fonctionne pas.

Auparavant, je pensais que la sauvegarde et le rollback étaient une seule et même chose. En pratique, ils protègent des parties différentes du système. Un rollback restaure la version précédente de l'application. Une sauvegarde protège l'état des données lorsqu'une mise à jour modifie une base de données ou un volume.

Ensemble, ils font qu'une mise à jour ressemble moins à un saut dans l'inconnu. Elle devient un processus doté d'un point de départ, d'une étape de vérification et d'un chemin de retour.

## Migrer vers un autre VPS est aussi un problème de restauration

Lorsque je changeais de gamme de serveur, de fournisseur ou que je déplaçais une charge de travail vers une autre région, j'avais l'habitude de créer une sauvegarde, copier les fichiers, recréer le projet Compose, mettre à jour le domaine et vérifier chaque conteneur manuellement.

Oublier une seule variable d'environnement pouvait rallonger le processus de plusieurs heures.

C'est pourquoi le flux de migration d'application de Nitrobase est conçu pour :

1. sauvegarder l'application sur le serveur source ;
2. la restaurer sur le serveur de destination ;
3. vérifier le nouveau déploiement ;
4. supprimer l'ancienne copie uniquement une fois la destination opérationnelle.

Si le processus échoue, la destination incomplète est nettoyée et l'application d'origine est redémarrée.

Ce qui compte pour moi, c'est que le serveur source ne soit pas supprimé trop tôt. Je veux conserver un moyen de revenir en arrière tant que je ne suis pas certain que le nouvel hébergement de l'application fonctionne.

## L'outil de gestion peut lui aussi devenir un point de défaillance

Il y a un autre angle mort que j'ai remarqué assez tard : nous sauvegardons souvent nos charges de travail, mais nous oublions de sauvegarder l'outil qui les gère.

Le panneau Nitrobase contient les informations relatives aux serveurs, aux applications et à la configuration des sauvegardes. Si la machine hébergeant ce panneau tombe en panne sans copie de cet état, je devrais reconstruire l'environnement de gestion de mémoire.

Nitrobase vise à combler cet angle mort grâce à une auto-sauvegarde chiffrée de l'état du panneau. Cela ne remplace pas la protection des clés SSH, des identifiants ou de la documentation de réponse aux incidents, mais cela offre un point de départ plus clair pour reconstruire le panneau ailleurs.

## La checklist que j'utilise

Après avoir travaillé sur cette fonctionnalité, j'ai commencé à utiliser ces questions pour évaluer un plan de reprise :

- Quelles bases de données, quels volumes, quels fichiers téléversés et quels fichiers de configuration suis-je en train de sauvegarder ?
- Au moins une copie est-elle stockée en dehors du VPS de production ?
- Quand la dernière sauvegarde réussie a-t-elle été exécutée ?
- Qui a accès aux identifiants nécessaires à la restauration ?
- Combien de temps faudrait-il pour reconstruire l'application sur un nouveau VPS ?
- La dernière sauvegarde a-t-elle déjà été restaurée avec succès ?
- Si une mise à jour échoue, comment la version de l'application et ses données reviendront-elles à un état connu ?

Si je ne peux pas répondre clairement à ne serait-ce qu'une seule de ces questions, je sais que le processus présente encore une faille.

## Le problème que Nitrobase Beta vise à résoudre

Auparavant, je voyais la sauvegarde comme un résultat : un fichier `.tar.gz`, un dump de base de données ou une ligne de log indiquant un succès.

Aujourd'hui, je la vois comme un cycle : créer la bonne copie, la déplacer hors de la zone de panne, tester la restauration et faire évoluer le processus à mesure que l'application change.

C'est précisément le problème que Nitrobase cherche à résoudre dans sa version Beta : faire de la sauvegarde et de la restauration un processus visible, répétable et testable, plutôt qu'un ensemble de fichiers et de commandes dont on ne se souvient qu'après un incident.

Comme le produit vient tout juste d'être lancé, Nitrobase a encore besoin de retours et de tests en conditions réelles. Il ne promet pas d'éliminer tous les risques opérationnels. Son objectif actuel est plus simple : aider les personnes qui pratiquent l'auto-hébergement à préparer une procédure de restauration claire avant d'en avoir réellement besoin.

Si vous hébergez vous-même une application et que vous n'avez jamais testé votre dernière sauvegarde, c'est peut-être le bon moment pour le faire.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
