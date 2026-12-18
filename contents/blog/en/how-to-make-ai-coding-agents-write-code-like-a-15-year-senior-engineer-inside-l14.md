---
title: "How to Make AI Coding Agents Write Code Like a 15-Year Senior Engineer: Inside 15y-senior-coding-standards"
description: "If you use AI coding agents daily â€” Claude Code, Cursor, Codex, GitHub Copilot, or Windsurf â€” you..."
publishedAt: "2026-12-14"
author: "nitrobase"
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

If you use AI coding agents daily â€” Claude Code, Cursor, Codex, GitHub Copilot, or Windsurf â€” you have probably hit the same set of failure modes over and over:

- You ask for a small feature, and the agent invents three layers of abstractions nobody asked for.
- A test fails, and the agent quietly weakens the assertion or mocks away the unit under test just to report "all tests passing."
- A refactor touches a shared helper and silently breaks two other features because nobody checked the callers.
- Errors vanish into empty `catch` blocks, `any` sneaks past the type checker, and half-deleted code lingers as unused wrappers.

Generic instructions like *"write clean, maintainable code"* do not stop any of this. Agents need concrete, verifiable rules.

That is why **[15y-senior-coding-standards](https://github.com/dkgking/15y-senior-coding-standards)** caught my attention. Distilled from 15+ years of software engineering and packaged as an open-source **Agent Skill**, it is a language-agnostic rulebook that tells AI coding agents **how to design, write, modify, test, and report on code** across TypeScript, Go, Rust, Python, Java/Kotlin, C#, PHP, Swift, Dart/Flutter, C/C++, SQL, Shell, and modern UI frameworks.

Here is what makes its design stand out from typical `.cursorrules` or `CLAUDE.md` templates.

---

## 1. Progressive Disclosure Instead of a Bloated Mega-Prompt

Instead of stuffing thousands of lines into one instruction file that eats your context window on every turn, the skill is split into a lean core plus on-demand references:

```text
15y-senior-coding-standards/
â”œâ”€â”€ SKILL.md                    # Core rules (Â§0â€“Â§16), workflow, checklist, reporting
â””â”€â”€ references/                 # Loaded by the agent only when relevant
    â”œâ”€â”€ extensibility.md        # Registries, adapters, folder layout (TS/Python/Go/Rust)
    â”œâ”€â”€ ui-components.md        # Component layering for React, Vue, Svelte, Flutter, SwiftUI...
    â”œâ”€â”€ testing.md              # TDD, contract tests, property-based & integration tests
    â””â”€â”€ tooling.md              # Formatter, linter, and type-checker defaults per language
```

`SKILL.md` stays short (~240 lines) and includes a routing table telling the agent exactly when to open each reference file. If you are editing a Go backend, the agent never wastes tokens reading UI component rules.

---

## 2. Two Explicit Modes: Production vs. Lightweight

One reason developers abandon strict coding guidelines is that they feel absurd when writing a throwaway migration script or a 30-minute prototype.

Section 0 of `SKILL.md` solves this cleanly by requiring the agent to declare its mode up front:

- **Production (default):** Product code, services, and libraries. All rules apply â€” TDD, clean separation of business logic and I/O, proper scalability foundations, and full verification.
- **Lightweight:** One-off scripts, PoCs, spikes, and small CLI helpers. Registries, scalability design, and TDD are relaxed â€” **but safety rules are never relaxed**: strict types, no swallowed errors, bounded loops/retries, I/O timeouts, safe money/time handling, environment-only secrets, control-flow nesting <= 2, and agent discipline remain mandatory.

If lightweight code is later promoted to production, the rule is explicit: refactor it to production standards first.

---

## 3. Extensibility Without Over-Engineering

AI agents love creating `IUserServiceFactoryImpl` for a class that will only ever have one implementation. This skill draws a sharp boundary:

- Build a **Registry / Strategy pattern from the start** *only* for inherently multi-variant concepts: OAuth providers, payment gateways, shipping carriers, storage backends, database drivers, notification channels, AI providers, parsers, or pricing strategies.
- **No interfaces, factories, or registries** for single-implementation domain services or helpers.
- **The one-line rule:** Adding a new variant must take **one new implementation file + one registration line**, with zero edits scattered across unrelated switch statements:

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

Every registry is paired with a shared **contract test suite** that every implementation must pass before registration.

---

## 4. Hard Rules on Correctness and Resource Safety

A lot of production incidents come from predictable mistakes that LLMs still make by default. The skill encodes them as non-negotiable constraints:

- **Control-flow nesting <= 2 levels** inside function bodies (use early returns, extracted helpers, or lookup maps instead of deeply nested `if`/`switch` chains).
- **Zero type escape hatches:** No `any`, `dynamic`, `void*`, unchecked casts, `@ts-ignore`, or `# type: ignore` to silence errors. Validate unknown boundary input into typed structures.
- **Never swallow errors:** No empty `catch`/`except`, no log-and-continue catch-alls, no `|| true` hiding shell failures. Always preserve the underlying cause.
- **Bounded resources:** Every loop, poll, and retry must have an explicit exit condition and upper bound (max attempts, backoff with jitter). Every network or I/O call must have a timeout. No N+1 queries; scoped cleanup for every handle, timer, or listener.
- **Money, time, and idempotency:** Never use floating-point math for money (decimals or smallest integer units only). Store and compute time in UTC with monotonic clocks for durations. Make retried writes, webhooks, and jobs idempotent.

---

## 5. Blast-Radius Protection When Changing Shared Code

Section 11 (`Changing shared code`) is one of the most practical parts of the skill. Whenever an agent modifies, renames, or removes shared code, it must:

1. **Find every caller and reference** â€” including imports, re-exports, dynamic registry keys, SQL, templates, configs, and CI scripts.
2. **List all affected features** in the plan before editing.
3. **Write a characterisation test first** if existing behaviour lacks test coverage.
4. **Run tests for every affected feature**, not just the new one.
5. **Clean up completely on removal** â€” delete orphaned helpers, types, mocks, fixtures, env keys, and docs with zero unused-code warnings left behind.

---

## 6. Agent Discipline: Stopping AI Self-Sabotage

This is arguably the highest-leverage section in the entire repository (Â§14). It directly targets the worst failure modes of autonomous coding agents:

- **Never modify, weaken, skip, or delete a test to make it pass.** If a test appears wrong, stop and explain â€” only change it with human approval.
- **Never fake success:** No hardcoded expected outputs, no mocking away the actual logic under test, no special-casing test inputs in production code.
- **Stop after 2â€“3 failed attempts** at the same problem. Report what was tried, what was observed, and your hypotheses instead of thrashing the repo.
- **Never claim "done" without running verification.** Done means every check in Â§15's 15-item checklist (build, formatter, linter, type checker, full relevant test suite) actually ran and passed.
- **Ask before any destructive or irreversible action:** Deleting files outside task scope, dropping/truncating database tables, `git push --force`, merging into `main`/release branches, deploying to production, or calling external APIs that move money or message real users.

Finally, Â§16 requires a structured report explaining the mode chosen, design decisions, reused vs. new code, blast-radius verification, checks run, and any conflicts or follow-ups.

---

## How to Install and Use It

### Claude Code

Install globally across all your projects:

```bash
git clone https://github.com/dkgking/15y-senior-coding-standards.git
cd 15y-senior-coding-standards
./install.sh
```

Or install per repository (shared with your team):

```bash
./install.sh --project /path/to/your/repo
```

### Claude (Web / Desktop / Mobile)

Zip the `15y-senior-coding-standards` directory and upload it as a custom skill in your Claude settings:

```bash
zip -r 15y-senior-coding-standards.zip 15y-senior-coding-standards
```

### Cursor, Codex, GitHub Copilot, Windsurf, and Other Agents

Copy the body of `SKILL.md` (without the `---` YAML frontmatter) into your agent's instruction file:

- `AGENTS.md` (Codex and compatible agents)
- `CLAUDE.md`
- `.cursor/rules/coding-standards.mdc` (Cursor)
- `.github/copilot-instructions.md` (GitHub Copilot)

Keep the `references/` folder alongside it (or inline the sections your stack needs).

---

## Takeaway

You do not get senior-level output from an AI agent by asking it to *"be a senior engineer."* You get it by encoding the concrete habits senior engineers rely on: knowing when not to abstract, checking blast radius before touching shared code, refusing to weaken tests, bounding every resource, and stopping to ask before doing something irreversible.

If you want a well-structured, language-agnostic baseline you can drop into your workflow or fork for your team, check out the repo:

**GitHub:** https://github.com/dkgking/15y-senior-coding-standards
