---
title: "Ne verrouillez pas tout le VPS pour un build de 20 minutes : verrous de jobs à deux niveaux et reprise après crash"
description: "Lorsque vous concevez un plan de contrôle qui exécute des commandes SSH et Docker sur un VPS, votre premier..."
publishedAt: "2026-12-01"
author: "nitrobase"
category: "engineering"
tags:
  - "architecture"
  - "devops"
  - "typescript"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F5ao6wrnbtct7g727uzrz.png"
featured: false
draft: false
---

Lorsque vous concevez un plan de contrôle qui exécute des commandes SSH et Docker sur un VPS, votre premier bug de concurrence apparaît vite : deux déploiements se chevauchent, écrivent dans `.env` et `docker-compose.yml` en même temps et laissent l'application cassée.

Le correctif évident est un mutex unique par serveur (`lock(serverId)`).

Cela empêche les déploiements concurrents — mais crée aussitôt un nouveau casse-tête opérationnel. Dès que l'App A lance un build Docker Git de 20 minutes ou une longue tâche de maintenance planifiée, le serveur entier est verrouillé. Impossible de modifier les variables d'environnement de l'App B, d'ajouter un domaine à l'App C ou de lancer une sauvegarde de l'App D tant que l'App A n'a pas terminé.

Pendant ce temps, un second problème reste caché jusqu'au premier redémarrage inattendu du panneau : que se passe-t-il si le processus du plan de contrôle meurt en plein milieu d'une sauvegarde ou d'une restauration après avoir déjà exécuté `docker compose stop` sur Postgres ?

Voici l'architecture derrière **le verrouillage des jobs, le drainage à l'état inactif et la reprise après crash** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Son exécuteur de jobs n'est pas un moteur de workflow distribué multi-régions comme Temporal ; il s'exécute au sein d'un unique processus de plan de contrôle avec des règles de verrouillage pures et couvertes par des tests unitaires (`locks.ts`), des hooks d'inactivité (`idle-hooks.ts`) et une reprise au démarrage (`recovery.ts`).

## 1. Des verrous à deux niveaux partageant un même registre

Plutôt que de choisir entre « verrouiller tout le serveur » et « verrouiller uniquement l'application », Nitrobase combine deux portées de verrouillage dans un seul ensemble `serverLocks` (`jobs/locks.ts`) :

- **Verrou serveur (`<serverId>`) :** détenu par les jobs de niveau serveur (`bootstrap`, `deploy`, `backup`, transferts multi-serveurs via `alsoLock`) et par les courtes mutations `withServerLock`.
- **Verrou d'application (`app:<appId>`) :** détenu par les jobs longs à l'échelle d'une application (builds Git et exécutions de tâches planifiées).

Les deux portées se bloquent mutuellement de façon asymétrique selon qu'une opération affecte une application ou l'hôte entier :

| Opération entrante | Bloquée par `<serverId>` ? | Bloquée par `app:<appId>` ? | Pourquoi |
|---|---|---|---|
| **Job à l'échelle de l'application** (build / tâche pour l'App A) | Uniquement s'il est détenu par un job global au serveur (`appId: null`), un autre job pour l'App A ou une mutation `withServerLock` globale | Uniquement si `app:A` est déjà verrouillé | Deux builds sur l'App A ne peuvent pas se chevaucher, mais les tâches et paramètres de l'App B restent libres |
| **Job de niveau serveur pour l'App B** (déploiement / sauvegarde) | Oui (y compris tout serveur `alsoLock`) | Uniquement si `app:B` est verrouillé | Le build de 20 minutes de l'App A ne bloque pas le déploiement de l'App B |
| **Job global au serveur (`appId: null`)** (bootstrap, nettoyage des orphelins) | Oui | Oui — bloqué par *n'importe quel* verrou `app:*` actif sur ce serveur | Les opérations à l'échelle de l'hôte n'entrent jamais en conflit avec des builds ou des tâches en cours |
| **Mutation `withServerLock`** (paramètres, domaines, ressources) | Oui | Uniquement `app:<appId>` lorsque `appId` est fourni ; *tous* les verrous d'application si l'opération est globale au serveur | La modification des domaines de l'App B reste réactive pendant que l'App A compile |

Lorsqu'un long build Git termine sa compilation sous son verrou `app:<appId>` et est prêt pour la courte phase de bascule, il acquiert temporairement un verrou supérieur via `ctx.withServerLock(step)` — attendant proprement qu'aucun job de niveau serveur ne détienne `<serverId>`, sans avoir bloqué le serveur pendant les 20 minutes précédentes.

## 2. Sections critiques résistantes à l'annulation et effets de bord persistés

Cliquer sur **Annuler** sur un déploiement en cours est pratique — jusqu'à ce qu'un utilisateur clique dessus en pleine restauration, entre `docker compose down` et le chargement du dump de sauvegarde.

Le `JobContext` de Nitrobase sépare les étapes normales interruptibles des étapes atomiques :

- **`ctx.critical(label, step)` :** marque une étape qui ne doit jamais être coupée en deux. Si une demande d'annulation arrive pendant une section critique, `cancelPending` est enregistré et l'annulation attend la fin de l'étape critique.
- **Journal des effets de bord persistés (`servicesStopped`, `setWorkDir`, `setRollback`) :** avant qu'un job n'arrête des conteneurs (par exemple, arrêter une base de données avant une sauvegarde à froid) ou ne crée un répertoire de travail temporaire sur le VPS, il persiste ces noms de services et chemins de dossiers exacts dans la ligne du déploiement *avant* de rendre la main.

Même si le job se termine en erreur — ou si le processus Node est tué par un `SIGKILL` cinq millisecondes plus tard — la base de données sait déjà quels services ont été laissés à l'arrêt et quel dossier temporaire a été abandonné sur le disque.

## 3. Reprise après crash au démarrage (et adoption)

Comme les jobs en cours vivent dans le processus du plan de contrôle, tout déploiement encore marqué `pending` ou `running` dans Postgres après un redémarrage du processus a forcément été interrompu par un crash ou un redémarrage.

Au démarrage, `recoverOrphanedJobs()` s'exécute une seule fois (`deployments.server.ts` + `jobs/recovery.ts`) :

```text
Control plane boots
        │
        ├── Instance paused (restored/cloned DB)? ──► skip recovery (never fight the live owner!)
        │
        v
1. hook.adopt()
        └─ Let features claim surviving jobs (e.g. a panel self-upgrade finished by the new panel)
        v
2. Mark remaining pending/running rows failed (JOB_INTERRUPTED)
        v
3. hook.onInterrupted(ids) + hook.removeWorkDir(...)
        └─ Notify owning features & delete orphaned staging folders on remote VPSes
        v
4. Group stoppedServices per app ──► launch one locked `app_recover` job per affected app
        └─ Brings back ONLY the services the dead job had stopped
```

Notez deux détails discrets qui empêchent la reprise elle-même de provoquer des dégâts :

- **Garde d'instance en pause :** si le panneau a démarré depuis une base de données restaurée ou clonée (`instancePauseReason()`), la reprise au démarrage est entièrement ignorée afin qu'un panneau cloné n'aille jamais redémarrer des conteneurs sur des serveurs appartenant à la véritable instance de production.
- **Adoption avant mise en échec :** une auto-mise à jour du panneau redémarre volontairement le plan de contrôle en plein milieu d'un job ; appeler `hook.adopt()` *avant* de marquer les jobs comme `JOB_INTERRUPTED` permet au panneau fraîchement démarré de reprendre la main et de finaliser proprement l'enregistrement de la mise à jour.

## 4. Drainage séquentiel avec hooks d'inactivité protégés par backoff

Que se passe-t-il lorsque vous modifiez les routes Traefik d'une application alors qu'un autre job détient le verrou du serveur ?

Plutôt que de rejeter la modification ou de lancer un démon de file d'attente séparé en arrière-plan, Nitrobase enregistre `routesPending` et attache un écouteur d'inactivité (`jobs/idle-hooks.ts`) qui se déclenche dans `releaseServer(serverId)` dès que le verrou serveur est relâché :

1. `pendingRoutesListener` sélectionne l'application la **plus ancienne** ayant `routesPending` dont le délai de refroidissement est écoulé, puis démarre *un* job de mise à jour des routes.
2. Lorsque ce job se termine et libère le verrou serveur, `releaseServer` notifie à nouveau l'écouteur — drainant les applications en attente strictement les unes après les autres, sans aucune infrastructure de file d'attente supplémentaire.
3. Pour garantir qu'une mise à jour de route défectueuse ne puisse jamais boucler à l'infini, chaque application dispose en mémoire d'un délai de backoff `backoffMs` (`attempts`). Si le démarrage du job échoue uniquement parce qu'un autre job a pris le verrou en premier, l'entrée de backoff est immédiatement effacée afin qu'il s'exécute dès la prochaine libération du verrou ; si le job s'est réellement exécuté et a échoué, le délai augmente et l'interface continue de proposer un bouton manuel « Appliquer les routes ».

## Ce qu'un exécuteur de jobs en mémoire ne vous offre toujours pas

Un ensemble de verrous en mémoire et un système de hooks d'inactivité gardent le déploiement simple sur un seul nœud de plan de contrôle (sans Redis ni broker externe), mais cela suppose **un unique processus de plan de contrôle actif** par base de données. Une mise à l'échelle horizontale actif-actif sur plusieurs réplicas du plan de contrôle nécessiterait de déplacer les verrous et les notifications d'inactivité vers des verrous consultatifs Postgres ou une file d'attente partagée.

## Ma checklist pour les exécuteurs de jobs de PaaS / plan de contrôle

- [ ] Séparer les verrous au niveau de l'hôte des verrous au niveau de l'application afin qu'un build de 20 minutes ne bloque jamais d'autres applications sur le même serveur
- [ ] Laisser les longs jobs à l'échelle d'une application monter brièvement en privilège (`withServerLock`) uniquement pour l'étape finale de bascule
- [ ] Envelopper les étapes destructrices ou non interruptibles dans des sections critiques résistantes à l'annulation
- [ ] Persister `stoppedServices` et `workDir` *avant* de modifier l'hôte afin que la reprise au démarrage puisse nettoyer après un `SIGKILL`
- [ ] Protéger la reprise au démarrage par une étape d'adoption (pour les auto-mises à jour) et une vérification d'instance clonée
- [ ] Ajouter un backoff par application aux écouteurs de libération de verrou afin que des jobs de suivi en échec ne puissent pas boucler en boucle serrée

Une bonne gestion de la concurrence dans un PaaS auto-hébergé consiste surtout à réduire le rayon d'impact : laisser les autres applications continuer à fonctionner pendant l'exécution des jobs longs, et laisser suffisamment de traces sur le disque pour reprendre proprement lorsque le processus meurt.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
