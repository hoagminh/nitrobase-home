---
title: "Je voulais du HTTPS sur mon VPS sans ouvrir les ports 80 et 443"
description: "Déployer une application sur mon propre VPS se termine généralement par la même checklist : pointer un domaine vers le..."
publishedAt: "2026-11-11"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "cloudflare"
  - "docker"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7pilbedcqdcaxjmxgy28.png"
featured: false
draft: false
---

Déployer une application sur mon propre VPS se termine généralement par la même checklist :

- pointer un domaine vers le serveur ;
- ouvrir les ports `80` et `443` ;
- configurer le reverse proxy ;
- émettre un certificat HTTPS ;
- vérifier que le pare-feu ne bloque pas la requête.

Aucune de ces étapes n'est inhabituelle. Mais parfois, je ne veux pas du tout que le serveur accepte de trafic web public.

Peut-être que le VPS est derrière un NAT. Peut-être que le réseau n'autorise pas les ports entrants. Peut-être que je veux que les requêtes passent par Cloudflare Access avant d'atteindre un tableau de bord interne. Ou peut-être que je ne veux simplement pas que l'IP publique du serveur offre une seconde voie contournant la protection placée devant lui.

C'est exactement le problème auquel répond la **prise en charge de Cloudflare Tunnel** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Cette fonctionnalité ne cherche pas à masquer le fonctionnement du réseau. Son objectif est de rendre reproductible un autre mode de déploiement : établir une connexion sortante depuis le VPS, acheminer le trafic via un point d'entrée privé du proxy et garder les ports `80` et `443` fermés lorsque le serveur n'en a pas besoin.

## Vue d'ensemble : avant et après

Avec une route publique classique, le navigateur se connecte directement au VPS :

```text
🌍 Browser
    │
    │ HTTPS :443
    ▼
┌──────────────────── VPS ────────────────────┐
│  Public port 443                            │
│       │                                     │
│       ▼                                     │
│    Traefik ───────────────► Application     │
└─────────────────────────────────────────────┘
```

Avec une route passant uniquement par un tunnel, le sens de la première connexion s'inverse :

```text
🌍 Browser
    │
    ▼
☁️ Cloudflare edge
    │
    │ Existing outbound tunnel
    ▼
┌──────────────────── VPS ────────────────────┐
│  cloudflared                                │
│       │ private Docker network              │
│       ▼                                     │
│  Traefik :8081 ──────────► Application      │
│                                             │
│  Public :80 / :443  ✕ closed                │
└─────────────────────────────────────────────┘
```

Le VPS n'attend aucune nouvelle connexion entrante sur un port web public. Le connecteur `cloudflared` exécuté sur le serveur établit une connexion sortante vers Cloudflare, et les requêtes reviennent par cette connexion.

Voilà l'idée principale. Ce sont les détails autour du saut privé qui la rendent vraiment utile en pratique.

## Pourquoi ne pas simplement pointer le tunnel directement vers chaque conteneur ?

Une application peut contenir plusieurs services. Supabase, Appwrite et de nombreux projets Docker Compose ne se résument pas à un seul conteneur et un seul port.

Nitrobase utilise déjà Traefik pour déterminer quel domaine correspond à quel service. Recréer cette logique de routage pour chaque nom d'hôte du tunnel m'obligerait à maintenir deux configurations de routage distinctes.

À la place, Nitrobase dote Traefik d'un point d'entrée privé dédié au tunnel. Cloudflare transfère un nom d'hôte vers :

```text
http://nitrobase-traefik:8081
```

Traefik applique ensuite la route associée au domaine demandé et transmet la requête au bon service de l'application.

Le chemin devient :

```text
hostname → Cloudflare Tunnel → private Traefik route → application
```

Les chemins public et par tunnel peuvent ainsi utiliser le même modèle de routage applicatif sans exposer le point d'entrée du tunnel sur l'hôte.

## Le détail d'isolation auquel je tiens le plus

Le conteneur `cloudflared` n'a pas besoin de rejoindre le réseau Docker de chaque application.

Il rejoint un réseau privé dédié, partagé avec Traefik. De là, Traefik effectue le dernier saut vers l'application.

| Composant | Ce qu'il peut atteindre |
|---|---|
| Edge Cloudflare | Le connecteur de tunnel enregistré |
| `cloudflared` | Le point d'entrée privé du tunnel sur Traefik |
| Traefik | Les applications disposant de routes configurées |
| Conteneur applicatif | Uniquement les réseaux assignés à cette application |

Cette séparation maintient le connecteur concentré sur une seule tâche. Il transporte les requêtes jusqu'au proxy ; il ne devient pas un conteneur ayant un accès direct à chaque service backend.

## Le mode tunnel uniquement ferme la seconde porte

Cloudflare Access peut protéger un nom d'hôte, mais cette protection ne s'applique qu'au trafic qui passe par Cloudflare.

Si la même application reste joignable via l'IP publique du VPS, un visiteur peut contourner cette couche en s'adressant directement à l'origine. Le risque exact dépend du domaine, des règles du proxy et du pare-feu, mais l'architecture comporte désormais deux portes d'entrée possibles :

```text
Door A: Cloudflare → Access policy → Tunnel → Application
Door B: Public VPS IP → Traefik → Application
```

Nitrobase propose une option **Tunnel uniquement** pour les serveurs qui ne doivent utiliser que la porte A. Dans ce mode, Traefik conserve le point d'entrée privé du tunnel, mais ne publie pas les ports `80` et `443` sur l'hôte.

```text
Door A: ✅ available
Door B: 🔒 not published
```

Cela a bien plus de sens que d'ajouter un tunnel tout en laissant intact le chemin public d'origine.

## Ce que Nitrobase configure — et ce qu'il ne fait volontairement pas

J'ai opté pour un flux basé sur un jeton de connecteur plutôt que de demander à Nitrobase un accès étendu au compte Cloudflare.

La configuration est répartie entre les deux systèmes :

### Dans Cloudflare

1. Créer un tunnel géré à distance.
2. Copier son jeton de connecteur.
3. Ajouter un nom d'hôte public pour le domaine de l'application.
4. Définir son service sur `http://nitrobase-traefik:8081`.

### Dans Nitrobase

1. Ouvrir **Serveur → Paramètres → Cloudflare Tunnel**.
2. Coller le jeton de connecteur.
3. Activer le tunnel.
4. Activer éventuellement **Tunnel uniquement**.
5. Marquer le domaine de l'application comme **Via Cloudflare Tunnel**.

Nitrobase n'appelle pas l'API Cloudflare pour créer des tunnels, des enregistrements DNS ou des politiques Access. Il stocke le jeton de connecteur de manière chiffrée, démarre le conteneur `cloudflared` et configure le chemin de routage privé sur le VPS.

J'apprécie cette frontière car la permission reste restreinte : le jeton ne connecte qu'un seul tunnel. Ce n'est pas une clé API donnant le contrôle sur le reste du compte.

## Une petite vérification d'état qui compte

Un conteneur `cloudflared` en cours d'exécution ne signifie pas nécessairement que le tunnel s'est connecté avec succès.

Un jeton révoqué ou incorrect peut laisser le processus actif alors qu'il échoue sans cesse à s'enregistrer auprès de l'edge Cloudflare. Cela rejoint le problème de supervision que j'évoquais précédemment : **en cours d'exécution ne veut pas dire en bonne santé**.

Nitrobase vérifie le endpoint de disponibilité du connecteur et expose des états tels que :

- en cours de connexion ;
- connecté ;
- en échec ;
- arrêté ;
- non configuré.

Cela permet de distinguer « le conteneur existe » de « l'edge peut réellement y faire transiter du trafic ».

## Ports publics ou tunnel ?

Aucune des deux options n'est universellement meilleure.

| Critère | Ports Traefik publics | Cloudflare Tunnel |
|---|---:|---:|
| Nécessite les ports entrants `80/443` | Oui | Non |
| Fonctionne sans Cloudflare | Oui | Non |
| Peut masquer les ports web d'origine | Non | Oui, avec le mode tunnel uniquement |
| Ajoute une dépendance réseau externe | Non | Oui |
| Convient à Cloudflare Access | Possible, mais demande d'éviter le contournement de l'origine | Adaptation naturelle |
| Chemin le plus simple pour un site web public | Généralement | Pas toujours |

Pour un site public où le contrôle direct et la réduction des dépendances priment, le HTTPS classique via Traefik peut rester le choix le plus simple.

Pour un tableau de bord interne, un homelab derrière un NAT ou un serveur sur lequel des ports entrants publics sont indésirables, l'approche par tunnel résout proprement un problème très précis.

## Ma checklist avant bascule

Avant de basculer une application en mode tunnel uniquement, je vérifie les points suivants :

- Le tunnel indique **Connecté**.
- Le nom d'hôte public pointe vers `http://nitrobase-traefik:8081`.
- Le domaine est marqué **Via Cloudflare Tunnel** dans Nitrobase.
- L'application répond correctement via son nom d'hôte public.
- Toute politique Cloudflare Access se comporte comme prévu.
- Je dispose d'un autre moyen d'accéder au VPS, généralement en SSH.
- Seulement à ce moment-là, je désactive les ports web publics.

Cet ordre a son importance. Fermer la route d'origine avant d'avoir vérifié le tunnel transforme une amélioration réseau en une panne évitable.

## Ce que cette fonctionnalité cherche à résoudre

Cette fonctionnalité ne vise pas à décréter que les tunnels sont plus sûrs que n'importe quel reverse proxy public. La sécurité dépend de l'ensemble de la configuration, et non de la présence d'un seul composant.

Le problème est plus concret :

> Comment publier une application depuis mon propre VPS lorsque le trafic web entrant direct est indisponible ou indésirable, sans maintenir un second jeu de routes pour chaque conteneur ?

Nitrobase s'appuie sur Cloudflare Tunnel pour le transport, sur un point d'entrée privé Traefik comme frontière de routage, et sur le mode tunnel uniquement pour supprimer le chemin web public lorsqu'il n'est plus nécessaire.

Il s'agit encore d'une fonctionnalité en Bêta. Différents pare-feux, réseaux de VPS, politiques Cloudflare et comportements d'applications mettront en évidence des cas limites qui nécessiteront davantage de tests.

Mais le résultat que je recherche est simple : l'application reste sur une infrastructure que je contrôle, tandis que le chemin d'accès correspond à la frontière réseau que je souhaite réellement.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
