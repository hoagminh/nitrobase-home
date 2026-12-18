---
title: "Vérifier les webhooks Git sur GitHub, GitLab, Gitea et Forgejo sans failles temporelles ni bugs de rejeu"
description: "Prendre en charge le \"push to deploy\" sur plusieurs hébergeurs Git a tout d'une fonctionnalité d'un week-end : exposer POST..."
publishedAt: "2026-12-03"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "git"
  - "devops"
  - "typescript"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fa5nvu14j6ilj3bekqu7q.png"
featured: false
draft: false
---

Prendre en charge le « push to deploy » sur plusieurs hébergeurs Git a tout d'une fonctionnalité développée en un week-end : exposer `POST /api/webhooks/:id`, vérifier un en-tête de signature, parser le corps JSON et lancer un build.

Puis les cas limites commencent à s'accumuler :

- Gitea et Forgejo envoient des en-têtes `X-GitHub-Event` en plus de leurs propres en-têtes — vérifier GitHub en premier casse donc la vérification de signature pour Gitea.
- GitLab ne signe pas du tout les charges utiles avec HMAC ; il envoie le secret partagé brut dans `X-Gitlab-Token`, où un `===` naïf ou une vérification de longueur révèle des octets et la longueur du secret via le temps de réponse.
- Renvoyer immédiatement `401` lorsqu'un identifiant de webhook n'existe pas permet à un attaquant d'énumérer les URL de hooks valides grâce à la latence de réponse.
- Les nouvelles tentatives des fournisseurs ou les charges utiles interceptées peuvent déclencher des builds en double si les identifiants de livraison et les horodatages ne sont pas vérifiés correctement.

Voici l'architecture derrière la **vérification des webhooks de push Git** dans Nitrobase (`services/git/webhooks.ts` et `features/git/webhook.server.ts`).

Nitrobase vient tout juste d'être lancé et est encore en **Beta**. Son pipeline de webhooks ne remplace pas un WAF complet ni une passerelle API, et reste volontairement léger pour un plan de contrôle auto-hébergé. Son objectif est plus ciblé : vérifier proprement les événements de push provenant de GitHub, GitLab, Gitea, Forgejo et de scripts CI personnalisés, sans fuites temporelles, bugs de rejeu ni avalanches de builds.

## 1. L'ordre de correspondance des fournisseurs compte (Gitea envoie des en-têtes `X-GitHub-*`)

Chaque hébergeur Git signe et formate les webhooks de push légèrement différemment :

| Fournisseur | En-tête de détection | Mécanisme d'authentification | En-tête d'ID de rejeu |
|---|---|---|---|
| **Gitea / Forgejo** | `X-Gitea-Event` ou `X-Forgejo-Event` | HMAC-SHA256 hexadécimal brut du corps (`X-Forgejo-Signature` / `X-Gitea-Signature`) | `X-Forgejo-Delivery` / `X-Gitea-Delivery` |
| **GitLab** | `X-Gitlab-Event` | Secret partagé brut (`X-Gitlab-Token`) | `X-Gitlab-Event-UUID` / `Idempotency-Key` |
| **GitHub** | `X-GitHub-Event` (et *non* Gitea/Forgejo) | `sha256=<hex>` HMAC-SHA256 du corps (`X-Hub-Signature-256`) | `X-GitHub-Delivery` |
| **HMAC générique (CI/scripts)** | `X-Nitrobase-Signature` | `sha256=<hex>` = `HMAC-SHA256(secret, "<timestamp>.<body>")` + fenêtre d'horodatage | `X-Nitrobase-Delivery` |

Comme Gitea et Forgejo incluent `X-GitHub-Event` pour des raisons de rétrocompatibilité, Nitrobase évalue les fournisseurs dans un ordre strict de spécificité (`[gitea, gitlab, github, generic]`) et exclut explicitement les en-têtes Gitea/Forgejo dans `github.matches`. Sans cet ordonnancement, un webhook Forgejo valide est routé vers le vérificateur GitHub puis rejeté parce que sa signature ne possède pas le préfixe `sha256=`.

## 2. Comparaison en temps constant sans fuite de longueur

La fonction `crypto.timingSafeEqual(a, b)` de Node lève une `RangeError` si les deux tampons ont des longueurs différentes. Une solution de contournement courante consiste à écrire :

```ts
if (a.length !== b.length) return false; // Leaks expected secret length!
return timingSafeEqual(Buffer.from(a), Buffer.from(b));
```

Pour le `X-Gitlab-Token` de GitLab (où l'en-tête *est* le secret partagé) ou des en-têtes de signature malformés, un retour anticipé en cas de différence de longueur divulgue des informations sur la longueur.

La fonction `safeEqual(a, b)` de Nitrobase hache les **deux** chaînes en empreintes SHA-256 fixes de 32 octets avant de les comparer :

```ts
export function safeEqual(a: string, b: string): boolean {
	const left = createHash("sha256").update(a, "utf8").digest();
	const right = createHash("sha256").update(b, "utf8").digest();
	return timingSafeEqual(left, right) && a.length === b.length;
}
```

Les deux entrées passent toujours par une comparaison d'empreintes de longueur fixe, quelle que soit la taille de l'en-tête envoyé par l'attaquant.

## 3. Fermer les oracles temporels sur les URL de webhooks inconnues

Même avec des vérifications de signature en temps constant, un point de terminaison peut encore révéler quels identifiants de webhook existent si les URL invalides s'arrêtent prématurément :

```text
POST /api/webhooks/<hookId>
        │
        ├── Rate limit: per-IP bucket (only when IP known) + per-hook bucket
        ├── Body cap: readBody(request, WEBHOOK_MAX_BODY_BYTES) -> 413 if oversized
        │
        ├── Unknown hookId OR unknown provider?
        │     ├─ Run dummy DB lookup (apps.id = NO_APP)
        │     ├─ Run dummy provider.verify() with randomBytes(32) secret
        │     └─ Return 401
        │
        └── Known hookId + bad signature?
              ├─ Fire rejected(...) log ASYNCHRONOUSLY (never await before response!)
              └─ Return identical 401
```

Trois petits détails maintiennent cette frontière hermétique :

1. **Identifiants de hook opaques :** `webhookId` est un jeton aléatoire `base64url` de 24 octets (`32` caractères), jamais dérivé de `app.id`, et les secrets sont constitués de 32 octets aléatoires stockés chiffrés au repos.
2. **Travail équivalent en cas d'échec :** Lorsqu'un `hookId` est inconnu ou ne possède aucun en-tête de fournisseur reconnu, Nitrobase exécute tout de même une requête en base de données et une véritable vérification HMAC avec un secret aléatoire de 32 octets avant de renvoyer `401`.
3. **Journalisation asynchrone des rejets :** Lorsqu'un *vrai* hook échoue à la vérification de signature, l'enregistrement de la ligne de rejet s'exécute en mode fire-and-forget (`void rejected(...)`), afin qu'un hook valide avec une mauvaise signature réponde tout aussi vite qu'un hook inexistant.

Et remarquez le détail sur la limitation de débit (rate limiter) : Nitrobase suit des seaux `byIp` et `byHook` distincts, et si les en-têtes du proxy ne fournissent pas d'IP client (`ip === null`), il applique **uniquement** `byHook` — sans jamais regrouper tous les expéditeurs dans un seul seau d'IP partagé `"unknown"` qu'un appelant trop bavard pourrait épuiser pour tout le monde.

## 4. Protection contre le rejeu, dérive d'horodatage et fusion des builds

Réussir la vérification de signature prouve uniquement que l'expéditeur connaissait le secret à un *certain* moment. Avant de mettre un build Docker en file d'attente, `handleGitWebhook` vérifie trois éléments supplémentaires :

- **Tolérance d'horodatage signé (HMAC générique) :** L'horodatage est concaténé directement dans le tampon signé (`"<timestamp>.<body>"`), et la dérive (`Math.abs(now / 1000 - timestamp) > toleranceSeconds`) est vérifiée *après* la vérification de signature afin que des requêtes non signées ne puissent pas sonder l'heure du serveur.
- **Déduplication des livraisons en deux couches :** Chaque identifiant de livraison vérifié est contrôlé dans un cache en mémoire (`seenDelivery`) puis adossé à un index unique partiel Postgres sur `(app_id, provider, delivery_id) WHERE delivery_id IS NOT NULL`. Les livraisons rejouées ou réessayées renvoient `202 { ok: true, status: "duplicate" }` sans déclencher de second build.
- **Filtrage des branches/suppressions et fusion (coalescing) :** Les événements qui ne sont pas des push, les push de tags (`!ref.startsWith("refs/heads/")`), les suppressions de branches (`deleted: true` ou SHA `after` composé de 40 zéros) et les push vers d'autres branches sont enregistrés comme `ignored`. Lorsque plusieurs push arrivent rapidement pour la branche suivie, `enqueueBuild` les fusionne afin que les livraisons obsolètes n'empilent pas de builds redondants.

## Ce contre quoi la vérification de webhook ne protège toujours pas

La vérification de la signature et de l'identifiant de livraison confirme que l'hébergeur Git a envoyé une charge utile de push spécifique une seule fois. Elle ne vérifie pas les signatures GPG des commits, n'empêche pas un compte développeur compromis de pousser du code malveillant sur la branche suivie, et ne pallie pas l'absence d'en-tête `X-GitHub-Delivery` sur des scripts personnalisés qui omettraient `X-Nitrobase-Delivery` (bien que le HMAC générique limite tout de même les rejeux grâce à sa fenêtre d'horodatage signée).

## Ma check-list pour les points de terminaison de webhooks de push Git

- Lire les octets bruts du corps de la requête (avec une limite stricte en octets) et vérifier le HMAC sur le tampon brut — jamais sur du JSON re-sérialisé
- Vérifier les en-têtes Gitea/Forgejo *avant* GitHub afin que les en-têtes de compatibilité ne détournent pas la vérification
- Comparer les secrets et les signatures en temps constant via des empreintes SHA-256 de longueur fixe afin que la longueur ne fuite jamais
- Effectuer un travail équivalent (base de données + HMAC) sur les identifiants de hook inconnus et journaliser les rejets de manière asynchrone pour éviter les oracles temporels
- Ne jamais se rabattre sur un seau de limitation de débit d'IP partagé `"unknown"` lorsque les en-têtes d'IP du proxy sont absents
- Dédupliquer les identifiants de livraison des fournisseurs dans Postgres (index unique partiel) et fusionner les push rapides avant de lancer un build

La plupart des bugs de webhooks sont invisibles dans le scénario nominal. Gérer dès le départ les particularités des en-têtes, les comparaisons en temps constant, la parité temporelle et la déduplication des rejeux permet au « push to deploy » de rester sans surprise, même exposé sur Internet.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
