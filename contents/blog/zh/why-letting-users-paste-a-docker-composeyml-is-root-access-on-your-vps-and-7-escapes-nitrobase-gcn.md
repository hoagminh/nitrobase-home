---
title: "为什么让用户粘贴 docker-compose.yml 等同于交出 VPS 的 Root 权限（以及 Nitrobase 拦截的 7 种逃逸手法）"
description: "每个自托管 PaaS 最终都会加上一个“粘贴你自己的 docker-compose.yml”向导——而在 AI 编程助手随手生成 Compose 文件的今天……"
publishedAt: "2026-12-17"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmffh0l0hkjvzldbj0s5e.png"
featured: false
draft: false
---

每个自托管 PaaS 最终都会加上一个“粘贴你自己的 `docker-compose.yml`”向导。随着 AI 编程助手随时随地生成 Compose 文件，如今把不受信任或半受信任的 Compose YAML 部署到共享 VPS 宿主机上的开发者比以往任何时候都多。

对未经校验的 YAML 直接运行 `docker compose up`，等同于直接交出宿主机的 root 权限。

大多数简陋的校验器拦掉 `privileged: true` 和 `/var/run/docker.sock` 就收工了，但这至少留下了七条真实的逃逸通道。

在 Nitrobase 中，不受信任的自定义 Compose 文件和模板 Compose 文件都会经过 [`src/server/services/templates/compose-policy.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/compose-policy.ts) 和 [`custom-compose.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/custom-compose.ts) 的两阶段策略门禁：第一遍检查转换后的模型（`raw`），第二遍在 `docker compose up` 执行前检查 `docker compose config` 的展开输出（`resolved`）。

以下是这套两阶段策略门禁所拦截的 7 种逃逸手法。

---

## 1. YAML `<<` 合并键与 `${ENV}` 变量走私

如果你在 Docker 完成变量插值和展开 YAML 合并键*之前*就校验 Compose YAML，攻击者就能轻松把禁用配置走私绕过解析器：

- 在 YAML 里写上 `privileged: ${PRIV}` 或 `volumes: ["${HOST_DIR}:/mnt"]`，再在 `.env` 里定义 `PRIV=true` 或 `HOST_DIR=/var/run/docker.sock`。
- 在语法树中残留 YAML 合并键（`<<`），等后面 `docker compose` 执行时再重新生效。

Nitrobase 使用 `{ merge: true, maxAliasCount: 100 }` 解析 YAML，显式拒绝任何残留的 `<<` 键（`assertNoMergeKeys()`），禁止在安全敏感的标量字段上使用 `${...}` 插值（`scalar()` + `hasInterpolation()`），并对 `docker compose config`（`resolved`）的输出再次运行 `assertSafeCompose()`，确保校验与执行之间没有任何东西能被偷偷篡改。

---

## 2. 藏在 `volumes.<name>.driver_opts.device` 里的宿主机 bind mount

光检查 `services.*.volumes` 里有没有 `/etc` 或 `/var/run/docker.sock` 远远不够。Compose 还允许顶层命名卷通过 `driver_opts` 直接绑定到任意宿主机路径：

```yaml
volumes:
  sneaky:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /etc/nitrobase
```

`assertSafeCompose()` 会对每一个顶层 `volumes.<key>.driver_opts.device` 路径执行与服务 bind mount 完全相同的宿主机路径校验。

---

## 3. 挂载应用目录本身（或其父目录）以窃取密钥

即便你把 bind mount 限制在“应用目录内部的路径”，只要允许容器挂载 `appRoot` 本身，或者挂载 `/etc/nitrobase`、`/` 这类父目录，就等于把 `.env`、`custom.env`、`database-links.env`、`docker-compose.yml` 以及面板归属标记全都双手奉上。

Nitrobase 在 `compose-policy.ts` 中强制执行两条严格的路径不变量：

```ts
export const RESERVED_APP_ENTRIES = new Set([
  ".env",
  "custom.env",
  "database-links.env",
  "service-env",
  "docker-compose.yml",
  hiddenFileName("instance"),
  hiddenFileName("networks"),
]);
```

- `assertBindableInApp()` 拒绝挂载 `appRoot` 本身，以及任何第一段路径落在 `RESERVED_APP_ENTRIES` 中的路径。
- `assertNotAboveApp()` 拒绝 `/` 或任何包含 `appRoot` 的祖先目录，哪怕模板白名单试图放行也不例外。

---

## 4. 藏在 `post_start` / `pre_stop` 钩子里的 `privileged: true`

现代 Docker Compose 支持生命周期钩子（`post_start` 和 `pre_stop`），而这些钩子各自带有独立的 `privileged` 标志，与 `service.privileged` 互不相干。

```ts
for (const hook of [...listOf(svc.post_start), ...listOf(svc.pre_stop)]) {
  if (isObj(hook) && isTruthy(hook.privileged)) {
    fail("COMPOSE_PRIVILEGED_HOOK", { service: name });
  }
}
```

Nitrobase 还实现了贴合 YAML 1.1 / Compose 语义的 `isTruthy()`（识别 `yes`、`on`、`1`、`"true"`），而不是简单地用 JavaScript 的 `=== true` 判断。

---

## 5. 构建阶段逃逸：`build.ssh`、`build.entitlements`、`build.privileged` 与 `additional_contexts`

恶意 Compose 文件甚至不需要启动容器，在 `docker compose build` 阶段就能完成逃逸：

- `build.ssh` 会把宿主机的 SSH agent Socket 转发进构建容器。
- `build.entitlements` 和 `build.privileged` 会授予提权的 BuildKit 能力。
- `build.context: https://...` 会拉取远程构建上下文。
- `build.dockerfile` 或 `build.additional_contexts` 可以指向 `appRoot` 之外的路径（例如 `../../etc`）。

`checkBuild()` 会拦截 `build.ssh`、`build.entitlements`、`build.privileged`、远程 URL 上下文、非 `default`/`none` 的 `build.network`，以及任何逃逸出 `appRoot` 的 `dockerfile` 或 `additional_contexts` 路径。

---

## 6. 跨兄弟容器的命名空间与卷劫持

哪怕没有任何宿主机挂载，Compose 依然允许服务通过 `container:<name>` 附着到其他容器的命名空间或卷上：

- `pid`、`ipc`、`uts`、`userns_mode`、`cgroup` 和 `network_mode` 都会经过 `namespaceTarget()` 校验，确保服务既不能加入 `host`，也不能加入自身应用之外的 `container:<id>`。
- `volumes_from` 显式拒绝 `container:` 引用以及未在同一份 Compose 文件中声明的服务名。
- 禁用 `extends.file`，防止 Compose 文件从宿主机文件系统引入任意外部 YAML 文件。

---

## 7. 控制平面伪造：保留标签与共享网络

在多应用 PaaS 中，Docker 标签和网络本身*就是*控制平面：

- **标签伪造：** 如果不受信任的服务自行设置了面板的 `routed`、`app` 或 `instance` 归属标签，监控组件或 Traefik 就可能把流量路由过去，或者错认归属关系。`assertSafeCompose()` 会拒绝所有保留标签前缀，校验每个服务上精确的 `app`、`instance` 和 `routed` 值，并剥离顶层网络上的面板保留标签。
- **网络走私：** 共享代理网络和数据库链接网络（`nitrobase_link_*`）属于保留网络，在 Compose YAML 中一律禁止，即便进了白名单也不放行。Nitrobase 只会在 `up` *之后*通过 `docker network connect` 将容器接入共享网络，防止 Compose 在共享网络上注册伪造的服务 DNS 别名。
- **不受限的 `ports`：** 只有经过 `publishedPorts` 显式批准的端口才能通过 `checkPorts()`（并支持仅绑定到 `127.0.0.1` 回环地址，供 SSH 隧道访问）。

---

## 总结

对用户提供的 `docker-compose.yml` 进行沙箱隔离是一个双层问题：

1. **校验两次（`raw` + `docker compose config`）：** 绝不能只信任插值前的原始 YAML。
2. **覆盖整个 Compose 表面并默认拒绝：** 把 `driver_opts.device`、`appRoot` 的祖先路径、生命周期钩子（`post_start`/`pre_stop`）、`build.*` 字段、`container:` 命名空间/卷目标，以及控制平面标签和网络全部纳入防线。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
