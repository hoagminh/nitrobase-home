---
title: "为什么 docker compose up -d 返回 0 并不意味着你的应用已经就绪"
description: "几乎每一份 VPS 部署脚本都是以同样的一行结尾：docker compose up -d……"
publishedAt: "2026-11-26"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fhenfx96ib488tqqkp60z.png"
featured: false
draft: false
---

几乎每一份 VPS 部署脚本都是以同样的一行结尾：

```bash
docker compose up -d
```

Docker 以退出码 `0` 返回，你的 CI 流水线瞬间变绿。三十秒后，监控告警炸了——因为 API 容器已经陷入了崩溃重启循环。

`docker compose up -d` 只说明 Docker **启动了**容器。哪怕你在后面补上一次 `docker inspect` 检查，结果依然会骗人：一个反复崩溃的容器会在 `restarting` 和 `running` 之间来回切换，只要轮询恰好踩在它处于 `running` 的那一秒，就会报出假成功。

这就是 Nitrobase 中**部署就绪检测与 OOM 诊断**要解决的问题。

Nitrobase 刚刚发布，目前仍处于 **Beta** 阶段。它的就绪追踪器并不是完整的 APM 或分布式链路追踪套件。它的职责更聚焦：持续观察多容器 Compose 应用栈，只有当每个服务都真正稳定运行后才把部署标为绿色——而一旦失败，立刻告诉你**确切原因**，而不是让你对着一条笼统的超时报错干瞪眼。

## 单次采样远远不够：必须要求稳定窗口

当 Nitrobase 运行 `waitUntilHealthy` 时，它会每 `5s`（`APP_HEALTH_INTERVAL_MS`）轮询一次 `docker inspect`，为每个容器读取五个字段：Compose 服务名、`State.Status`、`State.ExitCode`、`RestartCount` 以及 `State.Health.Status`。

`ReadinessTracker` 绝不会在第一次变绿时就宣告成功，而是要求**每一个服务**在至少 **3 次连续采样**（`APP_READY_STABLE_SAMPLES`）、跨越至少 **20 秒**（`APP_READY_STABLE_MS`）的时间窗口内，始终保持就绪且**零新增重启**：

```text
docker compose up -d
        |
        v
Poll docker inspect every 5s (ReadinessTracker)
        |
        +--> Boot phase: all services not up together yet
        |      └─ backstop limit: 3x restartLimit (default: 18)
        |
        +--> All services ready at once -> reset post-boot restart baseline
        |      ├─ any service hits restartLimit (default: 6) -> fail: APP_RESTART_LOOP
        |      ├─ same container unhealthy >= 60s & >= 3 polls -> fail: APP_UNHEALTHY
        |      └─ all ready, 0 new restarts for >= 20s & >= 3 polls -> container ready
        |
        v
Run HTTP health probe (throwaway curl container on proxy network)
        |
        v
Sample docker inspect one final time (catches crashes during probe)
```

两条小规则避免了常见的 Compose 误报：

- **一次性容器（`exited` 且退出码为 `0`）：** 数据库迁移或初始化任务本来就是跑完即退，因此 `exited(0)` 会被归类为 `ready`。
- **非零退出（`exited` 且退出码 `!= 0`）：** 正准备被 Docker 重启的容器在某一次轮询时可能短暂显示为 `exited`。Nitrobase 只有在它连续**两次采样**都停留在相同的非零退出码和重启次数时，才会判定为崩溃失败。

## 两阶段重启计数：为什么启动期重试不是崩溃循环

在首次启动多容器应用时，依赖数据库的服务常常会在 Postgres 或 MySQL 初始化完成前崩溃重启一两次。许多上游 Compose 文件甚至是有意依赖 `restart: unless-stopped` 来充当重试循环。

如果从第 0 秒开始就把每次重启都计入严格上限，健康的应用在首次部署时反而会失败。更糟的是，你也不能只判断“这个单独的服务有没有出现过一次 `running`”，因为不断重试的 Web 容器在两次失败的数据库连接之间，**确实**会短暂处于 `running` 状态。

Nitrobase 通过将重启追踪拆分为两个阶段来解决这个问题：

| 阶段 | 生效时机 | 失败阈值 | 原因 |
|---|---|---|---|
| **启动阶段（Boot phase）** | 在**所有**服务尚未同时就绪之前 | `3 × restartLimit`（默认 `18`） | 允许合理的依赖等待重试，同时依然能快速失败，不必干等满 5 分钟超时 |
| **启动后阶段（Post-boot phase）** | 从**所有**服务首次同时就绪的那次采样开始（重置全新的 `RestartCounter` 基线） | `restartLimit`（默认 `6`） | 精准捕获应用栈拉起后的真正崩溃循环；未达阈值的少量重启也会发出带服务名的 `job.warning`（如 `api (↻2)`） |

如果在等待期间容器被重建、Docker 把 `RestartCount` 归零，`RestartCounter` 也会自动重设基线，保证增量永远不会变成负数。

## 给慢热的 `unhealthy` 容器一个宽限窗口

一旦过了 `start_period` 再加上 `retries`，Docker 就会把容器标为 `unhealthy`。在缓存未预热或首次迁移较重的小内存 VPS 上，服务完全可能短暂切到 `unhealthy`，然后在下一次健康检查时恢复正常。

因此，`ReadinessTracker` 不会在第一次看到 `unhealthy` 时就判死刑，而是按服务追踪绑定到当前重启次数的不健康连续记录：

- 只有当**同一个**容器实例连续保持 `unhealthy` 至少 **60 秒**（`APP_UNHEALTHY_GRACE_MS`）且跨越至少 **3 次连续采样**（`APP_UNHEALTHY_SAMPLES`）时，才会以 `APP_UNHEALTHY` 失败。
- 一旦容器重启或恢复健康，其不健康连续计数立即重置。
- 状态为 `dead` 的容器则会立即判定失败。

容器稳定窗口通过后，Nitrobase 会在代理网络上拉起一个一次性 `curl` 容器执行隔离的 HTTP 探测——并且在探测结束后再做**最后一次 `docker inspect` 采样**，因为较慢的探测可能耗时数秒，脆弱的服务完全可能就在探测期间崩溃。

## 捕获静默的 OOM 查杀，同时避开陈旧标志位的坑

当容器触及内存上限时，Linux 内核会直接发送 `SIGKILL` 将其终结。应用往往连一行错误日志都来不及刷出——你只能看到退出码 `137` 和无休止的重启循环。

Docker 暴露了 `State.OOMKilled` 字段，看起来很直观，直到你踩进两个陷阱：

1. **`State.OOMKilled` 具有粘性。** Docker 会在容器**上一次退出**时将其置为 `true`，并一直保留到容器再次退出或被重建。如果容器三天前发生过一次 OOM，而今天是因为改坏了配置导致失败，直接读取 `State.OOMKilled` 就会把锅甩给内存，哪怕今天跟内存毫无关系。
2. **宿主机 OOM 与容器 OOM 的区别。** 如果 `HostConfig.Memory` 为 `0`（未配置容器内存上限），说明是**宿主机**内存耗尽了——这时提示用户“调大容器内存上限”就是错误建议。

Nitrobase 的 `composeOomCommand` 只检查容器标签与状态（绝不读取环境变量或密钥），并**首先打印宿主机自己的时钟**：

```text
now<TAB>1795694400
api<TAB>true<TAB>536870912<TAB>2026-11-26T12:00:05.123456789Z
```

随后 `parseOomKills` 会套用三层过滤：

- 使用**宿主机自己的时钟**将 `State.FinishedAt` 与 `now - withinSeconds` 比对，消除控制平面与 VPS 之间的时钟偏移，同时过滤掉部署开始之前的陈旧 OOM 记录。
- 忽略 `HostConfig.Memory <= 0` 的查杀记录，确保只有在容器内存上限真正触发查杀时才给出调大容器内存的提示。
- 将 OOM 检测与结构化日志故障特征（`FailureHints`）结合，且绝不把原始容器日志（可能包含敏感密钥）直接复制进任务事件流。

## 部署就绪检查仍然无法证明什么

容器稳定性和通过 HTTP 探测，只能确认你的进程在等待窗口内干净启动并正常响应了请求。它们无法发现三小时后才 OOM 的缓慢内存泄漏、没有健康检查的后台 Worker 死锁，或者隐蔽的业务数据 Bug。这些属于持续监控与应用层测试的范畴。

## 构建可靠 Compose 部署就绪检查的清单

- 绝不要把 `docker compose up -d` 退出码 `0` 或单次 `docker inspect` 轮询等同于“就绪”
- 在宣告成功前，要求多采样稳定窗口（`running` / `healthy` 且零新增重启）
- 将启动期依赖重试与启动后崩溃循环分开计数，避免健康的首次启动被误判失败
- 正确处理一次性迁移容器（`exited(0)`），并对非零退出要求连续两次采样后再判定失败
- 在执行完 HTTP 探测**之后**再次采样容器状态
- 在归咎于容器内存上限之前，按宿主机自身时钟过滤 `State.OOMKilled` 的 `State.FinishedAt`，并确认 `HostConfig.Memory > 0`

退出码 `0` 只代表 Docker 受理了你的请求。持续观察稳定性、重启增量、健康连续状态与 OOM 时间戳，才能真正告诉你应用是否熬过了启动关。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
