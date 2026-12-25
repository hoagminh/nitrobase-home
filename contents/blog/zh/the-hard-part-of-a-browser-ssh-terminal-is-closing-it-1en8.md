---
title: "浏览器 SSH 终端真正难的地方，在于如何关闭它"
description: "浏览器终端看起来像是一个很直接的 UI 功能：xterm.js in browser ……"
publishedAt: "2026-11-22"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "selfhosted"
  - "devops"
  - "websockets"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fuwh7459lzeigmq8cv3jc.png"
featured: false
draft: false
---

浏览器终端看起来像是一个很直接的 UI 功能：

```text
xterm.js in browser  <──WebSocket──>  SSH PTY on VPS
```

大多数教程用五十行代码就能实现它：升级一个 WebSocket 连接，连上 SSH 客户端，把 stdin 往一个方向转发，把 stdout 往另一个方向转发。

真正难的地方，并不是打开这个 Shell。

真正难的，是在这条 WebSocket 保持打开期间可能发生的一切：

- 如果另一个浏览器标签页带着用户的 Cookie 发起了 WebSocket 连接怎么办？
- 如果管理员在用户的 bash 会话仍处于打开状态时，把该用户移出了团队怎么办？
- 如果用户在 SSH 握手*尚未完成*时就关闭了标签页怎么办？
- 如果有人把一个交互式 root 提示符晾在那里闲置了六个小时怎么办？
- 如果有人粘贴了 50 KB 的文本，或者发来一个 10,000 列的窗口缩放帧怎么办？

正是这些问题，塑造了 Nitrobase 中的 **WebSocket 终端处理器**。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。在 Web 面板中提供宿主机或容器 Shell 会带来实实在在的运维风险，因此终端处理器围绕着明确的边界来设计，而不是把 WebSocket 当作一根简单的透明管道。

## 浏览器不会对 WebSocket 升级强制执行 CORS

标准的跨源 `fetch()` 会被浏览器拦截，除非服务端主动返回 CORS 响应头放行。

但 WebSocket 升级的行为完全不同。任何第三方网页都可以尝试执行：

```js
new WebSocket("wss://your-panel.example.com/api/servers/<id>/terminal");
```

如果用户当前已登录你的面板，浏览器会自动把会话 Cookie 附带在这次 WebSocket 握手中。如果没有显式的 Origin 校验，恶意网站就可以代表用户连接到你面板的 Shell 端点——这种攻击被称为 **跨站 WebSocket 劫持（Cross-Site WebSocket Hijacking，CSWSH）**。

Nitrobase 会在接受升级之前校验 `Origin`：

```text
WebSocket upgrade request
        |
        +--> Origin header missing or malformed      --> 403 Forbidden
        |
        +--> Origin host != Host / X-Forwarded-Host  --> 403 Forbidden
        |
        +--> Origin host matches                     --> check cookie + RBAC
```

浏览器在 WebSocket 升级时始终会附带 `Origin` 请求头，且客户端 JavaScript 无法伪造它。因此，将 `Origin` 与目标 `Host`（或代理转发的 `X-Forwarded-Host`）进行比对，可以在执行任何会话查询或 SSH 操作之前就拦下跨站升级请求。

## 打开会话是一次 HTTP 检查；让它保持打开则是一个状态问题

在普通的 HTTP API 路由上，吊销用户会话或修改其团队角色会在下一次请求时立刻生效。

但 WebSocket 终端不同。一旦完成升级，它可以持续连接数小时，而不再发出任何新的 HTTP 请求。

想象一个真实的团队场景：

```text
14:00  User opens a host shell as a Team Operator (allowed)
14:05  Admin removes User from the team (or drops terminal permission)
14:06  Browser WebSocket is STILL connected to bash on the VPS
```

如果只在 `upgrade` 阶段检查权限，这个 Shell 就会一直存活，直到用户自己主动关闭标签页。

Nitrobase 会将每一个打开的终端 Socket（以及实时 SSE 流）注册到进程内的活跃连接注册表（`trackLiveConnection`）中。每条记录都保存了 `sessionId`、`userId`、当前 `teamId` 以及所需权限（宿主机 Shell 为 `server.terminal`，容器 Shell 为 `app.terminal`）：

1. **即时吊销钩子：** 退出登录或吊销会话时，会立刻通知匹配的活跃连接。
2. **定期复核兜底：** 每隔 30 秒，注册表会对照数据库批量重新校验活跃会话与团队权限。

一旦会话过期，或成员失去了 `server.terminal` / `app.terminal` 权限，Nitrobase 会直接向终端流写入一条本地化提示横幅，销毁远端 PTY/执行器，并使用自定义关闭码关闭 WebSocket（`4403` 表示团队访问权限变更，`4401` 表示会话已结束）。

## 在握手途中关闭标签页会泄漏远端 Shell

通过 SSH 连接远端 VPS 需要时间——网络延迟、密钥认证以及在服务器上拉起 PTY，都是在 WebSocket `open` 事件触发之后异步进行的。

如果用户在点击“Terminal”后 200 毫秒就刷新了页面或关闭了标签页，WebSocket 的 `close` 事件会在 `executor.shell()` 完成之前触发：

```text
t=0ms    WS open -> start async SSH connect + PTY spawn
t=150ms  User closes tab -> WS close fires (session doesn't exist yet!)
t=400ms  SSH connect finishes -> PTY spawns -> nobody is listening!
```

如果没有显式状态追踪，那个孤儿 `bash` 或 `docker exec -it` 进程就会一直挂在被管服务器上。

Nitrobase 在 `close` 触发时会在连接状态上置位 `closed` 标记，并在异步初始化路径的两个检查点对其进行核对：

- 紧接 `getExecutor(target.server)` 完成之后；
- 紧接 `executor.shell(...)` 完成之后。

如果在等待任意一步期间 `state.closed` 变成了 `true`，`teardown()` 会立即关闭该 Shell 会话以及底层 SSH 执行器。

## 输入帧、粘贴内容与窗口尺寸都不可信

即便是已通过认证的终端用户，也不应能通过畸形的 WebSocket 帧把 PTY 进程搞崩或把服务器卡死。

Nitrobase 在 `parseTerminalMessage()` 中对每一帧都做了校验与限流：

| 控制项 | 限制 / 行为 | 存在原因 |
|---|---|---|
| 单帧输入上限 | `4 KiB`（`4096` 个 UTF-16 码元） | 超长帧会被整帧丢弃并输出终端提示，而非无限制缓存 |
| 客户端粘贴分片 | `chunkTerminalInput()` | 将大段粘贴切分为小于 `4 KiB` 的有序帧，保留 UTF-16 代理对，并计入 JSON 转义膨胀（控制字符最高 6 倍） |
| 终端缩放边界 | `cols`: `10..500`, `rows`: `5..200` | 防止负数、`NaN` 或超大尺寸的缩放载荷进入 PTY |
| 空闲超时 | `TERMINAL_IDLE_TIMEOUT_MS` | 自动关闭无人值守的 Shell；仅由真实输入帧重置，绝不由后台窗口缩放事件重置 |

注意最后一条区分：笔记本接上扩展坞或分屏时，浏览器窗口会触发缩放。如果 `resize` 帧能重置空闲计时器，一个被遗忘的终端就可能意外保持存活，因此只有真正的交互式输入才会重置计时器。

此外，如果用户在 SSH 会话仍在连接过程中就开始敲命令（例如 `t=100ms`），`message` 会等待 `state.ready`，让这些初始按键有序排队并在 PTY 就绪后送达——若连接失败则将其丢弃。

## 容器 Shell 与宿主机 Shell 是彼此独立的权限

并非每一位需要排查应用容器的团队成员，都应该获得底层 VPS 宿主机的登录 Shell。

Nitrobase 将终端访问拆分为两个端点和两项独立的 RBAC 权限：

- **`/api/servers/:serverId/terminal`（`server.terminal`）：** 打开被管 VPS 上的宿主机 Shell。
- **`/api/apps/:appId/terminal?service=...`（`app.terminal`）：** 直接在指定服务容器内运行受信任的 `docker exec -it` 命令，而不是把用户放进 VPS 的 root 提示符。

两个端点共享完全相同的 `createTerminalHandler()` 边界、Origin 校验、实时吊销追踪、空闲计时器与审计链路。每次会话都会记录打开审计事件和关闭审计事件，并附带结束原因（`closed`、`TERMINAL_IDLE`、`TERMINAL_ACCESS_CHANGED` 或 `TERMINAL_SESSION_ENDED`）。

## 浏览器终端依然无法防护什么

终端防护边界控制的是*谁*可以通过 HTTP/WebSocket 打开并维持一个 Shell。

一旦经过授权的运维人员拿到了活跃的宿主机 Shell 或容器 Shell，他们就拥有底层 SSH 用户或容器用户所具备的一切权限。Origin 校验和实时吊销不会限制已授权用户在会话内执行什么命令，也无法替代最小权限容器用户或宿主机级别的 SSH 密钥管理。

## 我的 WebSocket 终端上线检查清单

在 Web 控制平面发布交互式 Shell 之前，我会逐项核对以下边界：

- [ ] WebSocket 升级是否对照 `Host` / `X-Forwarded-Host` 校验了 `Origin`？
- [ ] 是否在 `upgrade` 阶段和 `open` 内部都校验了权限？
- [ ] 吊销会话或修改团队角色时，是否会立即终止已经打开的终端？
- [ ] 在 SSH 仍在连接过程中断开 WebSocket 时，是否会清理新生成的 PTY 而不造成泄漏？
- [ ] 客户端传入的 `rows` 和 `cols` 是否被限制在合理的整数区间内？
- [ ] WebSocket 输入帧是否有大小上限，且客户端是否安全分片处理大段粘贴？
- [ ] 空闲 Shell 是否会自动关闭，且不会被 `resize` 事件意外续命？
- [ ] 终端的开启与关闭（含关闭原因）是否均写入了审计日志？

把 `xterm.js` 接到 SSH 流上，一个下午就能做出可运行的 Demo。真正让它能放心放到生产环境里的，是围绕它构建起来的清理与吊销路径。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
