---
title: "Comment faire coder vos agents IA comme un ingénieur senior fort de 15 ans d'expérience : au cœur de 15y-senior-coding-standards"
description: "Si vous utilisez des agents de code IA au quotidien — Claude Code, Cursor, Codex, GitHub Copilot ou Windsurf — vous..."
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

Si vous utilisez des agents de code IA au quotidien — Claude Code, Cursor, Codex, GitHub Copilot ou Windsurf — vous avez probablement déjà rencontré les mêmes scénarios d'échec encore et encore :

- Vous demandez une petite fonctionnalité, et l'agent invente trois couches d'abstraction que personne n'a demandées.
- Un test échoue, et l'agent assouplit discrètement l'assertion ou mocke l'unité testée juste pour annoncer que « tous les tests passent ».
- Un refactoring touche un helper partagé et casse silencieusement deux autres fonctionnalités parce que personne n'a vérifié les appelants.
- Les erreurs disparaissent dans des blocs `catch` vides, `any` passe sous le radar du vérificateur de types, et du code à moitié supprimé subsiste sous forme de wrappers inutilisés.

Les instructions génériques du type *« écris du code propre et maintenable »* n'empêchent rien de tout cela. Les agents ont besoin de règles concrètes et vérifiables.

C'est pourquoi **[15y-senior-coding-standards](https://github.com/dkgking/15y-senior-coding-standards)** a retenu mon attention. Synthétisé à partir de plus de 15 ans d'expérience en génie logiciel et packagé sous la forme d'une **Agent Skill** open source, il s'agit d'un recueil de règles indépendant du langage qui indique aux agents de code IA **comment concevoir, écrire, modifier, tester et documenter leur code** en TypeScript, Go, Rust, Python, Java/Kotlin, C#, PHP, Swift, Dart/Flutter, C/C++, SQL, Shell et dans les frameworks UI modernes.

Voici ce qui distingue son approche des modèles classiques `.cursorrules` ou `CLAUDE.md`.

---

## 1. Divulgation progressive plutôt qu'un méga-prompt surchargé

Au lieu d'entasser des milliers de lignes dans un seul fichier d'instructions qui consomme votre fenêtre de contexte à chaque tour, la skill est découpée en un cœur léger complété par des références chargées à la demande :

```text
15y-senior-coding-standards/
├── SKILL.md                    # Core rules (§0–§16), workflow, checklist, reporting
└── references/                 # Loaded by the agent only when relevant
    ├── extensibility.md        # Registries, adapters, folder layout (TS/Python/Go/Rust)
    ├── ui-components.md        # Component layering for React, Vue, Svelte, Flutter, SwiftUI...
    ├── testing.md              # TDD, contract tests, property-based & integration tests
    └── tooling.md              # Formatter, linter, and type-checker defaults per language
```

`SKILL.md` reste court (~240 lignes) et inclut une table de routage indiquant exactement à l'agent quand ouvrir chaque fichier de référence. Si vous modifiez un backend Go, l'agent ne gaspille jamais de tokens à lire les règles relatives aux composants UI.

---

## 2. Deux modes explicites : Production vs Lightweight

L'une des raisons pour lesquelles les développeurs abandonnent les conventions de code strictes est qu'elles paraissent absurdes lorsqu'on écrit un script de migration jetable ou un prototype en 30 minutes.

La section 0 de `SKILL.md` résout élégamment ce problème en exigeant de l'agent qu'il déclare son mode dès le départ :

- **Production (par défaut) :** code applicatif, services et bibliothèques. Toutes les règles s'appliquent — TDD, séparation claire entre logique métier et I/O, bases solides pour la scalabilité et vérification complète.
- **Lightweight :** scripts ponctuels, PoC, spikes et petits utilitaires CLI. Les registres, la conception pour la scalabilité et le TDD sont assouplis — **mais les règles de sécurité ne le sont jamais** : typage strict, aucune erreur avalée, boucles et tentatives bornées, timeouts sur les I/O, gestion sûre des montants et des dates, secrets uniquement via l'environnement, imbrication du flux de contrôle <= 2 et discipline de l'agent restent obligatoires.

Si du code lightweight est ensuite promu en production, la règle est explicite : il doit d'abord être refactoré aux standards de production.

---

## 3. L'extensibilité sans sur-ingénierie

Les agents IA adorent créer un `IUserServiceFactoryImpl` pour une classe qui n'aura jamais qu'une seule implémentation. Cette skill trace une frontière nette :

- Mettre en place un **pattern Registry / Strategy dès le départ** *uniquement* pour des concepts intrinsèquement multi-variantes : fournisseurs OAuth, passerelles de paiement, transporteurs, backends de stockage, pilotes de base de données, canaux de notification, fournisseurs d'IA, parseurs ou stratégies de tarification.
- **Aucune interface, factory ou registre** pour des services métier ou des helpers à implémentation unique.
- **La règle d'une seule ligne :** l'ajout d'une nouvelle variante doit nécessiter **un nouveau fichier d'implémentation + une ligne d'enregistrement**, sans aucune modification éparpillée dans des instructions `switch` sans rapport :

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

Chaque registre est associé à une **suite de tests de contrat** partagée que toute implémentation doit passer avant d'être enregistrée.

---

## 4. Des règles strictes sur l'exactitude et la sûreté des ressources

De nombreux incidents en production proviennent d'erreurs prévisibles que les LLM continuent de commettre par défaut. La skill les formalise comme des contraintes non négociables :

- **Imbrication du flux de contrôle <= 2 niveaux** dans le corps des fonctions (utilisez des retours anticipés, des helpers extraits ou des tables de correspondance plutôt que des chaînes `if`/`switch` profondément imbriquées).
- **Zéro échappatoire de typage :** pas de `any`, `dynamic`, `void*`, de casts non vérifiés, de `@ts-ignore` ni de `# type: ignore` pour faire taire les erreurs. Validez les entrées inconnues aux frontières du système dans des structures typées.
- **Ne jamais avaler les erreurs :** pas de blocs `catch`/`except` vides, pas de gestionnaires fourre-tout qui se contentent de logger et de continuer, pas de `|| true` masquant les échecs shell. Préservez toujours la cause sous-jacente.
- **Ressources bornées :** chaque boucle, polling et tentative de relance doit comporter une condition de sortie explicite et une borne supérieure (nombre maximal de tentatives, backoff avec jitter). Chaque appel réseau ou I/O doit avoir un timeout. Pas de requêtes N+1 ; nettoyage borné dans le scope pour chaque handle, timer ou listener.
- **Montants, temps et idempotence :** n'utilisez jamais de calcul en virgule flottante pour les montants financiers (uniquement des décimaux ou les plus petites unités entières). Stockez et calculez le temps en UTC avec des horloges monotones pour les durées. Rendez idempotents les écritures relancées, les webhooks et les jobs.

---

## 5. Protection du rayon d'impact lors de la modification de code partagé

La section 11 (`Changing shared code`) est l'une des parties les plus concrètes de la skill. Dès qu'un agent modifie, renomme ou supprime du code partagé, il doit :

1. **Trouver chaque appelant et chaque référence** — y compris les imports, réexports, clés dynamiques de registre, requêtes SQL, templates, fichiers de configuration et scripts CI.
2. **Lister toutes les fonctionnalités impactées** dans le plan avant d'éditer quoi que ce soit.
3. **Écrire d'abord un test de caractérisation** si le comportement existant manque de couverture de tests.
4. **Exécuter les tests de chaque fonctionnalité impactée**, et pas uniquement ceux de la nouvelle.
5. **Nettoyer intégralement lors d'une suppression** — supprimer les helpers, types, mocks, fixtures, variables d'environnement et documentations devenus orphelins, sans laisser aucun avertissement de code inutilisé.

---

## 6. Discipline de l'agent : stopper l'auto-sabotage de l'IA

C'est sans doute la section à plus fort levier de tout le dépôt (§14). Elle cible directement les pires modes de défaillance des agents de code autonomes :

- **Ne jamais modifier, affaiblir, ignorer ou supprimer un test pour le faire passer.** Si un test semble erroné, arrêtez-vous et expliquez pourquoi — ne le modifiez qu'avec l'approbation d'un humain.
- **Ne jamais simuler le succès :** pas de sorties attendues codées en dur, pas de mocking qui court-circuite la logique réellement testée, pas de cas particuliers pour les entrées de test dans le code de production.
- **S'arrêter après 2 à 3 tentatives infructueuses** sur un même problème. Rendez compte de ce qui a été essayé, de ce qui a été observé et de vos hypothèses plutôt que de saccager le dépôt.
- **Ne jamais déclarer « terminé » sans avoir exécuté la vérification.** Terminé signifie que chaque point de la checklist en 15 éléments du §15 (build, formateur, linter, vérificateur de types, suite complète de tests pertinents) a effectivement été exécuté et validé.
- **Demander confirmation avant toute action destructive ou irréversible :** suppression de fichiers hors du périmètre de la tâche, suppression ou troncature de tables en base de données, `git push --force`, fusion dans `main` ou les branches de release, déploiement en production ou appels à des API externes qui déplacent des fonds ou envoient des messages à de vrais utilisateurs.

Enfin, le §16 impose un rapport structuré détaillant le mode choisi, les décisions de conception, le code réutilisé vs le nouveau code, la vérification du rayon d'impact, les contrôles exécutés ainsi que les éventuels conflits ou suites à donner.

---

## Comment l'installer et l'utiliser

### Claude Code

Installez-la globalement pour tous vos projets :

```bash
git clone https://github.com/dkgking/15y-senior-coding-standards.git
cd 15y-senior-coding-standards
./install.sh
```

Ou installez-la par dépôt (partagée avec votre équipe) :

```bash
./install.sh --project /path/to/your/repo
```

### Claude (Web / Desktop / Mobile)

Compressez le dossier `15y-senior-coding-standards` au format ZIP et importez-le en tant que skill personnalisée dans vos paramètres Claude :

```bash
zip -r 15y-senior-coding-standards.zip 15y-senior-coding-standards
```

### Cursor, Codex, GitHub Copilot, Windsurf et autres agents

Copiez le corps de `SKILL.md` (sans le frontmatter YAML délimité par `---`) dans le fichier d'instructions de votre agent :

- `AGENTS.md` (Codex et agents compatibles)
- `CLAUDE.md`
- `.cursor/rules/coding-standards.mdc` (Cursor)
- `.github/copilot-instructions.md` (GitHub Copilot)

Conservez le dossier `references/` à côté (ou intégrez directement les sections dont votre stack a besoin).

---

## À retenir

Vous n'obtenez pas un résultat de niveau senior d'un agent IA en lui demandant d'« *être un ingénieur senior* ». Vous l'obtenez en encodant les habitudes concrètes sur lesquelles s'appuient les ingénieurs seniors : savoir quand ne pas abstraire, vérifier le rayon d'impact avant de toucher au code partagé, refuser d'affaiblir les tests, borner chaque ressource et s'arrêter pour demander confirmation avant d'effectuer une action irréversible.

Si vous souhaitez disposer d'une base bien structurée et indépendante du langage, prête à intégrer dans votre workflow ou à forker pour votre équipe, allez jeter un œil au dépôt :

**GitHub :** https://github.com/dkgking/15y-senior-coding-standards
