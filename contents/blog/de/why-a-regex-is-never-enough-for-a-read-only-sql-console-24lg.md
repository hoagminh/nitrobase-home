---
title: "Warum ein Regex für eine schreibgeschützte SQL-Konsole niemals ausreicht"
description: "Fast jedes selbst gehostete Admin-Panel bekommt irgendwann einen Tab \"SQL ausführen\" mit einem Read-Only-Schalter. Der..."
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

Fast jedes selbst gehostete Admin-Panel bekommt irgendwann einen Tab „SQL ausführen“ mit einem **Read-Only**-Schalter.

Der erste Prototyp sieht fast immer gleich aus: Die Abfrage wird getrimmt, es wird geprüft, ob sie mit `SELECT` beginnt, und anschließend wird sie per Pipe an `psql` oder `mysql` im Datenbank-Container übergeben.

Das funktioniert fünf Minuten lang – bis jemand eine dieser Eingaben abschickt:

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

Selbst wenn niemand versucht auszubrechen, kann ein einzelnes versehentliches `SELECT * FROM events` auf einer Tabelle mit 10 Millionen Zeilen Gigabyte an Daten zurück in die Control Plane streamen und das Dashboard per OOM-Kill abschießen.

Genau hier setzt das Design der **Datenbank-Konsole** in Nitrobase an.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Die Konsole ist kein Ersatz für eine vollwertige Desktop-SQL-IDE. Das Ziel ist enger gefasst: produktive PostgreSQL-, MySQL- und MariaDB-Datenbanken direkt aus dem Browser heraus zu inspizieren, während die Read-Only-Sicherheit direkt in der Datenbank-Engine erzwungen wird – und nicht bloß in einem JavaScript-Parser.

## Ebene 1: Den SQL-Lexer als Leitplanke betrachten, niemals als Sicherheitsgrenze

Nitrobase parst die Eingabe durchaus, bevor irgendetwas einen Container erreicht (`scanSql` und `checkConsoleSql`), verwendet dafür aber einen dialektbewussten Lexer statt eines naiven `.split(";")` oder eines `^SELECT`-Regex:

- **PostgreSQL-Dialekt:** Verarbeitet verschachtelte Blockkommentare (`/* /* ... */ */`), Dollar-Quoted-Strings (`$$...$$` und `$tag$...$tag$`) sowie Backslash-Escapes der Form `E'...'`.
- **MySQL- / MariaDB-Dialekt:** Verarbeitet `#`-Zeilenkommentare und Bezeichner in Backticks und markiert serverseitig ausgeführte Kommentare (`/*! ... */` sowie `/*M! ... */` in MariaDB).
- **Blockieren von Client-Befehlen:** Lehnt jeden Backslash außerhalb von Strings und Kommentaren ab (`\!`, `\copy`, `\i`) und blockiert MySQL-CLI-Befehle (`SYSTEM`, `SOURCE`, `TEE`, `PAGER`, `DELIMITER` usw.).
- **Read-Only-Regeln:** Verweigert in Postgres Transaktionssteuerung (`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `PREPARE`) sowie Session- und Rollen-Überschreibungen (`SET ROLE`, `SET SESSION AUTHORIZATION`, `SET TRANSACTION`, `SET default_transaction_read_only`). In MySQL/MariaDB werden Statements auf eine explizite Read-Only-Allowlist (`SELECT`, `SHOW`, `DESCRIBE`, `EXPLAIN`, `WITH`, `TABLE`, `VALUES`, `USE`) beschränkt und `INTO OUTFILE` / `INTO DUMPFILE` blockiert.

Warum überhaupt die Mühe machen, einen echten Lexer zu schreiben, wenn er gar nicht die Sicherheitsgrenze bildet? Aus zwei Gründen:

1. **Klares, sofortiges Feedback**, noch bevor ein Container-Prozess gestartet wird (etwa das Ablehnen eines nicht geschlossenen Dollar-Quotes oder eines `mysql`-Client-Befehls mit einem spezifischen Fehlercode).
2. **Sicheres Audit-Logging (`maskSqlLiterals`):** Jedes String-Literal und jeder Dollar-Quoted-Inhalt wird vor dem Loggen durch `'…'` ersetzt – sodass ein `ALTER ROLE app PASSWORD '...'` im Schreibmodus niemals Zugangsdaten im Klartext in der Audit-Historie preisgibt. Lässt sich das SQL nicht einmal tokenisieren (etwa wegen eines nicht geschlossenen Anführungszeichens), greift ein Fail-Closed-Verhalten und maskiert alles ab dem ersten Anführungszeichen.

Dennoch kann jeder Parser Randfälle haben – etwa ein `SELECT`, das eine volatile Funktion mit Seiteneffekten aufruft. Deshalb findet die eigentliche Durchsetzung in Ebene 2 statt.

## Ebene 2: Schreibschutz direkt in der Datenbank-Engine erzwingen

Läuft eine Abfrage im Read-Only-Modus, meldet sich Nitrobase **nicht** als Datenbank-Superuser oder Root-Benutzer an. Stattdessen legt es nach jedem Deploy idempotent eine dedizierte Least-Privilege-Rolle (`nitrobase_console`) pro Engine an:

| Engine | Read-Only-Rolle & Isolation | Transaktions- & Timeout-Schutz |
|---|---|---|
| **PostgreSQL** | `nitrobase_console` mit `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, `PASSWORD NULL` (blockiert TCP-SCRAM-Logins; nur über den Unix-Socket des Containers), `pg_read_all_data` + `pg_read_all_stats` sowie `default_transaction_read_only = on` | `PGOPTIONS` setzt `default_transaction_read_only=on` und `statement_timeout`; ausgeführt über `psql -c 'BEGIN' -c 'SET TRANSACTION READ ONLY' -c "SET LOCAL statement_timeout = ..." -c "$sql" -c 'ROLLBACK'` |
| **MySQL 8** | `'nitrobase_console'@'localhost'` über `--protocol=socket`, `SET PERSIST partial_revokes = ON`, `GRANT SELECT, SHOW VIEW ON *.*`, gefolgt von `REVOKE SELECT, SHOW VIEW ON mysql.*` (kann keine Passwort-Hashes aus `mysql.user` lesen) | `SET SESSION TRANSACTION READ ONLY`, `SET SESSION max_execution_time`, `START TRANSACTION READ ONLY`, abgeschlossen mit `ROLLBACK` |
| **MariaDB** | `'nitrobase_console'@'localhost'` über `--protocol=socket` (da MariaDB kein `partial_revokes` kennt, aktualisiert Nitrobase vor jedem Read-Only-Lauf die `SELECT, SHOW VIEW`-Rechte pro Datenbank unter Ausschluss von `mysql`, `information_schema`, `performance_schema` und `sys`) | `SET SESSION TRANSACTION READ ONLY`, `SET SESSION max_statement_time`, `START TRANSACTION READ ONLY`, abgeschlossen mit `ROLLBACK` |

Zwei subtile Details sind hierbei wichtiger, als sie auf den ersten Blick wirken:

1. **Übergabe des SQL über `psql -c "$sql"` (aus `stdin` gelesen, niemals über `argv`):** Da `psql` innerhalb von `-c` niemals Backslash-Metabefehle interpretiert, wird ein `\! sh` – selbst wenn ein Backslash irgendwie an der Validierung vorbeikäme – als ungültiges SQL abgelehnt, statt eine Shell zu starten. Gleichzeitig hält das Einlesen des SQL über `stdin` Abfragen und Passwörter aus der `ps`-Ausgabe auf dem Host fern (`MYSQL_PWD` wird im Container ebenfalls über eine Umgebungsvariable gelesen und niemals als `-p` übergeben).
2. **Aussperren von `mysql.*` und TCP-Logins:** Ein „schreibgeschützter“ MySQL-Benutzer mit `SELECT ON *.*` kann weiterhin Passwort-Hashes aus `mysql.user` auslesen, sofern `mysql.*` nicht explizit entzogen wird. Und `PASSWORD NULL` für die Postgres-Rolle `nitrobase_console` garantiert, dass sie sich niemals über TCP authentifizieren kann – sondern ausschließlich per `docker exec` über den lokalen Unix-Socket.

## Ebene 3: stdout und stderr *innerhalb* des Containers deckeln

Schreibvorgänge zu verhindern ist nur die halbe Miete. Die andere Hälfte besteht darin zu verhindern, dass eine riesige Abfrage die Control Plane zum Absturz bringt.

Lässt man `docker exec` unbegrenzt laufen und schneidet die Ausgabe erst hinterher in Node.js ab, liest und serialisiert der Datenbank-Client trotzdem die gesamte Tabelle über SSH in den Arbeitsspeicher. Stattdessen umschließt Nitrobase den Datenbank-Client im Container mit einer kleinen POSIX-`sh`-Pipeline:

```text
docker exec -i <container> sh -c '...'
   │
   ├── stdout ──► head -c <maxBytes> ──► triggers SIGPIPE (stops DB client early)
   │                ▲
   │                └── appends "\n__nitrobase_exit_<nonce>__:<exitCode>" via FD 4
   │
   └── stderr ──► tail -c <maxErrorBytes> ──► drains NOTICE floods, keeps final ERROR
```

Schauen wir uns genauer an, was diese FD-Umleitung bewirkt:

- **`head -c` auf stdout** bricht das Lesen ab, sobald das Byte-Limit erreicht ist, und sendet `SIGPIPE` an `psql` oder `mysql` zurück, sodass ein außer Kontrolle geratenes `SELECT *` direkt im Container gestoppt wird.
- **`tail -c` auf stderr** lässt laute `NOTICE`-Fluten ablaufen, ohne sie im RAM des Panels zu puffern, behält aber die *letzten* Bytes bei, in denen die eigentliche `ERROR:`-Zeile steht.
- **Ein zufälliger Hex-Nonce-Marker pro Ausführung (`__nitrobase_exit_<nonce>__:<status>`)** folgt auf stdout direkt nach der Client-Ausgabe. Abfrageergebnisse können ihn nicht fälschen, und falls `head -c` stdout abgeschnitten hat, bevor der Marker ankam, erkennt Nitrobase sofort das Fehlen des Markers und kennzeichnet das Ergebnis als abgeschnitten (zusätzlich abgesichert durch einen zweiten Byte-begrenzten Collector auf Node-Seite).

Bei Multi-Statement-Skripten in MySQL/MariaDB nutzt Nitrobase denselben Nonce-Trick (`SELECT '__nitrobase_result_<nonce>__' AS ...`) unmittelbar vor dem letzten Statement, sodass der Parser das letzte Resultset sauber von früheren Statements trennt.

## Was dieses Design weiterhin nicht löst

Eine Read-Only-Transaktion und ein Byte-Limit schützen die Datenintegrität und den Arbeitsspeicher des Panels, nicht aber vollständig die CPU oder I/O der Datenbank. Ein nicht indizierter `CROSS JOIN` kann weiterhin CPU-Zeit beanspruchen, bis `statement_timeout` oder `max_execution_time` greift.

Und wenn ein Nutzer die Konsole explizit in den **Schreibmodus** umschaltet, verbindet sich Nitrobase als Haupt-Superuser- bzw. Root-Account der Datenbank – an diesem Punkt ist das Sicherheitsnetz bewusst ausgeschaltet und verlässt sich statt auf Abfragebeschränkungen auf eine explizite Modusbestätigung und Audit-Logs mit maskierten Literalen.

## Meine Checkliste für den Bau einer Browser-SQL-Konsole

- Vertraue niemals einem Regex oder `.split(";")` als Read-Only-Sicherheitsgrenze
- Blockiere Client-Metabefehle (`psql` `\!`, `mysql` `SYSTEM`/`SOURCE`) und vermeide es, rohes SQL oder Passwörter über CLI-`argv` zu übergeben
- Führe Read-Only-Abfragen unter einer dedizierten Least-Privilege-DB-Rolle innerhalb einer `READ ONLY`-Transaktion mit serverseitigem Statement-Timeout aus
- Verwehre der Read-Only-Rolle den Lesezugriff auf System-Zugangsdatentabellen (`mysql.*`) und beschränke sie nach Möglichkeit auf lokalen Socket-Zugriff
- Deckele stdout (`head -c` + `SIGPIPE`) und stderr (`tail -c`) *innerhalb* des Containers und nutze einen Nonce-Marker pro Ausführung, um Abschneidungen sauber zu erkennen
- Maskiere String-Literale (mit Fail-Closed-Verhalten bei fehlerhaftem SQL), bevor Abfragen in Audit-Logs geschrieben werden

Ein Regex prüft, wie eine Abfrage *aussieht*. Das Erzwingen von Rollen, Transaktionen und Stream-Limits im Container kontrolliert, was sie *tatsächlich tun kann*.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
