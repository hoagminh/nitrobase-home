---
title: 自定义 Docker Compose 部署
description: 使用你自己的 docker-compose.yml 部署多容器应用栈，内置自动安全校验、Traefik 路由与数据卷备份。
---

当你需要部署应用市场中未收录的多容器应用栈时，可以使用 **Custom compose** 模板（`source.type = "inline"`）。

## Custom Compose 工作流程

1. 进入 **Apps → New App → Custom compose**。
2. 粘贴你的 `docker-compose.yml` 内容以及可选的 `.env` 环境变量（加密存储在 `apps.custom_spec_encrypted` 中）。
3. 选择需要由 Traefik 路由的服务和容器端口，并勾选要纳入备份范围的命名卷（named volumes）。
4. 部署向导会实时分析你的 compose 文件，并在部署前依据 Nitrobase 的 **Compose 安全策略** 进行校验。
5. 部署完成后，你可以随时在 **App → Settings** 中编辑 compose 文件、查看差异预览（diff preview），并选择 **Save** 或 **Save and redeploy**。

## 路由与安全规则

Custom compose 应用会经过与应用市场模板完全相同的重写与安全校验流水线（且 `[security]` 白名单为空）：

- **Traefik 路由：** Nitrobase 会移除所有 `traefik.*` 或 `com.docker.*` 标签，并在 `/etc/nitrobase/traefik/dynamic/app-<key>.yml` 下生成干净的动态路由文件。需要路由的容器仅会在 `docker compose up` 执行完成后按容器名称接入 `nitrobase-network`。
- **宿主机暴露端口：** compose 文件中的所有 `ports:` 配置都会被自动移除，HTTP/HTTPS 流量统一经由 Traefik 转发。
- **重启策略：** 未显式设置 `restart:` 策略的服务会自动应用 `APP_DEFAULT_RESTART`（默认 `unless-stopped`），确保宿主机重启后服务能自动恢复（同时 `restart: always` 会被规范化为 `unless-stopped`，保证手动 Stop 后不会自动拉起）。
- **绑定挂载（Bind mounts）：** 相对路径必须限定在应用目录（`/etc/nitrobase/apps/<folder>`）之内。如果你的 compose 挂载了由应用在运行时自行创建的配置文件，请在向导中的 **Files the app creates itself**（`dataBinds`）里列出这些路径，以免 Nitrobase 将 Docker 自动创建的空目录误判为文件缺失错误。
- **备份：** 定时备份和手动备份都会短暂停止应用，并将所有选定的命名卷归档为加密的 `.tar.zst` 压缩包。
