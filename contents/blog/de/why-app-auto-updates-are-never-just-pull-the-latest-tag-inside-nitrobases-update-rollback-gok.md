---
title: "Warum automatische App-Updates nie nur ‚das neueste Tag pullen‘ sind: Ein Blick in die Update- und Rollback-Policy von Nitrobase"
description: "Jede Self-Hosted-Plattform bekommt irgendwann dieselbe Feature-Anfrage: \"Könnt ihr automatische Updates..."
publishedAt: "2026-12-13"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "docker"
  - "architecture"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fuoxbespc2q7g8yqgqvc8.png"
featured: false
draft: false
---

Jede Self-Hosted-Plattform bekommt irgendwann dieselbe Feature-Anfrage: *„Könnt ihr automatische Updates für meine Apps hinzufügen?“*

Die naive Variante besteht aus zehn Zeilen Shell-Skript: eine Registry oder einen Git-Branch überwachen, das neueste Tag pullen, `docker compose up -d` ausführen und – falls der Health-Check fehlschlägt – wieder das vorherige Tag deployen.

Im Produktivbetrieb scheitert diese naive Schleife auf vier vorhersehbare Arten:

1. **Zurückgezogene Releases verursachen stille Downgrades:** Wird das neueste Release im Upstream zurückgezogen (`v1.4.2` wird entfernt, sodass `v1.4.1` wieder ganz oben in der Liste steht), führt ein Vergleich `latest !== current` stillschweigend zu einem *Downgrade* einer laufenden `v1.4.2`-App.
2. **Nicht parsbare Tags oder Branch-Commits spielen automatisch Breaking Changes ein:** Wenn ein neuer Commit auf `main` oder ein nicht SemVer-konformes Tag genauso behandelt wird wie ein Patch-Release, rollt das System über Nacht Breaking Changes aus.
3. **Datenbank-Engines springen über inkompatible Major-Versionen hinweg:** `postgres:17` über ein `postgres:16`-Datenverzeichnis zu ziehen, schlägt beim Start fehl, sofern nicht tatsächlich ein In-Place-Upgrade-Pfad existiert.
4. **Ein Rollback durch erneutes Deployen des alten Images beschädigt migrierte Daten:** Wenn `v2.0` vor dem fehlgeschlagenen Health-Check eine irreversible Schema-Migration ausgeführt hat, verschlimmert ein erneutes Deployen von `v1.9` auf der migrierten Datenbank die Lage – es verbessert sie nicht.

In **Nitrobase** steckt die gesamte Logik für die Kandidatenerkennung und Rollback-Entscheidungen in zwei reinen, unit-getesteten TypeScript-Modulen: `src/server/services/app-updates/candidates.ts` und `src/server/services/app-updates/policy.ts`.

So sorgen diese Regeln dafür, dass automatische Updates unspektakulär bleiben und im Fehlerfall sauber wiederherstellbar sind.

## 1. Kandidatenerkennung: Nur anbieten, was tatsächlich neuer und zulässig ist

Unabhängig davon, ob eine App aus einem Template, einer eigenständigen Datenbank-Engine oder einem Git-Repository stammt, normalisiert `candidates.ts` jede Prüfung in eine einheitliche `UpdateCandidate`-Struktur – und erzwingt dabei strikte Forward-only-Schutzmechanismen:

- **Schutz vor zurückgezogenen Releases & Downgrades (`newerTemplateVersion`):** Nitrobase prüft niemals blind `latest !== current`. Bei SemVer-Tags muss `updateKind(current, latest.ref)` ein gültiges Vorwärts-Upgrade (`patch`, `minor`, `major`) liefern; entspricht keine der beiden Seiten SemVer, müssen beide Ziffern enthalten und `compareVersionNames(latest.ref, current) > 0` gelten. Ist das oberste gelistete Release älter als die laufende Version, bietet Nitrobase **nichts** an.
- **Update-Ziele über Allowlist (`isTemplateTarget`):** Selbst bei manuellen Updates muss das angeforderte `target` in der zwischengespeicherten `versions`-Liste des Templates vorhanden und strikt neuer als `current` sein – so lässt sich über den Update-Endpunkt weder ein beliebiges Git-Ref noch ein Downgrade einschleusen.
- **Grenzen für In-Place-Datenbank-Upgrades (`newerDatabaseVersion`):** Datenbanken wählen nicht global das höchste Docker-Hub-Tag, sondern sortieren `upgradeTargets(engine, currentTag)`, um ausschließlich das neueste Tag auszuwählen, für das die Engine-Registry explizit ein In-Place-Upgrade erlaubt.
- **Git-Commits (`newerCommit` & `commitUrlTemplate`):** Verfolgt exakte 40-stellige Commit-SHAs (`branch@sha12`), während `commitUrlTemplate()` SSH-URLs sowie HTTPS-URLs mit eingebetteten `username`/`password`-Zugangsdaten ablehnt, bevor Links zu Release Notes erzeugt werden.

## 2. Policy-Gates: `notify`, `patch`, `minor` – und niemals `major` oder `commit`

Nitrobase beschränkt `APP_UPDATE_POLICIES` bewusst auf drei Modi: `"notify"` (Standard), `"patch"` und `"minor"`.

```ts
export function autoUpdateAllowed(
  policy: AppUpdatePolicy,
  kind: AppUpdateKind | null,
): boolean {
  if (policy === "notify" || !kind) return false;
  if (kind === "patch") return true;
  return policy === "minor" && kind === "minor";
}
```

Beachte, was `autoUpdateAllowed()` **niemals** automatisch anwendet:

- **`major`-Releases:** Breaking Changes erfordern immer eine explizite menschliche Freigabe.
- **`commit`-Updates:** Neue Commits auf einem verfolgten Branch oder in einem Commit-basierten Template werden niemals unbeaufsichtigt automatisch deployt.
- **`unknown`-Versionsschemata:** Lässt sich ein Version-Tag nicht als SemVer parsen (selbst wenn es numerisch höher sortiert), fällt Nitrobase auf reine Benachrichtigungen zurück.

Automatische Updates laufen zudem strikt innerhalb des vom Benutzer konfigurierten Wartungsfensters (`windowOpen(start, now, minutes)`).

## 3. Rollback-Entscheidungen: Warum `redeploy` schlimmer sein kann als `manual`

Schlägt ein Update fehl, hängt die richtige Wiederherstellungsmaßnahme von **zwei** Faktoren ab: ob die laufende App überhaupt schon verändert wurde und ob Updates des Stacks Daten irreversibel migrieren (`mode`: `"redeploy"` | `"restore"` | `"manual"`).

`decideRollback()` modelliert alle vier Ergebnisse explizit:

| `appTouched` | `mode` | `backupTaken` | Entscheidung (`RollbackDecision`) | Begründung |
|---|---|---|---|---|
| `false` | beliebig | beliebig | `{ action: "none" }` | Build oder Pre-Flight-Check ist fehlgeschlagen, bevor Dateien/Container geändert wurden; die alte App läuft noch |
| `true` | `"manual"` | beliebig | `{ action: "manual", reason: "mode" }` | Template/Engine delegiert die Wiederherstellung an den Betreiber |
| `true` | `"redeploy"` | beliebig | `{ action: "redeploy" }` | Dateien, Umgebungsvariablen und Image der vorherigen Version können gefahrlos erneut angewendet werden |
| `true` | `"restore"` | `true` | `{ action: "restore" }` | Die neue Version hat Daten möglicherweise irreversibel migriert; Pre-Update-Backup wiederherstellen |
| `true` | `"restore"` | `false` | `{ action: "manual", reason: "no_backup" }` | **Niemals auf `redeploy` zurückfallen:** Alter Code auf migrierten Daten könnte diese beschädigen |

Diese letzte Zeile (`{ action: "manual", reason: "no_backup" }`) ist die wichtigste Sicherheitsinvariante in der gesamten Datei. Wenn ein Update-Modus irreversible Migrationen deklariert (`restore`) und für diesen Job kein Pre-Update-Backup existiert, ist ein Zurückfallen auf `redeploy` verboten – ein Mensch muss den Zustand prüfen, anstatt eine mögliche Datenbeschädigung durch Automatisierung noch zu verschlimmern.

Für manuelle Rollbacks stellt `downgradeRisk()` dieselbe Unterscheidung in der UI bereit: Beim Rollback einer App im `restore`-Modus gibt sie `"irreversible"` zurück, bei regulären Versions-Rollbacks hingegen `"downgrade"`.

## Meine Checkliste für automatische App-Updates beim Self-Hosting

- Versionen gerichtet vergleichen (SemVer- oder numerikbewusster Vergleich), damit ein zurückgezogenes Upstream-Release niemals ein stilles Downgrade auslöst
- Manuelle Update-Ziele gegen die gelisteten Versionen der Quelle validieren, statt beliebige Refs zu akzeptieren
- Automatische Updates auf `patch` / `minor` innerhalb eines expliziten Wartungsfensters beschränken – niemals `major`, rohe Branch-`commit`-Updates oder `unknown`-Tags automatisch einspielen
- Fehler vor der Umstellung (`appTouched: false` -> `none`) von Fehlern nach der Umstellung unterscheiden
- Niemals auf `redeploy` zurückfallen, wenn ein Update im `restore`-Modus ohne Pre-Update-Backup fehlschlägt; stattdessen auf `manual` eskalieren

Eine App automatisch zu aktualisieren ist einfach, solange alles gut geht. Erst die Trennung von Kandidatenerkennung, Policy-Gates und datensicheren Rollback-Entscheidungen in reine, testbare Regeln sorgt dafür, dass alles sicher bleibt, wenn ein Update schiefgeht.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
