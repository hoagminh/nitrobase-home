---
title: "当两个部署面板都以为自己拥有同一台 VPS 时，会发生什么？"
description: "将部署面板连接到一台 VPS 非常简单。给它一个地址、一把 SSH 密钥，以及安装 Docker 的权限……"
publishedAt: "2026-11-20"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "docker"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fcrfy4sz2hoswr9i9ca0z.png"
featured: false
draft: false
---

将部署面板连接到一台 VPS 非常简单。

给它一个地址、一把 SSH 密钥，以及安装 Docker 的权限。几分钟后，这个面板就能部署应用、配置 Traefik、创建网络并管理数据卷。

真正让人不安的问题在后面才会出现：

> 当第二个面板也连上同一台服务器，并且认为上面所有的基础设施都归自己所有时，会发生什么？

这不是普通的多用户冲突。两个面板可能都拥有 root 权限，都坚信自己数据库里存的才是期望状态（desired state），并且都有能力不断“修复”服务器，直到服务器符合各自心目中的状态。

一个面板刚改完 Traefik 配置，另一个面板又把它改了回去；一个面板删掉了在自己数据库里找不到的容器，另一个面板又把它重新拉起来；清理界面看到一个不认识的数据卷，还会贴心地提示你可以把它删掉。

单看每一条命令，它们本身都是完全合法的——错的是背后关于“所有权”的假设。

这个问题塑造了 Nitrobase 的服务器所有权机制。

Nitrobase 刚刚发布，目前仍处于 **Beta** 阶段。这个功能的目标很小但很关键：在改动任何一台受管 VPS 之前，先明确究竟哪一个 Nitrobase 实例有权在这里操作；如果答案指向别人，就直接拒绝。

## 危险版本的“期望状态”

部署面板通常围绕两套世界视图来工作：

```text
Panel database                 Actual VPS
--------------                 ----------
App A should run        <-->   containers
domain.example.com      <-->   Traefik routes
database volume exists  <-->   Docker volumes
backup runs nightly     <-->   files and schedules
```

面板会不断比对这两者，并执行操作让服务器向期望状态收敛。

当只有一个控制平面具备权威性时，这套模型运转良好。

现在，再加一个面板进来：

```text
Panel Alpha ---------\
                      >---- Same VPS
Panel Beta ----------/
```

Alpha 不知道 Beta 部署了什么，Beta 也不知道 Alpha 还需要哪些资源。某项资源不在某个面板的数据库里，绝不意味着它已经被废弃了。

由此引出了一条我现在视为铁律的原则：

> “我不认识这个资源”并不是我可以删除它的证据。

## SSH 连接并不能证明所有权

能够以 root 身份成功连上服务器，证明的是**能力**，而不是**授权**。

一把 SSH 密钥只说明 Nitrobase **能够**执行命令，并不说明这台服务器是不是已经由另一套安装实例在管理。

```text
SSH authentication answers:  "May I enter this machine?"

Ownership answers:           "May this panel manage these resources?"
```

这是两个完全不同的问题，因此 Nitrobase 需要一套独立的身份标识。

每个面板安装实例都有一个唯一的实例 ID（instance ID）。由该面板创建或接管的资源，都会在服务器上的多个位置携带这个 ID。

## 所有权不能只靠单一标记

单一标记非常脆弱，因为基础设施里不同对象的生命周期各不相同。

容器可能被重建；容器删除后，应用目录可能依然存在；面板数据库暂时不可用时，Traefik 可能仍在运行；较早版本的安装里，还可能存在引入所有权追踪之前就已经创建的资源。

Nitrobase 会在三个层级记录所有权：

| 资源 | 所有权记录 |
|---|---|
| 受管服务器根目录 | `instance-id` 标记文件 |
| Traefik 与应用容器 | `nitrobase.instance` Docker 标签 |
| 应用目录 | 保留的 `.nitrobase-instance` 标记文件 |

它并不是一套分布式共识系统，而是一组持久信号，就放在面板日后可能修改或删除的资源旁边。

```text
/etc/nitrobase/
├── instance-id                 -> panel instance
└── apps/
    └── my-app-ab12cd34/
        ├── .nitrobase-instance -> app-folder owner
        ├── compose.yml
        └── data/

Docker container labels:
nitrobase.instance=<instance-id>
```

这些标记文件名都是系统保留的，应用模板无法随意覆盖或挂载替换它们。

## 检查必须发生在变更之前

如果等初始化（bootstrap）把反向代理配置都重写完了，再弹出一个所有权警告，那就为时已晚。

在 Nitrobase 初始化服务器之前，它会先探测受管根目录的标记文件和 Traefik 的所有权标签。只要其中任意一处包含其他实例 ID，操作就会在执行第一个修改服务器的步骤之前被直接拒绝。

```text
Connect to VPS
     |
Read root marker + Traefik label
     |
     +-- no foreign owner --> continue
     |
     +-- foreign owner ----> refuse
```

后续所有可能改动服务器的操作（包括部署和路由变更）都会遵循同一条所有权边界。

这一细节非常重要，因为所有权不能只在首次添加服务器时检查一次。服务器可能会从快照恢复、在不同环境间迁移，或在初始部署后被连接到另一个面板。

服务器本身始终是判断当前谁声称拥有该 Nitrobase 受管根目录的事实依据。

## 拒绝时的实际表现

假设 Panel Alpha 的实例 ID 是 `alpha-01`，并且已经初始化了一台 VPS。

此时 Panel Beta 拿着一把完全合法的 root SSH 密钥连了上来。

```text
Panel Beta expects:  beta-07
Server marker says:  alpha-01

Result: deployment refused
```

Nitrobase 会直接报告该服务器正由另一个实例管理，而不会试图去合并两套控制平面的状态。

在迁移场景下，这可能会显得有点麻烦，但悄无声息地并存只会更糟糕。如果两个面板都能各自修改反向代理、路由、网络和应用目录，那就再也不存在可靠的“当前状态”定义了。

拒绝执行，能把含糊不清的基础设施状态转化为一次明确的管理员决策。

## 接管不该成为意外的副作用

转移管理权确实存在很多合理场景：

- 旧面板丢失了；
- 旧面板的数据库被恢复到了一个全新安装中；
- 正在将测试环境的面板提升为正式环境；
- 管理员有意用新控制平面替换旧控制平面。

但即便如此，“我有 SSH 密钥”依然不足以成为自动接管的理由。

更安全的流程应该是这样的：

```text
1. Stop the old panel permanently
2. Recover or verify its desired state
3. Confirm which applications exist on the VPS
4. Explicitly transfer ownership
5. Let the new panel converge the server
```

Nitrobase 在初始化阶段提供了一条显式的接管路径。它是对常规拒绝策略的一次有意例外，而不是因为新面板看不懂旧标记就自动触发的回退逻辑。

这一区分可以防止一种非常常见的运维失误：用一台新面板去“看一眼”现有服务器，结果一不小心把查看变成了接管。

## 应用资源同样需要自己的身份

服务器级别的标记回答的是“谁管理 Nitrobase 根目录和 Traefik”。但到了清理环节，我们需要更细粒度的答案：“这个应用目录和这组容器是谁创建的？”

Nitrobase 会在部署时本来就要执行的 Compose 转换流程中，为容器注入实例标签，同时把实例标记写入每个应用目录的顶层。

这样一来，孤立资源（orphan）扫描就可以把资源划分成三类：

| 分类 | 含义 | 是否允许自动清理？ |
|---|---|---:|
| `self` | 归属当前面板实例 | 仅在满足其他安全校验时允许 |
| `foreign` | 存在其他实例 ID | 不允许 |
| `unknown` | 未记录有效的所有者 | 默认不允许 |

`unknown` 这一分类尤为关键。

“未知”可能意味着：

- 这个应用是在引入所有权标记之前创建的；
- 目录是人工复制过来的；
- 标记文件被人误删了；
- 其他工具创建了结构类似的资源；
- 当前面板掌握的信息不完整。

以上任何一种情况都不代表“可以放心删掉”。

```text
Known to be mine      -> potentially manageable
Known to be foreign   -> leave it alone
Unknown               -> also leave it alone
```

面对不确定性，默认策略永远是保留数据。

## 为什么数据卷从项目继承所有权

乍一看，直接给每个 Docker 数据卷（volume）打上实例标签似乎更简单。

Nitrobase 刻意没有依赖这种做法。

在 Compose 预期的生命周期里，Docker 数据卷标签实际上是不可变的。修改它们可能会导致 Compose 重建数据卷——而当数据卷里存着业务数据时，这恰恰是所有权迁移过程中最必须避免的行为。

因此，命名数据卷会与其所属的 Compose 项目关联，而项目的所有权则由应用目录标记和带标签的容器共同推导得出。

```text
App folder marker ----\
                       >---- Compose project ---- named volumes
Container labels -----/
```

这虽然不如给每个对象单独贴标签那么直观，但避免了把“修复元数据”变成一场“数据丢失事故”。

## 清理环节才是所有权真正发挥作用的地方

部署时，所有权元数据听起来不过是锦上添花；到了删除环节，它的价值才会真正显现。

Nitrobase 的孤立资源视图可以找出那些在当前面板数据库里已经找不到对应应用的应用目录、带标签容器以及数据卷。

但它绝不会把“不在我的数据库里”等同于“归我清理”。

在移除任何孤立资源之前，Nitrobase 会再次核查：

1. 该资源在面板的已知应用列表中确实仍然不存在；
2. 其所有者分类满足允许清理的条件；
3. 该项目中当前没有任何正在运行的容器；
4. 管理员输入了要求的确认信息；
5. 从预览到实际执行任务期间，服务器状态未发生变化。

归属外部实例（`foreign`）的资源会被直接拒绝清理。

没有记录所有者的资源（`unknown`）则必须走更严格的、仅限实例管理员操作的路径，并输入明确的确认短语。界面会警告它们可能属于另一个面板，或是早于所有权标记机制创建的遗留资源。

即便如此，这也依然是一次由人承担的风险决策，而不是软件凭空制造出的安全证明。

## 标签不是防范 root 的安全边界

有一点必须实事求是，不要过度夸大这套机制的作用。

拥有 root 权限的管理员完全可以编辑标记文件、重建容器或篡改 Docker 标签。一个拥有不受限 root 权限的恶意第二面板，也可以直接无视所有所有权信号。

这套机制的设计初衷，是防止多个善意协作的 Nitrobase 安装实例之间发生意外的控制平面冲突和危险清理。

它无法抵御已经拿下主机控制权的攻击者。

```text
Protects against:
  ✓ accidental double management
  ✓ mistaken cleanup by another Nitrobase panel
  ✓ treating unknown resources as disposable

Does not protect against:
  ✗ malicious root access
  ✗ manual deletion outside Nitrobase
  ✗ forged or edited ownership markers
```

真正的安全边界依然是 VPS 本身及其 root 凭据。所有权标记是在这道边界内部增加的一层运维安全护栏。

## 恢复与所有权息息相关

这项特性也解释了为什么恢复一个控制平面远不止“导入数据库”这么简单。

恢复出来的面板必须明确：自己究竟是旧实例的延续，还是一个试图接管服务器的新权威。如果同一个面板的两份副本同时处于活跃状态，它们手里就会拿着完全相同的期望状态和凭据。

即便初始时两者的数据库内容一模一样，这依然会引发脑裂（split-brain）问题。

因此，完整的恢复流程应当包含：

```text
old panel stopped
        +
restored control-plane state
        +
verified instance identity
        +
explicit resume on the new machine
        =
one active authority
```

服务器所有权是这个流程中的一层保障：它阻止无关的新实例悄悄认领同一套基础设施，而恢复控制机制则防止同一实例的两个副本同时动手操作。

## 连接已有 VPS 之前的检查清单

- [ ] 是否还有另一个 Nitrobase 面板正在运行？
- [ ] 服务器上是否已经存在 `/etc/nitrobase` 数据？
- [ ] 当前运行的 Traefik 容器是谁创建的？
- [ ] 服务器上的应用目录是否都已记录在面板数据库中？
- [ ] 我是在恢复旧面板，还是在搭建一个全新的面板？
- [ ] 在执行接管之前，我是否已经彻底停止了旧控制平面？
- [ ] 在变更所有权之前，是否已经备好了异地备份？
- [ ] 是否有任何资源处于未知所有者状态？
- [ ] 在考虑清理之前，是否已经逐一核实过未知数据卷？
- [ ] 我这次操作究竟只是想查看现状，还是正式授权接管？

最后一个问题最容易被忽略。连上一台机器，不应该自动等同于接管机器上的一切。

## 这项功能试图解决的核心问题

自托管赋予了用户对服务器和数据的掌控权。管理面板应当减少重复运维工作，而不该想当然地认为通过 SSH 看到的每一个对象都归自己所有。

Nitrobase 的所有权标记试图把这一假设摆到台面上：

```text
Panel identity
      |
      +-- marks server root
      +-- labels containers
      +-- marks app folders
      |
      v
future operations can ask:
"Is this actually mine to change?"
```

在 Beta 阶段，还有更多边界场景需要持续验证：旧版本安装、未完成的半路接管、手动复制的应用目录、服务器快照回滚，以及控制平面状态丢失后的恢复。

但我想守住的原则始终很简单：

> 拥有基础设施的访问权限，不等于拥有它的所有权；而面对未知，也绝不等于获得了删除的许可。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
