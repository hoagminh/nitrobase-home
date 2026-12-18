---
title: "Cron était la partie facile : exécuter des tâches planifiées en toute sécurité dans des conteneurs"
description: "Je voulais ajouter des tâches planifiées à Nitrobase parce que presque toute vraie application finit par en avoir besoin..."
publishedAt: "2026-11-19"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "containers"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F27jkv5mwsgdnrv73zor5.png"
featured: false
draft: false
---

Je voulais ajouter des tâches planifiées à Nitrobase parce que presque toute vraie application finit par en avoir besoin.

Une application Laravel purge les anciennes sessions. Un service Node.js envoie un récapitulatif. Un produit adossé à une base de données génère des factures. Un petit outil interne importe un CSV chaque nuit.

Au départ, la fonctionnalité semblait presque triviale :

```text
cron expression + command = scheduled task
```

Puis j'ai commencé à me demander ce qui devrait se passer si la commande se déclenche pendant un déploiement, tourne indéfiniment, sature la mémoire, affiche un mot de passe ou cible un conteneur qui ne tourne plus.

L'analyseur cron était la partie facile.

La véritable fonctionnalité consistait à décider comment le travail planifié doit se comporter vis-à-vis du reste de l'application.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. La fonctionnalité de tâches planifiées vise à résoudre un problème concret : exécuter des commandes applicatives récurrentes depuis l'endroit même qui sait déjà où l'application est hébergée, quel service doit les exécuter et s'il est actuellement sûr d'y toucher.

## L'entrée cron traditionnelle perd le contexte

Sur un seul VPS, je peux toujours me connecter en SSH et écrire quelque chose comme ceci :

```cron
0 3 * * * docker exec my-app php artisan reports:daily
```

Cela fonctionne, mais cette ligne repose discrètement sur des connaissances stockées uniquement dans ma tête :

- le bon serveur ;
- le nom actuel du conteneur ;
- le service qui contient la commande ;
- le planning des déploiements ;
- la durée d'exécution maximale acceptable ;
- où doivent aller stdout et stderr ;
- qui doit être notifié en cas d'échec.

Six mois plus tard, l'application a peut-être migré vers un autre VPS tandis que l'ancienne entrée cron est restée en place. Le conteneur a peut-être été renommé. Un collègue peut redéployer l'application à 03:00 sans savoir qu'une tâche de génération de rapports est en plein milieu de son exécution.

La commande est automatisée, mais son contexte opérationnel ne l'est pas.

```text
System cron knows:       "run this text at 03:00"

Nitrobase also knows:    which app
                         which server
                         which service
                         whether the app is running
                         whether deploy or backup is active
                         who may inspect the output
```

C'est précisément grâce à ce contexte supplémentaire qu'un plan de contrôle prend tout son sens.

## Une tâche s'exécute dans le service, jamais sur l'hôte

La première limite que je voulais poser était simple : une tâche applicative ne doit pas devenir une commande root déguisée sur le VPS.

Les tâches Nitrobase s'exécutent via `docker exec` à l'intérieur d'un conteneur de service sélectionné. Elles ne s'exécutent pas directement sur l'hôte.

```text
Nitrobase scheduler
        |
        | docker exec
        v
Selected app service
        |
        v
Application command

Host shell access: no
```

Cela correspond à la façon dont les développeurs pensent déjà les commandes applicatives.

```text
php artisan queue:prune-batches
bin/rails runner "Report.generate"
node scripts/send-digest.js
python manage.py clearsessions
```

La commande s'exécute avec le système de fichiers, l'environnement, les paquets, l'utilisateur et les limites de ressources de ce conteneur. Si l'image de l'application ne contient pas un programme, la tâche planifiée ne peut pas utiliser par magie celui de l'hôte.

Cette limitation est intentionnelle. La tâche appartient à l'application ; elle doit donc vivre dans le périmètre d'exécution de l'application.

## Arguments directs et scripts shell sont deux outils différents

Nitrobase prend en charge deux modes de commande.

Le mode le plus sûr et le plus simple est une liste d'arguments :

```text
Program: php
Argument: artisan
Argument: reports:daily
Argument: --quiet
```

Conceptuellement, cela devient :

```text
["php", "artisan", "reports:daily", "--quiet"]
```

Chaque élément reste un argument distinct. Il n'y a aucune expansion shell, aucun pipe, aucune redirection ni interprétation accidentelle de caractères comme `;` et `$()`.

Le mode shell existe pour les tâches qui ont réellement besoin du comportement d'un shell :

```sh
php artisan cache:prune && php artisan reports:daily
```

| Mode | Idéal pour | Interprétation shell |
|---|---|---:|
| Liste d'arguments | Un seul programme avec des arguments explicites | Non |
| Script shell | Pipes, redirections, variables, plusieurs commandes | Oui |

Je préfère le mode liste d'arguments dès qu'il permet d'exprimer la tâche. Le mode shell est utile, mais il place également l'échappement, l'expansion et la gestion des secrets sous la responsabilité de l'opérateur.

## Et si un déploiement démarre au même moment ?

C'est la première question qui a transformé « ajouter cron » en une véritable fonctionnalité d'exploitation.

Imaginez qu'une tâche commence à reconstruire un index de recherche pendant qu'un déploiement remplace son conteneur. Ou qu'une sauvegarde bloque les écritures en base de données pendant qu'un import planifié insère des lignes.

Exécuter les deux simultanément est imprévisible. Nitrobase dispose déjà de verrous pour les opérations sur les serveurs et les applications ; les tâches planifiées utilisent donc la même couche de coordination.

```text
03:00 scheduled task becomes due
              |
              v
     Is the app/server busy?
          /           \
        no             yes
        |               |
        v          task policy
      run          /          \
                 skip         queue
                  |             |
            record reason   wait for idle
```

Chaque tâche peut choisir une politique en cas de collision :

- **Skip** enregistre que l'exécution n'a pas eu lieu parce que le serveur était occupé.
- **Queue** attend que l'opération en conflit libère son verrou, jusqu'au délai d'attente maximal configuré.

Aucune des deux politiques n'est universellement adaptée.

Pour un rafraîchissement de cache toutes les cinq minutes, ignorer une exécution peut convenir. Pour un traitement quotidien de facturation, attendre peut être plus sûr que de perdre silencieusement le travail de la journée.

L'essentiel est que la collision devienne un état visible, et non une situation de compétition entre deux processus shell indépendants.

## « Skipped » n'est pas synonyme de « failed »

Au départ, je pensais qu'une exécution n'avait besoin que de trois états : en cours, réussi et échoué.

Cela ne suffisait pas pour expliquer ce qui s'était réellement passé.

Nitrobase enregistre les résultats suivants :

| Statut | Signification |
|---|---|
| `success` | La commande s'est terminée normalement avec le code 0 |
| `failed` | La commande s'est terminée avec un code différent de zéro |
| `skipped` | L'application était indisponible ou une politique de verrouillage a empêché l'exécution |
| `timeout` | La commande a dépassé son temps d'exécution autorisé |
| `oom` | Le conteneur a été arrêté pour dépassement de mémoire |
| `killed` | Un signal a mis fin à la commande pour une autre raison |

Ces distinctions orientent la réaction à avoir.

```text
failed  -> inspect application error
timeout -> inspect workload or raise the time limit
oom     -> inspect memory use and container limit
skipped -> inspect scheduling and lock policy
killed  -> inspect signals and container lifecycle
```

Tout regrouper sous l'étiquette « le cron a échoué » masquerait les informations nécessaires pour résoudre le problème.

## Les timeouts nécessitent deux garde-fous

Une commande récurrente ne doit pas pouvoir tourner indéfiniment simplement parce que personne ne la surveille.

Nitrobase applique un timeout à l'intérieur du conteneur lorsque l'image fournit le shell et l'utilitaire `timeout` nécessaires. Il maintient également une échéance côté hôte autour de l'exécution Docker.

```text
Application command
        |
        +-- in-container timeout
        |
        +-- host-side Docker execution timeout
```

Le timeout interne permet de terminer proprement le processus applicatif. Le timeout externe garantit que la tâche du plan de contrôle elle-même ne reste pas bloquée si le client Docker ou le conteneur se comporte de manière inattendue.

Les images sans shell fonctionnent toujours en mode arguments directs ; elles s'appuient simplement sur la limite d'exécution externe.

La limite d'exécution par défaut est de cinq minutes, et l'instance peut configurer son maximum. Une tâche qui a légitimement besoin de plus de temps peut le demander dans cette limite.

L'objectif n'est pas de deviner la durée parfaite, mais de faire de « sans limite » une décision explicite plutôt qu'un comportement par défaut accidentel.

## Un code de sortie n'explique pas toujours un OOM kill

Un processus arrêté sous la pression mémoire peut ressembler à une erreur de signal ordinaire. Docker possède aussi un indicateur `OOMKilled`, mais celui-ci peut rester actif après un incident antérieur tant que le conteneur n'a pas redémarré.

Pour éviter d'incriminer la mauvaise exécution, Nitrobase vérifie le compteur OOM-kill du cgroup du conteneur avant et après la commande lorsque cgroup v2 le met à disposition.

```text
OOM counter before run:  4
OOM counter after run:   5
                         ^
                         this run caused an OOM kill
```

Lorsque ce compteur est indisponible, il se rabat sur la transition d'état de Docker.

C'est un petit détail d'implémentation, mais il produit un message bien plus utile que « le processus s'est terminé avec le code 137 ».

## La sortie est utile, jusqu'à ce qu'elle fasse fuiter un secret

Lorsqu'une tâche échoue la nuit, sa sortie est généralement la première chose dont j'ai besoin le matin.

Nitrobase diffuse la sortie de la tâche dans le journal d'exécution habituel et conserve une fin de journal bornée dans l'historique des exécutions. L'historique indique si la tâche était manuelle ou planifiée, quand elle a démarré, combien de temps elle a duré, son code de sortie et son statut final.

Mais la sortie d'une application peut contenir des valeurs sensibles :

```text
Connecting with DATABASE_URL=postgres://user:password@db/app
```

Avant que la sortie de la tâche ne soit persistée, Nitrobase masque les valeurs secrètes connues de l'application. Le mécanisme de masquage tient également compte des valeurs découpées sur plusieurs fragments de flux plutôt que de supposer que chaque fragment contient une ligne complète.

C'est une couche défensive, pas une garantie.

Une application peut transformer un secret, n'en afficher que des fragments, l'encoder ou récupérer à l'exécution un identifiant inconnu de Nitrobase. Une commande planifiée sûre doit donc avant tout éviter d'afficher des identifiants.

```text
Best:       command never prints the secret
Fallback:   known secret is masked from captured output
Still bad:  relying on redaction as the only protection
```

La sortie est également bornée. Ne conserver que la fin empêche une tâche bavarde de faire grossir indéfiniment la base de données du panneau tout en préservant la partie la plus susceptible de contenir l'erreur finale.

## Les exécutions manuelles rendent la planification testable

Attendre 03:00 du matin pour découvrir une faute de frappe n'est pas une bonne méthode de travail.

Chaque tâche peut aussi être déclenchée manuellement. L'exécution manuelle utilise le même périmètre de conteneur, la même coordination des verrous, le même timeout, la même gestion de la sortie et la même classification des statuts qu'une exécution planifiée.

La boucle de mise en place utile devient donc :

1. Choisir le service.
2. Saisir la commande en mode liste d'arguments ou shell.
3. Définir son timeout et sa politique en cas de serveur occupé.
4. L'exécuter manuellement.
5. Inspecter la sortie et le code de sortie.
6. Activer la planification cron.

Le test manuel ne peut pas prouver que la tâche réussira toujours, mais il intercepte les erreurs de configuration les plus courantes sans créer un second chemin d'exécution.

## Les planifications ont des limites voulues

Nitrobase valide les expressions cron à cinq champs et rejette les planifications qui s'exécutent plus fréquemment que le minimum configuré. Par défaut, ce minimum est de cinq minutes.

Il limite également le nombre de tâches par application et ne conserve qu'un nombre configuré d'exécutions récentes.

Ces limites ne visent pas à transformer Nitrobase en file de tâches à haut volume.

```text
Scheduled tasks are good for:
  - nightly cleanup
  - periodic reports
  - regular application maintenance
  - small imports and synchronizations

They are not a replacement for:
  - millisecond scheduling
  - distributed queues
  - thousands of concurrent jobs
  - workflow orchestration with dependencies
```

Si une application a besoin de nouvelles tentatives, de contrôles de concurrence, de priorités de tâches et d'un traitement durable par élément, cette logique a sa place dans un véritable système de file d'attente ou de workflow au sein de l'application.

Nitrobase gère le déclencheur récurrent et son périmètre opérationnel. Il ne prétend pas que cron soit une plateforme de tâches distribuées.

## Le redémarrage du planificateur est une autre limite

Le planificateur vit dans le processus Nitrobase et enregistre les tâches activées au démarrage du panneau. Les exécutions de tâches applicatives manquées ne sont pas rejouées après une indisponibilité.

Je pense que ce comportement mérite d'être énoncé clairement.

Un rattrapage automatique semble pratique sur le papier, mais rejouer d'un coup plusieurs commandes de maintenance manquées après une panne serveur peut être pire que de les ignorer. Certaines commandes ne sont pas idempotentes. D'autres n'ont plus de sens une fois leur fenêtre prévue dépassée.

Si une tâche doit absolument s'exécuter exactement une fois malgré une interruption, l'application doit conserver un état durable et décider du travail restant. Le planificateur ne doit pas deviner.

## Ma checklist pour une tâche récurrente en conteneur

Avant d'activer une nouvelle tâche, je me pose désormais ces questions :

- [ ] La commande s'exécute-t-elle dans le bon service ?
- [ ] Peut-elle utiliser des arguments directs au lieu d'un script shell ?
- [ ] Peut-elle être exécutée plusieurs fois sans risque ?
- [ ] Doit-elle être ignorée ou mise en file d'attente lorsqu'un déploiement ou une sauvegarde est en cours ?
- [ ] Quel est un timeout réaliste ?
- [ ] Que se passe-t-il si le processus dépasse la limite mémoire du conteneur ?
- [ ] Affiche-t-elle des identifiants, des jetons ou des données personnelles ?
- [ ] Sa sortie est-elle suffisamment concise pour être utile ?
- [ ] Qui reçoit une notification lorsqu'elle échoue ou est ignorée ?
- [ ] A-t-elle réussi lors d'une exécution manuelle ?
- [ ] Est-il acceptable de manquer une exécution lorsque le panneau est hors ligne ?

L'expression cron n'est qu'un point parmi d'autres, car c'est rarement le plus difficile.

## Le problème que cette fonctionnalité cherche à résoudre

Je n'ai pas conçu les tâches planifiées parce qu'écrire une entrée crontab est difficile.

Je les ai conçues parce qu'une entrée crontab en dehors de la plateforme applicative ne sait pas quand l'application est déplacée, déployée, sauvegardée, arrêtée, renommée ou en échec par manque de mémoire.

Nitrobase détient déjà ce contexte opérationnel. Intégrer les commandes récurrentes dans le même modèle signifie que la tâche peut suivre l'application et bénéficier des mêmes garde-fous.

```text
schedule
   + container identity
   + app/server locks
   + timeout
   + classified outcome
   + bounded, masked output
   + run history and notifications
   = an operational task, not just a cron line
```

Il s'agit encore d'une implémentation en Beta, et les charges de travail réelles révéleront des cas que je n'ai pas encore rencontrés. Vos retours m'intéressent particulièrement sur les politiques de collision, le comportement en cas d'exécution manquée, les commandes de maintenance de longue durée et le volume de sortie qu'il vaut la peine de conserver.

La leçon jusqu'ici est simple :

> Planifier une commande est facile. La planifier sans oublier tout ce qui entoure la commande, voilà la véritable fonctionnalité.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
