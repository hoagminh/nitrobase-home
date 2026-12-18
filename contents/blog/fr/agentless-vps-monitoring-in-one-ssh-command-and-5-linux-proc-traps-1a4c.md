---
title: "Monitoring de VPS sans agent en une seule commande SSH (et 5 pièges Linux /proc)"
description: "Lorsque vous supervisez des VPS distants via SSH sans installer de démon agent personnalisé, la première version..."
publishedAt: "2026-12-07"
author: "nitrobase"
category: "engineering"
tags:
  - "linux"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Foi6w6yx2omu6grhd4sf9.png"
featured: false
draft: false
---

Lorsque vous supervisez des VPS distants via SSH sans installer de démon agent personnalisé, la première version ressemble presque toujours à une boucle de commandes shell : un appel SSH pour `top`, un pour `free`, un pour `df`, un pour `docker ps`, un pour `docker stats`.

Cela fonctionne sur un seul serveur au repos. Sur une flotte de serveurs avec un intervalle de polling serré, ouvrir 6 à 8 canaux exec SSH par cycle ajoute de la latence, consomme du CPU des deux côtés et transforme les échecs partiels en une gestion de timeouts chaotique.

Dans **Nitrobase** (`src/server/services/monitoring/commands.ts` et `parsers.ts`), chaque cycle de monitoring exécute **une seule et unique commande SSH par serveur** — récupérant les statistiques `/proc`, l'utilisation disque, l'état de santé des conteneurs, les flags OOM, l'état du réseau proxy et la consommation en temps réel des conteneurs en un seul aller-retour, sans jamais installer d'agent ni faire transiter de secrets de conteneurs sur le réseau.

Voici comment fonctionne ce multiplexeur à commande unique, ainsi que cinq pièges subtils liés à Linux et à Docker qui fausseront silencieusement vos métriques si vous les parsez naïvement.

## 1. Multiplexer les collecteurs en un seul aller-retour SSH

`combineCollectorCommands()` encapsule chaque collecteur dans son propre sous-shell isolé, précédé d'un délimiteur structuré (`@@nitrobase-collector <id>`) :

```sh
printf '\n@@nitrobase-collector %s\n' server
(
  printf '\n@@nitrobase-section %s\n' stat; head -n 1 /proc/stat
  printf '\n@@nitrobase-section %s\n' loadavg; cat /proc/loadavg
  printf '\n@@nitrobase-section %s\n' meminfo; cat /proc/meminfo
  printf '\n@@nitrobase-section %s\n' netdev; cat /proc/net/dev
  printf '\n@@nitrobase-section %s\n' uptime; cat /proc/uptime
  printf '\n@@nitrobase-section %s\n' df; df -kPT
) 2>/dev/null

printf '\n@@nitrobase-collector %s\n' containers
(
  command -v docker >/dev/null 2>&1 || exit 0
  ids=$(docker ps -aq --no-trunc)
  [ -n "$ids" ] || exit 0
  printf '\n@@nitrobase-section %s\n' inspect; docker inspect --format '...' $ids
  printf '\n@@nitrobase-section %s\n' stats; docker stats --no-stream --no-trunc --format '{{json .}}'
) 2>/dev/null
```

Deux petits détails rendent cette approche résiliente en production :

- **Isolation par sous-shell `( ... ) 2>/dev/null` :** Si Docker n'est pas encore installé sur un VPS tout neuf (`command -v docker || exit 0`), ou s'il n'y a aucun conteneur (`[ -n "$ids" ] || exit 0`), seul ce sous-shell se termine — les métriques `/proc` de l'hôte arrivent tout de même intactes dans la même réponse SSH.
- **Parsing par marqueurs à deux niveaux (`splitCollectorOutput` + `splitSections`) :** Chaque parseur est pur et défensif — les lignes inconnues sont ignorées et les champs manquants deviennent `null` au lieu de lever une exception et de faire échouer tout le cycle.

## 2. Cinq pièges Linux `/proc`, `df` et Docker qui trompent les parseurs naïfs

Lire directement `/proc` est bien plus propre que de parser la sortie de `top` ou `free` (qui dépend de la locale), mais les compteurs bruts du noyau ont leurs subtilités :

### Piège 1 : Compter deux fois les jiffies CPU `guest` dans `/proc/stat`

La première ligne `cpu ` de `/proc/stat` comporte jusqu'à 10 champs numériques :

```text
user  nice  system  idle  iowait  irq  softirq  steal  [guest  guest_nice]
```

Si vous additionnez les 10 champs pour calculer `total`, votre pourcentage CPU est faux sur les hôtes virtualisés — car Linux **inclut déjà `guest` et `guest_nice` dans `user` et `nice`**.

`parseCpuStat()` découpe strictement aux 8 premières colonnes (`fields.slice(0, 8)`) et calcule `idle = fields[3] + (fields[4] ?? 0)` (`idle + iowait`). Entre deux cycles, `cpuPercent()` se prémunit également contre les réinitialisations de compteurs après un redémarrage (`if (total <= 0 || idle < 0) return null`).

### Piège 2 : Utiliser `MemFree` au lieu de `MemAvailable`

Linux utilise agressivement la RAM libre pour le cache de pages et les buffers. Calculer `MemTotal - MemFree` donne l'impression qu'un serveur en pleine santé consomme 95 % de sa RAM.

`parseMeminfo()` calcule `MemTotal - MemAvailable` (comme le fait la version moderne de `free`), et ne se rabat sur `MemFree + Buffers + Cached` que si `MemAvailable` est absent sur un noyau plus ancien.

### Piège 3 : Compter deux fois le trafic Docker dans `/proc/net/dev`

Chaque paquet entrant dans un conteneur traverse l'interface réseau de l'hôte (`eth0`/`ens3`), **puis** un bridge Docker (`docker0`/`br-*`), **et** une paire `veth*`. Additionner toutes les interfaces dans `/proc/net/dev` revient à afficher 2 à 3 fois la bande passante réelle du serveur.

`parseNetDev()` filtre `ignorePrefixes` (le loopback `lo`, les bridges Docker et les interfaces `veth*`) avant d'additionner `rx` (colonne 0) et `tx` (colonne 8), et `rate()` renvoie `null` si un compteur boucle ou se réinitialise (`delta < 0`).

### Piège 4 : Le bruit des bind mounts et des systèmes de fichiers overlay dans `df`

Sur un hôte Docker, `df -kPT` renvoie des pseudo-systèmes de fichiers (`tmpfs`, `overlay`, `squashfs`), des points de montage de conteneurs, ainsi que le même périphérique bloc racine monté en bind mount sous plusieurs chemins (comme `/etc/hosts` ou des volumes de conteneurs).

`parseDf()` écarte les pseudo-systèmes de fichiers et les préfixes de montage ignorés (`isReportedMount()`), et déduplique les systèmes de fichiers sous-jacents identiques — en ne conservant que le **chemin de montage le plus court** (par ex. `/`) afin qu'un seul disque plein ne déclenche pas cinq alertes en double.

### Piège 5 : Fuites de secrets de conteneurs via `docker inspect`

Exécuter simplement `docker inspect $ids` renvoie la configuration JSON complète de chaque conteneur — y compris `.Config.Env` avec tous les mots de passe de base de données, clés API et secrets JWT du serveur — à chaque cycle de monitoring.

À la place, `INSPECT_FORMAT` ne demande **que** les champs opérationnels séparés par des tabulations :

```text
{{.Name}}  <app-label>  <service-label>  {{.State.Status}}  {{.State.Health.Status}}
{{.RestartCount}}  <compose-project>  {{.State.OOMKilled}}  {{.State.ExitCode}}
```

Les variables d'environnement et les secrets des conteneurs ne quittent même jamais le VPS distant pendant le monitoring.

## Ma checklist pour un monitoring SSH sans agent

- [ ] Regrouper tous les collecteurs de l'hôte et des conteneurs dans une seule commande SSH par serveur et par cycle à l'aide de sous-shells `( ... )` et de marqueurs structurés
- [ ] Découper `/proc/stat` aux 8 premières colonnes afin de ne pas compter deux fois le temps `guest` / `guest_nice`
- [ ] Utiliser `MemAvailable` (et non `MemFree`) depuis `/proc/meminfo` et protéger tous les deltas de compteurs contre les bouclages négatifs et les redémarrages
- [ ] Exclure `lo`, les bridges Docker et `veth*` dans `/proc/net/dev`, et dédupliquer les périphériques en bind mount dans `df -kPT` vers leur chemin de montage le plus court
- [ ] Utiliser une liste blanche explicite avec `docker inspect --format` pour que les secrets de `.Config.Env` ne transitent jamais sur le réseau

Vous n'avez pas besoin d'un agent de monitoring lourd sur chaque VPS pour obtenir des métriques fiables de CPU, mémoire, disque, réseau et santé des conteneurs — il vous suffit d'une seule commande SSH bien structurée et de parseurs qui respectent la manière dont Linux remonte réellement ses compteurs.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
