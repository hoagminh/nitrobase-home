---
title: "为什么 docker compose up 会让你的 API 依然连着已死掉的数据库"
description: "假设你调高了 postgresql 服务的内存限制（或者修改了 Redis 的一个环境变量），然后重新部署……"
publishedAt: "2026-12-04"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "postgres"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F0zjild2sw1jtxgjgoe8l.png"
featured: false
draft: false
---

假设你调高了 `postgresql` 服务的内存限制（或者修改了 Redis 的一个环境变量），然后重新部署：

```bash
docker compose up -d
```

Docker Compose 检测到 `postgresql` 发生了变更，于是重建了它的容器。其他所有服务（`api`、`worker`、`scheduler`）都没有改动，因此 Compose 在它们旁边打印出 `Running` 并以 `0` 退出。

紧接着，第一个真实请求打到 `api` 上，直接报错：`ECONNRESET`、`connection terminated unexpectedly`，或者连接池里缓存着一个早已失效的旧容器 IP。

除非上游 Compose 文件显式配置了 `depends_on.<service>.restart: true`，否则 `docker compose up` 在重建发生变更的依赖项时，会让正在运行的下游依赖服务继续挂在那个已经死掉的旧容器上。

最省事的绕过方案是对整个服务栈执行 `docker compose restart`，但这会不必要地重启毫不相干的服务（比如对象存储、分析服务或独立缓存），带来本可避免的停机时间。

这正是 Nitrobase 实现精准下游重启功能（`services/apps/dependents.ts` 和 `features/apps/app-jobs.server.ts`）所解决的 Bug（`BUG-023`）。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。这套机制并不是服务网格（Service Mesh）或连接排空代理（Connection-draining Proxy），它的目标更加聚焦：精准识别出 `compose up` 究竟重建了*哪些*容器，沿 `depends_on` 传递遍历依赖关系，然后按依赖顺序只重启那些仍然指向旧容器的运行中下游服务。

## 1. 在 `compose up` 前后为容器生成指纹

Nitrobase 不靠对比 YAML 差异去猜测 Compose *可能*会重建什么，而是直接在 `docker compose up` 执行前后从 Docker 读取真实状态（`composeIdentityCommand`）：

```text
docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}\t{{.Id}}\t{{.State.StartedAt}}\t{{.State.Status}}'
```

每个服务的身份指纹由其下属容器排序后的 `<id>@<startedAt>` 列表构成（`parseContainerIdentities`）：

- **`up` 前后指纹一致：** Compose 未触动该服务，它一直在运行。
- **指纹发生变化：** Compose 重建或（重新）启动了该服务。
- **`up` 之前无记录（首次部署）：** 之前没有运行中的容器，因此不需要后续重启。

由于它对比的是实际的容器 ID 和启动时间戳，因此能自动处理 Compose 已经通过 `depends_on.restart: true` 重启了某个下游服务的边界情况——该下游服务的指纹同样发生了变化，Nitrobase 就不会再重启它第二次。

## 2. 传递遍历 `depends_on`，但跳过一次性任务

并非每一条 `depends_on` 依赖边都代表一条活跃的网络连接：

```yaml
services:
  migrate:
    command: ["prisma", "migrate", "deploy"]
    restart: "no"
  api:
    depends_on:
      postgresql:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
  worker:
    depends_on:
      - api
```

如果 `postgresql` 被重建，`api`（直接依赖方）和 `worker`（经由 `api` 的传递依赖方）都需要重新建立连接。

另一方面，`docker compose up` 每次部署都会重新运行一次性的 `migrate` 容器。它的指纹*每次*都会变，尽管 `api` 对一个已经执行完毕的迁移容器根本没有持有任何活跃连接。

`dependentsToRestart` 同时处理了这两种情况：

| 依赖边 / 服务类型 | 是否纳入重启图？ | 原因 |
|---|---|---|
| `depends_on: [postgresql]` 或 `condition: service_healthy` / `service_started` | **是**（传递遍历，防环安全） | 下游服务对被重建的服务持有活跃连接池或缓存的 DNS IP |
| `condition: service_completed_successfully`（`runtimeOnly: true`） | **否** | 一次性初始化/迁移步骤；下游服务不会对其持有运行时连接 |
| `oneShot` 服务（运行一次即退出的容器） | **否**（绝不作为重启诱因） | 部署时重新运行迁移任务绝不应导致健康的常驻服务重启 |
| 未变更的无关服务（例如 `minio`、`redis`） | **否** | 在 `depends_on` 中无法从任何变更服务到达；零不必要停机 |
| 已被重建/重启的服务 | **否** | 在 `compose up` 期间已经重新连接到它们的依赖项 |

最终生成的重启列表会按依赖优先进行拓扑排序（`orderByDependencies`），与 `docker compose restart <services...>` 重新拉起服务的顺序保持一致。

## 3. 在重启下游服务*之前*，先等待新数据库恢复健康

重启的时机和选择重启哪些服务同样重要（见 `app-jobs.server.ts` 中的 `restartDependents`）：

```text
1. 快照容器身份指纹（`before`）
        v
2. 执行 `docker compose up -d`
        v
3. 等待应用恢复健康（`waitUntilHealthy` #1）
        └─ 确保重建后的 `postgresql` 已经能够真正接收连接！
        v
4. 快照容器身份指纹（`after`） -> `dependentsToRestart(before, after, dependsOn)`
        v
5. 仅重启受影响的运行中下游服务（`composeRestartServicesCommand`）
        v
6. 执行一次全新的 `waitUntilHealthy` #2（拥有独立的完整超时预算）
```

三个细节避免了部署过程中的偶发抖动：

- **在第一轮就绪检查通过*之后*再重启：** 确保 `api` 和 `worker` 不会在重建后的数据库仍在执行恢复（recovery）时就立刻尝试连接并陷入崩溃循环（crash-loop）。
- **为第二次 `waitUntilHealthy` 分配独立的超时预算：** 避免数据库缓慢重启耗尽了重启后的 API 容器启动所需的时间预算。
- **支持自愈服务栈主动关闭：** 如果某个模板中的服务本身就能在不重启的情况下自动重连，可以通过 `restart_dependents = false` 禁用此步骤。

## `depends_on` 分析依然看不到的地方

这种方法依赖于 Compose 文件中声明的 `depends_on` 依赖图。如果某个应用连接了 `postgresql` 或 `redis`，却没有在 `depends_on` 中声明（例如完全依赖重试循环的自定义 Compose 文件），Nitrobase 就无法得知该服务依赖于被重建的容器。同样，通过共享数据库链接跨独立 Compose 项目连接的外部应用，也不在单个项目的 `depends_on` 图范围内。

## 我在 Docker Compose 中更新依赖项的检查清单

- 牢记除非配置了 `depends_on.<svc>.restart: true`，否则 `docker compose up -d` **不会**重启被重建服务的下游依赖
- 在 `up` 前后采集容器指纹（`Id` + `StartedAt`），而不是靠猜 Compose 重建了什么
- 传递遍历 `depends_on`，但排除一次性容器以及 `condition: service_completed_successfully` 依赖边
- 在重启下游依赖*之前*，先等待被重建的数据库通过健康检查
- 重启下游依赖后，使用全新的超时预算重新验证服务就绪状态

盲目重启整个服务栈只是用不必要的停机时间换掉了另一个问题。在 `compose up` 前后比对容器身份指纹，就能让你只重启真正失去上游连接的服务，同时让其余所有服务平稳运行。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
