---
title: "Warum das erneute Rendern einer .env-Datei die Produktion lahmlegt (und wie man Secrets sicher übernimmt, einfriert und rotiert)"
description: "Das Erstellen einer .env-Datei beim ersten Deploy eines Docker-Compose-Stacks ist einfach. Man trägt die Domain ein,..."
publishedAt: "2026-12-08"
author: "nitrobase"
category: "tutorial"
tags:
  - "devops"
  - "docker"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fm89nmtaljihazgkk0ym0.png"
featured: false
draft: false
---

Eine `.env`-Datei beim ersten Deploy eines Docker-Compose-Stacks zu generieren, ist einfach. Man trägt die Domain ein, erzeugt ein paar zufällige Passwörter und JWT-Secrets, schreibt die `.env` und führt `docker compose up -d` aus.

Die Probleme beginnen beim **zweiten** Deploy – wenn der Nutzer die Domain ändert, das Template aktualisiert, eine Variable in der UI bearbeitet oder auf „Auf Standard zurücksetzen“ klickt:

- Rendert man das Template komplett neu, werden `POSTGRES_PASSWORD` oder `JWT_SECRET` neu generiert – und legen sofort die laufende Datenbank sowie jede signierte Session lahm.
- Friert man nach dem ersten Deploy blind jede Variable ein, zeigen `SITE_URL`, `API_URL` und `JWKS` nach einer Domain-Änderung für immer auf veraltete Werte.
- Bearbeitet ein Nutzer eine maskierte `.env`-Datei (`********`), kann ein naives Speichern echte Secrets mit buchstäblichen Sternchen überschreiben – oder ein veralteter Browser-Tab überschreibt ein gerade erst rotiertes Secret.

Das ist das Zustandsmodell hinter **`src/server/services/apps/env-state.ts`** in **Nitrobase**. Anstatt eine `.env`-Datei als flache Map von Strings zu behandeln, trennt Nitrobase jede Variable anhand klarer Lifecycle-Regeln, sodass erneutes Rendern, Domain-Änderungen, Bearbeitungen, Resets und Rotationen stets vorhersagbar ablaufen.

## 1. Generierte Secrets übernehmen – abgeleitete Werte neu berechnen

Template-Variablen lassen sich grundsätzlich in zwei Arten unterteilen: **Zufallsgeneratoren** und **deterministische Ableitungen**.

In `env-state.ts` listet `GENERATORS` jeden Ausdruck auf, der eine nicht reproduzierbare Ausgabe erzeugt:

```ts
const GENERATORS = new Set([
  "password", "base64", "hex", "uuid", "jwt",
  "bcrypt", "opaque_key", "signing_keys", "jwt_es256",
]);
```

Bei jedem nachfolgenden Rendern behält `carryOverValues()` den zuvor gespeicherten Wert **nur** dann bei, wenn eine Variable generiert (oder explizit eingefroren) wurde. Alles andere – etwa URLs aus `${domain}` oder `${url}`, oder `jwks` – wird sauber neu berechnet.

Zwei subtile Details verhindern dabei echte Bugs:

- **`jwks` fehlt bewusst in `GENERATORS`:** Da ein JWKS-JSON-Dokument deterministisch aus den übernommenen `signing_keys` (`JWT_KEYS`) abgeleitet wird, bleibt es durch das Weglassen in `GENERATORS` bei normalen Deploys stabil *und* aktualisiert sich automatisch in dem Moment, in dem `JWT_KEYS` rotiert wird.
- **Leere vorherige Werte werden niemals übernommen (`previous[name] !== ""`):** Wenn ein Upstream-Template ursprünglich einen leeren Platzhalter ausgeliefert hat und ein späteres Template-Update diese Variable auf einen Generator umstellt, wird ein leerer String als nicht gesetzt behandelt, sodass beim Upgrade das neue Secret generiert wird.

## 2. `initial_only`-Variablen *nach* dem ersten `compose up` einfrieren

Viele Docker-Images (Postgres, Appwrite, Supabase) lesen bestimmte Umgebungsvariablen **einmalig** bei der Initialisierung des Datenverzeichnisses aus und ignorieren sie danach für immer – zum Beispiel eine initiale Admin-E-Mail aus `${domain}` oder ein Initialisierungspasswort.

Wenn der Nutzer später die Domain der App ändert und man diese `initial_only`-Variable in der `.env` neu berechnet, zeigt die UI plötzlich einen Admin-Login an, der in der Datenbank gar nicht existiert.

Nitrobase speichert `initialised` (die Liste der Namen von `initial_only`-Variablen, die vorhanden sind, wenn ein Deploy erstmals `compose up` erreicht):

- **Vor dem ersten `compose up` (`initialised === null`):** `frozenInitialValues()` gibt ein leeres Set zurück, sodass der Nutzer vor dem ersten Start der App weiterhin frei bearbeiten oder Domains ändern kann.
- **Nach dem ersten `compose up`:** `keepFrozenValues()` lehnt jede direkte Bearbeitung, Entfernung oder Zurücksetzung einer eingefrorenen `initial_only`-Variable ab (`ENV_INITIAL_ONLY`). Selbst wenn sich eine übergeordnete Variable ändert und ein transitives Verwerfen auslöst, stellt `keepFrozenValues()` den eingefrorenen Wert wieder her, sodass die `.env` immer dem Stand entspricht, mit dem der Container initialisiert wurde.

## 3. Transitive Rotation über umgekehrte Abhängigkeitsgraphen

Das Ändern von `JWT_SECRET` in einem Stack wie Supabase ist nutzlos – oder legt die Authentifizierung komplett lahm –, wenn `ANON_KEY` und `SERVICE_ROLE_KEY` ihre alten Signaturen behalten.

`dependentsOf()` parst jeden Template-Ausdruck (`referencedVariables()`), baut einen umgekehrten Abhängigkeitsgraphen auf und durchläuft ihn transitiv per Breitensuche (BFS):

```text
JWT_SECRET (rotated)
  ├─> ANON_KEY (dropped -> re-signed on next render)
  └─> SERVICE_ROLE_KEY (dropped -> re-signed on next render)
```

`rotationDrops()` gibt `[name, ...dependentsOf(definitions, [name])]` zurück, gefiltert ohne eingefrorene `initial_only`-Werte. Diese Keys werden aus der gespeicherten Env entfernt, sodass bereits beim nächsten Rendern das rotierte Secret neu generiert und jedes nachgelagerte Token in einem atomaren Durchgang neu abgeleitet wird.

## 4. Sicheres maskiertes Bearbeiten, Delta-Speichern und nicht-destruktive Resets

Vier Schutzmechanismen bewahren Nutzer vor Fehlern beim Bearbeiten von `.env` über die UI oder API:

| Operation | Funktion | Sicherheitsregel |
|---|---|---|
| **`.env` per Bulk-Paste einfügen** | `applyEnvEdit()` | `********` (`SECRET_MASK`) behält das gespeicherte Secret bei; das Weglassen einer *Template*-Variable behält sie bei (erforderliche Template-Keys können nicht gelöscht werden); das Weglassen einer *benutzerdefinierten* Variable löscht sie |
| **Strukturierter UI-Editor** | `applyEnvChanges()` | Übermittelt nur `{ set, remove }`-Deltas – unberührte Keys werden nie erneut gesendet, sodass ein veralteter Tab kein frisch rotiertes Secret überschreibt; das Senden von `********` als Wert wirft `ENV_VALUE_MASKED` |
| **Auf Template-Standard zurücksetzen** | `applyEnvReset()` | Das Entfernen eines Overrides bei einer *generierten* Variable behält den aktuell gespeicherten Wert (`keepStored`), statt stillschweigend ein neues Passwort zu erzeugen – ein explizites **Rotieren** ist der einzige Weg, ein Secret zu ersetzen |
| **Service-spezifische Secret-Env** | `editServiceEnv()` | Lehnt jede Variable ab, die bereits im `environment:`-Block des Service in Compose definiert ist (`ENV_TEMPLATE_OWNED`), da `environment:` in Docker Compose `env_file` stillschweigend überschreibt |

## Meine Checkliste für das Verwalten des `.env`-Zustands über Deploys hinweg

- Nicht reproduzierbare Generatoren von deterministischen Ableitungen (`${domain}`, `jwks`) trennen, damit erneutes Rendern Secrets stabil hält und gleichzeitig abgeleitete Konfiguration neu berechnet
- `initial_only`-Variablen nachverfolgen und sie *erst* nach dem ersten echten `compose up` einfrieren – und Bearbeitungen ablehnen, die der laufende Container ohnehin ignorieren würde
- Bei Bearbeitungen und Rotationen einen umgekehrten Abhängigkeitsgraphen durchlaufen, damit nachgelagerte abgeleitete Keys (wie JWTs) automatisch neu signiert werden
- Aus strukturierten Editoren `{ set, remove }`-Deltas statt vollständiger `.env`-Blobs senden und niemals zulassen, dass „Override zurücksetzen“ stillschweigend ein aktives Secret rotiert
- `env_file`-Keys ablehnen, die mit `environment:`-Einträgen in Compose kollidieren, damit Nutzer nie von stillschweigenden Vorrang-Überschreibungen überrascht werden

Eine `.env`-Datei einmal zu schreiben, ist einfach. Sie als typisierten Abhängigkeitsgraphen mit Übernahme-, Einfrier- und Rotationsregeln zu behandeln, sorgt dafür, dass sie auch beim fünfzigsten Mal sicher geschrieben wird.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
