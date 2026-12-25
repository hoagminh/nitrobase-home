---
title: "为什么关闭 SSH 通道并不会杀掉里面正在运行的命令"
description: "当你构建一个自托管 PaaS 时，几乎所有关键操作都要经过 SSH。初始化……"
publishedAt: "2026-11-23"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "ssh"
  - "selfhosted"
  - "linux"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F77huezqmh11sc4nwygf4.png"
featured: false
draft: false
---

当你构建一个自托管 PaaS 时，几乎所有关键操作都要经过 SSH。

初始化 Docker、上传 Compose 文件、流式传输备份归档、取消一个耗时过长的构建任务。

项目初期，人们很容易把 `ssh2` 封装成一个简单的辅助函数：

```ts
conn.exec(command, (err, stream) => {
  // collect stdout and stderr
});
```

这层抽象能一直撑到第一次出状况：用户在缓慢的 `docker compose build` 期间点了**取消**，或者某条命令卡死在异常容器里，又或者一次文件写入碰上了远程主机上的符号链接目录。

关闭 SSH 通道，并不一定会终止远端的进程树。

正是这些问题塑造了 Nitrobase 的 **SSH 执行器（SSH executor）与受管文件脚本**。

Nitrobase 刚刚发布，目前仍处于 **Beta** 阶段。SSH 自动化依然依赖受信任的服务器凭据和操作系统行为，因此执行器的重点在于让任务取消、主机密钥校验和远程文件写入变得可预测，而不是假装 SSH 是一个安全沙箱。

## OpenSSH 并不总是响应通道信号

SSH 协议里确实定义了 `signal` 消息，允许客户端请求服务端向通道内运行的命令发送 `SIGTERM` 或 `SIGKILL`。

但在实际使用中，这套机制有两个锋利的坑：

1. **OpenSSH 在 `root` 会话上会拒绝通道信号请求**（提示“requires privilege separation”），或者根据服务端配置与子系统直接忽略它们。
2. **如果 shell 在没有进程组协调的情况下派生了构建、`docker` 或备份管道，关闭客户端流会让孙进程继续在后台狂奔。**

如果面板显示“任务已取消”，而 `docker build` 还在 VPS 上继续吃 CPU 和磁盘跑了十分钟，控制平面和服务器的状态就已经脱节了。

## 给命令打上标记，让另一条通道能找到整个进程树

Nitrobase 在 `withRemoteTimeout()` 和 `SshExecutor` 中从两个维度处理远程超时与取消：

```text
Channel 1 (command):
  exec timeout --kill-after=10s 300s sh -c ': nitrobase-job-<tag>; <command>'

Cancel / Timeout fires:
  |
  +--> Channel 2 (signal): pkill -TERM -f nitrobase-job-<tag>
  |       |
  |       +--> grace period expires? --> pkill -KILL -f nitrobase-job-<tag>
  |
  +--> stream.resume() if paused for backpressure
```

三个小细节让这套机制在实战中非常可靠：

1. **在 shell 内使用 GNU `timeout`：** 用 `timeout --kill-after=10s` 包裹命令，会把任务放进独立进程组，在超时后干净地向子进程发信号；如果宿主机缺少 `timeout`，则由本地宽限计时器兜底。
2. **无害的 `argv` 标记（`: nitrobase-job-<tag>;`）：** POSIX `sh` 中的冒号内置命令是空操作（no-op），但这个标记会保留在 `sh -c` 的进程参数里。一旦用户中止任务，Nitrobase 会在同一条 SSH 连接上打开第二个通道，针对本次运行的唯一标记执行 `pkill -TERM -f`（宽限期满后再发 `KILL`）。
3. **中止时解除因背压暂停的流：** 在流式传输备份等大体积二进制数据时，背压可能会暂停 SSH 通道（`stream.pause()`）。取消时，`SshExecutor` 会调用 `channel.resume()`，避免远端写入进程因为缓冲区满而被阻塞，导致 `SIGTERM` 迟迟无法被处理。

shell 本身全程使用 POSIX 引号转义（`shellQuote`），任务标记也经过严格校验（`[a-z0-9]{8,32}`），绝不可能展开成其他命令。

## 写入远程文件时不跟随符号链接

通过 SSH 上传 `.env` 或 `compose.yml` 时，常见写法是：

```sh
cat > /etc/nitrobase/apps/my-app/compose.yml
```

这种写法会在三种情况下悄悄翻车：

- 如果父目录或目标文件被替换成了指向 `/etc/passwd` 或其他应用目录的符号链接，`cat >` 会跟随符号链接并覆盖 `/etc/nitrobase` 之外的目标文件。
- 如果 SSH 连接在传输中途断开，目标文件就会变成写了一半的残缺文件。
- 读取文件时如果随手对命令的 stdout 调用 `.trim()`，文件开头或末尾的空白字符就会被吞掉。

Nitrobase 通过严格限定在 `/etc/nitrobase/` 目录内的 `managedWriteScript()` 和 `managedReadScript()` 来读写受管文件：

```text
stdin bytes
    |
    v
1. assertManagedPath()        reject "..", relative paths, outside /etc/nitrobase/
    |
    v
2. realpath -m "$dir"         refuse if any parent component is a symlink
    |
    v
3. mkdir -p && realpath -e    re-verify resolved directory still matches
    |
    v
4. mktemp -> cat -> chmod     write safely to a temp file in the same dir
    |
    v
5. mv -fT "$tmp" "$target"    atomic swap; -T replaces target symlink instead of following
```

仔细看第 5 步（`mv -fT`）：如果没有 `-T`，万一 `$target` 恰好是指向某个目录的符号链接，`mv` 会把临时文件移进那个目录**里面**，而不是替换目标路径本身。读取时，`managedReadScript()` 会核验 `realpath -e` 与原路径一致、检查 `-f`（普通文件），并以 `base64` 输出，确保每一个末尾换行符都能在 stdout 裁剪后完好无损地保留下来。

## 主机密钥校验绝不是 `() => true`

许多 SSH 客户端示例里都藏着一个致命捷径：

```ts
// Silent MITM vulnerability
hostVerifier: () => true
```

禁用主机密钥检查，会让每一次自动化部署都变成易受中间人（MITM）劫持的未认证连接——哪怕 VPS 刚刚重装系统换了全新身份、管理员正打算核对指纹，它也会一声不吭直接放行。

Nitrobase 通过 `openClient()` 实现了 **TOFU（Trust On First Use，首次使用信任）**：

- 首次连接新服务器时（`expected` 为空），`hostVerifier` 会计算 SHA-256 指纹，并在连接就绪**之前**通过 `onFirstSeen` 持久化保存。
- 此后每一次命令执行、连接测试或终端会话，都会将观察到的密钥与已存储的指纹进行比对。
- 如果 VPS 的主机密钥意外发生变化，Nitrobase 会抛出 `HostKeyMismatchError` 并直接拒绝连接，绝不静默信任新密钥。

## 每个任务复用一条 SSH 连接，兼顾 UTF-8 与流控

如果每次小小的 `docker inspect` 或 `mkdir` 都要重新做一次 SSH TCP 握手和密钥交换，不仅会拖慢部署速度，还会触发 OpenSSH 的 `MaxStartups` 速率限制。

`SshExecutor` 会按需为每个任务懒打开一条 SSH 连接，在多个通道之间复用（`exec`、`upload`、`readFile`），并在连接 `close` 时立刻清除缓存的 Promise，确保下一步遇到断线时自动重连；同时为每条流配备：

- **`StringDecoder("utf8")`：** 防止多字节 UTF-8 日志字符在 TCP 数据包边界被截断成乱码替换符。
- **显式流控（`onFlowControl`）：** 向流式备份等调用方暴露 `pause()` 和 `resume()` 钩子，当 S3 或磁盘写入速度慢于 VPS 网卡时，依然能把内存占用压平。

## SSH 执行器依然依赖哪些前提

执行器保证的是 Nitrobase 如何发送命令、取消命令、在 `/etc/nitrobase` 下写入文件以及校验主机密钥。

一旦以 SSH 用户身份认证通过，它无法限制哪些命令本身是合法的——如果攻击者拿下了控制平面数据库和加密密钥，或者已经掌握了 VPS 的 root 权限，主机密钥固定和 `managedWriteScript` 都无法阻止蓄意滥用。那一层的安全依然取决于保护好控制平面与 VPS 凭据。

## 通过 SSH 执行远程命令的检查清单

在生产环境信任一套自动化 SSH 执行层之前，我都会核对下面这些边界情况：

- 主机密钥是否对照已存储的 SHA-256 指纹校验，而不是来者不拒？
- 取消任务时，是否真的终止了 VPS 上的孙进程，而不是仅仅关掉了本地套接字？
- 万一命令执行中途断网，远程主机内部是否有兜底超时机制？
- 远程文件路径是否经过规范化并用 `realpath` 校验，以防止符号链接逃逸？
- 远程文件写入是否先落盘到临时文件，再用 `mv -T` 原子替换？
- 长二进制流是否暴露了 `pause()` / `resume()` 背压控制，避免大备份把服务器打到 OOM？
- UTF-8 日志流是否使用有状态解码器跨数据包边界解码？

第一天跑通 `conn.exec("docker compose up -d")` 很容易。处理好超时、符号链接、任务取消和中间人防护，才真正把一段 SSH 封装变成了基础设施软件。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
