---
title: "Why App Auto-Updates Are Never Just 'Pull the Latest Tag': Inside Nitrobase's Update & Rollback Policy"
description: "Every self-hosted platform eventually gets the same feature request: \"Can you add automatic updates..."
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

Every self-hosted platform eventually gets the same feature request: *"Can you add automatic updates for my apps?"*

The naive version is ten lines of shell: watch a registry or Git branch, pull the newest tag, run `docker compose up -d`, and if the health check fails, redeploy the previous tag.

In production, that naive loop fails in four predictable ways:

1. **Yanked releases cause silent downgrades:** If the newest release is pulled from upstream (`v1.4.2` is yanked, leaving `v1.4.1` at the top of the list), comparing `latest !== current` silently *downgrades* a running `v1.4.2` app.
2. **Unparseable or branch commits auto-apply breaking changes:** Treating a new commit on `main` or a non-semver tag the same as a patch release pushes breaking changes overnight.
3. **Database engines jump across incompatible major versions:** Pulling `postgres:17` over a `postgres:16` data directory fails on boot unless an in-place upgrade path actually exists.
4. **Rolling back by redeploying the old image corrupts migrated data:** If `v2.0` ran an irreversible schema migration before failing its health check, redeploying `v1.9` onto the migrated database makes things worseâ€”not better.

In **Nitrobase**, the entire candidate detection and rollback decision engine lives in two pure, unit-tested TypeScript modules: `src/server/services/app-updates/candidates.ts` and `src/server/services/app-updates/policy.ts`.

Here is how those rules keep automatic updates boring and recoverable.

## 1. Candidate detection: only offer what is actually newer and allowed

Whether an app comes from a template, a standalone database engine, or a Git repository, `candidates.ts` normalizes every check into one `UpdateCandidate` shapeâ€”and enforces strict forward-only guards:

- **Yanked-release & downgrade guard (`newerTemplateVersion`):** Nitrobase never checks `latest !== current` blindly. For semver tags, `updateKind(current, latest.ref)` must return a valid forward upgrade (`patch`, `minor`, `major`); if neither side is semver, both must contain digits and `compareVersionNames(latest.ref, current) > 0`. If the top listed release is older than what is running, Nitrobase offers **nothing**.
- **Allowlisted update targets (`isTemplateTarget`):** Even on manual updates, the requested `target` must exist in the template's cached `versions` list and be strictly newer than `current`â€”preventing a request from smuggling an arbitrary Git ref or a downgrade through the update endpoint.
- **In-place database bounds (`newerDatabaseVersion`):** Databases do not pick the highest Docker Hub tag globally; they sort `upgradeTargets(engine, currentTag)` to pick only the newest tag that the engine registry explicitly allows upgrading to in place.
- **Git commits (`newerCommit` & `commitUrlTemplate`):** Tracks exact 40-character commit SHAs (`branch@sha12`), while `commitUrlTemplate()` refuses SSH URLs or HTTPS URLs containing embedded `username`/`password` credentials before building release-note links.

## 2. Policy gates: `notify`, `patch`, `minor`â€”and never `major` or `commit`

Nitrobase intentionally limits `APP_UPDATE_POLICIES` to three modes: `"notify"` (default), `"patch"`, and `"minor"`.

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

Notice what `autoUpdateAllowed()` **never** applies automatically:

- **`major` releases:** Breaking changes always require explicit human approval.
- **`commit` updates:** New commits on a tracked branch or commit-based template are never auto-deployed unattended.
- **`unknown` version schemes:** If a version tag does not parse as semver (even if it sorts higher numerically), Nitrobase drops back to notify-only.

Automatic updates also run strictly inside the user's configured maintenance window (`windowOpen(start, now, minutes)`).

## 3. Rollback decisions: why `redeploy` can be worse than `manual`

When an update fails, the right recovery action depends on **two** things: whether the running app was actually touched yet, and whether the stack's updates migrate data irreversibly (`mode`: `"redeploy"` | `"restore"` | `"manual"`).

`decideRollback()` models all four outcomes explicitly:

| `appTouched` | `mode` | `backupTaken` | Decision (`RollbackDecision`) | Why |
|---|---|---|---|---|
| `false` | any | any | `{ action: "none" }` | Build or pre-flight failed before files/containers changed; old app is still running |
| `true` | `"manual"` | any | `{ action: "manual", reason: "mode" }` | Template/engine delegates recovery to the operator |
| `true` | `"redeploy"` | any | `{ action: "redeploy" }` | Safe to re-apply previous version's files, env, and image |
| `true` | `"restore"` | `true` | `{ action: "restore" }` | New version may have migrated data irreversibly; restore pre-update backup |
| `true` | `"restore"` | `false` | `{ action: "manual", reason: "no_backup" }` | **Never fall back to `redeploy`:** booting old code on migrated data could corrupt it |

That last row (`{ action: "manual", reason: "no_backup" }`) is the most important safety invariant in the file. When an update mode declares irreversible migrations (`restore`) and no pre-update backup exists for that job, falling back to `redeploy` is forbiddenâ€”a human has to inspect the state rather than letting automation make corruption worse.

For manual rollbacks, `downgradeRisk()` exposes the same distinction in the UI: returning `"irreversible"` when rolling back a `restore`-mode app versus `"downgrade"` for ordinary version rollbacks.

## My checklist for building self-hosted app auto-updates

- Compare versions directionally (semver or numeric-aware comparison) so a yanked upstream release never triggers a silent downgrade
- Validate manual update targets against the source's listed versions instead of accepting arbitrary refs
- Restrict auto-updates to `patch` / `minor` inside an explicit maintenance windowâ€”never auto-apply `major`, raw branch `commit`, or `unknown` tags
- Distinguish pre-cutover failures (`appTouched: false` -> `none`) from post-cutover failures
- Never fall back to `redeploy` when a `restore`-mode update fails without a pre-update backup; escalate to `manual`

Auto-updating an app is easy when everything succeeds. Separating candidate detection, policy gates, and data-safe rollback decisions into pure, testable rules is what keeps it safe when an update goes wrong.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
