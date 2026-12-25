---
title: "共享 Traefik 网络背后隐藏的 Docker Compose DNS 陷阱"
description: "几乎所有关于 Traefik 和 Docker Compose 的自托管教程都展示了相同的模式：创建一个外部 proxy 网络……"
publishedAt: "2026-11-27"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "traefik"
  - "security"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fu2bd9ojgyiiawrmtuh9g.png"
featured: false
draft: false
---

几乎所有关于 Traefik 和 Docker Compose 的自托管教程都展示了相同的模式：创建一个外部 `proxy` 网络，然后把它加到每个应用的 `docker-compose.yml` 里：

```yaml
services:
  kong:
    image: kong:2.8
    networks:
      - default
      - proxy
```

部署第一个应用时一切正常，部署第二个应用时看起来也没问题——直到同一台 VPS 上的两个独立应用共享了相同的 Compose 服务名，比如 `kong`、`web`、`api`、`app` 或 `db`。

Docker Compose 会把简短的服务名注册为该 Compose 文件中声明的*每一个*网络上的 DNS 别名，其中不仅包含应用私有的 `default` 网络，也包含共享的 `proxy` 网络。

如果应用 A 和应用 B 都通过 `docker-compose.yml` 把名为 `kong` 的服务接入了 `proxy` 网络，Docker 的内置 DNS 就会在 `proxy` 网络上把 `kong` 同时解析到*两个*容器。当应用 A 的内部控制面板解析 `http://kong:8000` 时，请求可能会落到应用 B 的容器上，直接把应用 A 的 `service_role` 密钥发往错误应用的网关。

我们在构建 Nitrobase 时就踩到了这个跨应用 DNS 碰撞的坑。要彻底解决它，就必须改变每一个容器生命周期命令挂载共享网络的方式。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。这套模式并不是完整的 Kubernetes NetworkPolicy 或 L7 服务网格隔离；它在单台 VPS 上的目标更聚焦、更务实：确保共享反向代理或数据库连接网络的容器，绝不会意外解析到其他应用的服务名。

## 为什么 `docker network connect` 的行为与 Compose 不同

Traefik、Nitrobase 的健康探针以及数据库连接，从来不需要在共享网络上使用 `kong` 或 `web` 这样的裸服务名。它们都是通过唯一的容器名称来寻址的（例如 `myapp-kong`）。

与 `docker compose` 不同，直接运行不带 `--alias` 的：

```bash
docker network connect <shared-network> <container-name>
```

只会在该网络上注册容器自身唯一的名称和短容器 ID，绝不会在共享网桥上注册任何裸服务名（`kong`、`db`、`web`）。

因此 Nitrobase 强制执行一条规则：生成的 `docker-compose.yml` 文件绝不声明共享代理网络或数据库连接网络。取而代之的是，Nitrobase 会在应用目录中写入一个小型的伴随文件（`.nitrobase-networks`，每行一对 `<container>\t<network>`，且禁止被 bind-mount 到任何容器中）。

## 用 `up --no-start` -> `attach` -> `up` 消除启动竞态

最直观的朴素修法是：

1. 运行 `docker compose up -d`
2. 之后再运行 `docker network connect`

这会立刻引入启动竞态。一个在启动时就需要访问数据库连接网络、或从第 0 秒起就需要被 Traefik 访问的容器，会在 `docker network connect` 执行*之前*就已经启动了。

相反，Nitrobase 中的每一次 `compose up`（`composeLifecycleCommand`）都分三步执行：

```text
1. docker compose up --no-start [--force-recreate ...]
        |   Creates/recreates containers without booting them yet
        |   (strips start-only flags: -d, --detach, --wait)
        v
2. attachNetworksScript (.nitrobase-networks)
        |   Verifies container name starts with "<folder>-"
        |   AND label nitrobase.app == <appId> (blocks name squatting)
        |   Skips already-attached pairs -> docker network connect <net> <container>
        v
3. docker compose up -d [without --force-recreate]
            Boots every container ALREADY attached to its shared networks
```

两道细微的护栏保证了该流程的可靠性：

- **在第 3 步之前剥离 `--force-recreate`。** 如果两个阶段都传入 `--force-recreate`，第 3 步就会把容器重新创建一遍，从而清空第 2 步刚挂载好的网络连接。
- **挂载前校验归属权。** 在执行 `docker network connect` 之前，脚本会检查容器名是否以该应用的 `<folder>-` 前缀开头，*并且*其 `nitrobase.app` Docker 标签是否匹配预期的应用 ID。如果有其他容器抢占了可预测的容器名，挂载步骤会直接失败，而不是静默接入错误的网络。

对于 `start` 和 `restart`，Nitrobase 会在启动*之前*先完成网络挂载（已停止的容器会保留其网络挂载关系）；对于 `create`，则在创建完成后立即挂载。

## 检测并自愈外部 Compose 别名

如果某个应用在这条规则上线之前就已部署，或者有人手动在 YAML 里声明了共享网络并跑了 `docker compose up` 怎么办？

Nitrobase 的后台监控仅检查归属于当前面板实例的容器（`nitrobase.instance=<id>` 且带有 `nitrobase.app`），并读取每个容器在代理网络上的别名。除容器自身名称和短十六进制 ID 之外的任何别名，都会被归类为外来别名（`foreignAliases`）。

随后 `planNetworkRepairs` 会处理两种自愈场景：

| 检测到的状况 | 修复动作 | 实际执行内容 |
|---|---|---|
| 容器位于代理网络上，但带有外来 Compose 别名（`kong`、`<project>-<service>-1` 等） | `realias` | 执行 `docker network disconnect` 并紧接着执行 `docker network connect`（亚秒级重连，清除所有外来别名） |
| 需要路由的容器（`nitrobase.routed=true`）未接入代理网络 | `attach` | 执行 `docker network connect` |

为了防止 Nitrobase 外部的某种机制反复给容器重新加上 Compose 别名而引发无限断开/重连循环，`guardNetworkRepairs` 加入了抖动保护（flap guard）：如果同一个容器连续超过 `maxAttempts` 个监控周期都需要相同修复，Nitrobase 会停止每个周期的重连操作，并改为触发 `network_flap` 告警。

## 顺带踩到的一个 Docker `inspect` 暗坑

在构建网络巡检器时，我们还遇到了一个隐蔽的 Docker CLI 怪癖：

```text
{{.ID}}   <-- Go struct field name (stays on typed inspect result)
{{.Id}}   <-- JSON key name (fails typed lookup -> Docker falls back to raw JSON!)
```

当 `docker inspect --format` 模板使用了 `.Id` 而不是 `.ID` 时，Docker 无法按 Go 结构体字段求值，会静默回退到针对原始 JSON Map 求值。对于*没有*配置 healthcheck 的容器，原始 JSON 中会完全省略 `State.Health`，导致 `{{if .State.Health}}` 报错，并把该容器从整份 inspect 输出中静默丢弃。严格使用 Go 结构体字段名（`.ID`、`.Name`、`.NetworkSettings.Networks`）才能确保求值停留在强类型结构体路径上，避免遗漏容器记录。

## 移除 Compose 别名仍然无法隔离什么

移除共享服务名别名，可以防止同一代理网络上不同应用之间发生意外的跨应用 DNS 碰撞与主机名劫持。但它*不会*阻断接入同一网桥的两个容器之间直接的 IP 到 IP TCP 流量。如果应用 A 遭到攻破并主动扫描网桥子网，除非你实施 L3 防火墙/网络隔离或拆分独立宿主机，否则它依然能访问同一网桥上其他容器的端口。

## 我的多应用 Traefik + Docker Compose 宿主机检查清单

- [ ] 当多个应用可能共用服务名（`web`、`api`、`app`、`kong`、`db`）时，绝不在单个应用的 `docker-compose.yml` 中声明共享 `proxy` 网络
- [ ] 仅通过 `docker network connect`（不带 `--alias`）挂载需要路由的容器，使共享网络上只解析唯一容器名
- [ ] 使用 `up --no-start` -> `attach` -> `up`（仅在第 1 阶段使用 `--force-recreate`），确保容器启动时已连接好所需网络
- [ ] 检查当前共享代理网络上的存量容器（`docker inspect --format '{{.Name}} -> {{with index .NetworkSettings.Networks "proxy"}}{{join .Aliases ","}}{{end}}'`），排查正在冲突的短服务名
- [ ] 如果启用了自动化网络修复，务必加上抖动保护，让外部配置漂移触发告警而不是陷入死循环

共享 Docker 网络平时看起来人畜无害，直到两个技术栈同时用到了 `api` 或 `kong`。在 Compose 之外挂载容器只需要多写几行生命周期逻辑，就能彻底消除跨应用 DNS 泄漏。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
