---
title: "Le plus difficile avec un terminal SSH dans le navigateur, c'est de le fermer"
description: "Un terminal dans le navigateur ressemble à une fonctionnalité d'interface simple :    xterm.js dans le navigateur ..."
publishedAt: "2026-11-22"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "selfhosted"
  - "devops"
  - "websockets"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fuwh7459lzeigmq8cv3jc.png"
featured: false
draft: false
---

Un terminal dans le navigateur ressemble à une fonctionnalité d'interface simple :

```text
xterm.js in browser  <──WebSocket──>  SSH PTY on VPS
```

La plupart des tutoriels l'implémentent en cinquante lignes. On effectue un upgrade WebSocket, on connecte un client SSH, on redirige `stdin` dans un sens et `stdout` dans l'autre.

Le plus difficile n'est pas d'ouvrir le shell.

Le plus difficile, c'est tout ce qui se passe pendant que cette connexion WebSocket reste ouverte :

- Que se passe-t-il si un autre onglet du navigateur ouvre une connexion WebSocket en utilisant le cookie de l'utilisateur ?
- Que se passe-t-il si un administrateur retire cet utilisateur de l'équipe alors que sa session bash est toujours ouverte ?
- Que se passe-t-il si l'utilisateur ferme l'onglet *pendant* que le handshake SSH est encore en cours de connexion ?
- Que se passe-t-il si quelqu'un laisse un prompt root interactif inactif pendant six heures ?
- Que se passe-t-il si quelqu'un colle 50 Ko de texte ou envoie une trame de redimensionnement de 10 000 colonnes ?

Ce sont ces questions qui ont façonné le **gestionnaire de terminal WebSocket** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Fournir un shell hôte ou de conteneur depuis un panneau web présente un réel risque opérationnel ; le gestionnaire de terminal est donc conçu autour de garde-fous explicites plutôt que de traiter la WebSocket comme un simple tuyau.

## Les navigateurs n'appliquent pas CORS sur les upgrades WebSocket

Une requête `fetch()` cross-origin standard est bloquée par les navigateurs, à moins que le serveur ne l'autorise explicitement via les en-têtes CORS.

Les upgrades WebSocket se comportent différemment. N'importe quelle page tierce peut tenter :

```js
new WebSocket("wss://your-panel.example.com/api/servers/<id>/terminal");
```

Si l'utilisateur est connecté à votre panneau, le navigateur joint automatiquement le cookie de session à ce handshake WebSocket. Sans vérification explicite de l'origine, un site web malveillant pourrait se connecter au endpoint shell de votre panneau au nom de l'utilisateur — une attaque connue sous le nom de **Cross-Site WebSocket Hijacking (CSWSH)**.

Nitrobase vérifie `Origin` avant d'accepter l'upgrade :

```text
WebSocket upgrade request
        |
        +--> Origin header missing or malformed      --> 403 Forbidden
        |
        +--> Origin host != Host / X-Forwarded-Host  --> 403 Forbidden
        |
        +--> Origin host matches                     --> check cookie + RBAC
```

Les navigateurs joignent toujours l'en-tête `Origin` lors des upgrades WebSocket et le JavaScript côté client ne peut pas le falsifier ; comparer `Origin` à l'en-tête cible `Host` (ou `X-Forwarded-Host` transmis par le proxy) bloque donc les upgrades cross-site avant même toute recherche de session ou opération SSH.

## Ouvrir une session est une vérification HTTP ; la garder ouverte est un problème d'état

Sur des routes API HTTP classiques, révoquer la session d'un utilisateur ou modifier son rôle dans l'équipe prend effet dès la requête suivante.

Un terminal WebSocket est différent. Une fois l'upgrade effectué, il peut rester connecté pendant des heures sans émettre la moindre nouvelle requête HTTP.

Imaginez un scénario d'équipe réaliste :

```text
14:00  User opens a host shell as a Team Operator (allowed)
14:05  Admin removes User from the team (or drops terminal permission)
14:06  Browser WebSocket is STILL connected to bash on the VPS
```

Vérifier les permissions uniquement lors de l'`upgrade` laisse ce shell actif jusqu'à ce que l'utilisateur ferme volontairement l'onglet.

Nitrobase enregistre chaque socket de terminal ouverte (et chaque flux SSE en direct) dans un registre de connexions actives en mémoire (`trackLiveConnection`). Chaque entrée suivie consigne `sessionId`, `userId`, le `teamId` actif et la permission requise (`server.terminal` pour les shells hôtes, `app.terminal` pour les shells de conteneurs) :

1. **Hooks de révocation immédiate :** La déconnexion ou la révocation d'une session notifie immédiatement les connexions actives correspondantes.
2. **Filet de sécurité par revalidation périodique :** Toutes les 30 secondes, le registre valide en masse les sessions actives et les permissions d'équipe auprès de la base de données.

Lorsqu'une session expire ou que le membre perd la permission `server.terminal` ou `app.terminal`, Nitrobase écrit une bannière localisée directement dans le flux du terminal, arrête le PTY/exécuteur distant et ferme la WebSocket avec des codes de fermeture personnalisés (`4403` si l'accès de l'équipe a changé, `4401` si la session est terminée).

## Fermer un onglet en plein handshake provoque des fuites de shells distants

Se connecter à un VPS distant en SSH prend du temps : la latence réseau, l'authentification par clé et le lancement d'un PTY sur le serveur se produisent tous de manière asynchrone après le déclenchement de l'événement `open` de la WebSocket.

Si l'utilisateur actualise la page ou ferme l'onglet du navigateur 200 millisecondes après avoir cliqué sur « Terminal », l'événement `close` de la WebSocket se déclenche *avant* que `executor.shell()` n'ait fini de se résoudre :

```text
t=0ms    WS open -> start async SSH connect + PTY spawn
t=150ms  User closes tab -> WS close fires (session doesn't exist yet!)
t=400ms  SSH connect finishes -> PTY spawns -> nobody is listening!
```

Sans suivi explicite, ce processus orphelin `bash` ou `docker exec -it` reste ouvert indéfiniment sur le serveur géré.

Nitrobase positionne un drapeau `closed` sur l'état de la connexion lorsque `close` se déclenche et le vérifie à deux points de contrôle dans le chemin d'initialisation asynchrone :

- juste après la résolution de `getExecutor(target.server)` ;
- juste après la résolution de `executor.shell(...)`.

Si `state.closed` est passé à `true` pendant l'attente de l'une de ces étapes, `teardown()` ferme immédiatement la session shell ainsi que l'exécuteur SSH sous-jacent.

## Les trames d'entrée, les collages et les dimensions de redimensionnement ne sont pas fiables

Même un utilisateur de terminal authentifié ne devrait pas pouvoir faire planter un processus PTY ou bloquer le serveur avec des trames WebSocket malformées.

Nitrobase valide et borne chaque trame dans `parseTerminalMessage()` :

| Contrôle | Limite / Comportement | Raison d'être |
|---|---|---|
| Plafond d'entrée par trame | `4 KiB` (`4096` unités de code UTF-16) | Les trames surdimensionnées sont rejetées en entier avec une notification dans le terminal au lieu d'être mises en mémoire tampon indéfiniment |
| Découpage des collages côté client | `chunkTerminalInput()` | Découpe les gros collages en trames ordonnées de moins de `4 KiB`, en préservant les paires de substitution UTF-16 et en tenant compte de l'expansion d'échappement JSON (jusqu'à 6x pour les caractères de contrôle) |
| Bornes de redimensionnement du terminal | `cols` : `10..500`, `rows` : `5..200` | Empêche l'envoi au PTY de charges utiles de redimensionnement négatives, `NaN` ou démesurées |
| Délai d'inactivité | `TERMINAL_IDLE_TIMEOUT_MS` | Ferme les shells laissés sans surveillance ; réinitialisé par de véritables trames d'entrée, jamais par des événements de redimensionnement en arrière-plan |

Notez cette dernière distinction : les fenêtres de navigateur se redimensionnent lorsqu'un ordinateur portable est branché sur un dock ou passe en écran partagé. Réinitialiser le minuteur d'inactivité sur les trames `resize` risquerait de maintenir accidentellement un terminal abandonné ouvert ; seule une saisie interactive le réinitialise donc.

De plus, si un utilisateur commence à saisir des commandes alors que la session SSH est encore en cours de connexion (`t=100ms`), `message` attend `state.ready` afin que ces premières frappes soient mises en file d'attente proprement et transmises dès que le PTY est prêt — ou ignorées si la connexion a échoué.

## Les shells de conteneur et les shells hôtes ont des permissions distinctes

Tout coéquipier ayant besoin d'inspecter un conteneur applicatif ne doit pas nécessairement obtenir un shell de connexion sur l'hôte VPS sous-jacent.

Nitrobase sépare l'accès au terminal en deux endpoints et deux permissions RBAC distinctes :

- **`/api/servers/:serverId/terminal` (`server.terminal`) :** Ouvre un shell hôte sur le VPS géré.
- **`/api/apps/:appId/terminal?service=...` (`app.terminal`) :** Exécute une commande `docker exec -it` de confiance directement à l'intérieur d'un conteneur de service spécifique plutôt que de placer l'utilisateur sur le prompt root du VPS.

Les deux endpoints partagent exactement le même garde-fou `createTerminalHandler()`, les mêmes vérifications d'origine, le suivi de révocation en direct, le minuteur d'inactivité et la piste d'audit. Chaque session enregistre à la fois un événement d'audit d'ouverture et un événement d'audit de fermeture contenant la raison de fin (`closed`, `TERMINAL_IDLE`, `TERMINAL_ACCESS_CHANGED` ou `TERMINAL_SESSION_ENDED`).

## Ce contre quoi un terminal dans le navigateur ne protège toujours pas

Un garde-fou de terminal contrôle *qui* peut ouvrir et conserver un shell via HTTP/WebSocket.

Une fois qu'un opérateur autorisé dispose d'un shell hôte ou d'un shell de conteneur actif, il détient tous les privilèges associés à l'utilisateur SSH ou à l'utilisateur de conteneur sous-jacent. Les vérifications d'origine et la révocation en direct ne restreignent pas les commandes qu'un utilisateur autorisé exécute dans sa session, et ne remplacent ni des utilisateurs de conteneur à privilèges minimaux ni la gestion des clés SSH au niveau de l'hôte.

## Ma checklist pour un terminal WebSocket

Avant de déployer un shell interactif dans un plan de contrôle web, voici les garde-fous que je vérifie :

- [ ] L'upgrade WebSocket valide-t-il `Origin` par rapport à `Host` / `X-Forwarded-Host` ?
- [ ] Les permissions sont-elles vérifiées à la fois lors de l'`upgrade` et à nouveau dans `open` ?
- [ ] La révocation d'une session ou le changement d'un rôle d'équipe met-il immédiatement fin aux terminaux déjà ouverts ?
- [ ] Une déconnexion pendant que SSH est encore en cours de connexion nettoie-t-elle le PTY nouvellement créé au lieu de le laisser fuiter ?
- [ ] Les valeurs `rows` et `cols` fournies par le client sont-elles bornées à des plages d'entiers raisonnables ?
- [ ] Les trames d'entrée WebSocket ont-elles une taille bornée, avec un découpage sûr des gros collages côté client ?
- [ ] Les shells inactifs sont-ils fermés automatiquement, sans laisser les événements `resize` les maintenir en vie ?
- [ ] L'ouverture et la fermeture du terminal (avec le motif) sont-elles toutes deux consignées dans le journal d'audit ?

Connecter `xterm.js` à un flux SSH vous donne une démo fonctionnelle en un après-midi. Construire autour le chemin de fermeture et de révocation est ce qui permet de le laisser en production en toute sécurité.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
