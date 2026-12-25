---
title: "为什么 Docker 会悄悄把你缺失的配置文件变成一个空目录"
description: "几乎每个使用 Docker Compose 的人都至少被下面这个经典连环坑坑过一次……"
publishedAt: "2026-12-02"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "devops"
  - "linux"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7jhj5tf8miffclirieby.png"
featured: false
draft: false
---

几乎每个使用 Docker Compose 的人都至少被下面这个经典连环坑坑过一次：

```yaml
services:
  clickhouse:
    image: clickhouse/clickhouse-server:24
    volumes:
      - ./clickhouse-init.sh:/docker-entrypoint-initdb.d/init.sh
```

你在运行 `docker compose up -d` 之前，忘了把 `clickhouse-init.sh` 拉取或复制到 VPS 上。

此时 Docker 并**不会**返回“file not found”错误。相反，它会在宿主机上悄悄创建一个名为 `clickhouse-init.sh` 的**空目录**，然后把这个目录 bind-mount 进容器里。紧接着容器立刻陷入崩溃循环，并抛出一条让人摸不着头脑的报错：

```text
/docker-entrypoint-initdb.d/init.sh: Is a directory
```

更糟的是，一旦 Docker 在磁盘上创建了这个空目录，你*下一次*部署试图把真正的 `clickhouse-init.sh` 文件写入该路径时也会跟着失败——直到你手动先把那个空目录删掉。

我们在一次上游 Appwrite 2.4.0 更新中就踩中了这个一模一样的坑（上游 Compose 文件 bind-mount 了 `./clickhouse-init.sh`，但模板的文件拉取列表漏掉了它）。为了在 **Nitrobase** 中干净地解决这个问题，我们构建了一条短小却暗藏诸多细节的 bind-mount 校验流水线。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。它的 bind-source 检查器并不是完整的容器运行时安全沙箱；它的目标更加聚焦：阻止 Docker 悄悄把缺失的配置文件变成空目录，拦截应用卷内的符号链接（symlink）路径逃逸，并在绝不危及真实数据的前提下自动清理残留的空目录。

## 1. 对应用文件夹内的每一个 bind mount 进行分类

`volumes:` 列表里并不是每一个尚未写入的路径都是 Bug。一个 Compose 文件通常会把配置文件（`./nginx.conf`、`./clickhouse-init.sh`）和本就*应该*为空启动的运行时数据目录（`./pb_data`、`./volumes/db/data`）混写在一起。

Nitrobase 会解析应用目录下的每一个 bind source（`templates/bind-sources.ts`），并将它们归入四个类别：

| Bind-source 类别 | Nitrobase 如何识别 | `compose up` 前后的行为 |
|---|---|---|
| **已渲染文件（`required`）** | 由部署流程直接写入的文件（`files`） | **硬性校验：** 在 `up` 前后必须作为普通文件（`[ -f ]`）存在（否则退出码 `97`：`BIND_FILE_MISSING_EXIT`） |
| **已声明的运行时数据** | 模板中的 `data_binds` 以及 `[backup] paths` / `reset` | 作为应用托管目录保留（如不存在则用 `mkdir -p` 创建） |
| **缺失的上游文件** | 尚未写入、但在上游模板仓库中以文件形式存在的 bind source | **在渲染阶段直接拒绝**（`TEMPLATE_BIND_SOURCE_MISSING`），连 SSH 都不会碰 |
| **其他文件命名路径（`named`）** | 未写入、未声明，但名称看起来像文件的路径（`looksLikeFile`） | **软性校验：** 绝不执行 `mkdir`；`up` 前打印警告，若 `up` 后 Docker 将其变成了空目录则**直接报错失败** |

注意**上游文件检查**（`assertBindSourcesFetched`）为什么只在 `needsUpstreamListing` 返回 `true` 时才触发：如果所有未写入的 bind source 都是类似 `volumes/db/data` 这样没有扩展名的目录，Nitrobase 会完全跳过额外的上游文件列表请求。一旦发现某个路径看起来像文件，它就会核实上游仓库在该路径下是否确实提供文件，从而在渲染阶段就拦截掉残缺的模板清单，避免部署到用户 VPS 上才崩溃。

## 2. 为什么 `.db` 和 `.sqlite` 被刻意*不*当作配置文件处理

仅凭文件扩展名来猜测“这个路径是不是应该是个文件”，只要匹配过宽就很容易误伤（`config/bind-files.ts`）：

- **包含项（`BIND_FILE_EXTENSIONS` 与 `BIND_FILE_NAMES`）：** 配置格式（`conf`、`cfg`、`cnf`、`ini`、`toml`、`yml`、`yaml`、`json`、`xml`、`properties`、`env`、`exs`、`lua`、`tpl`）、启动脚本（`sh`、`bash`、`js`、`mjs`、`cjs`、`ts`、`py`、`rb`、`php`、`sql`）、TLS/密钥（`pem`、`crt`、`cert`、`key`、`p12`、`pfx`）、静态文档（`html`、`txt`），以及无扩展名的标准文件（`Caddyfile`、`Dockerfile`、`htpasswd`、`.htpasswd`）。
- **刻意排除项：** 运行时数据库和状态文件扩展名（`db`、`sqlite`、`sqlite3`、`rdb`、`aof`、`log`、`lock`、`pid`、`sock`、`bin`、`dat`）。

为什么要排除 `.db` 和 `.sqlite`？因为应用程序经常会在运行时自己创建这些文件——而且不少 Docker 镜像实际上期望的是一个带点号的*目录*，比如 `./data.db/`。排除运行时状态扩展名既能避免误报和部署中断，又能精准拦住所有缺失的配置文件和初始化脚本。

## 3. 两阶段符号链接检查与仅限 `rmdir` 的自愈机制

在 VPS 上校验 bind mount 还会引入两个额外的边界问题（`apps/commands.ts`）：

```text
1. emptyDirsAtFilesScript（写入渲染文件之前）
        └─ 如果目标文件路径是一个真实的、非符号链接的空目录：
           rmdir -- "$p"   （绝不使用 rm -rf！非空目录保持原样并安全报错）
        v
2. 将渲染后的文件写入应用目录
        v
3. bindSourcesCheckScript（compose up 之前）
        ├─ realpath -m == 预期路径？（若不相等 -> 退出码 98：符号链接逃逸！）
        ├─ required 文件 -> 必须通过 [ -f ]（否则退出码 97）
        ├─ named 文件    -> 绝不 mkdir；若缺失或为空目录则告警
        ├─ data 目录     -> 若缺失则 mkdir -p
        └─ realpath -e == 预期路径？（再次验证没有创建/跟随符号链接）
        v
4. docker compose up -d
        v
5. bindSourcesCheckScript（compose up 之后，after: true）
        └─ 任何此时变成空目录的 `named` 文件（Docker 刚刚创建的！）-> 退出码 97
```

仔细看这条 Shell 流水线中的两个防御性细节：

- **防范容器植入的符号链接（`BIND_ESCAPE_EXIT = 98`）：** 由于运行中的容器可以对 bind-mount 目录进行写操作，被攻破的容器可能会把路径中的某一层替换成指向应用目录之外的符号链接（例如 `/etc` 或其他应用的 `.env`）。在触碰路径*之前*检查 `realpath -m`，在操作*之后*再检查 `realpath -e`，可以确保 Nitrobase 绝不会跟随指向 `appRoot` 之外的符号链接。
- **只用 `rmdir` 自愈，绝不用 `rm -rf`（`emptyDirsAtFilesScript`）：** 如果之前某次失败的部署让 Docker 在本该放 `clickhouse-init.sh` 的位置建了一个空目录，Nitrobase 会在上传真实文件前自动将其移除——但前提是确认 `[ -d ] && [ ! -L ] && realpath -m == path`，且只使用 `rmdir`。如果里面有任何真实文件，`rmdir` 会拒绝删除，上传流程会明确报错，绝不会误删数据。

## bind-source 校验依然抓不到的问题

检查 bind-mount 的配置文件是否以普通文件存在，只能保证 Docker 挂载的是文件而不是空目录。它无法校验 `nginx.conf` 或 `clickhouse-config.xml` 内部的*语法*是否正确，也无法在 Compose 展开之前检查由 Shell 变量（`$VAR`）动态解析出来的 bind source（不过 `resolvedBindSources` 会在 `up` 之前通过 `docker compose config --format json` 读取展开后的路径）。

## 我在 Docker Compose 中处理 bind-mount 文件的检查清单

- 绝不要对所有 bind mount 路径盲目执行 `mkdir -p`——否则你会亲手把缺失的配置文件变成目录
- 在 `docker compose up` 之前，验证所有渲染出来的配置/脚本 bind source 均以普通文件（`[ -f ]`）存在
- 将运行时状态扩展名（`.db`、`.sqlite`、`.sock`、`.pid`、`.log`）排除在“必须是文件”的启发式规则之外
- 在创建/校验 bind 路径前后均检查 `realpath`，防止容器可写卷在应用目录外植入符号链接
- 清理历史失败部署残留的空目录时只用 `rmdir`——绝不用 `rm -rf`
- 在 `docker compose up` *之后*再次检查文件命名类型的 bind source，捕获任何由 Docker 悄悄创建的空目录

Docker 自动建目录的特性对数据卷很方便，但对配置文件却是静默的灾难。几行分类逻辑加上 `realpath` 和 `rmdir` 检查，就能把令人崩溃的 `Is a directory` 死循环，变成容器启动前的一条清晰报错。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
