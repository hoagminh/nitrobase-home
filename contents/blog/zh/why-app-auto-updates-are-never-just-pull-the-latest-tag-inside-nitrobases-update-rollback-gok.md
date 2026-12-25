---
title: "为什么应用自动更新绝不只是“拉取最新镜像标签”：拆解 Nitrobase 的更新与回滚策略"
description: "几乎每个自托管平台最终都会收到同一个功能需求：“能不能给我的应用加上自动更新……”"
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

几乎每个自托管平台最终都会收到同一个功能需求：*“能不能给我的应用加上自动更新？”*

最天真的实现只要十行 shell：盯住镜像仓库或 Git 分支，拉取最新标签，跑一遍 `docker compose up -d`，如果健康检查失败，就重新部署上一个标签。

在生产环境中，这个天真的循环会以四种完全可预见的方式翻车：

1. **上游撤回版本导致静默降级：** 如果上游把刚发布的版本撤回了（例如撤回 `v1.4.2`，列表顶部变回 `v1.4.1`），只判断 `latest !== current` 就会把正在运行的 `v1.4.2` 悄悄**降级**。
2. **无法解析的标签或分支提交自动引入破坏性变更：** 把 `main` 分支的新提交或非语义化版本（non-semver）标签当成补丁版本处理，半夜就会把破坏性变更直接推上线。
3. **数据库引擎跨不兼容的大版本强行升级：** 直接在 `postgres:16` 的数据目录上拉起 `postgres:17`，如果没有真正的原地升级路径，启动就会直接失败。
4. **回滚时直接重部署旧镜像，反而破坏已迁移的数据：** 如果 `v2.0` 在健康检查失败之前已经跑完了不可逆的数据库结构迁移，把 `v1.9` 重新部署到已迁移的数据库上只会雪上加霜。

在 **Nitrobase** 中，整套候选版本检测与回滚决策引擎都沉淀在两个纯函数、带完整单元测试的 TypeScript 模块里：`src/server/services/app-updates/candidates.ts` 与 `src/server/services/app-updates/policy.ts`。

下面来看看这些规则是如何让自动更新保持克制且可恢复的。

## 1. 候选版本检测：只提供真正更新、且被允许的目标

无论应用来自模板、独立数据库引擎还是 Git 仓库，`candidates.ts` 都会将所有检测结果归一化为统一的 `UpdateCandidate` 结构，并强制执行严格的单向升级保护：

- **防撤回与防降级保护（`newerTemplateVersion`）：** Nitrobase 绝不盲目比较 `latest !== current`。对于语义化版本标签，`updateKind(current, latest.ref)` 必须返回合法的正向升级类型（`patch`、`minor`、`major`）；如果双方都不是 semver，则双方都必须包含数字且满足 `compareVersionNames(latest.ref, current) > 0`。如果上游排在最前的版本比当前运行版本更旧，Nitrobase 什么也不会提示。
- **白名单更新目标（`isTemplateTarget`）：** 即便是手动更新，请求的 `target` 也必须存在于模板缓存的 `versions` 列表中，且严格新于 `current`——防止请求通过更新接口夹带任意 Git 引用或触发降级。
- **数据库原地升级边界（`newerDatabaseVersion`）：** 数据库不会全局挑选 Docker Hub 上版本号最高的标签，而是对 `upgradeTargets(engine, currentTag)` 进行排序，仅挑选引擎注册表明确允许原地升级的最新标签。
- **Git 提交（`newerCommit` 与 `commitUrlTemplate`）：** 精确追踪 40 位提交 SHA（`branch@sha12`）；同时 `commitUrlTemplate()` 在生成发布说明链接前会拒绝 SSH URL 以及内嵌 `username`/`password` 凭据的 HTTPS URL。

## 2. 策略闸门：`notify`、`patch`、`minor`——绝不自动应用 `major` 或 `commit`

Nitrobase 有意将 `APP_UPDATE_POLICIES` 限制为三种模式：`"notify"`（默认）、`"patch"` 和 `"minor"`。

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

注意 `autoUpdateAllowed()` **永远不会**自动放行的三类更新：

- **`major` 大版本发布：** 破坏性变更始终需要人工明确批准。
- **`commit` 提交更新：** 受监听分支或基于提交的模板产生新提交时，绝不无人值守自动部署。
- **`unknown` 版本格式：** 如果版本标签无法按 semver 解析（哪怕按数字排序更高），Nitrobase 也会退回仅通知模式。

此外，自动更新严格只在用户配置的维护窗口内运行（`windowOpen(start, now, minutes)`）。

## 3. 回滚决策：为什么 `redeploy` 有时比 `manual` 更危险

更新失败时，正确的恢复动作取决于**两件事**：运行中的应用是否已经被改动过，以及该应用栈的更新是否会不可逆地迁移数据（`mode`：`"redeploy"` | `"restore"` | `"manual"`）。

`decideRollback()` 显式建模了全部结果：

| `appTouched` | `mode` | `backupTaken` | 决策（`RollbackDecision`） | 原因 |
|---|---|---|---|---|
| `false` | 任意 | 任意 | `{ action: "none" }` | 构建或前置检查在改动文件/容器之前就失败了；旧应用仍在运行 |
| `true` | `"manual"` | 任意 | `{ action: "manual", reason: "mode" }` | 模板/引擎将恢复流程交由运维人员手动处理 |
| `true` | `"redeploy"` | 任意 | `{ action: "redeploy" }` | 可以安全地重新应用旧版本的文件、环境变量和镜像 |
| `true` | `"restore"` | `true` | `{ action: "restore" }` | 新版本可能已不可逆地迁移数据；恢复更新前备份 |
| `true` | `"restore"` | `false` | `{ action: "manual", reason: "no_backup" }` | **绝不回退到 `redeploy`：** 在已迁移数据上启动旧代码可能直接损坏数据 |

最后一行（`{ action: "manual", reason: "no_backup" }`）是整个文件里最重要的安全不变量。当更新模式声明存在不可逆迁移（`restore`），且本次任务又没有可用的更新前备份时，系统严禁退而求其次执行 `redeploy`——必须交由人工排查现场，绝不能让自动化把数据损坏进一步扩大。

对于手动回滚，`downgradeRisk()` 也在 UI 中暴露了同样的区分：对 `restore` 模式的应用返回 `"irreversible"`，而对普通版本回滚返回 `"downgrade"`。

## 构建自托管应用自动更新的检查清单

- 按方向比较版本号（semver 或数字感知比较），确保上游撤回版本绝不会触发静默降级
- 对照来源的版本列表校验手动更新目标，而不是接受任意引用
- 将自动更新限制在显式维护窗口内的 `patch` / `minor`——绝不自动应用 `major`、原始分支 `commit` 或 `unknown` 标签
- 区分切换前失败（`appTouched: false` -> `none`）与切换后失败
- 当 `restore` 模式更新失败且缺少更新前备份时，绝不回退到 `redeploy`，而是升级为 `manual`

一切顺利的时候，应用自动更新很容易做。把候选版本检测、策略闸门和数据安全回滚决策拆分成纯粹、可测试的规则，才是更新出错时保住数据的关键。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
