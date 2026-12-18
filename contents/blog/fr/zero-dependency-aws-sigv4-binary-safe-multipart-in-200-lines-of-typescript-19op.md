---
title: "AWS SigV4 sans dépendance et multipart sûr pour les données binaires en ~200 lignes de TypeScript"
description: "Intégrer @aws-sdk/client-s3 dans un plan de contrôle auto-hébergé uniquement pour vérifier la connexion à un bucket S3 est..."
publishedAt: "2026-12-15"
author: "nitrobase"
category: "engineering"
tags:
  - "typescript"
  - "node"
  - "security"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Flg5w4xh877bn1frc35pk.png"
featured: false
draft: false
---

Intégrer `@aws-sdk/client-s3` dans un plan de contrôle auto-hébergé uniquement pour vérifier la connexion à un bucket S3 fait partie de ces choix de dépendances qui vous coûtent discrètement des mégaoctets de `node_modules`, des builds Docker plus lents et du bruit transitif dans la chaîne d'approvisionnement.

Dans **Nitrobase**, les transferts d'objets en masse passent déjà par `rclone`. Tout ce que le plan de contrôle Node.js doit faire par lui-même, c'est :

1. Signer une requête `ListBuckets` sans corps pour tester un endpoint compatible S3 (AWS S3, Cloudflare R2, MinIO, Backblaze B2).
2. Construire et analyser des charges utiles `multipart/form-data` sûres pour les données binaires lors de la communication avec des API de synchronisation cloud (telles que les exports et le stockage Appwrite).

Plutôt que d'installer un SDK, Nitrobase implémente ces deux mécanismes dans deux petits modules sans aucune dépendance, en utilisant uniquement `node:crypto` et `Buffer` :

- [`src/server/services/cloud-sync/sigv4.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/sigv4.ts) (**97 lignes**)
- [`src/server/services/cloud-sync/multipart.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/multipart.ts) (**112 lignes**)

Voici les cas limites subtils qui font échouer en production les protocoles HTTP « simples » codés à la main — et comment ces ~200 lignes les gèrent proprement.

---

## 1. AWS SigV4 en 97 lignes (`sigv4.ts`)

Sur le papier, AWS Signature Version 4 est simple — hacher la requête canonique, construire un `StringToSign`, dériver une clé de signature HMAC-SHA256 en 4 étapes et attacher l'en-tête `Authorization` — mais deux détails font trébucher presque toutes les premières implémentations :

### Piège A : `encodeURIComponent` n'est pas conforme à la RFC 3986

La fonction JavaScript `encodeURIComponent` laisse `!`, `'`, `(`, `)` et `*` non encodés. AWS SigV4 exige un encodage pourcentage strict selon la RFC 3986 pour les segments de chemin et les paramètres de requête, faute de quoi les signatures échouent avec `SignatureDoesNotMatch` sur les clés ou paramètres contenant ces caractères :

```ts
const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
```

Les paramètres de requête sont encodés individuellement et triés de manière déterministe par clé — puis par valeur lorsque les clés se répètent — avant d'être joints avec `&`.

### Piège B : dérivation de la clé de signature et horloges testables

`signS3Request()` dérive la clé de signature via quatre étapes HMAC-SHA256 enchaînées (`AWS4${secretAccessKey}` -> `day` -> `region` -> `"s3"` -> `"aws4_request"`), signe `host`, `x-amz-content-sha256` (le SHA-256 de `""` pour les requêtes `GET`/`HEAD` sans corps) ainsi que `x-amz-date`, et accepte un paramètre optionnel `now?: Date` afin que les tests unitaires puissent vérifier les signatures exactes sans mocker l'objet global `Date` :

```ts
const signingKey = hmac(
  hmac(
    hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region),
    service,
  ),
  "aws4_request",
);
```

Et comme la seule réponse XML S3 que Nitrobase lit dans ce flux est `ListBuckets`, `parseBucketNames()` extrait `<Bucket>...<Name>...</Name></Bucket>` en 5 lignes — sans avoir besoin d'aucune dépendance de parseur XML.

---

## 2. `multipart/form-data` RFC 7578 sûr pour les données binaires en 112 lignes (`multipart.ts`)

Lors de la migration ou de l'exportation de données depuis des fournisseurs cloud, il faut souvent à la fois **envoyer** des requêtes `multipart/form-data` et **analyser** des réponses HTTP multipart contenant des blobs binaires arbitraires.

### Piège A : la concaténation de chaînes corrompt les parties binaires

Convertir un `Buffer` en chaîne UTF-8 pour concaténer des en-têtes `--boundary` corrompt silencieusement les octets non-UTF-8 (`0xFF`, archives tar, archives chiffrées, images). `buildMultipart()` conserve tout sous forme de fragments `Buffer` et les assemble avec `Buffer.concat(chunks)` :

- **Validation stricte du délimiteur :** rejette les délimiteurs qui sortent du jeu de caractères autorisé par la RFC 7578 ou de la longueur de 1 à 70 octets (`/^[A-Za-z0-9'()+_,./:=?-]{1,70}$/`).
- **Protection contre l'injection d'en-têtes (`quoteParam`) :** supprime `\r` et `\n` et échappe `"` et `\` dans les paramètres `name` et `filename` de `Content-Disposition` afin que des noms de fichiers non fiables ne puissent pas injecter d'en-têtes supplémentaires.

### Piège B : analyser les corps multipart directement sur les offsets de `Buffer`

`parseMultipart(body: Buffer, boundary: string)` parcourt les offsets bruts du `Buffer` avec `body.indexOf(delimiter)` au lieu de décoder l'ensemble de la charge utile en texte :

1. Recherche `--${boundary}` et s'arrête proprement lorsque `--` suit immédiatement le délimiteur.
2. Découpe les en-têtes entre `\r\n` et `\r\n\r\n`, en ne décodant que le bloc d'en-têtes en UTF-8 et en passant les noms d'en-têtes en minuscules.
3. Repère le marqueur `\r\n--${boundary}` suivant et renvoie `body.subarray(headerEnd + 4, next)` comme une tranche de `Buffer` sans copie pour les données de la partie.
4. Extrait à la fois les paramètres `Content-Disposition` entre guillemets (`name="foo\"bar"`) et nus (`name=foo`) via `dispositionParam()`.

---

## Pourquoi garder cette implémentation légère est payant

Tous les protocoles n'ont pas besoin d'un arbre de dépendances de 20 Mo :

- **Zéro dépendance externe à l'exécution** sur les deux fichiers (`node:crypto` + `Buffer` uniquement).
- **Tests unitaires déterministes** grâce à l'injection de `now?: Date` dans `signS3Request()` et aux allers-retours purs sur `Buffer` (`buildMultipart` -> `parseMultipart`).
- **Séparation claire des responsabilités :** Node.js gère les vérifications légères du plan de contrôle et le formatage des requêtes API ; `rclone` prend en charge les transferts lourds en streaming.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
