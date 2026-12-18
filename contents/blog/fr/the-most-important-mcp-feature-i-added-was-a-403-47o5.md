---
title: "La fonctionnalité MCP la plus importante que j'ai ajoutée était un 403"
description: "Les démos MCP commencent généralement par la partie la plus captivante. Vous connectez un assistant IA à un service, posez une..."
publishedAt: "2026-11-18"
author: "nitrobase"
category: "engineering"
tags:
  - "mcp"
  - "supabase"
  - "selfhosted"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fdtwwf114mpb30j0av175.png"
featured: false
draft: false
---

Les démos MCP commencent généralement par la partie la plus captivante.

Vous connectez un assistant IA à un service, posez une question en langage courant et le regardez inspecter des schémas, explorer des données ou vous aider dans vos tâches de développement.

Cependant, lorsque j'ai envisagé d'ajouter une route MCP au modèle Supabase dans **Nitrobase**, ma première question était nettement moins captivante :

> Que doit-il se passer lorsqu'une personne sur l'Internet public découvre le point de terminaison ?

Pour l'instant, la réponse est volontairement banale :

```http
HTTP/1.1 403 Forbidden

Access is forbidden.
```

Ce comportement par défaut est la fonctionnalité qui m'importe le plus.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Son support de MCP est actuellement centré sur les déploiements Supabase : Nitrobase préserve une route dédiée vers le point de terminaison MCP de Supabase Studio, mais cette route reste bloquée à moins que le propriétaire du serveur ne choisisse explicitement de l'ouvrir à des adresses locales de confiance.

Il ne s'agit pas de donner à une IA un contrôle illimité sur un VPS. Il s'agit de mettre à disposition une interface utile sans la transformer discrètement en une surface d'administration publique.

## Pourquoi MCP est utile ici

MCP, ou Model Context Protocol, offre à un client d'IA un moyen structuré de communiquer avec un outil ou une source de données.

Sans lui, une conversation typique autour d'une base de données devient une boucle de copier-coller :

```text
Open terminal
    |
Run a schema command
    |
Copy the output
    |
Paste it into the assistant
    |
Receive a suggested query
    |
Copy it back to the terminal
```

Avec une instance Supabase compatible MCP, le client peut découvrir les capacités mises à disposition par Supabase et les utiliser en contexte.

Cela permet d'accélérer des tâches telles que :

- comprendre un schéma de base de données peu familier ;
- rechercher pourquoi une requête applicative échoue ;
- préparer du SQL tout en gardant le schéma réel sous les yeux ;
- explorer un projet de développement sans devoir exporter le contexte à répétition ;
- aider un coéquipier à s'orienter dans une stack Supabase auto-hébergée.

L'intérêt est évident : moins de travail intermédiaire entre la question et le système qui détient la réponse.

Le risque est tout aussi évident : le système qui détient la réponse peut également contenir des données de production.

## Une route est aussi une frontière de sécurité

Une stack Supabase auto-hébergée regroupe plusieurs services derrière un point d'entrée public unique. Nitrobase utilise une chaîne de proxy inverse pour acheminer chaque chemin vers le bon service.

Le chemin MCP ressemble approximativement à ceci :

```text
MCP client
    |
    | HTTPS /mcp
    v
Application reverse proxy
    |
    v
Supabase gateway
    |
    | /api/mcp
    v
Supabase Studio MCP handler
```

Ajouter le chemin au proxy est techniquement simple. Décider ce qui est autorisé à le traverser constitue le véritable travail.

Le modèle Supabase de Nitrobase définit donc deux frontières :

| Chemin entrant | Rôle | Comportement par défaut |
|---|---|---|
| `/api/mcp` | Chemin interne de Studio | Bloqué |
| `/mcp` | Point d'entrée MCP prévu | Bloqué |

Le chemin interne direct est refusé afin qu'il ne puisse pas devenir un contournement accidentel. La route `/mcp`, plus propre, démarre également avec une règle d'arrêt de requête qui renvoie `403`.

En d'autres termes, déployer Supabase ne publie **pas** automatiquement sa capacité MCP.

```text
MCP code exists        yes
Proxy route exists     yes
Public access exists   no
```

Cette distinction est facile à perdre de vue lorsqu'une fonctionnalité est réduite à une simple case à cocher intitulée « Activer MCP ».

## L'ouverture doit être un choix délibéré

Le modèle actuel inclut une « zone de danger » explicite dans la configuration de sa passerelle. Pour autoriser l'accès MCP, l'opérateur doit supprimer la règle d'arrêt par défaut, activer la restriction par IP et ajouter les adresses locales de confiance.

Une version simplifiée de la politique prévue ressemble à ceci :

```yaml
plugins:
  - name: ip-restriction
    config:
      allow:
        - 127.0.0.1
        - 10.0.0.24
```

L'important n'est pas la syntaxe YAML, mais la décision que représente chaque adresse.

```text
Who needs MCP access?
        |
        +-- AI client on the same machine -> loopback address
        |
        +-- Client over a private network -> private/VPN address
        |
        +-- Everyone on the internet      -> do not allow by default
```

Une liste d'autorisation ne constitue pas une authentification complète, et elle ne remplace ni la sécurité du transport ni le propre modèle d'autorisation de Supabase. C'est une première barrière qui réduit le nombre de machines pouvant même atteindre le point de terminaison.

Pour un produit en Beta, je préfère rendre cette frontière visible plutôt que de prétendre que chaque client MCP et chaque topologie réseau peuvent être configurés en toute sécurité avec un seul interrupteur universel.

## Pourquoi je ne l'ai pas rendu public après le déploiement

Nitrobase sait déjà comment attribuer une route HTTPS à une application. Il aurait été facile de rendre `/mcp` immédiatement accessible et de présenter cela comme une prise en main plus fluide.

Mais la commodité au moment du déploiement peut créer des ambiguïtés par la suite :

- Le point de terminaison a-t-il été ouvert pour le développement local ou pour la production ?
- Le client s'exécute-t-il sur le VPS, sur un ordinateur portable ou sur un service d'IA hébergé ?
- Quel rôle de base de données le serveur MCP utilisera-t-il ?
- Les outils disponibles peuvent-ils uniquement inspecter l'état, ou peuvent-ils le modifier ?
- Les prompts et les résultats d'outils quittent-ils le réseau de l'opérateur ?
- Le point de terminaison restera-t-il exposé une fois l'expérimentation terminée ?

Nitrobase ne peut pas répondre à ces questions simplement parce qu'il a installé la stack.

Le comportement par défaut le plus sûr est donc :

```text
deploy capability -> keep it closed -> understand the client -> open the narrowest path
```

Cela ajoute une étape manuelle, mais évite qu'un modèle d'infrastructure prenne une décision de sécurité à la place de chaque utilisateur.

## MCP ne dispense pas de comprendre les permissions

Disposer d'outils structurés vaut mieux que de demander à un assistant d'improviser des commandes shell, mais « structuré » ne signifie pas automatiquement « sûr ».

Il existe plusieurs couches distinctes :

| Couche | Question à trancher |
|---|---|
| Réseau | Quels clients peuvent atteindre `/mcp` ? |
| Transport | La connexion est-elle protégée en transit ? |
| Authentification | Comment le serveur sait-il qui est le client ? |
| Rôle de base de données | À quelles données et opérations la session peut-elle accéder ? |
| Politique d'outils | Quels outils MCP l'assistant est-il autorisé à appeler ? |
| Validation humaine | Quelles modifications nécessitent une confirmation ? |
| Journalisation | Des arguments ou résultats sensibles peuvent-ils apparaître dans les logs ? |

Une liste d'autorisation IP ne répond qu'à la première question.

Si un serveur MCP peut exécuter une opération, un client connecté finira potentiellement par tenter cette opération. Les permissions de base de données derrière la connexion restent le dernier point de contrôle ; un assistant de développement ne doit donc pas hériter d'un rôle de superutilisateur de production simplement parce que son interface paraît conviviale.

J'utilise le modèle mental suivant :

```text
Assistant intention
      !=
MCP tool definition
      !=
Database permission
```

Chaque couche doit partir du principe que la couche supérieure peut commettre une erreur.

## Un workflow pratique pour une configuration auto-hébergée

Si je devais activer la route MCP actuelle pour mon propre environnement de développement, je procéderais dans cet ordre :

1. Déterminer où le client MCP sera exécuté.
2. Privilégier le même hôte ou un réseau privé plutôt qu'une adresse source publique.
3. N'autoriser que cette source dans la configuration de la passerelle Supabase.
4. Utiliser HTTPS même lorsqu'un point de terminaison est filtré par liste d'autorisation.
5. N'accorder à l'identité de base de données sous-jacente que les permissions nécessaires à la tâche.
6. Inspecter les outils exposés par le serveur avant d'approuver des appels.
7. Tester d'abord avec des données hors production.
8. Supprimer l'entrée de la liste d'autorisation lorsque l'intégration n'est plus utilisée.

Le chemin résultant doit être étroit :

```text
One known client
      |
Private or restricted network
      |
HTTPS /mcp
      |
Supabase authorization
      |
Least-privileged database access
```

Si l'un de ces points manque de clarté, laisser le `403` par défaut en place est une option tout à fait valable.

## Ce que Nitrobase fait actuellement — et ce qu'il ne fait pas

Le comportement actuel de la version Beta est volontairement limité.

Ce que fait Nitrobase :

- déployer une stack Supabase auto-hébergée ;
- préserver un chemin proxy dédié `/mcp` ;
- bloquer le chemin direct `/api/mcp` ;
- bloquer `/mcp` par défaut ;
- fournir un modèle de configuration pour restreindre l'accès aux IP de confiance.

Nitrobase ne transforme pas actuellement l'ensemble du panneau de contrôle en un serveur MCP. Un assistant ne reçoit pas d'outil Nitrobase capable de déployer des applications, de supprimer des volumes, d'effectuer la rotation des secrets ou d'opérer sur chaque VPS connecté.

Il ne détermine pas non plus automatiquement si un client d'IA, un rôle de base de données ou un réseau particulier est digne de confiance. Ces décisions continuent d'appartenir au propriétaire du serveur.

Je pense qu'il est important de poser cette limite. « Nitrobase prend en charge MCP » ne doit pas être interprété comme « connectez une IA et donnez-lui les droits root ». Dans l'implémentation actuelle, cela signifie que le déploiement Supabase de Nitrobase comprend la route MCP et démarre avec une politique réseau fermée.

## Ma checklist d'exposition MCP

Avant de retirer ce `403`, je veux des réponses claires à ces questions :

- S'agit-il d'une base de données de développement, de staging ou de production ?
- Où le client MCP s'exécute-t-il ?
- Peut-il se connecter via la boucle locale (loopback), un VPN ou un réseau privé ?
- Le chemin direct `/api/mcp` est-il toujours bloqué ?
- Le chemin `/mcp` est-il limité à des adresses sources explicites ?
- La connexion est-elle protégée par HTTPS ?
- Quelle identité et quel rôle de base de données la session MCP utilisera-t-elle ?
- Quelles opérations ce rôle peut-il effectuer ?
- Le client demande-t-il une confirmation avant les opérations d'écriture ou destructrices ?
- Les entrées ou les résultats des outils pourraient-ils contenir des secrets ou des données personnelles ?
- Un plan est-il prévu pour retirer l'accès lorsqu'il ne sera plus nécessaire ?

Cette liste de contrôle est volontairement plus longue que l'extrait de configuration. La ligne qui active l'accès est courte ; la décision de confiance qui la sous-tend ne l'est pas.

## Le problème que cette fonctionnalité cherche à résoudre

Je veux que l'auto-hébergement fonctionne avec les nouveaux outils pour développeurs sans obliger chacun à exposer publiquement chaque nouveau point de terminaison de protocole dès son apparition.

MCP peut rendre une base de données plus facile à comprendre et à exploiter via un workflow assisté par l'IA. Nitrobase peut rendre la stack Supabase sous-jacente plus simple à déployer sur une infrastructure appartenant à l'utilisateur.

La combinaison utile n'est pas simplement :

```text
self-hosted Supabase + AI = convenience
```

Elle est plutôt :

```text
self-hosted Supabase
        +
an explicit MCP route
        +
a closed-by-default boundary
        +
permissions chosen by the owner
        =
convenience with a place to apply control
```

Il reste encore du travail. J'aimerais que Nitrobase facilite la configuration des clients de confiance, affiche clairement l'exposition active et aide les opérateurs à comprendre les permissions derrière une connexion MCP sans masquer le modèle de sécurité.

Pour l'instant, la première version la plus honnête est un point de terminaison qui existe, une route reconnue et une réponse par défaut qui dit non.

Parfois, la meilleure façon de livrer une fonctionnalité puissante est de commencer par un bon `403`.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
