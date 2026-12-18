---
title: "Pourquoi fetch(webhookUrl) est un piège : SSRF et DNS Rebinding dans un PaaS auto-hébergé"
description: "Tôt ou tard, un plan de contrôle auto-hébergé doit effectuer des requêtes sortantes vers des URL fournies par ses..."
publishedAt: "2026-11-21"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "webdev"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0tgxmjyxjejqu194r50u.png"
featured: false
draft: false
---

Tôt ou tard, un plan de contrôle auto-hébergé doit effectuer des requêtes sortantes vers des URL fournies par ses utilisateurs.

Une équipe configure un webhook Discord ou personnalisé pour les alertes. Quelqu'un saisit un endpoint compatible S3 pour les sauvegardes nocturnes. Un autre utilisateur colle l'URL d'un dépôt Git ou connecte une cible de synchronisation cloud.

L'implémentation naïve tient sur une seule ligne :

```ts
await fetch(userProvidedUrl, { method: "POST", body });
```

Le problème réside dans l'endroit où cette requête est exécutée.

Elle s'exécute à l'intérieur du panneau de gestion — sur une machine qui a souvent accès à `127.0.0.1`, aux réseaux Docker internes, à des interfaces VPN privées, à des bases de données locales ou aux endpoints de métadonnées des fournisseurs cloud à l'adresse `169.254.169.254`.

Si un utilisateur fournit une URL et que le panneau appelle aveuglément `fetch()`, cet utilisateur peut potentiellement transformer le plan de contrôle en proxy vers le réseau privé du serveur.

C'est précisément le problème que résolvent les **protections SSRF sortantes et le HTTP épinglé** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Ces protections n'éliminent pas tous les risques liés à l'exécution de charges de travail tierces sur un VPS. Leur rôle plus ciblé est d'empêcher les URL sortantes fournies par les utilisateurs d'atteindre discrètement des adresses internes, à moins que l'accès au réseau privé ne soit explicitement activé.

## Pourquoi les vérifications de chaînes et `startsWith("127.")` échouent immédiatement

Le premier réflexe pour filtrer les URL est généralement une vérification rapide sur la chaîne de caractères :

```ts
// Fragile: misses mapped, encoded, and alternate IP representations
if (host === "localhost" || host.startsWith("127.") || host.startsWith("192.168.")) {
  throw new Error("blocked");
}
```

La correspondance textuelle passe à côté de la façon dont les systèmes d'exploitation et les piles réseau analysent réellement les adresses IP.

Songez au nombre de façons dont une adresse peut tout de même atteindre le loopback ou les métadonnées link-local :

- `localhost.` avec un point final, ou `sub.localhost` ;
- des adresses IPv6 mappées en IPv4 telles que `[::ffff:127.0.0.1]` ou `[::ffff:169.254.169.254]` ;
- des adresses de traduction SIIT comme `[::ffff:0:127.0.0.1]` ;
- la notation IPv6 compatible IPv4 (`[::127.0.0.1]`) ;
- les encodages NAT64 (`64:ff9b::/96`) et 6to4 (`2002::/16`) avec des bits IPv4 intégrés ;
- l'espace CGNAT (`100.64.0.0/10`), `0.0.0.0/8` (« ce réseau »), ainsi que les plages IPv6 unique-local (`fc00::/7`) ou link-local (`fe80::/10`).

Au lieu de faire correspondre des motifs textuels, Nitrobase parse les chaînes IPv4 en quatre octets et développe les chaînes IPv6 — y compris la compression `::`, les terminaisons IPv4 intégrées et les identifiants `%zone` — en huit hextets de 16 bits. Toute adresse IPv4 intégrée dans un format de transition est également extraite et évaluée par rapport aux plages CIDR IPv4 bloquées.

```text
User hostname string
        |
        v
Normalize brackets, trailing dot, zone ID
        |
        +--> Parse IPv4 bytes -----> check private/CGNAT/metadata CIDRs
        |
        +--> Parse IPv6 hextets ---> unwrap mapped/NAT64/6to4 IPv4 ---> check CIDRs
```

Analyser les adresses plutôt que d'utiliser des expressions régulières sur des chaînes ferme toute une classe de contournements triviaux avant même qu'une requête DNS n'ait lieu.

## Vérifier l'URL au moment de l'enregistrement ne suffit pas

Même lorsque chaque plage IP littérale est couverte, un nom d'hôte introduit un décalage temporel :

```text
Time 0 (Save webhook):    evil.example.com  ──DNS──►  93.184.216.34 (public: allowed)

Time 1 (Send alert):      evil.example.com  ──DNS──►  127.0.0.1     (private: danger!)
```

C'est ce qu'on appelle le **DNS rebinding**.

Un attaquant contrôle le serveur de noms faisant autorité du domaine avec un TTL court. Lorsque Nitrobase valide le webhook ou l'endpoint S3 lors de l'enregistrement de la configuration, le DNS renvoie une adresse IP publique normale. Plus tard, lorsqu'une tâche de sauvegarde ou une notification se déclenche, le DNS renvoie `127.0.0.1` ou `169.254.169.254`.

Un piège similaire se produit avec les enregistrements DNS rotatifs : un seul domaine configuré avec deux enregistrements A — un public, un interne. Si la validation ne vérifie que `addresses[0]`, la phase de connexion peut très bien choisir `addresses[1]`.

Nitrobase gère cela en deux étapes :

| Étape | Objectif | Ce qui est vérifié |
|---|---|---|
| À l'enregistrement | Retour rapide dans l'interface | Rejette les adresses privées littérales, les hôtes non résolus et toute réponse DNS contenant une IP privée |
| À l'envoi / connexion | Empêche le TOCTOU et le rebinding | Effectue une résolution fraîche, rejette si *n'importe quelle* adresse est privée, et épingle la connexion sur une IP vérifiée |

Un endpoint qui renvoie un mélange d'enregistrements DNS publics et privés est entièrement rejeté lorsque le réseau privé est désactivé.

## Épingler le socket — et pourquoi les runtimes compliquent la tâche

Résoudre un nom d'hôte une fois dans le code applicatif n'empêche pas automatiquement le client HTTP de le résoudre une seconde fois lors de l'ouverture du socket TCP.

```text
Naive check-then-fetch:
  1. dns.lookup(host)  -> 93.184.216.34 (ok!)
  2. fetch(url)        -> OS calls dns.lookup(host) AGAIN -> 127.0.0.1 (rebound!)
```

Le client HTTP sortant de Nitrobase évite `fetch()` pour les hôtes influencés par l'utilisateur et utilise à la place `node:http` / `node:https` avec trois paramètres stricts :

1. **Callback `lookup` personnalisé (`pinnedLookup`) :** force le socket à se connecter strictement à l'unique adresse IP pré-vérifiée au lieu d'interroger à nouveau le DNS.
2. **Pas de pooling de connexions (`agent: false`) :** garantit une vérification fraîche du socket à chaque requête afin qu'aucune connexion obsolète issue d'un pool ne persiste après un changement de configuration.
3. **Vérification du pair du socket lors du `connect` :** inspecte `socket.remoteAddress` dès que la connexion TCP est établie.

Cette troisième vérification existe en raison d'une subtile réalité inter-runtimes : les runtimes JavaScript alternatifs (comme la couche de compatibilité Node de Bun) ne respectent pas toujours une option `lookup` personnalisée de la même manière que Node — certains runtimes effectuent encore leur propre résolution en interne.

Vérifier le véritable `socket.remoteAddress` connecté permet de détecter un rebinding même si la couche socket sous-jacente a contourné `pinnedLookup`, en fermant immédiatement le socket avant que des données HTTP ne soient échangées :

```text
resolvePinned(host) -> 93.184.216.34 (verified public)
        |
        v
http.request(..., { lookup: pinnedLookup, agent: false })
        |
        v
on socket connect -> check socket.remoteAddress
        |
        +-- matches public IP  --> send request
        +-- private / empty    --> request.destroy("blocked")
```

## Les redirections et le HTTP en clair font partie de la même frontière

Bloquer le DNS rebinding au premier saut ne sert pas à grand-chose si le serveur distant peut répondre par une redirection :

```http
HTTP/1.1 302 Found
Location: http://169.254.169.254/latest/meta-data/iam/security-credentials/
```

Les clients HTTP standard comme `fetch()` suivent automatiquement les redirections par défaut (`redirect: "follow"`). Chaque saut contourne silencieusement votre validation SSRF, à moins que chaque cible de redirection ne soit revalidée à travers le même pipeline.

Nitrobase traite les redirections sur les requêtes sortantes protégées comme des échecs explicites plutôt que comme des sauts à suivre :

- **Pas de redirections automatiques :** l'utilisation de `http.request` / `https.request` signifie que les réponses `3xx` sont renvoyées directement et classées comme un rejet de redirection non réessayable.
- **HTTPS par défaut :** les URL `http://` en clair sont bloquées à moins que l'utilisateur n'ait explicitement activé l'option **réseau privé** pour un endpoint interne auto-hébergé.
- **Lecture plafonnée de la réponse :** même un serveur distant valide peut tenter d'épuiser la mémoire du panneau en renvoyant des gigaoctets en streaming. Nitrobase borne la lecture des réponses (`maxResponseBytes`) — soit en tronquant les corps de diagnostic à 64 Kio pour les webhooks, soit en interrompant proprement les téléchargements de synchronisation cloud trop volumineux.

## Où Nitrobase applique cette frontière

La protection SSRF ne fonctionne que si chaque surface sortante fournie par l'utilisateur l'utilise de manière cohérente, et pas seulement les webhooks :

- **Webhooks de notification et canaux de chat :** Discord, Slack, Telegram, webhooks personnalisés signés et hôtes SMTP.
- **Destinations de sauvegarde et synchronisation cloud :** endpoints personnalisés compatibles S3, Cloudflare R2, Backblaze B2 et fournisseurs de synchronisation Appwrite/externes.
- **Clonage de dépôts Git :** même les URL Git résolvent d'abord l'hôte via `resolveGitHost()`, en refusant les noms d'hôte qui mélangent des enregistrements publics et privés et en rejetant la dissimulation non standard d'identifiants dans les URL de dépôt.

Dans le même temps, un PaaS auto-hébergé a souvent légitimement besoin de communiquer avec une instance MinIO interne sur un VLAN privé ou avec un serveur Gitea local via un VPN.

C'est pourquoi Nitrobase fait de `allowPrivate` un paramètre explicite par destination plutôt que de désactiver les vérifications globalement. Les endpoints publics restent protégés ; les endpoints internes intentionnels sont clairement marqués comme des connexions de réseau privé.

## Ce contre quoi les protections SSRF ne protègent toujours pas

Une protection HTTP sortante restreint ce qu'un utilisateur du panneau peut faire récupérer au plan de contrôle. Ce n'est pas un pare-feu de sortie complet.

Elle ne restreint pas ce que des conteneurs applicatifs arbitraires déployés sur un VPS géré demandent depuis leurs propres réseaux Docker, et elle ne rend pas sûr un endpoint webhook non fiable si un administrateur y active volontairement le mode réseau privé. La segmentation réseau sur l'hôte reste le véritable périmètre extérieur.

## Ma checklist pour les URL sortantes

Avant d'appeler une URL externe depuis un plan de contrôle ou un backend d'API, voici les points que je veux vérifier :

- [ ] Les plages IPv4 mappées en IPv6, NAT64, 6to4 et CGNAT sont-elles analysées numériquement plutôt que par regex ?
- [ ] La validation rejette-t-elle les noms d'hôte dont les réponses DNS mélangent des IP publiques et privées ?
- [ ] L'IP résolue est-elle épinglée au moment de la connexion au lieu d'effectuer une seconde résolution DNS dans `fetch()` ?
- [ ] L'écouteur `connect` du socket re-vérifie-t-il `socket.remoteAddress` par rapport aux plages privées ?
- [ ] Les redirections HTTP `3xx` sont-elles bloquées au lieu d'être suivies silencieusement ?
- [ ] Le `http://` en clair est-il refusé pour les endpoints publics ?
- [ ] Le corps de la réponse est-il plafonné en octets en plus d'un timeout de requête strict ?
- [ ] L'accès au réseau privé est-il opt-in par configuration plutôt qu'un repli invisible ?

Un simple `fetch(url)` dissimule chacune de ces décisions derrière de la commodité. Le remplacer par un client épinglé transforme un risque réseau implicite en code d'infrastructure explicite.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
