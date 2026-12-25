---
title: "为什么从宿主机直接写入 Docker 卷是符号链接逃逸漏洞（以及如何用 docker cp + ustar 修复它）"
description: "假设你正在为自托管的 Supabase 开发一个 Edge Functions 编辑器。函数容器把……"
publishedAt: "2026-12-10"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "linux"
  - "supabase"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F4r9u21tbtq5w0cqht0va.png"
featured: false
draft: false
---

假设你正在为自托管的 Supabase 开发一个 Edge Functions 编辑器。函数容器将 `/srv/app/volumes/functions` 挂载到了容器内的 `/home/deno/functions`。

从控制平面部署一个函数最省事的做法，似乎是 SSH 连上宿主机，直接把文件写进 `/srv/app/volumes/functions/hello/index.ts`。

但这一个捷径就是经典的**容器到宿主机符号链接（symlink）逃逸**：

1. 因为容器拥有 `/home/deno/functions` 的写权限，容器内运行的代码可以把 `hello` 替换成一个指向 `/etc/cron.d` 的符号链接——或者把 `hello/index.ts` 替换成指向 `/root/.ssh/authorized_keys` 的符号链接。
2. 在容器内部，这个符号链接并不指向任何危险位置。
3. 下一次当宿主机侧的控制平面以 `root` 身份把文件写入 `/srv/app/volumes/functions/hello/index.ts` 时，**宿主机内核就会在宿主机文件系统上跟随这个由容器植入的符号链接。**

在 **Nitrobase**（`src/server/services/supabase/edge-functions.ts`）中，对 Edge Function 文件的每一次读取、写入、重命名和删除都**经由容器完成**（通过 `stdin` 向 `docker cp` 输送 tar 流，并用 `docker exec` 执行 `rm`/`mv`），绝不直接触碰宿主机卷路径。

下面是这套模式端到端的运作方式。

## 1. 通过 `stdin` 将确定性 `ustar` tar 流送入 `docker cp -`

`buildTar()` 不去碰宿主机路径，也不为二进制文件（Wasm、图片、字体）折腾 Shell 转义的 heredoc，而是直接在内存中构造一份极简的 POSIX `ustar` 归档：

- **仅允许普通文件（`type '0'`）和目录（`type '5'`）：** 绝不包含符号链接、设备节点或 FIFO。
- **严格的前置路径校验（`assertFunctionFiles`）：** 每一段路径必须匹配 `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/`（禁止点文件、禁止 `..`，规范化 POSIX 路径），对总文件数和字节数设限，并在打包前拒绝文件与目录同名冲突（例如同时上传 `utils` 和 `utils/hash.ts`）。
- **确定性输出：** 先按字典序输出目录，再按字典序输出文件，长路径会拆分写入 ustar 头部中的 `prefix`（155 字节）和 `name`（100 字节）字段。

这份 tar 缓冲区会直接通过 SSH `stdin` 管道送进 `docker cp - <container>:<dir>`。容器内部存在的任何符号链接都只会在容器自身的挂载命名空间里解析——绝不会波及宿主机。

## 2. 先暂存到隐藏目录，再在容器内原子替换

直接把归档解压覆盖到在线函数目录上，一旦上传中途中断就会在磁盘上留下残缺文件——而且还可能跟随已存在的符号链接目标目录。

`deployFunctionScript()` 会先把 tar 解压到一个隐藏的暂存目录（`.nitrobase-staging-<id>`），再在容器内部完成替换：

```sh
set -e
[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" = true ] || {
  echo "Container is not running" >&2
  exit 96
}
docker cp - "$container:$dir"
docker exec "$container" sh -c 'cd "$1" && rm -rf -- "$2" && mv -T -- "$3" "$2"' \
  sh "$dir" "$name" "$staging"
```

这里有三个不起眼的 POSIX 细节发挥了关键作用：

- **隐藏暂存目录对列表不可见：** `eachFolderScript()` 使用 `for d in ./*/;` 遍历（天然跳过 `.nitrobase-staging-*` 这类点文件），并用 `[ -d "$n" ] && [ ! -L "$n" ]` 显式跳过符号链接。
- **`rm -rf -- "$2"` 只解除植入的符号链接本身：** 即使容器把 `$name` 换成了符号链接，`rm -rf` 也只会移除符号链接条目本身，而不会跟随它去删除目标内容。
- **`mv -T -- "$3" "$2"` 防止意外嵌套：** 如果没有 `-T`（`--no-target-directory`），万一 `$2` 仍然以目录形式存在，`mv` 就会把暂存目录移*进* `$2/$staging`，而不是替换 `$2`。

## 3. 防御性读取 tar 流（`docker cp <c>:<dir>/. -`）

把函数源码读回编辑器时，同样走 Docker 守护进程边界：

```sh
docker cp "$container:$dir/$folder/." - | base64
```

在控制平面侧，`parseTarBytes()` 会以防御性方式解析数据流：

- 兼容 PAX（`x`）和 GNU（`L`）长文件名头部，同时剥离前导的 `./`。
- **静默跳过符号链接、设备文件、FIFO 以及任何不安全路径**（记录到 `skipped[]` 中而不是读取它们）。
- 在分配无界缓冲区之前强制执行 `maxFiles` 和 `maxBytes` 上限（`FUNCTION_SOURCE_LIMITS`）。

此外，为了在极简容器（Alpine/BusyBox 与 Debian/Ubuntu）中列出目录，`eachFolderScript()` 避开了 GNU 专属的 `find -printf`，改为探测 `stat -c %Y "$n" 2>/dev/null || stat -f %m "$n" 2>/dev/null`。

## 我在容器卷内读写文件的检查清单

- 绝不要以 `root` 身份从宿主机直接读写容器可写的 bind mount——容器植入的一个符号链接就能将其变成宿主机逃逸
- 写入时通过 `stdin` 将 `ustar` tar 流送入 `docker cp - <container>:<dir>`（读取时使用 `docker cp <container>:<path>/. -`）
- 在构建或接收 tar 归档前，拒绝符号链接、点文件、`..` 以及文件/目录路径冲突
- 先解压到隐藏暂存目录，再在容器内部执行 `rm -rf -- "$target" && mv -T -- "$staging" "$target"`
- 在容器内枚举目录时跳过符号链接（`[ ! -L "$n" ]`）和点文件

原则很简单：只要一个不受信任或半受信任的容器能往某个目录里写东西，就必须由容器自己的命名空间去解析其中的每一条路径——绝不能交给宿主机内核。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
