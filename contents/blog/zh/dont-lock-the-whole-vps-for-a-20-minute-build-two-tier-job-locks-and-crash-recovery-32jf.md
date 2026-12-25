---
title: "别为一场 20 分钟的构建锁死整台 VPS：两级作业锁与崩溃恢复设计"
description: "当你构建一个通过 SSH 对 VPS 执行 Docker 命令的控制平面时，遇到的第一个并发问题很快就会冒出来……"
publishedAt: "2026-12-01"
author: "nitrobase"
category: "engineering"
tags:
  - "architecture"
  - "devops"
  - "typescript"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F5ao6wrnbtct7g727uzrz.png"
featured: false
draft: false
---

当你构建一个通过 SSH 对 VPS 执行 Docker 命令的控制平面时，遇到的第一个并发 Bug 很快就会冒出来：两次部署重叠执行，同时写入 `.env` 和 `docker-compose.yml`，结果把应用彻底写坏。

最直观的修法是给每台服务器加一把全局互斥锁（`lock(serverId)`）。

这确实挡住了重叠部署——但立刻又制造了新的运维噩梦：只要应用 A 启动了一场 20 分钟的 Git Docker 构建或长耗时维护任务，整台服务器就被彻底锁死了。在应用 A 完成之前，你没法修改应用 B 的环境变量，没法给应用 C 添加域名，也没法给应用 D 跑一次备份。

与此同时，第二个问题会一直潜伏到控制面板第一次意外重启：如果控制平面进程恰好在备份或恢复中途挂掉，而此时它刚刚对 PostgreSQL 执行完 `docker compose stop`，接下来该怎么办？

这正是 Nitrobase 中**作业锁、空闲排空（idle draining）与崩溃恢复**背后的设计考量。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。它的作业执行器并不是像 Temporal 那样的多区域分布式工作流引擎；它运行在单个控制平面进程内，依靠纯函数、经过单元测试的锁规则（`locks.ts`）、空闲钩子（`idle-hooks.ts`）以及启动恢复逻辑（`recovery.ts`）协同工作。

## 1. 共享同一注册表的两级锁

Nitrobase 没有在“锁整台服务器”和“只锁单个应用”之间二选一，而是在同一个 `serverLocks` 集合（`jobs/locks.ts`）中结合了两种锁粒度：

- **服务器锁（`<serverId>`）：** 由服务器级作业（`bootstrap`、`deploy`、`backup`、通过 `alsoLock` 涉及的多服务器迁移）以及短时的 `withServerLock` 变更操作持有。
- **应用锁（`app:<appId>`）：** 由长耗时的应用级作业（Git 构建与定时任务执行）持有。

两种作用域会根据操作影响范围是单个应用还是整台宿主机，呈非对称交叉阻塞：

| 新进入的操作 | 会被 `<serverId>` 阻塞吗？ | 会被 `app:<appId>` 阻塞吗？ | 原因 |
|---|---|---|---|
| **应用级作业**（应用 A 的构建/定时任务） | 仅当锁由全局服务器作业（`appId: null`）、应用 A 的另一作业或裸 `withServerLock` 变更持有时 | 仅当 `app:A` 已被锁定时 | 应用 A 的两次构建不能重叠，但应用 B 的任务和配置不受影响 |
| **针对应用 B 的服务器级作业**（部署/备份） | 是（包括任何 `alsoLock` 服务器） | 仅当 `app:B` 被锁定时 | 应用 A 的 20 分钟构建不会阻塞应用 B 的部署 |
| **全局服务器作业（`appId: null`）**（初始化引导、孤儿资源清理） | 是 | 是——会被该服务器上*任意*活跃的 `app:*` 锁阻塞 | 宿主机级操作绝不与正在运行的构建或任务冲突 |
| **`withServerLock` 变更**（配置、域名、资源限制） | 是 | 传入 `appId` 时仅受 `app:<appId>` 阻塞；全局变更时受*所有*应用锁阻塞 | 应用 A 编译期间，编辑应用 B 的域名依然顺畅响应 |

当一场长耗时 Git 构建在自己的 `app:<appId>` 锁下编译完成、准备进入短暂的切换（cutover）阶段时，它会通过 `ctx.withServerLock(step)` 临时升级锁——平稳等待直到没有服务器级作业持有 `<serverId>`，而无需在前 20 分钟里把整台服务器锁死。

## 2. 取消安全的关键区与持久化副作用账本

点击正在运行部署上的 **Cancel（取消）** 很实用——直到用户在恢复过程中，恰好在 `docker compose down` 与导入备份转储之间点下了取消。

Nitrobase 的 `JobContext` 将普通可中断步骤与原子步骤明确区分开来：

- **`ctx.critical(label, step)`：** 标记不可拦腰截断的关键步骤。如果取消请求在关键区期间到达，系统会记录 `cancelPending`，等到关键步骤执行完毕后再执行取消。
- **持久化副作用账本（`servicesStopped`、`setWorkDir`、`setRollback`）：** 在作业停止容器（例如冷备份前停库）或在 VPS 上创建暂存目录之前，它会先把确切的服务名和目录路径持久化写入部署记录，*之后*再返回继续执行。

这样一来，即便作业以错误告终——或者 Node 进程在五毫秒后直接被 `SIGKILL` 杀掉——数据库里也已经清清楚楚地记着哪些服务被停掉了、哪个暂存目录还没清理。

## 3. 启动期崩溃恢复（与任务接管）

由于运行中的作业位于控制平面进程内，进程重启后在 PostgreSQL 中仍处于 `pending` 或 `running` 状态的任何部署，都必然是被崩溃或重启打断的。

启动时，`recoverOrphanedJobs()` 会执行一次（`deployments.server.ts` + `jobs/recovery.ts`）：

```text
Control plane boots
        │
        ├── Instance paused (restored/cloned DB)? ──► skip recovery (never fight the live owner!)
        │
        v
1. hook.adopt()
        └─ Let features claim surviving jobs (e.g. a panel self-upgrade finished by the new panel)
        v
2. Mark remaining pending/running rows failed (JOB_INTERRUPTED)
        v
3. hook.onInterrupted(ids) + hook.removeWorkDir(...)
        └─ Notify owning features & delete orphaned staging folders on remote VPSes
        v
4. Group stoppedServices per app ──► launch one locked `app_recover` job per affected app
        └─ Brings back ONLY the services the dead job had stopped
```

有两个低调但非常关键的细节，可以防止恢复流程本身造成二次破坏：

- **暂停实例保护：** 如果面板是从恢复或克隆出来的数据库启动的（`instancePauseReason()`），启动恢复会被完全跳过，确保克隆出来的面板绝不会伸手去重启真正生产实例所管理服务器上的容器。
- **先接管，再标失败：** 面板自升级本身就会在作业中途刻意重启控制平面；在把作业标记为 `JOB_INTERRUPTED` *之前*先调用 `hook.adopt()`，可以让新启动的面板顺畅接管并干净地完成升级记录。

## 4. 带退避保护的空闲钩子顺序排空

如果在另一个作业正持有服务器锁的时候，你修改了某个应用的 Traefik 路由，会发生什么？

Nitrobase 既不会直接拒绝这次编辑，也没有为此单独拉起一套后台队列守护进程，而是记录 `routesPending` 并挂载一个空闲监听器（`jobs/idle-hooks.ts`），每当 `releaseServer(serverId)` 释放服务器锁时触发：

1. `pendingRoutesListener` 挑选冷却时间已过的**最早**一个带有 `routesPending` 的应用，启动*一个*路由更新作业。
2. 该作业完成并释放服务器锁时，`releaseServer` 再次通知监听器——无需任何额外队列基础设施，严格按顺序逐个排空待处理应用。
3. 为了防止损坏的路由更新陷入死循环，每个应用在内存中都维护了 `backoffMs` 退避冷却（`attempts`）。如果启动作业失败只是因为别的作业抢先拿到了锁，冷却记录会立刻清除，确保下次释放锁时马上执行；如果作业实际跑起来却失败了，就会进入退避，同时 UI 继续提供手动的“Apply routes”按钮。

## 进程内作业执行器的边界在哪里

进程内锁集合与空闲钩子系统让单节点控制平面的部署极其简洁（无需 Redis 或外部消息代理），但它的前提是每个数据库只对应**一个活跃的控制平面进程**。如果要做多副本控制平面的水平双活扩展，就需要把锁和空闲通知迁移到 PostgreSQL 咨询锁（advisory locks）或共享队列中。

## 我的 PaaS / 控制平面作业执行器检查清单

- [ ] 将宿主机级锁与应用级锁拆分开，避免 20 分钟的构建阻塞同一台服务器上的无关应用
- [ ] 允许长耗时应用级作业仅在最终切换阶段短暂升级锁（`withServerLock`）
- [ ] 将破坏性或不可中断的步骤包裹在取消安全的关键区中
- [ ] 在修改宿主机状态*之前*持久化 `stoppedServices` 和 `workDir`，确保 `SIGKILL` 后启动恢复能够干净善后
- [ ] 在启动恢复前加入任务接管步骤（用于自升级）和克隆实例检测
- [ ] 给锁释放空闲监听器加上按应用维度的退避机制，防止持续失败的后续作业陷入死循环

自托管 PaaS 中优秀的并发控制，本质上就是缩小爆炸半径：在长耗时作业运行时让无关应用继续流转，并在磁盘上留下足够清晰的面包屑，以便进程意外退出时能够干净地恢复。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
