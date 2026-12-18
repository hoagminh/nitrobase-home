---
title: "Appeler des API Docker privées via SSH sans exposer de ports ni fuiter de secrets dans argv"
description: "Supposons que votre plan de contrôle gère un VPS distant via SSH et doive appeler un endpoint HTTP à l'intérieur d'un..."
publishedAt: "2026-12-09"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F379khyzkistufjum0yw0.png"
featured: false
draft: false
---

Supposons que votre plan de contrôle gère un VPS distant via SSH et doive appeler un endpoint HTTP à l'intérieur d'un conteneur en cours d'exécution — par exemple, invoquer une Edge Function Supabase depuis une console de test, exécuter un RPC ou amorcer un import.

Les deux approches évidentes ont toutes deux de sérieux inconvénients :

1. **Appeler l'URL publique :** échoue lorsque l'application n'a pas encore de domaine public, se trouve derrière Cloudflare Access/WAF ou passe par un pare-feu qui bloque l'IP du panneau.
2. **Exécuter `curl -H "Authorization: Bearer $SECRET" -d "$BODY" ...` via SSH :** expose chaque clé API et chaque charge utile dans la liste des processus de l'hôte distant (`ps aux` / `/proc/<pid>/cmdline`), favorise les bugs d'échappement shell et risque de saturer la mémoire si le corps de réponse est volumineux.

Dans **Nitrobase** (`src/server/services/gateway.ts`), les appels HTTP côté serveur vers la passerelle d'une application ne quittent jamais l'hôte géré, n'exposent jamais de port public et ne placent jamais le moindre en-tête, jeton ou corps de requête dans `argv`.

Voici comment fonctionne le pattern du conteneur éphémère avec `curl -K -`.

## 1. Exécuter un conteneur `curl` éphémère sur le réseau Docker privé

Au lieu de publier des ports internes sur `0.0.0.0`, `gatewayCommand()` lance un conteneur éphémère rattaché directement au réseau proxy privé de l'hôte :

```sh
docker run --rm -i \
  --network <proxy-network> \
  <curl-image> \
  -s -S -i --no-progress-meter \
  --max-time <seconds> \
  -w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n' \
  -K - \
  | head -c <maxResponseBytes + 1>
```

Comme le conteneur rejoint `<proxy-network>`, il atteint directement `http://<container>:<port><path>` via le DNS de Docker — sans détour TLS ni port public, et `--rm` nettoie le conteneur dès que la requête se termine.

## 2. Transmettre l'URL, les en-têtes et le corps uniquement via `stdin` (`-K -`)

L'option `-K -` indique à `curl` de lire son fichier de configuration depuis `stdin` au lieu des arguments en ligne de commande.

`curlConfig()` construit cette configuration entièrement en mémoire après une validation stricte :

```text
url = "http://app-kong:8000/functions/v1/hello?mode=test"
request = "POST"
header = "Authorization: Bearer eyJ..."
header = "Content-Type: application/json"
data-binary = "{\"name\":\"nitrobase\"}"
```

Chaque élément est validé *avant* d'être sérialisé :

- **Les segments d'URL ne sont jamais des hôtes fournis par l'utilisateur :** `gatewayUrl()` valide `container` avec `/^[a-z0-9][a-z0-9_.-]*$/`, `port` dans `1..65535`, `path` avec `/^\/[A-Za-z0-9._~\-/]*$/` (en rejetant explicitement `..`), et `query` séparément selon une liste d'autorisation encodée en pourcentage.
- **Protection des en-têtes et contre les octets NUL :** les noms d'en-têtes doivent correspondre à `/^[A-Za-z0-9-]{1,64}$/`, leurs valeurs ne peuvent pas contenir `\r` ni `\n` (bloquant ainsi l'injection CRLF), et `curlConfigString()` rejette les octets NUL `\0` tout en échappant `\`, `"`, `\n`, `\r`, `\t` et `\v`.
- **Rien de sensible dans `ps` :** sur le VPS distant, `ps aux` ne voit que `curl ... -K -`. Les jetons, cookies et charges utiles JSON transitent uniquement par le pipe `stdin` de SSH.

## 3. Plafonner `stdout` avec `head -c` — et envoyer le statut et la durée sur `stderr`

Un endpoint interne défaillant peut facilement renvoyer un blob JSON de 200 Mo ou un flux infini. Rediriger `stdout` dans `| head -c <maxResponseBytes + 1>` borne proprement la mémoire et la bande passante (l'octet `+ 1` permet à `parseGatewayResponse()` de détecter précisément `truncated = Buffer.byteLength(stdout, "utf8") > maxResponseBytes`).

Il y a un piège : si vous placez les métadonnées de sortie `-w` de `curl` sur `stdout`, **`head -c` les tronquera dès qu'une réponse est coupée !**

En redirigeant `-w` vers `stderr` avec un marqueur unique :

```text
-w '%{stderr}__nitrobase_http__%{http_code} %{time_total}\n'
```

`stdout` reste une réponse HTTP pure à 100 % (en-têtes + corps de `curl -i`), tandis que `stderr` fournit le code de statut HTTP exact et la latence totale même lorsque `stdout` est tronqué — et `gatewayError()` retire la ligne du marqueur si `curl` signale lui-même une erreur de transport.

## 4. Ne pas oublier les blocs `HTTP/1.1 100 Continue`

Lors de l'envoi d'un corps `POST` avec `curl -i`, les passerelles en amont émettent fréquemment un bloc d'en-têtes intermédiaire `1xx` avant la véritable réponse :

```http
HTTP/1.1 100 Continue

HTTP/1.1 200 OK
Content-Type: application/json

{"ok":true}
```

Un parseur naïf qui découpe au premier `\r\n\r\n` confond `100 Continue` avec le statut final et traite les véritables en-têtes `200 OK` comme le corps de la réponse. `parseGatewayResponse()` boucle sur les blocs initiaux `HTTP/x.y <status>` jusqu'à ce que `status >= 200 || status < 100`, afin d'ignorer proprement les réponses intermédiaires `1xx`.

## Ma checklist pour appeler des services HTTP Docker privés via SSH

- Utiliser un conteneur éphémère `docker run --rm -i --network <private-net>` au lieu d'exposer les ports des services internes
- Transmettre l'URL, la méthode, les en-têtes et `data-binary` via `curl -K -` sur `stdin` afin que les secrets n'apparaissent jamais dans `argv` ni dans `ps`
- Valider le nom du conteneur, le port, le chemin (sans `..`), la chaîne de requête, les noms et valeurs d'en-têtes (sans `\r`/`\n`) ainsi que les octets NUL avant d'écrire la configuration `curl`
- Plafonner `stdout` avec `head -c <max + 1>` et émettre `-w '%{stderr}<marker>%{http_code} %{time_total}\n'` afin qu'une troncature ne fasse jamais perdre le statut ou la durée
- Ignorer les blocs d'en-têtes initiaux `1xx` (`100 Continue`) lors de l'analyse de la sortie de `curl -i`

Exécuter `curl -K -` dans un conteneur éphémère sur le réseau privé transforme une commande SSH bancale qui divulgue des secrets en un appel de passerelle interne borné, auditable et sans aucun port exposé.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
