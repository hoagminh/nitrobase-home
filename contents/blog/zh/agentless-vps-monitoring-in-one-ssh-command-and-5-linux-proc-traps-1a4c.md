---
title: "一条 SSH 命令实现无 Agent VPS 监控（以及 5 个 Linux /proc 陷阱）"
description: "当你通过 SSH 监控远程 VPS 且不打算安装自定义 Agent 守护进程时，第一版实现几乎总是长成一个 Shell 命令循环……"
publishedAt: "2026-12-07"
author: "nitrobase"
category: "engineering"
tags:
  - "linux"
  - "devops"
  - "docker"
  - "monitoring"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Foi6w6yx2omu6grhd4sf9.png"
featured: false
draft: false
---

当你通过 SSH 监控远程 VPS 且不打算安装自定义 Agent 守护进程时，第一版实现几乎总是长成一个 Shell 命令循环：一次 SSH 跑 `top`，一次跑 `free`，一次跑 `df`，一次跑 `docker ps`，再一次跑 `docker stats`。

在一台空闲服务器上这确实能跑。但面对一组服务器和较短的轮询间隔时，每次采集都打开 6 到 8 个 SSH exec 通道会明显增加延迟、消耗两端 CPU，并把部分失败变成一团糟糕的超时处理逻辑。

在 Nitrobase（`src/server/services/monitoring/commands.ts` 和 `parsers.ts`）中，每次监控采集对每台服务器**只执行一条 SSH 命令**。它在单次往返中收集 `/proc` 统计、磁盘占用、容器健康状态、OOM 标记、代理网络状态以及实时容器资源用量，既不需要安装任何 Agent，也不会在网络传输中拉取容器敏感信息。

下面介绍这套单命令复用器是如何工作的，以及五个如果你采用朴素解析方式就会悄无声息污染数据的 Linux 与 Docker 陷阱。

## 1. 将多个采集器复用到一次 SSH 往返中

`combineCollectorCommands()` 会把每个采集器包裹在各自独立的子 Shell 中，并在前面加上结构化分隔符（`@@nitrobase-collector <id>`）：

```sh
printf '\n@@nitrobase-collector %s\n' server
(
  printf '\n@@nitrobase-section %s\n' stat; head -n 1 /proc/stat
  printf '\n@@nitrobase-section %s\n' loadavg; cat /proc/loadavg
  printf '\n@@nitrobase-section %s\n' meminfo; cat /proc/meminfo
  printf '\n@@nitrobase-section %s\n' netdev; cat /proc/net/dev
  printf '\n@@nitrobase-section %s\n' uptime; cat /proc/uptime
  printf '\n@@nitrobase-section %s\n' df; df -kPT
) 2>/dev/null

printf '\n@@nitrobase-collector %s\n' containers
(
  command -v docker >/dev/null 2>&1 || exit 0
  ids=$(docker ps -aq --no-trunc)
  [ -n "$ids" ] || exit 0
  printf '\n@@nitrobase-section %s\n' inspect; docker inspect --format '...' $ids
  printf '\n@@nitrobase-section %s\n' stats; docker stats --no-stream --no-trunc --format '{{json .}}'
) 2>/dev/null
```

两个小细节让这套机制在生产环境中非常稳健：

- **子 Shell 隔离 `( ... ) 2>/dev/null`：** 如果一台全新的 VPS 还没有安装 Docker（`command -v docker || exit 0`），或者当前没有任何容器（`[ -n "$ids" ] || exit 0`），只有该子 Shell 会退出，主机 `/proc` 指标仍然会在同一次 SSH 响应中完整返回。
- **两级标记解析（`splitCollectorOutput` + `splitSections`）：** 每个解析器都是纯函数且具备防御性。未知行会被跳过，缺失字段返回 `null`，绝不会因为抛异常而丢弃整次采集。

## 2. 坑惨朴素解析器的 5 个 Linux `/proc`、`df` 与 Docker 陷阱

直接读取 `/proc` 比抓取受 locale 影响的 `top` 或 `free` 输出更干净，但原始内核计数器也有不少锋利的边角：

### 陷阱 1：重复计算 `/proc/stat` 中的 `guest` CPU jiffies

`/proc/stat` 的第一行 `cpu ` 最多包含 10 个数值字段：

```text
user  nice  system  idle  iowait  irq  softirq  steal  [guest  guest_nice]
```

如果你把全部 10 个字段相加当作 `total`，在虚拟化宿主机上算出来的 CPU 百分比是错的——因为 Linux 已经将 `guest` 和 `guest_nice` 计入了 `user` 和 `nice` 之中。

`parseCpuStat()` 严格只截取前 8 列（`fields.slice(0, 8)`），并计算 `idle = fields[3] + (fields[4] ?? 0)`（即 `idle + iowait`）。在两次采集之间，`cpuPercent()` 还会防范服务器重启导致的计数器归零（`if (total <= 0 || idle < 0) return null`）。

### 陷阱 2：用 `MemFree` 代替 `MemAvailable`

Linux 会积极利用空闲内存来做 Page Cache 和缓冲区。用 `MemTotal - MemFree` 来计算内存占用，会让一台完全健康的服务器看起来像常年处于 95% 内存使用率。

`parseMeminfo()` 使用 `MemTotal - MemAvailable`（与现代 `free` 命令一致），只有在老内核缺少 `MemAvailable` 字段时，才回退到 `MemFree + Buffers + Cached`。

### 陷阱 3：重复计算 `/proc/net/dev` 中的 Docker 流量

每一个进入容器的数据包都会依次经过宿主机网卡（`eth0`/`ens3`）、Docker 网桥（`docker0`/`br-*`）以及一对 `veth*` 虚拟网卡。如果把 `/proc/net/dev` 里所有接口的流量直接相加，统计出的服务器带宽会是真实值的 2 到 3 倍。

`parseNetDev()` 会先过滤掉 `ignorePrefixes`（环回接口 `lo`、Docker 网桥和 `veth*` 接口），再汇总 `rx`（第 0 列）和 `tx`（第 8 列）；如果计数器发生回绕或重置（`delta < 0`），`rate()` 会返回 `null`。

### 陷阱 4：`df` 中的 Bind Mount 与 Overlay 噪声

在 Docker 宿主机上，`df -kPT` 会返回大量伪文件系统（`tmpfs`、`overlay`、`squashfs`）、容器挂载点，以及同一个根块设备被 bind mount 到多个路径（如 `/etc/hosts` 或容器卷）产生的重复条目。

`parseDf()` 会丢弃伪文件系统和被忽略的挂载前缀（`isReportedMount()`），并对相同的底层文件系统去重，仅保留最短的挂载路径（例如 `/`），避免一块磁盘写满触发五条重复告警。

### 陷阱 5：通过 `docker inspect` 泄露容器密钥

直接运行普通的 `docker inspect $ids` 会返回每个容器的完整 JSON 配置，其中包括 `.Config.Env`——也就是说，每次监控采集都会把服务器上的所有数据库密码、API 密钥和 JWT Secret 传回一遍。

因此，`INSPECT_FORMAT` **仅**请求以制表符分隔的运维字段：

```text
{{.Name}}  <app-label>  <service-label>  {{.State.Status}}  {{.State.Health.Status}}
{{.RestartCount}}  <compose-project>  {{.State.OOMKilled}}  {{.State.ExitCode}}
```

监控过程中，容器环境变量与密钥永远不会离开远程 VPS。

## 我的无 Agent SSH 监控检查清单

- [ ] 使用子 Shell `( ... )` 和结构化标记，将所有主机与容器采集器合并为每台服务器每次采集仅一条 SSH 命令
- [ ] 将 `/proc/stat` 截断为前 8 列，避免重复计算 `guest` / `guest_nice` 时间
- [ ] 使用 `/proc/meminfo` 中的 `MemAvailable`（而非 `MemFree`），并防范所有计数器差值出现负数回绕或重启归零
- [ ] 在 `/proc/net/dev` 中排除 `lo`、Docker 网桥与 `veth*`，并对 `df -kPT` 中的 bind mount 设备按最短挂载路径去重
- [ ] 为 `docker inspect --format` 使用显式字段白名单，确保 `.Config.Env` 中的密钥绝不出现在监控链路上

一条结构化的 SSH 命令，加上真正尊重 Linux 内核计数器语义的解析器，就能在不往每台 VPS 上安装监控 Agent 的情况下，拿到准确的 CPU、内存、磁盘、网络和容器健康数据。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
