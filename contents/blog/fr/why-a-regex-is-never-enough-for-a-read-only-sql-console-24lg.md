---
title: "Pourquoi une regex ne suffit jamais pour une console SQL en lecture seule"
description: "Presque tous les panneaux d'administration auto-hébergés finissent par ajouter un onglet \"Exécuter du SQL\" avec un bouton Lecture seule. Le..."
publishedAt: "2026-11-25"
author: "nitrobase"
category: "engineering"
tags:
  - "postgres"
  - "mysql"
  - "security"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fbcfb78tvodzelswjkzwf.png"
featured: false
draft: false
---

Presque tous les panneaux d'administration auto-hébergés finissent par ajouter un onglet « Exécuter du SQL » avec un bouton **Lecture seule**.

Le premier prototype ressemble presque toujours à ceci : supprimer les espaces superflus autour de la requête, vérifier si elle commence par `SELECT`, puis l'envoyer dans `psql` ou `mysql` à l'intérieur du conteneur de base de données.

Cela fonctionne pendant cinq minutes — jusqu'à ce que quelqu'un envoie l'une de ces requêtes :

```sql
-- 1. Client meta-command (runs a shell inside the container, not SQL)
\! id

-- 2. Transaction breakout
SELECT 1; COMMIT; DROP TABLE users;

-- 3. MySQL executable comment (looks like a comment, executes on the server)
/*!50000 DROP TABLE users */

-- 4. Postgres nested block comments & dollar quotes hiding semicolons
/* outer /* inner */ */ SELECT $$ ; $$; DELETE FROM sessions;
```

Même lorsque personne n'essaie de contourner la restriction, un simple `SELECT * FROM events` accidentel sur une table de 10 millions de lignes peut transférer des gigaoctets vers votre plan de contrôle et provoquer un OOM-kill du tableau de bord.

C'est l'architecture qui sous-tend la **console de base de données** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Sa console ne remplace pas un véritable IDE SQL de bureau. L'objectif est plus ciblé : vous permettre d'inspecter des bases de données PostgreSQL, MySQL et MariaDB en production directement depuis le navigateur, tout en garantissant la sécurité en lecture seule au sein même du moteur de base de données — et pas uniquement dans un parseur JavaScript.

## Couche 1 : Considérer le lexer SQL comme un garde-fou, jamais comme une frontière de sécurité

Nitrobase analyse bien l'entrée avant que quoi que ce soit n'atteigne un conteneur (`scanSql` et `checkConsoleSql`), en utilisant un lexer sensible au dialecte plutôt qu'un naïf `.split(";")` ou une regex `^SELECT` :

- **Dialecte PostgreSQL :** Gère les commentaires en bloc imbriqués `/* /* ... */ */`, les chaînes délimitées par des dollars (`$$...$$` et `$tag$...$tag$`) et les séquences d'échappement par antislash `E'...'`.
- **Dialecte MySQL / MariaDB :** Gère les commentaires en ligne `#`, les identifiants entre backticks et signale les commentaires exécutés par le serveur (`/*! ... */` et `/*M! ... */` sous MariaDB).
- **Blocage des commandes client :** Rejette tout antislash en dehors des chaînes/commentaires (`\!`, `\copy`, `\i`) et bloque les commandes de la CLI MySQL (`SYSTEM`, `SOURCE`, `TEE`, `PAGER`, `DELIMITER`, etc.).
- **Règles de lecture seule :** Sous Postgres, refuse le contrôle des transactions (`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `PREPARE`) ainsi que les surcharges de session ou de rôle (`SET ROLE`, `SET SESSION AUTHORIZATION`, `SET TRANSACTION`, `SET default_transaction_read_only`). Sous MySQL/MariaDB, restreint les instructions à une liste blanche explicite en lecture seule (`SELECT`, `SHOW`, `DESCRIBE`, `EXPLAIN`, `WITH`, `TABLE`, `VALUES`, `USE`) et bloque `INTO OUTFILE` / `INTO DUMPFILE`.

Pourquoi prendre la peine d'écrire un véritable lexer s'il ne constitue pas la frontière de sécurité ? Pour deux raisons :

1. **Un retour clair et immédiat** avant même de lancer un processus dans le conteneur (par exemple, refuser une chaîne dollar non terminée ou une commande client `mysql` avec un code d'erreur spécifique).
2. **Une journalisation d'audit sécurisée (`maskSqlLiterals`) :** Chaque littéral de chaîne et chaque corps délimité par des dollars est remplacé par `'…'` avant d'être journalisé — ainsi, un `ALTER ROLE app PASSWORD '...'` en mode écriture ne divulgue jamais d'identifiants en clair dans l'historique d'audit. Si le SQL ne peut même pas être tokenisé (guillemet non fermé), il échoue de manière sécurisée (fail-closed) en masquant tout à partir du premier guillemet.

Malgré tout, n'importe quel parseur peut avoir des cas limites — comme un `SELECT` appelant une fonction volatile avec des effets de bord. C'est pourquoi la véritable application des restrictions repose sur la couche 2.

## Couche 2 : Imposer la lecture seule au sein du moteur de base de données

Lorsqu'une requête s'exécute en mode lecture seule, Nitrobase ne se connecte **pas** avec le compte superutilisateur ou root de la base de données. À la place, après chaque déploiement, il provisionne de manière idempotente un rôle dédié à privilèges minimaux (`nitrobase_console`) pour chaque moteur :

| Moteur | Rôle en lecture seule et isolation | Protection de transaction et délai d'expiration |
|---|---|---|
| **PostgreSQL** | `nitrobase_console` avec `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, `PASSWORD NULL` (bloque les connexions TCP SCRAM ; socket Unix du conteneur uniquement), `pg_read_all_data` + `pg_read_all_stats` et `default_transaction_read_only = on` | `PGOPTIONS` définit `default_transaction_read_only=on` et `statement_timeout` ; exécuté via `psql -c 'BEGIN' -c 'SET TRANSACTION READ ONLY' -c "SET LOCAL statement_timeout = ..." -c "$sql" -c 'ROLLBACK'` |
| **MySQL 8** | `'nitrobase_console'@'localhost'` via `--protocol=socket`, `SET PERSIST partial_revokes = ON`, `GRANT SELECT, SHOW VIEW ON *.*`, puis `REVOKE SELECT, SHOW VIEW ON mysql.*` (ne peut pas lire les hachages de mots de passe dans `mysql.user`) | `SET SESSION TRANSACTION READ ONLY`, `SET SESSION max_execution_time`, `START TRANSACTION READ ONLY`, se terminant par `ROLLBACK` |
| **MariaDB** | `'nitrobase_console'@'localhost'` via `--protocol=socket` (comme MariaDB ne dispose pas de `partial_revokes`, Nitrobase actualise les privilèges `SELECT, SHOW VIEW` par base de données en excluant `mysql`, `information_schema`, `performance_schema`, `sys` avant chaque exécution en lecture seule) | `SET SESSION TRANSACTION READ ONLY`, `SET SESSION max_statement_time`, `START TRANSACTION READ ONLY`, se terminant par `ROLLBACK` |

Deux détails subtils comptent ici bien plus qu'il n'y paraît au premier abord :

1. **Passer le SQL via `psql -c "$sql"` (lu depuis `stdin`, jamais via argv) :** Comme `psql` n'interprète jamais les méta-commandes à antislash à l'intérieur de `-c`, même si un antislash parvenait à passer la validation, `\! sh` est rejeté comme du SQL invalide au lieu de lancer un shell. Par ailleurs, lire le SQL depuis `stdin` évite d'exposer les requêtes et mots de passe dans la sortie de `ps` sur l'hôte (`MYSQL_PWD` est également lu depuis une variable d'environnement à l'intérieur du conteneur, jamais passé via `-p`).
2. **Verrouiller `mysql.*` et les connexions TCP :** Un utilisateur MySQL « en lecture seule » disposant de `SELECT ON *.*` peut toujours lire les hachages de mots de passe dans `mysql.user` à moins que `mysql.*` ne soit explicitement révoqué. De plus, attribuer `PASSWORD NULL` à `nitrobase_console` sous Postgres garantit qu'il ne pourra jamais s'authentifier via TCP — uniquement via `docker exec` sur le socket Unix local.

## Couche 3 : Plafonner stdout et stderr *à l'intérieur* du conteneur

Empêcher les écritures ne résout que la moitié du problème. Empêcher une requête massive de faire planter le plan de contrôle constitue l'autre moitié.

Si vous laissez `docker exec` s'exécuter sans limite et que vous tronquez la sortie ensuite dans Node.js, le client de base de données lit et sérialise quand même l'intégralité de la table à travers SSH jusque dans la mémoire. Au lieu de cela, Nitrobase encapsule le client de base de données dans un petit pipeline POSIX `sh` à l'intérieur du conteneur :

```text
docker exec -i <container> sh -c '...'
   │
   ├── stdout ──► head -c <maxBytes> ──► triggers SIGPIPE (stops DB client early)
   │                ▲
   │                └── appends "\n__nitrobase_exit_<nonce>__:<exitCode>" via FD 4
   │
   └── stderr ──► tail -c <maxErrorBytes> ──► drains NOTICE floods, keeps final ERROR
```

Regardez de plus près ce que cette redirection de descripteur de fichier (FD) vous apporte :

- **`head -c` sur stdout** arrête la lecture dès que la limite d'octets est atteinte, renvoyant `SIGPIPE` à `psql` ou `mysql` afin qu'un `SELECT *` hors de contrôle s'interrompe immédiatement dans le conteneur.
- **`tail -c` sur stderr** absorbe les flots bruyants de messages `NOTICE` sans les mettre en tampon dans la RAM du panneau, tout en conservant les *derniers* octets où se trouve la véritable ligne `ERROR:`.
- **Un marqueur nonce hexadécimal aléatoire par exécution (`__nitrobase_exit_<nonce>__:<status>`)** suit la sortie du client sur stdout. Les résultats de requête ne peuvent pas l'usurper, et si `head -c` a tronqué stdout avant l'arrivée du marqueur, Nitrobase constate immédiatement que le marqueur est absent et marque le résultat comme tronqué (doublé d'un second collecteur plafonné en octets côté Node).

Pour les scripts multi-instructions sous MySQL/MariaDB, Nitrobase utilise la même astuce de nonce (`SELECT '__nitrobase_result_<nonce>__' AS ...`) juste avant la dernière instruction afin que le parseur isole proprement le dernier jeu de résultats des instructions précédentes.

## Ce que cette architecture ne résout toujours pas

Une transaction en lecture seule et un plafond d'octets protègent l'intégrité des données et la mémoire du panneau, mais pas totalement le CPU ou les E/S de la base de données. Un `CROSS JOIN` non indexé peut toujours consommer du CPU jusqu'à ce que `statement_timeout` ou `max_execution_time` se déclenche.

Et lorsqu'un utilisateur bascule explicitement la console en **mode Écriture**, Nitrobase se connecte avec le compte superutilisateur/root principal de la base de données — à ce stade, le filet de sécurité est volontairement désactivé, s'appuyant sur une confirmation explicite du mode et sur des journaux d'audit aux littéraux masqués plutôt que sur des restrictions de requêtes.

## Ma checklist pour concevoir une console SQL dans le navigateur

- Ne jamais faire confiance à une regex ou à `.split(";")` comme frontière de sécurité en lecture seule
- Bloquer les méta-commandes client (`\!` de `psql`, `SYSTEM`/`SOURCE` de `mysql`) et éviter de passer du SQL brut ou des mots de passe dans les arguments CLI (argv)
- Exécuter les requêtes en lecture seule sous un rôle de base de données dédié à privilèges minimaux, dans une transaction `READ ONLY` avec un timeout d'instruction côté serveur
- Empêcher le rôle en lecture seule de lire les tables d'identifiants système (`mysql.*`) et le restreindre à l'accès par socket local lorsque c'est possible
- Plafonner stdout (`head -c` + `SIGPIPE`) et stderr (`tail -c`) *à l'intérieur* du conteneur, en utilisant un marqueur nonce par exécution pour détecter proprement la troncature
- Masquer les littéraux de chaîne (et échouer de manière sécurisée sur du SQL mal formé) avant d'écrire les requêtes dans les journaux d'audit

Une regex vérifie à quoi une requête *ressemble*. Appliquer des rôles, des transactions et des plafonds de flux à l'intérieur du conteneur contrôle ce qu'elle peut *réellement faire*.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
