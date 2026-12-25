---
title: "Docker 控制平面如何在重启中途不“自杀”地完成自我升级"
description: "如果你构建了一个运行在 Docker 里的自托管控制平面，用户迟早会要求一个一键“升级面板”按钮……"
publishedAt: "2026-12-05"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "selfhosted"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fepqaitinzihiuc2flqip.png"
featured: false
draft: false
---

如果你构建了一个运行在 Docker 里的自托管控制平面，用户迟早会要求一个一键“升级面板”按钮。

最直观的朴素实现看起来很诱人：直接在面板容器内部执行 `docker compose pull && docker compose up -d panel`。

但就在 Docker 停止旧的 `panel` 容器、准备用新镜像重建的那一刻，**正在执行升级的进程就会在半空中被杀掉。** 此时没有任何存活进程去检查新版本是否真正启动，如果数据库迁移失败也没有人能执行回滚，而你数据库里的升级任务则会永远卡在 `running` 状态。

这就是 Nitrobase **控制平面自我升级**（`services/upgrade/state-machine.ts` 和 `services/upgrade/updater-script.ts`）背后需要解决的自举悖论。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。我们没有为了更新面板而额外挂一个常驻守护进程，而是把升级生命周期干净地拆分到两个进程中：面板自身负责所有可逆的准备工作，然后把具有破坏性的容器切换交接给一个短生命周期、独立运行的 **updater 容器**，让它跨越面板重启的边界继续完成收尾。

## 1. 沿着重启边界拆分状态机

整个升级过程被建模为一个严格的有限状态机，包含十个阶段以及一张显式的允许转换表（`state-machine.ts` 中的 `transitions`）：

```text
Panel owns:    preflight -> backup -> pull -> handoff
                                                 |
                                                 v  (detached docker run -d)
Updater owns:                             switching -> health -> succeeded
                                               |          |
                                               +----------+--> rolling_back -> rolled_back | failed
```

以 `handoff` 为界划分职责，带来了两项关键保障：

1. **在 `handoff` 之前不会修改任何状态。** 如果 `preflight`、数据库 `backup` 或 `docker pull` 失败，升级会在面板内部干净地终止，`.env` 文件和正在运行的容器都不会被触碰。
2. **所有状态转换都是单向向前的。** updater 会向标准输出打印结构化标记（`@@nitrobase-upgrade <phase>`）。当最终存活下来的面板重放日志（`replayPhases`）时，乱序或重复的标记都会被忽略——任何标记都不可能将升级状态拉回过去，或者越过终态（`succeeded`、`rolled_back`、`failed`）。

## 2. 交接给独立的 updater 容器——零 Shell 字符串插值

当面板推进到 `handoff` 阶段时，它会先运行 `updaterClearCommand`，确保没有上一个 updater 容器仍在运行（如果有活跃容器则拒绝执行，如果是已退出的旧容器则先清理掉）。

随后，它启动一个后台运行的辅助容器（`updaterRunCommand`），并配置如下：

- 挂载宿主机 Docker socket（`-v /var/run/docker.sock:/var/run/docker.sock`）
- 将面板安装目录挂载到完全相同的路径（`-v <dir>:<dir> -w <dir>`），确保 Compose 中的相对路径解析一致
- 附加两个容器标签：`upgrade=<deploymentId>` 和 `instance=<instanceId>`
- **Shell 脚本中零字符串插值：** `UPDATER_SCRIPT` 是一段静态常量脚本。所有经过正则校验（`IMAGE_TAG`、`SAFE_NAME`、`HOST_PATH`）的参数（`SB_TARGET`、`SB_PREVIOUS`、`SB_DIR`、`SB_PROJECT`、`SB_SERVICE`、`SB_CONTAINER`、`COMPOSE_FILE`）都严格通过 `-e KEY=VAL` 环境变量传入。

这里有一个微妙的 Docker 细节：启动时，面板只知道自己的容器 *ID*，但 `docker compose up -d` 会以相同的容器*名称*重新创建一个**新的容器 ID**。因此 `updaterRunCommand` 传递的是 `SB_CONTAINER=<containerName>`，这样 updater 在切换完成后依然可以继续检查重建出来的容器。

## 3. 原子化 `.env` 改写、`--pull never` 与离线回滚

在 `UPDATER_SCRIPT` 内部，每一步都按“哪怕升级中途镜像仓库或网络突然中断也能安全失败”来设计：

1. **前置条件拒绝（`exit 2`）：** 在修改任何内容之前，updater 会先确认 `.env` 存在，并且本地执行 `docker image inspect "$SB_IMAGE_REPO:$SB_TARGET"` 成功。若不满足，则以 `UPDATER_EXIT.refused (2)` 退出——什么都没动过。
2. **原子化改写 `.env`：** 先将 `.env` 备份为 `.env.before-upgrade`（`cp -p`），修改临时文件 `.env.upgrade-tmp`，设置 `chmod 600`，再通过 `mv -f` 原子替换 `.env`。
3. **离线切换（`--pull never`）：** 执行如下命令：
   ```sh
   docker compose --project-directory "$SB_DIR" --project-name "$SB_PROJECT" \
     up -d --no-deps --pull never "$SB_SERVICE"
   ```
   使用 `--no-deps` 可以避免波及无关服务，而 `--pull never` 则保证了无论是升级还是后续回滚，都绝不会阻塞在外部镜像仓库上。
4. **镜像与健康双重校验：** `wait_healthy` 会轮询 `docker inspect`，直到**同时满足** `{{.Config.Image}}` 等于 `$SB_IMAGE_REPO:$SB_TARGET` **且** `State.Status/Health` 等于 `running/healthy`（为 entrypoint 中的数据库迁移留出完成时间）。
5. **自动回滚：** 如果 `compose up` 失败或健康检查超时，updater 会输出故障面板容器末尾的 `docker logs`，把 `.env` 改回 `SB_PREVIOUS`，重新执行 `compose up -d --no-deps --pull never`，并等待旧容器再次进入 `running/healthy` 状态。

## 4. 新版（或回滚后的）面板如何“认领”已完成的升级

注意，`updaterRunCommand` 刻意没有加上 `--rm`。

当 updater 执行完毕后，这个已停止的容器会保留下来，直到最终存活的面板——升级成功时是新版本、回滚时是恢复后的旧版本、`handoff` 被拒绝时是原版本——通过 `updaterStateCommand`（检查 `docker inspect` 的状态、退出码以及 `upgrade` 标签）接管它：

| Updater 退出码 | 最后重放的阶段 | 映射结果（`outcomeOfUpdater`） | 含义 |
|---|---|---|---|
| `0` | `succeeded` | `succeeded` | 新版面板镜像正在运行且健康 |
| `10` | `rolled_back` | `rolled_back` | 切换或健康检查失败；旧镜像已恢复健康运行 |
| `2` | 非 `switching` | `rolled_back` | 前置检查拒绝，未做任何改动；旧版本继续运行 |
| `11`（或其他） | 任意 | `failed` | 回滚失败或发生意外崩溃；磁盘上保留 `.env.before-upgrade` 供手动恢复 |

存活的面板会从 `docker logs` 中重放 `@@nitrobase-upgrade <phase>` 标记，将完整的 updater 输出追加到部署任务日志中，敲定任务最终状态，然后清理掉这个已停止的 updater 容器。

## 这套设计无法自动解决什么

自动容器回滚恢复的是旧版镜像和 `.env`，**而不是**具有破坏性的数据库 Schema 迁移。如果新版本删掉了某个列，或以旧版二进制无法读取的方式修改了表结构，仅回滚镜像是不够的——这正是为什么 `backup` 必须作为强制阶段运行在 `pull` 和 `handoff` *之前*，确保运维人员磁盘上始终留有一份升级前的快照。

## Docker 化服务自我升级的检查清单

- 永远不要在容器自身进程内部对自己执行 `docker compose up`
- 将所有可逆步骤（`preflight`、`backup`、`pull`）留在主应用中；只把切换 + 健康检查 + 回滚交接给独立的辅助容器
- 通过经过校验的环境变量向 updater 传参，绝不使用 Shell 字符串插值
- 切换与回滚都使用 `--pull never`，确保恢复过程不依赖镜像仓库的可用性
- 保留已退出的 updater 容器（不加 `--rm`），配合结构化阶段标记和区分明确的退出码，让新启动的应用能够接管日志与最终状态

当负责执行切换的进程不再是被替换的那个进程时，自我升级就不再令人提心吊胆了。

Nitrobase 源代码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
