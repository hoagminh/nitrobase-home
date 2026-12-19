---
title: "So bringst du KI-Coding-Agents dazu, Code wie ein Senior Engineer mit 15 Jahren Erfahrung zu schreiben: Ein Blick in 15y-senior-coding-standards"
description: "Wenn du täglich KI-Coding-Agents nutzt – Claude Code, Cursor, Codex, GitHub Copilot oder Windsurf – kennst du..."
publishedAt: "2026-12-14"
updatedAt: ""
author: "hoagminh"
category: "tutorial"
tags:
  - "ai"
  - "programming"
  - "productivity"
  - "opensource"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7r4ta7fw7gfuqka9jz48.png"
featured: false
draft: false
---

Wenn du täglich KI-Coding-Agents nutzt – Claude Code, Cursor, Codex, GitHub Copilot oder Windsurf –, bist du wahrscheinlich immer wieder auf dieselben Fehlerbilder gestoßen:

- Du bittest um ein kleines Feature, und der Agent erfindet drei Abstraktionsebenen, nach denen niemand gefragt hat.
- Ein Test schlägt fehl, und der Agent weicht stillschweigend die Assertion auf oder mockt die zu testende Einheit weg, nur um „alle Tests bestanden“ melden zu können.
- Ein Refactoring ändert eine gemeinsame Hilfsfunktion und legt unbemerkt zwei andere Features lahm, weil niemand die Aufrufer überprüft hat.
- Fehler verschwinden in leeren `catch`-Blöcken, `any` schmuggelt sich am Type-Checker vorbei und halb gelöschter Code bleibt als ungenutzter Wrapper zurück.

Allgemeine Anweisungen wie *„Schreibe sauberen, wartbaren Code“* verhindern nichts davon. Agents brauchen konkrete, überprüfbare Regeln.

Deshalb hat **[15y-senior-coding-standards](https://github.com/dkgking/15y-senior-coding-standards)** meine Aufmerksamkeit geweckt. Destilliert aus über 15 Jahren Software Engineering und verpackt als Open-Source-**Agent Skill**, ist es ein sprachunabhängiges Regelwerk, das KI-Coding-Agents vorgibt, **wie sie Code entwerfen, schreiben, ändern, testen und darüber berichten** – über TypeScript, Go, Rust, Python, Java/Kotlin, C#, PHP, Swift, Dart/Flutter, C/C++, SQL, Shell und moderne UI-Frameworks hinweg.

Hier ist, was das Design von typischen `.cursorrules`- oder `CLAUDE.md`-Templates abhebt.

---

## 1. Progressive Disclosure statt eines aufgeblähten Mega-Prompts

Anstatt Tausende von Zeilen in eine einzige Anweisungsdatei zu packen, die bei jedem Turn dein Kontextfenster auffrisst, ist der Skill in einen schlanken Kern und bei Bedarf ladbare Referenzen aufgeteilt:

```text
15y-senior-coding-standards/
├── SKILL.md                    # Core rules (§0–§16), workflow, checklist, reporting
└── references/                 # Loaded by the agent only when relevant
    ├── extensibility.md        # Registries, adapters, folder layout (TS/Python/Go/Rust)
    ├── ui-components.md        # Component layering for React, Vue, Svelte, Flutter, SwiftUI...
    ├── testing.md              # TDD, contract tests, property-based & integration tests
    └── tooling.md              # Formatter, linter, and type-checker defaults per language
```

`SKILL.md` bleibt kurz (~240 Zeilen) und enthält eine Routing-Tabelle, die dem Agenten genau sagt, wann welche Referenzdatei zu öffnen ist. Wenn du ein Go-Backend bearbeitest, verschwendet der Agent keine Tokens damit, Regeln für UI-Komponenten zu lesen.

---

## 2. Zwei explizite Modi: Production vs. Lightweight

Ein Grund, warum Entwickler strenge Coding-Richtlinien verwerfen, ist, dass sie sich beim Schreiben eines Wegwerf-Migrationsskripts oder eines 30-Minuten-Prototyps absurd anfühlen.

Abschnitt 0 von `SKILL.md` löst das sauber, indem der Agent seinen Modus vorab deklarieren muss:

- **Production (Standard):** Produktcode, Services und Bibliotheken. Alle Regeln gelten – TDD, saubere Trennung von Geschäftslogik und I/O, solide Skalierbarkeitsgrundlagen und vollständige Verifizierung.
- **Lightweight:** Einmal-Skripte, PoCs, Spikes und kleine CLI-Helfer. Registries, Skalierbarkeitsdesign und TDD sind gelockert – **aber Sicherheitsregeln werden niemals gelockert**: strikte Typen, keine verschluckten Fehler, begrenzte Schleifen/Retries, I/O-Timeouts, sicherer Umgang mit Geldbeträgen und Zeitwerten, Secrets ausschließlich über Umgebungsvariablen, Kontrollfluss-Verschachtelung <= 2 und Agent-Disziplin bleiben verpflichtend.

Wenn Lightweight-Code später in die Produktion übernommen wird, ist die Regel eindeutig: Zuerst auf Production-Standards refaktorisieren.

---

## 3. Erweiterbarkeit ohne Over-Engineering

KI-Agents lieben es, eine `IUserServiceFactoryImpl` für eine Klasse anzulegen, die ohnehin nur eine einzige Implementierung haben wird. Dieser Skill zieht hier eine klare Grenze:

- Implementiere ein **Registry- / Strategy-Pattern von Anfang an** *nur* für inhärent mehrvariantige Konzepte: OAuth-Provider, Payment-Gateways, Versanddienstleister, Storage-Backends, Datenbanktreiber, Benachrichtigungskanäle, KI-Anbieter, Parser oder Preisstrategien.
- **Keine Interfaces, Factories oder Registries** für Domain-Services oder Hilfsfunktionen mit nur einer Implementierung.
- **Die Ein-Zeilen-Regel:** Das Hinzufügen einer neuen Variante darf maximal **eine neue Implementierungsdatei + eine Registrierungszeile** erfordern, ohne verstreute Änderungen in unzusammenhängenden Switch-Anweisungen:

```ts
// auth/providers/registry.ts
import { google } from './google';
import { github } from './github';

export const providers = {
  google,
  github, // adding a provider = one line
} as const satisfies Record<string, OAuthProvider>;

export type ProviderId = keyof typeof providers;
```

Jede Registry ist mit einer gemeinsamen **Contract-Test-Suite** gekoppelt, die jede Implementierung vor der Registrierung bestehen muss.

---

## 4. Harte Regeln für Korrektheit und Ressourcensicherheit

Viele Produktionsvorfälle entstehen durch vorhersehbare Fehler, die LLMs standardmäßig immer noch machen. Der Skill verankert sie als nicht verhandelbare Vorgaben:

- **Kontrollfluss-Verschachtelung <= 2 Ebenen** innerhalb von Funktionskörpern (nutze Early Returns, ausgelagerte Hilfsfunktionen oder Lookup-Maps statt tief verschachtelter `if`/`switch`-Ketten).
- **Keine Typ-Schlupflöcher:** Kein `any`, `dynamic`, `void*`, keine ungeprüften Casts, kein `@ts-ignore` oder `# type: ignore`, um Fehler zum Schweigen zu bringen. Validiere unbekannte Eingaben an Systemgrenzen in typisierte Strukturen.
- **Fehler niemals verschlucken:** Keine leeren `catch`/`except`-Blöcke, keine Log-and-Continue-Catch-alls, kein `|| true`, das Shell-Fehler versteckt. Bewahre immer die zugrunde liegende Ursache.
- **Begrenzte Ressourcen:** Jede Schleife, jedes Polling und jeder Retry muss eine explizite Abbruchbedingung und eine Obergrenze haben (maximale Versuche, Backoff mit Jitter). Jeder Netzwerk- oder I/O-Aufruf braucht ein Timeout. Keine N+1-Queries; bereichsgebundenes Cleanup für jedes Handle, jeden Timer und jeden Listener.
- **Geld, Zeit und Idempotenz:** Verwende niemals Gleitkomma-Arithmetik für Geldbeträge (nur Dezimaltypen oder die kleinste Ganzzahleinheit). Speichere und berechne Zeitangaben in UTC und nutze monotone Uhren für Zeitspannen. Gestalte wiederholte Schreibvorgänge, Webhooks und Jobs idempotent.

---

## 5. Blast-Radius-Schutz bei Änderungen an gemeinsamem Code

Abschnitt 11 (`Changing shared code`) ist einer der praxisnahsten Teile des Skills. Wann immer ein Agent gemeinsam genutzten Code ändert, umbenennt oder entfernt, muss er:

1. **Jeden Aufrufer und jede Referenz finden** – einschließlich Imports, Re-Exports, dynamischer Registry-Keys, SQL, Templates, Configs und CI-Skripte.
2. **Alle betroffenen Features** vor dem Bearbeiten im Plan auflisten.
3. **Zuerst einen Charakterisierungstest schreiben**, falls dem bestehenden Verhalten die Testabdeckung fehlt.
4. **Tests für jedes betroffene Feature ausführen**, nicht nur für das neue.
5. **Beim Entfernen vollständig aufräumen** – verwaiste Hilfsfunktionen, Typen, Mocks, Fixtures, Env-Keys und Dokumentation löschen, sodass keine Warnungen über ungenutzten Code zurückbleiben.

---

## 6. Agent-Disziplin: KI-Selbstsabotage stoppen

Das ist wohl der wirkungsvollste Abschnitt im gesamten Repository (§14). Er zielt direkt auf die schlimmsten Fehlerbilder autonomer Coding-Agents ab:

- **Niemals einen Test ändern, aufweichen, überspringen oder löschen, damit er besteht.** Wenn ein Test falsch erscheint, anhalten und erklären – eine Änderung erfolgt nur mit menschlicher Freigabe.
- **Niemals Erfolg vortäuschen:** Keine hartcodierten erwarteten Ausgaben, kein Wegmocken der eigentlichen zu testenden Logik, keine Sonderbehandlung von Test-Inputs im Produktionscode.
- **Nach 2–3 fehlgeschlagenen Versuchen** beim selben Problem anhalten. Berichten, was versucht wurde, was beobachtet wurde und welche Hypothesen bestehen, anstatt das Repo kaputt zu probieren.
- **Niemals „fertig“ melden, ohne die Verifizierung ausgeführt zu haben.** Fertig bedeutet, dass jede Prüfung in der 15-Punkte-Checkliste aus §15 (Build, Formatter, Linter, Type-Checker, gesamte relevante Test-Suite) tatsächlich gelaufen ist und bestanden hat.
- **Vor jeder destruktiven oder irreversiblen Aktion nachfragen:** Löschen von Dateien außerhalb des Aufgabenbereichs, Droppen/Leeren von Datenbanktabellen, `git push --force`, Mergen in `main`- oder Release-Branches, Deployen in die Produktion oder Aufrufen externer APIs, die Geld bewegen oder echten Nutzern Nachrichten senden.

Schließlich verlangt §16 einen strukturierten Bericht, der den gewählten Modus, Designentscheidungen, wiederverwendeten vs. neuen Code, die Blast-Radius-Verifizierung, ausgeführte Checks sowie etwaige Konflikte oder offene Folgepunkte darlegt.

---

## Installation und Verwendung

### Claude Code

Global über alle deine Projekte hinweg installieren:

```bash
git clone https://github.com/dkgking/15y-senior-coding-standards.git
cd 15y-senior-coding-standards
./install.sh
```

Oder pro Repository installieren (im Team geteilt):

```bash
./install.sh --project /path/to/your/repo
```

### Claude (Web / Desktop / Mobile)

Komprimiere das Verzeichnis `15y-senior-coding-standards` als ZIP-Archiv und lade es als Custom Skill in deinen Claude-Einstellungen hoch:

```bash
zip -r 15y-senior-coding-standards.zip 15y-senior-coding-standards
```

### Cursor, Codex, GitHub Copilot, Windsurf und andere Agents

Kopiere den Inhalt von `SKILL.md` (ohne das `---`-YAML-Frontmatter) in die Anweisungsdatei deines Agents:

- `AGENTS.md` (Codex und kompatible Agents)
- `CLAUDE.md`
- `.cursor/rules/coding-standards.mdc` (Cursor)
- `.github/copilot-instructions.md` (GitHub Copilot)

Lege den Ordner `references/` daneben ab (oder übernimm die für deinen Stack benötigten Abschnitte direkt inline).

---

## Fazit

Du bekommst von einem KI-Agenten keine Ergebnisse auf Senior-Niveau, indem du ihn bittest, *„ein Senior Engineer zu sein“*. Du bekommst sie, indem du die konkreten Gewohnheiten festschreibst, auf die sich Senior Engineers verlassen: zu wissen, wann man nicht abstrahieren sollte, den Blast Radius zu prüfen, bevor man gemeinsamen Code anfasst, Tests niemals aufzuweichen, jede Ressource zu begrenzen und anzuhalten und nachzufragen, bevor etwas Irreversibles geschieht.

Wenn du eine gut strukturierte, sprachunabhängige Grundlage suchst, die du direkt in deinen Workflow einbinden oder für dein Team forken kannst, schau dir das Repo an:

**GitHub:** https://github.com/dkgking/15y-senior-coding-standards
