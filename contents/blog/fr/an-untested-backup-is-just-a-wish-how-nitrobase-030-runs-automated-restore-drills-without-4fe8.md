---
title: "Une sauvegarde non testée n'est qu'un vœu pieux : comment Nitrobase 0.3.0 exécute des exercices de restauration automatisés sans toucher à la production"
description: "Chaque tableau de bord de sauvegarde semble rassurant jusqu'au jour où vous avez réellement besoin d'une restauration. Un badge vert..."
publishedAt: "2026-12-11"
author: "nitrobase"
category: "release"
tags:
  - "devops"
  - "backups"
  - "docker"
  - "postgres"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fpkqv58uf95jlzfpcez8y.png"
featured: false
draft: false
---

Chaque tableau de bord de sauvegarde semble rassurant jusqu'au jour où vous avez réellement besoin d'une restauration.

Un badge vert `backup succeeded` prouve seulement qu'une archive a été téléversée vers S3, R2 ou B2. Il ne prouve **pas** que :

- l'archive n'a pas été tronquée en plein transfert,
- chaque archive tar de volume s'extrait avec les fichiers et le nombre total d'octets attendus, ou
- le dump SQL se charge réellement sans erreur dans un conteneur de base de données vierge avec toutes les lignes de chaque table intactes.

Dans **Nitrobase `0.3.0`**, nous avons lancé les **exercices de restauration automatisés** (`src/server/services/backup/drill.ts`, `inspect.ts` et `src/features/backups/drill.server.ts`, appuyés par une suite de smoke tests Supabase de bout en bout). À la demande ou selon une planification, Nitrobase télécharge une vraie sauvegarde, la restaure dans une copie isolée jetable, vérifie chaque volume et chaque table de base de données par rapport à l'archive elle-même, supprime la copie et enregistre un rapport d'audit structuré — sans jamais toucher à l'application de production active.

Voici les cinq détails techniques qui rendent les exercices de restauration automatisés suffisamment sûrs pour tourner sur des serveurs de production.

## 1. Vérification préalable de l'espace disque *avant* de télécharger le moindre octet

Le moyen le plus rapide pour qu'un exercice de restauration provoque une panne est de saturer le disque du VPS lors du téléchargement et de l'extraction d'une archive de plusieurs gigaoctets.

Avant de démarrer, Nitrobase exécute `freeSpaceCommand()` à la fois sur le répertoire de travail temporaire et sur la racine des données Docker (`docker info --format '{{.DockerRootDir}}'`, avec repli sur `/var/lib/docker`) :

```sh
for p in "$workDir" "$dockerRoot"; do
  while [ ! -e "$p" ] && [ "$p" != / ]; do p=$(dirname -- "$p"); done
  df -Pk -- "$p" | awk 'NR == 2 { print $4 }' || exit 1
done
```

Remonter jusqu'au répertoire parent existant le plus proche permet de gérer les répertoires temporaires qui n'existent pas encore, et `parseFreeSpace()` retient l'espace libre **minimum** parmi les systèmes de fichiers vérifiés. Nitrobase vérifie `estimatedNeed(archiveBytes * factor + headroomBytes)` avant le téléchargement, puis effectue une nouvelle vérification dès que le manifeste révèle la valeur exacte de `restoredBytes`.

## 2. Isoler la copie jetable — et vérifier le nettoyage

Un exercice de restauration démarre une application temporaire masquée (`drill-filter.ts` l'exclut des listes d'applications normales, des routes publiques et du bruit de monitoring), y restaure la sauvegarde, exécute toutes les vérifications, puis supprime chaque conteneur et chaque volume avec `teardownApp()`.

Même le nettoyage dispose de sa propre vérification explicite `cleanup` dans le résultat de l'exercice : si la suppression de la copie jetable échoue, l'exercice le signale au lieu de laisser fuir silencieusement des gigaoctets de volumes Docker orphelins.

## 3. Vérification ligne par ligne dans Postgres sans faire confiance au texte du dump

Comparer une base de données restaurée à la base de production *active* constitue une condition de course : les lignes en production changent à chaque seconde après la prise de sauvegarde.

À la place, `src/server/services/backup/inspect.ts` compare directement le **catalogue de la base de données restaurée** à **l'instantané contenu dans le dump lui-même** :

1. **Lignes attendues issues du dump (`awk` en streaming) :** À l'intérieur d'un conteneur d'outils en lecture seule et sans réseau, `POSTGRES_EXPECTED_SCRIPT` parcourt les blocs `COPY <table> (...) FROM stdin;` jusqu'à `\.` (en suivant les basculements `\connect` dans les dumps de clusters multi-bases) et émet `U` si le dump se termine à l'intérieur d'un bloc `COPY` inachevé.
2. **Lignes réelles issues du catalogue restauré (noms encodés en hexadécimal) :** Plutôt que de construire du SQL à partir de noms de tables extraits du dump, `POSTGRES_COUNTS_SQL` énumère les tables de base strictement depuis `pg_class` (`relkind = 'r'`, en excluant `pg_*` et `information_schema`), compte les lignes avec `SELECT count(*) FROM ONLY %I.%I` (afin que les tables mères d'héritage et les hypertables TimescaleDB ne soient pas comptées en double avec les partitions enfants), et renvoie `current_database()`, le schéma et les noms de tables **encodés en hexadécimal** :
   ```sql
   SELECT encode(convert_to(current_database(), 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(n.nspname, 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(c.relname, 'UTF8'), 'hex') || ' ' ||
          (xpath('/row/c/text()', query_to_xml(
            format('SELECT count(*) AS c FROM ONLY %I.%I', n.nspname, c.relname),
            false, true, ''
          )))[1]::text
   FROM pg_class c ...
   ```
   L'encodage hexadécimal garantit que les noms de tables contenant des espaces, des guillemets ou des sauts de ligne ne puissent jamais corrompre l'analyse des lignes. Pour les dumps de clusters, `postgresActualScript("cluster")` itère sur les OID de `pg_database` et bascule de base de données en toute sécurité avec `\connect :"drill_db"`.
3. **Ne comparer que ce que contient la sauvegarde :** Les tables créées par l'image du conteneur elle-même (extensions, scripts d'initialisation) sont ignorées afin de ne jamais déclencher de faux écarts.

## 4. Vérifications des volumes et des chemins tenant compte des inodes (attention aux liens physiques)

Pour les volumes Docker et les chemins montés de l'application, `drill.ts` monte à la fois l'archive tar membre et la cible restaurée **en lecture seule** dans un conteneur d'outils jetable sans réseau, puis compare le nombre de fichiers réguliers et le total d'octets :

- **Archive tar membre (`TAR_STATS`) :** Compte les fichiers réguliers (`-`) avec leur taille, et compte les liens physiques (`h`) comme des fichiers **sans** ajouter d'octets (car sur disque, ils partagent l'inode de leur cible).
- **Dossier restauré (`TARGET_STATS`) :** Exécute `find /dst -type f -printf '%D:%i %s\n'` et déduplique le décompte d'octets par `<device>:<inode>` (`!seen[$1]++ { bytes += $2 }`).

Sans déduplication par inode, tout volume contenant des liens physiques (fréquents dans les objets Git, les caches de paquets ou les couches de stockage) ferait échouer à tort chaque vérification du nombre d'octets.

## 5. Statuts de vérification fiables et rapports bornés

Chaque exercice stocke ses vérifications dans un tableau `jsonb` sur `backup_drills` avec quatre statuts explicites : `passed`, `warning` (par exemple, une base de données restaurée avec des erreurs SQL), `failed` et `skipped` (toujours accompagné d'un `reason` codifié — jamais de validation silencieuse).

Comme une grande base de données peut contenir des centaines de tables, `capChecks()` limite la taille de la ligne stockée tout en garantissant que **chaque** vérification hors tables (`archive`, `volume`, `path`, `database`, `cleanup`) ainsi que chaque table en échec ou en avertissement sont conservées en priorité avant de tronquer les tables réussies avec une entrée de synthèse `DRILL_CHECKS_TRUNCATED`.

## Ma checklist pour concevoir des exercices de restauration automatisés

- [ ] Vérifier l'espace disque disponible sur le chemin temporaire et sur le `DockerRootDir` de Docker avant de télécharger une archive
- [ ] Restaurer dans une copie jetable isolée sans routes publiques, et enregistrer la suppression comme une vérification explicite `cleanup`
- [ ] Comparer le nombre de lignes des tables restaurées à l'instantané du dump lui-même — jamais à une base de production active en constante évolution
- [ ] Énumérer les tables depuis le catalogue de la base de données (sans jamais interpoler le texte du dump dans du SQL), utiliser `FROM ONLY` dans Postgres et encoder les identifiants en hexadécimal sur stdout
- [ ] Dédupliquer les octets des liens physiques par `<device>:<inode>` lors de la comparaison des archives tar avec les volumes extraits

Une tâche de sauvegarde vous indique seulement que vous avez écrit une archive. Un exercice de restauration vous prouve que vous pouvez réellement vous relever d'un sinistre.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
