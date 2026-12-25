---
title: 全新 VPS 快速开始
description: 使用自动安装脚本在 Ubuntu/Debian 上安装 Nitrobase，或使用 Docker 安装镜像在任意操作系统上部署。
---

Nitrobase 提供两种自动安装方式，它们生成的目录结构完全一致（位于 `/opt/nitrobase`，包含 `.env` 和 `docker-compose.prod.yml`，compose 项目名为 `nitrobase`，容器名为 `nitrobase_app`），因此两种方式的面板内升级体验完全相同。

## 方式 1：安装脚本（Ubuntu 或 Debian VPS）

连接到一台全新的 **Ubuntu 或 Debian** VPS（`amd64` 或 `arm64`）并执行：

```bash
curl -fsSL https://nitrobase.app/install.sh | sudo bash
```

如果无法访问 `nitrobase.app`，可以使用仓库中的副本：

```bash
curl -fsSL https://raw.githubusercontent.com/AydenGroup/nitrobase/main/scripts/install.sh | sudo bash
```

每个 GitHub Release 也附带对应版本的 `install.sh`，此外任何正在运行的 Nitrobase 面板都会在 `https://<panel>/api/install.sh` 提供自身版本的安装脚本。

## 方式 2：Docker 安装镜像（任意已安装 Docker 的操作系统）

在任何已安装 Docker 的机器（`amd64` 或 `arm64`）上运行官方安装镜像（`:latest` 跟踪最新稳定版；`:beta` 跟踪预发布版）：

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /opt/nitrobase:/opt/nitrobase \
  ghcr.io/aydengroup/nitrobase-installer:latest
```

:::note[保持挂载路径一致]
安装目录的挂载参数（`-v /opt/nitrobase:/opt/nitrobase`）**两侧必须使用完全相同的路径**，这样 Docker 才能正确解析宿主机上的 compose 项目目录，后续面板内升级也能正常挂载。如需自定义目录，请同时修改两侧路径并传入 `--dir` 参数：
`-v /srv/nitrobase:/srv/nitrobase ... --dir /srv/nitrobase`。
:::

这两个镜像也同步镜像至 Docker Hub，分别为 `jimmyphong/nitrobase` 和 `jimmyphong/nitrobase-installer`，不过默认源仍为 GHCR（`ghcr.io/aydengroup/nitrobase`）。

### Docker Desktop（macOS / Windows）

在 macOS 上，Docker Desktop 默认不共享 `/opt` 目录。请改为安装到 `$HOME/nitrobase` 下（在 Windows 上请在 WSL 2 终端中运行）：

```bash
docker run --rm -it \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$HOME/nitrobase:$HOME/nitrobase" \
  ghcr.io/aydengroup/nitrobase-installer:latest --dir "$HOME/nitrobase"
```

请注意，在 Docker Desktop 环境下，*Localhost* 服务器指的是 Docker 的 Linux 虚拟机，而非你的宿主机操作系统。

## 安装程序会执行哪些操作

安装程序是**幂等的（idempotent）**——重复运行不会覆盖你现有的密钥和数据库：

1. **环境预检：** 验证 root 权限、操作系统（宿主机需为 `ubuntu`/`debian`）、CPU、内存（低于约 1.8 GB 时警告）、磁盘空间（低于 5 GB 时警告，低于 2 GB 时中止）以及端口占用情况。如果尚未安装 Docker CE，会从 Docker 官方 apt 源进行安装（除非传入 `--yes`，否则会先征求确认）。
2. **生成密钥：** 创建权限为 `0600` 的 `/opt/nitrobase/.env` 文件，并自动生成 `ENCRYPTION_KEY`、`SESSION_SECRET` 和 `POSTGRES_PASSWORD`。
3. **生成一次性 Setup Token：** 生成 32 位十六进制 `SETUP_TOKEN` 并打印到终端，防止他人在你之前抢先认领刚部署好的面板。
4. **配置发布通道：** 如果安装的是预发布版且 `.env` 中尚未设置 `RELEASE_CHANNEL`，则自动写入 `RELEASE_CHANNEL=prerelease`，以便面板后续提示预发布版更新。
5. **启动服务：** 下载 `docker-compose.prod.yml`，启动 `nitrobase_postgres` 和 `nitrobase_app`，等待 `/api/health` 变为健康状态（最长 300 秒），然后输出后续操作指引。

## 安装程序参数选项

在 `sudo bash -s --` 之后（脚本方式）或镜像名之后（Docker 安装镜像方式）传入参数：

| 选项 | 说明 |
| :--- | :--- |
| `--version <v>` | 指定要安装的版本号（例如 `0.3.0`）。重新运行即可切换版本。 |
| `--dir <path>` | 安装目录（默认 `/opt/nitrobase`）。 |
| `--panel-bind <addr:port>` | 宿主机绑定地址（默认 `0.0.0.0:3000`；指定 `--domain` 时默认为 `127.0.0.1:3000`）。 |
| `--domain <host>` | 通过 Traefik + Let's Encrypt 为面板提供 HTTPS 服务；同时自动配置 `APP_URL` 和 `TRUST_PROXY=true`。 |
| `--repo <owner/name>` | 从 Fork 仓库安装发布版本（默认 `AydenGroup/nitrobase`）。若使用 Gitea/Forgejo，请同时传入 `--api-url` 和 `--raw-url`。 |
| `--image <name>` / `--compose-url <url>` | 覆盖默认的面板镜像或 compose 文件 URL。 |
| `--yes` | 安装 Docker 前不进行交互提示。 |
| `--skip-resource-check` | 在小型测试机上跳过内存和磁盘最低要求检查。 |
| `--uninstall` | 停止并移除容器，同时保留数据卷和 `.env` 文件。 |
| `--uninstall --purge` | 一并删除数据卷并清空安装目录（需要交互输入 `purge <dir>`，或在非交互模式下设置环境变量 `-e NITROBASE_PURGE_CONFIRM="purge <dir>"`）。 |
| `--print-config` / `--help` | 打印解析后的配置而不做任何修改，或显示帮助信息。 |

## 在小型 VPS 上添加 Swap 交换空间

在 1–2 GB 内存的 VPS 上，添加 2 GB Swap 交换文件可以有效防止容器因 OOM 突然被终止：

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 访问你的面板

服务健康启动后，在浏览器打开 `http://<server-ip>:3000`（建议先建立 SSH 隧道：`ssh -L 3000:localhost:3000 root@<server-ip>`），然后继续进行**首次运行配置**。
