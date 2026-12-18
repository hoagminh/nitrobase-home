---
title: "Chiffrer les secrets au repos ne revient pas à les garder secrets"
description: "Toute plateforme de déploiement finit par demander des informations sensibles. Une clé privée SSH pour accéder à un..."
publishedAt: "2026-11-17"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "selfhosted"
  - "devops"
  - "secrets"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fcmvb9azp9mnfquss1wz1.png"
featured: false
draft: false
---

Toute plateforme de déploiement finit par demander des informations sensibles.

Une clé privée SSH pour accéder à un serveur. Un mot de passe de base de données. Des identifiants S3 pour les sauvegardes. Un token Git. Un secret applicatif qui doit devenir une variable d'environnement à l'intérieur d'un conteneur.

L'argument de sécurité facile consisterait à dire :

> « Tout est chiffré. »

Cette phrase semble rassurante, mais elle laisse de côté les questions qui comptent vraiment :

- Quelles valeurs peuvent être hachées plutôt que chiffrées ?
- Quelles valeurs doivent être récupérées en clair pour remplir leur rôle ?
- Où réside la clé de chiffrement ?
- Qui est autorisé à révéler une valeur ?
- La révélation laisse-t-elle une trace d'audit ?
- Un secret peut-il fuiter via des arguments de build ou des logs ?
- Que cesse de protéger le chiffrement une fois le panneau compromis ?

Ces questions ont façonné mon approche de la **gestion des secrets dans Nitrobase**.

Nitrobase vient tout juste d'être lancé et reste encore en **Beta**. Je ne considère pas son existence comme un substitut à un gestionnaire de secrets dédié, au durcissement de l'hôte ou à un audit de sécurité. L'objectif est plus concret : comprendre les différents types de données sensibles qu'un PaaS auto-hébergé manipule et éviter de les traiter toutes comme des chaînes interchangeables dans une base de données.

## Commencer par l'opération dont le système a besoin

Avant de choisir entre hachage et chiffrement, je me demande ce que Nitrobase doit faire de la valeur par la suite.

```text
Nitrobase a-t-il encore besoin de la valeur d'origine ?
                          │
                  ┌───────┴───────┐
                  │               │
                 Non             Oui
                  │               │
                  ▼               ▼
                Hacher         Chiffrer
```

Des exemples rendent la distinction plus claire :

| Valeur sensible | Faut-il récupérer l'original ? | Approche de stockage |
|---|---:|---|
| Mot de passe utilisateur | Non | Hash de mot de passe |
| Token API | Non | Hash du token ; token brut affiché une seule fois |
| Code de récupération 2FA | Non | Hash ; le code est à usage unique |
| Clé privée SSH | Oui | Chiffré |
| Passphrase SSH | Oui | Chiffré |
| Secret de destination de sauvegarde | Oui | Chiffré |
| Secret d'environnement applicatif | Oui | Chiffré |
| Graine TOTP | Oui | Chiffré |

Si Nitrobase n'a besoin de répondre qu'à « cette valeur soumise correspond-elle ? », stocker l'original ajouterait un risque inutile.

Si Nitrobase doit ensuite s'authentifier sur un VPS ou générer l'environnement d'exécution d'une application, un hash à sens unique ne suffit pas. La valeur d'origine doit pouvoir être récupérée, le chiffrement est donc nécessaire.

La sécurité commence par ne pas stocker ce dont le système n'a pas besoin.

## Les secrets récupérables ont un passage inévitable en clair

Prenons l'exemple d'une clé privée SSH.

Nitrobase la stocke chiffrée dans PostgreSQL. Lorsqu'un job se connecte au serveur, le panneau doit la déchiffrer et la transmettre en mémoire au client SSH.

```text
Valeur chiffrée en base de données
                │
                ▼
Déchiffrement dans le panneau en cours d'exécution
                │
                ▼
Utilisation pour une opération SSH
                │
                ▼
Aucun renvoi vers le navigateur ou les logs du job
```

Le même principe s'applique aux variables applicatives :

```text
Environnement chiffré de l'application
                │
                ▼
Génération des fichiers de déploiement
                │
                ▼
Transfert vers le VPS géré
                │
                ▼
Le conteneur reçoit les valeurs en clair à l'exécution
```

Le chiffrement au repos protège la représentation stockée. Il ne peut pas maintenir une valeur chiffrée pendant qu'un logiciel l'utilise activement comme mot de passe ou clé API.

Cela a son importance pour le modèle de menaces :

```text
Dump de base de données volé sans ENCRYPTION_KEY           → valeurs chiffrées protégées
Archive de sauvegarde sans ENCRYPTION_KEY                  → archive illisible
Utilisateur en lecture seule sans accès aux secrets        → valeurs masquées
Panneau en cours d'exécution compromis avec accès à la clé → secrets potentiellement exposés
Accès root sur le serveur applicatif géré                  → secrets d'exécution potentiellement exposés
```

Les deux dernières lignes expliquent pourquoi le « chiffrement au repos » ne devrait jamais être présenté comme une protection complète.

## Une seule clé d'installation protège de nombreuses catégories de secrets

Nitrobase dérive les clés de chiffrement à partir de la variable `ENCRYPTION_KEY` de l'installation et utilise un chiffrement authentifié pour les identifiants stockés.

Les colonnes chiffrées incluent des valeurs telles que :

- les clés privées, mots de passe et passphrases SSH ;
- les valeurs d'environnement des applications et des fichiers Compose personnalisés ;
- les identifiants de bases de données et de liaisons ;
- les identifiants des destinations de sauvegarde ;
- les secrets des canaux de notification ;
- les tokens de connexion Git et cloud ;
- les graines TOTP ;
- les tokens de connecteur Cloudflare Tunnel.

La conséquence opérationnelle est simple :

```text
Base de données Nitrobase + ENCRYPTION_KEY = état utilisable du plan de contrôle
Base de données Nitrobase − ENCRYPTION_KEY = champs chiffrés irrécupérables
```

L'installateur écrit les secrets générés dans un fichier aux permissions restrictives et indique à l'administrateur d'en conserver une copie hors de la machine.

Cette copie externe n'est pas une simple documentation de reprise facultative. Elle fait partie du système cryptographique.

## La clé ne doit pas résider dans la sauvegarde qu'elle déverrouille

Les auto-sauvegardes de Nitrobase contiennent la base de données du panneau, y compris les identifiants d'infrastructure chiffrés. L'archive est également chiffrée à l'aide de la clé d'installation.

Placer `ENCRYPTION_KEY` à l'intérieur de cette archive rendrait l'archive capable de se déchiffrer elle-même. Conserver l'unique copie à côté du panneau créerait le défaut inverse : la sauvegarde survit, mais personne ne peut l'ouvrir après la disparition du serveur du panneau.

Le kit de reprise comporte donc deux éléments distincts :

```text
Destination de sauvegarde hors site
└── nitrobase-backup.tar.gz.enc

Gestionnaire de mots de passe distinct / support hors ligne
├── ENCRYPTION_KEY
├── accès à la destination de sauvegarde
└── somme de contrôle SHA-256 consignée
```

Cette séparation crée une contrainte lors de la restauration, mais elle empêche la sauvegarde d'emporter sa propre capacité de déchiffrement.

## La révélation d'un secret est une action, pas une préférence d'affichage

Masquer un champ de mot de passe avec des points n'est pas un contrôle d'accès. Si chaque utilisateur authentifié peut cliquer sur une icône en forme d'œil, la valeur reste largement accessible.

Nitrobase sépare l'accès ordinaire en lecture de l'accès aux secrets grâce aux permissions d'équipe. Un lecteur peut inspecter l'état de l'infrastructure sans recevoir automatiquement les identifiants en clair.

Lorsqu'un utilisateur autorisé révèle explicitement un secret stocké :

1. l'interface demande une confirmation ;
2. le serveur vérifie de nouveau la permission ;
3. la valeur en clair est renvoyée pour cette action ;
4. la révélation est inscrite dans le journal d'audit.

```text
« Peut voir l'application »
              ≠
« Peut révéler ses identifiants »
```

La trace d'audit ne rend pas la divulgation sans risque, mais elle transforme cette divulgation d'un événement d'interface invisible en une action administrative traçable.

Pour certains secrets, Nitrobase évite totalement la révélation. Les secrets de build peuvent être ajoutés, remplacés ou supprimés, mais ne sont plus affichés après leur enregistrement. Les tokens API et certains mots de passe générés ne sont affichés qu'une seule fois ; seul un hash, ou aucune copie réutilisable, ne subsiste par la suite.

## Les arguments de build ne sont pas faits pour les secrets

Les builds de conteneurs introduisent un autre vecteur de fuite.

Une valeur passée comme argument de build classique peut devenir visible dans l'historique du build, les métadonnées du cache ou une couche d'image selon la manière dont le Dockerfile l'utilise.

```dockerfile
# Poor secret boundary
ARG NPM_TOKEN
RUN npm config set //registry.npmjs.org/:_authToken "$NPM_TOKEN"
```

Nitrobase sépare les arguments de build des secrets de build. Les secrets de build sont transmis via le mécanisme de montage de secret de BuildKit :

```dockerfile
RUN --mount=type=secret,id=NPM_TOKEN \
    NPM_TOKEN="$(cat /run/secrets/NPM_TOKEN)" npm install
```

L'intention est que le secret existe pour l'étape de build sans devenir un argument de build ni être copié dans la couche finale de l'image.

Cela suppose toujours que le Dockerfile se comporte correctement. Une étape de build peut délibérément afficher ou copier le secret monté. La plateforme peut fournir un transport plus sûr, mais elle ne peut pas rendre honnêtes des instructions de build non fiables.

## Les logs nécessitent une couche de défense distincte

Chiffrer la base de données ne sert à rien si le même identifiant apparaît dans l'erreur d'un job.

Les commandes opérationnelles échouent, et les outils externes incluent souvent leurs arguments, URLs ou détails de réponse dans stderr. Un client de sauvegarde peut afficher un endpoint contenant des identifiants. Une erreur SSH peut contenir des détails de connexion. Un échec de webhook peut renvoyer une partie de la configuration de sa requête.

Nitrobase traite les champs susceptibles de contenir des secrets comme sensibles lors de la création des métadonnées d'audit et des sorties d'erreur. Les services qui exécutent des commandes masquent également les valeurs connues de destinations et d'identifiants avant que les erreurs de jobs ne soient enregistrées ou affichées.

Mais le masquage des logs a une limite importante :

> C'est une dernière couche défensive, pas la preuve qu'une sortie arbitraire ne contient aucun secret.

Une application peut afficher son propre environnement. Un script personnalisé peut afficher un token. Une erreur tierce mal formée peut exposer une valeur dans un format inattendu.

Le modèle le plus sûr est le suivant :

```text
Ne pas placer le secret dans une ligne de commande lorsque c'est évitable
                                    ↓
Utiliser des fichiers, stdin, l'environnement ou des montages de secrets dédiés
                                    ↓
Masquer les valeurs connues dans la sortie capturée
                                    ↓
Restreindre l'accès en lecture aux logs des jobs
```

Chaque couche part du principe que la précédente peut faillir.

## L'authentification protège la porte d'entrée vers les opérations sur les secrets

Le stockage des secrets n'est d'aucun secours si un attaquant peut simplement se connecter en tant qu'administrateur.

Nitrobase inclut :

- une authentification par mot de passe ;
- une authentification à deux facteurs TOTP optionnelle ;
- des codes de récupération hachés à usage unique ;
- un état persistant de limitation de débit pour les tentatives de connexion et de 2FA ;
- des rôles d'équipe et des permissions ciblées ;
- des tokens API expirants dotés de portées explicites ;
- des journaux d'audit pour les actions administratives.

Ces contrôles réduisent les risques courants au niveau des comptes, mais ils ne remplacent pas le fait de placer le panneau derrière HTTPS, de restreindre l'exposition réseau, de maintenir l'hôte à jour et de protéger les comptes e-mail des administrateurs.

Le plan de contrôle a précisément de la valeur parce qu'il détient l'accès à d'autres systèmes. Il doit être traité comme une infrastructure privilégiée, et non comme un simple tableau de bord ordinaire.

## La rotation des clés est une migration, pas un remplacement de chaîne

Modifier `ENCRYPTION_KEY` dans un fichier d'environnement sans migrer les données chiffrées existantes rend les secrets stockés illisibles.

Une rotation sûre nécessite de :

1. arrêter les opérations susceptibles d'écrire de nouveaux secrets ;
2. déchiffrer chaque champ chiffré à l'aide de la clé actuelle ;
3. le chiffrer de nouveau avec la nouvelle clé ;
4. mettre à jour la configuration de l'installation ;
5. conserver l'accès aux clés précédentes tant que d'anciennes sauvegardes existent encore.

```text
secrets actuels en base               K1 ── migration ──► K2
anciennes sauvegardes d'application   K1 ────────────────► conserver K1 disponible
nouvelles sauvegardes d'application   K2
```

La migration de la base de données peut être terminée alors que le cycle de vie des sauvegardes ne l'est pas. Supprimer l'ancienne clé trop tôt peut invalider des points de restauration encore dans leur fenêtre de rétention.

Nitrobase prend en charge les clés précédentes pour cette raison. Une ancienne clé doit rester disponible jusqu'à ce que chaque archive créée avec elle ait expiré ou été remplacée.

## Ce contre quoi ce modèle de sécurité ne protège pas

Il est utile d'énoncer clairement ces limites.

Le chiffrement au repos ne protège pas les secrets lorsque :

- le processus du panneau en cours d'exécution est compromis et peut accéder à la clé ;
- un attaquant obtient un accès root sur l'hôte du panneau ;
- un attaquant obtient un accès root sur un VPS géré et lit la configuration d'exécution ;
- une application journalise délibérément son propre secret ;
- un administrateur autorisé révèle et copie un identifiant ;
- une image malveillante détourne l'environnement qui lui est fourni.

Nitrobase est un système qui doit utiliser des identifiants d'infrastructure. Ce n'est pas un service zero-knowledge dans lequel le serveur peut fonctionner sans jamais accéder aux données en clair.

L'objectif de sécurité repose donc sur plusieurs couches :

```text
Minimiser ce qui est stocké
            ↓
Hacher les valeurs qui ne demandent qu'une vérification
            ↓
Chiffrer les valeurs qui doivent être récupérées
            ↓
Restreindre et auditer l'accès aux données en clair
            ↓
Réduire l'exposition lors du build et de l'exécution
            ↓
Intégrer la perte et la compromission de clé au plan de reprise
```

## Ma check-list de gestion des secrets

- [ ] Le système a-t-il besoin de récupérer cette valeur, ou peut-il ne stocker qu'un hash ?
- [ ] Le secret est-il chiffré avant d'atteindre le stockage persistant ?
- [ ] Sa clé de chiffrement est-elle stockée hors de la base de données et des sauvegardes ?
- [ ] Les utilisateurs en lecture seule peuvent-ils le voir ou le révéler ?
- [ ] Une révélation explicite est-elle consignée dans le journal d'audit ?
- [ ] La valeur peut-elle apparaître dans une ligne de commande, une couche de build ou un log de job ?
- [ ] La destination d'exécution est-elle fiable pour recevoir la valeur en clair ?
- [ ] La clé peut-elle être renouvelée sans invalider les sauvegardes conservées ?
- [ ] La restauration a-t-elle été testée uniquement avec la sauvegarde et le kit de reprise externe ?

Cette check-list m'est plus utile que l'affirmation « nous chiffrons les secrets », car elle suit la valeur tout au long de son cycle de vie.

## Le problème que ce travail cherche à résoudre

Un PaaS auto-hébergé se situe entre les personnes et l'infrastructure. Pour réduire le travail répétitif, il reçoit des identifiants suffisamment puissants pour déployer des applications, accéder aux serveurs, restaurer des bases de données et modifier le routage.

Prétendre que ces valeurs ne deviennent jamais du texte en clair serait trompeur. Les laisser sans protection sous prétexte que le panneau en a besoin serait irresponsable.

Nitrobase essaie d'occuper l'espace pratique entre ces deux extrêmes : hacher ce qui n'a pas besoin d'être récupéré, chiffrer ce qui le doit, rendre l'accès en clair délibéré, réduire l'exposition accidentelle et documenter où s'arrête la protection.

Il est encore en Beta, et les comportements sensibles sur le plan de la sécurité ont besoin d'être examinés à l'épreuve d'environnements et de modèles de menaces qui dépassent les miens. Les retours sur la hiérarchie des clés, le modèle de révélation des secrets, le masquage des logs et le processus de reprise sont particulièrement précieux.

Le principe que je souhaite préserver est simple :

> Un secret n'est pas sécurisé simplement parce que sa colonne en base de données est chiffrée. C'est tout son parcours qui compte.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
