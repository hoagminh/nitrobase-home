---
title: "我为 MCP 添加的最重要功能，是一个 403"
description: "MCP 演示通常都从最令人兴奋的部分开始。你把 AI 助手连到一个服务上，用自然语言提个问题……"
publishedAt: "2026-11-18"
author: "nitrobase"
category: "engineering"
tags:
  - "mcp"
  - "supabase"
  - "selfhosted"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fdtwwf114mpb30j0av175.png"
featured: false
draft: false
---

MCP 演示通常都从最令人兴奋的部分开始。

你把 AI 助手连到一个服务上，用自然语言提个问题，然后看着它检查 Schema、探索数据或协助完成开发任务。

但当我考虑在 **Nitrobase** 的 Supabase 模板中加入 MCP 路径时，我脑海里的第一个问题却没那么令人兴奋：

> 当公网上的某个人发现了这个端点时，应该发生什么？

目前，答案刻意做得很无聊：

```http
HTTP/1.1 403 Forbidden

Access is forbidden.
```

这个默认行为，才是我最在意的功能。

Nitrobase 刚刚发布不久，目前仍处于 **Beta** 阶段。它当前的 MCP 支持聚焦于 Supabase 部署：Nitrobase 会为 Supabase Studio 的 MCP 端点保留一条专用路由，但除非服务器所有者明确选择将其向受信任的本地地址开放，否则该路由默认处于拦截状态。

这不是一个关于把 VPS 无限控制权交给 AI 的故事，而是关于如何让一个有用的接口随时可用，同时不悄悄把它变成一个暴露在公网上的管理入口。

## 为什么 MCP 在这里很有用

MCP（Model Context Protocol）为 AI 客户端提供了一种结构化的方式，用于与工具或数据源通信。

没有它时，一次典型的数据库排查对话会变成无休止的复制粘贴循环：

```text
Open terminal
    |
Run a schema command
    |
Copy the output
    |
Paste it into the assistant
    |
Receive a suggested query
    |
Copy it back to the terminal
```

有了支持 MCP 的 Supabase 实例，客户端就能在上下文中发现并使用 Supabase 暴露的能力。

这能显著缩短以下任务的耗时：

- 理解不熟悉的数据库 Schema；
- 排查应用查询失败的原因；
- 在对照真实 Schema 的情况下编写 SQL；
- 探索开发项目而无需反复导出上下文；
- 帮助团队成员快速上手自托管的 Supabase 技术栈。

它的吸引力显而易见：在“问题”和“掌握答案的系统”之间减少了大量胶水工作。

但风险同样显而易见：掌握答案的系统里，往往也存放着生产数据。

## 一条路由，也是一道安全边界

一套自托管的 Supabase 技术栈在单个公网入口背后运行着多个服务。Nitrobase 通过反向代理链把每条路径转发到对应的服务。

MCP 路径大致如下：

```text
MCP client
    |
    | HTTPS /mcp
    v
Application reverse proxy
    |
    v
Supabase gateway
    |
    | /api/mcp
    v
Supabase Studio MCP handler
```

在代理里加一条路径在技术上很简单，真正的工作是决定允许什么流量穿过它。

因此 Nitrobase 的 Supabase 模板定义了两道边界：

| 入站路径 | 用途 | 默认结果 |
|---|---|---|
| `/api/mcp` | Studio 内部路径 | 拦截 |
| `/mcp` | 预期的 MCP 入口点 | 拦截 |

直接拒绝内部路径是为了防止它成为意外绕过口；而更整洁的 `/mcp` 路由默认也配置了一条直接返回 `403` 的请求终止规则。

换句话说，部署 Supabase **不会**自动将其 MCP 能力公之于众。

```text
MCP code exists        yes
Proxy route exists     yes
Public access exists   no
```

当一项功能被简化成一个叫“启用 MCP”的复选框时，这种区分很容易就被抹平了。

## 开放它，应当是一次有意识的变更

当前模板在其网关配置中包含了一个明确的“危险区”。要允许 MCP 访问，运维人员必须移除默认的终止规则、启用 IP 限制，并填入受信任的本地地址。

简化后的预期策略如下所示：

```yaml
plugins:
  - name: ip-restriction
    config:
      allow:
        - 127.0.0.1
        - 10.0.0.24
```

重点不在于 YAML 语法，而在于每个地址背后代表的决策：

```text
Who needs MCP access?
        |
        +-- AI client on the same machine -> loopback address
        |
        +-- Client over a private network -> private/VPN address
        |
        +-- Everyone on the internet      -> do not allow by default
```

白名单不是完整的身份认证，也不能替代传输加密或 Supabase 自身的授权模型。它只是一道边界，用来先缩减能够触达该端点的机器范围。

对于一款 Beta 产品，我宁愿把这道边界清晰地展示出来，也不愿假装用一颗万能开关就能安全适配所有可能的 MCP 客户端和网络拓扑。

## 为什么我不在部署后默认公网开放

Nitrobase 本来就知道如何给应用分配一条 HTTPS 路由。让 `/mcp` 部署完就立即可访问、再把它包装成“更顺滑的上手体验”，原本轻而易举。

但部署时的便利，往往会在日后埋下模糊地带：

- 这个端点是为本地开发开的，还是为生产环境开的？
- 客户端跑在 VPS 上、个人笔记本上，还是托管 AI 服务上？
- MCP Server 使用的是哪个数据库角色？
- 可用工具是只读查看状态，还是能够修改状态？
- 提示词和工具返回结果是否会离开运维人员的网络？
- 实验结束后，这个端点会不会依然暴露在外？

Nitrobase 仅仅因为安装了这套技术栈，是不可能替你回答这些问题的。

因此更安全的默认路径是：

```text
deploy capability -> keep it closed -> understand the client -> open the narrowest path
```

这多了一步手动操作，但它避免了基础设施模板替所有用户擅自做出安全决策。

## MCP 并不能免除理解权限的责任

结构化工具比让助手临场拼凑 Shell 命令要好得多，但“结构化”并不自动等于“安全”。

这里存在多个相互独立的层级：

| 层级 | 需要回答的问题 |
|---|---|
| 网络层 | 哪些客户端可以访问 `/mcp`？ |
| 传输层 | 连接在传输过程中是否受保护？ |
| 身份认证 | 服务端如何确认客户端是谁？ |
| 数据库角色 | 该会话能访问哪些数据与操作？ |
| 工具策略 | 允许助手调用哪些 MCP 工具？ |
| 人工审批 | 哪些变更必须经过确认？ |
| 日志记录 | 敏感参数或结果是否会落入日志？ |

IP 白名单只回答了第一个问题。

只要 MCP Server 具备执行某项操作的能力，连上来的客户端终有一天就可能尝试调用它。连接背后的数据库权限依然是最终防线，因此绝不能因为开发助手的界面看起来很友好，就让它继承生产环境的超级用户角色。

我习惯用下面这个心智模型：

```text
Assistant intention
      !=
MCP tool definition
      !=
Database permission
```

每一层都应当假设上一层可能会犯错。

## 自托管环境下的务实操作流程

如果我要在自己的开发环境启用当前这条 MCP 路由，我会按以下顺序进行：

1. 确定 MCP 客户端的运行位置。
2. 优先选择同一宿主机或私有网络，而非公网源地址。
3. 在 Supabase 网关配置中仅放行该来源。
4. 即使已加白名单，依然使用 HTTPS。
5. 仅赋予底层数据库身份完成当前任务所需的最小权限。
6. 在批准调用前，先检查服务端暴露了哪些工具。
7. 先用非生产数据测试。
8. 不再使用该集成时，及时移除白名单条目。

最终形成的访问路径应当足够狭窄：

```text
One known client
      |
Private or restricted network
      |
HTTPS /mcp
      |
Supabase authorization
      |
Least-privileged database access
```

只要其中任何一个环节不清楚，保留默认的 `403` 都是完全合理的选择。

## Nitrobase 目前做什么——以及不做什么

当前 Beta 版本的行为刻意保持克制。

Nitrobase 会做：

- 部署自托管 Supabase 技术栈；
- 保留专用的 `/mcp` 代理路径；
- 拦截直接访问 `/api/mcp` 的路径；
- 默认拦截 `/mcp`；
- 提供仅限受信任 IP 访问的配置范式。

Nitrobase 目前不会把整个控制面板变成一个 MCP Server。助手并不会拿到一个能够部署应用、删除数据卷、轮换密钥或操控每台已连接 VPS 的 Nitrobase 工具。

它也不会自动判断某个 AI 客户端、数据库角色或网络是否可信。这些决定依然属于服务器所有者。

我认为把这条边界说清楚很重要。“Nitrobase 支持 MCP”不应被解读为“连上 AI 并给它 root 权限”。在当前实现中，它的意思是：Nitrobase 的 Supabase 部署理解 MCP 路由，并从默认关闭的网络策略起步。

## 我的 MCP 暴露检查清单

在移除那个 `403` 之前，我希望先明确回答以下问题：

- 这是开发、预发还是生产数据库？
- MCP 客户端在哪里运行？
- 它能否通过回环地址、VPN 或私网连接？
- `/api/mcp` 是否依然作为直连路径被拦截？
- `/mcp` 是否限制为明确的源地址？
- 连接是否受 HTTPS 保护？
- MCP 会话将使用哪个身份与数据库角色？
- 该角色可以执行哪些操作？
- 客户端在执行写入或破坏性操作前是否会请求确认？
- 工具的输入或结果中是否可能包含密钥或个人数据？
- 是否规划了在不再需要时收回访问权限？

这份检查清单刻意写得比配置片段更长。开启访问的那几行配置很短，但背后承载的信任决策却一点也不轻。

## 这项功能真正想解决的问题

我希望自托管能顺畅衔接新一代开发者工具，而不需要人们在每个新协议端点出现的那一刻就把它直接暴露到公网。

MCP 能让数据库更容易在 AI 辅助工作流中被理解与操作；Nitrobase 则能让底层的 Supabase 技术栈更容易部署在用户自有的基础设施上。

真正有价值的组合并不是简单地：

```text
self-hosted Supabase + AI = convenience
```

而是：

```text
self-hosted Supabase
        +
an explicit MCP route
        +
a closed-by-default boundary
        +
permissions chosen by the owner
        =
convenience with a place to apply control
```

未来还有更多工作要做。我希望 Nitrobase 能进一步简化受信任客户端的配置，清晰展示当前的暴露状态，并在不隐藏安全模型的前提下帮助运维人员理解 MCP 连接背后的权限。

但就目前而言，最诚实的第一版就是一个已经存在、路由清晰、且默认说“不”的端点。

有时候，发布一项强大功能的最好方式，就是从一个靠谱的 `403` 开始。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
