---
title: 模板规范（template.toml）
description: 编写应用市场模板的完整参考指南，涵盖 template.toml、compose 覆盖层、变量表达式与备份策略。
---

每个应用市场模板都位于 `templates/<id>/` 独立目录下（`<id>` 需匹配 `^[a-z0-9-]+$`）。新增模板只需添加对应的目录和离线测试夹具（fixture），无需修改任何应用代码。

```text
templates/<id>/
  template.toml        # Required: metadata, version source, variables, domains, health, backup, security
  docker-compose.yml   # Optional: used when source.path is not set
  overlay.yml          # Optional: deep-merged onto the compose file before Nitrobase transforms it
  logo.svg             # Optional: marketplace icon
```

## `template.toml` 示例

```toml
id = "pocketbase"
name = "PocketBase"
description = "A one-file backend: realtime database, auth, file storage and admin dashboard."
category = "backend"
website = "https://pocketbase.io"
docs = "https://pocketbase.io/docs/"
tags = ["database", "auth"]
min_docker_version = "20.10"
notes = "Admin superuser is created on first start."

[source]
repo = "pocketbase/pocketbase"
versions = "releases"           # "releases" | "tags" | "commits" | "branches"
version_prefix = "v"
version_filter = '^v\d+\.\d+\.\d+$'
# Optional for fetching upstream compose files:
# path = "docker"
# compose = "docker-compose.yml"
# env_defaults = ".env.example"
# include = ["docker-compose.yml", { path = "init.sh", min_version = "2.4.0" }]
# min_version = "v0.23.0"

[variables.PB_ADMIN_EMAIL]
value = ""
type = "email"
editable = true
prefill = "account_email"
credential = true
group = "Admin"
description = "Superuser email address."

[variables.PB_ADMIN_PASSWORD]
value = "${password:24}"
type = "string"
min_length = 10
secret = true
credential = true
editable = true
rotatable = true
group = "Admin"
description = "Superuser password."

[[domains]]
service = "pocketbase"
port = 8090
primary = true
https = true
# Optional: subdomain, path_prefix, root_redirect, paths, basic_auth, extra_domains

[[links]]
label = "Admin console"
path = "/_/"

[resources.pocketbase]
memory_mb = 512

[health]
service = "pocketbase"
path = "/api/health"
port = 8090
timeout_seconds = 300

[backup]
paths = ["pb_data"]
stop = true

[updates]
rollback = "redeploy"           # "redeploy" | "restore" | "manual"
```

## 变量表达式

`[variables.<NAME>]` 中的值支持 `${...}` 表达式（如需字面量 `$`，使用 `$$` 转义）。变量按依赖顺序解析，重新部署时会保留先前已生成的值：

| 表达式 | 解析结果 |
| :--- | :--- |
| `${password:N}` | `N` 位随机字母数字字符串 |
| `${base64:N}` / `${hex:N}` | `N` 个随机字节，编码为 base64 或十六进制（`2N` 个字符） |
| `${uuid}` | 随机 UUID |
| `${jwt:SECRET_VAR:role[:issuer]}` | 使用 `SECRET_VAR` 签名的 HS256 JWT（`exp: +10y`） |
| `${bcrypt:VAR[:cost]}` | `VAR` 的 bcrypt 哈希值（默认 cost 为 `10`），当 `VAR` 变更时自动重新生成 |
| `${opaque_key:PREFIX:NAMESPACE}` | 带校验和的不透明密钥（用于 Supabase 的 `sb_publishable_` / `sb_secret_` 密钥） |
| `${signing_keys:es256[:SECRET_VAR]}` | ES256（P-256）JWK 密钥对及可选对称 HS256 JWK 的 JSON 数组 |
| `${jwks:KEYS_VAR}` | 剥离私钥部分后的验签 JWKS（`{"keys": [...]}`） |
| `${jwt_es256:KEYS_VAR:role[:issuer]}` | 使用 `KEYS_VAR` 中第一个 ES256 密钥签名的 ES256 JWT |
| `${OTHER_VAR}` | 引用另一个模板变量的值 |
| `${domain}`、`${url}` | 应用域名以及 `https://<domain>` |
| `${version}`、`${version_number}` | 选定的引用（ref）以及去除 `source.version_prefix` 后的版本号 |
| `${app_id}`、`${app_name}`、`${folder}` | 应用标识符 |

变量还支持 `initial_only = true`（首次部署后锁定）、`min_version`（仅在指定的上游版本及之后生效）、`permission`（设置该变量所需的额外团队权限）以及 `[variables.<NAME>.on_rotate]`（可选的轮换后 SQL 执行步骤）。

## 覆盖层、重写与安全策略

- **Compose 覆盖层（Overlays）：** 在模板目录中放置 `overlay.yml`，即可深度合并到上游 compose 文件上（使用 `null` 可移除键，例如上游自带的 `traefik` 服务）。需要按版本生效的覆盖层可通过 `[[overlays]]` 配合 `min_version` 声明。
- **宿主机暴露端口（`[[ports]]`）：** 可选的宿主机端口，所有者可在 **Settings → Published ports** 中按需启用。
- **备份配置（`[backup]`）：** 支持绑定路径 `paths`、命名卷 `volumes`、`stop`（`true`、`false` 或服务列表）、`reset`/`reset_volumes`、`[backup.database]`（`postgres`、`mysql`、`mariadb`、`sqlite` 或服务商插件策略）以及 `[[backup.hooks]]`（`pre`/`post` 钩子命令）。
- **安全白名单（`[security]`）：** 默认拒绝所有特权操作。如果模板需要额外权限（`cap_add`、`host_paths`、`external` 等），必须在 `[security]` 中显式声明，并附带必填的 `reason` 字段，以便在应用市场和部署向导中向用户说明原因。
- **本地化（Localisation）：** 模板文案请使用纯英文编写，且不要包含 `{` 或 `}` 字符；运行 `bun run i18n:extract` 时，系统会通过 `scripts/lingui/template-extractor.ts` 自动提取模板字符串到 Lingui 语言目录中。

## 测试模板

每个模板都需要在 `src/server/services/templates/__fixtures__/templates/<id>/` 下提供离线测试夹具（包含 `meta.json` 以及 `upstream/` 或 `spec.json`）。运行 `bun run test` 将执行 `shipped-templates.test.ts`，自动渲染所有模板、校验全部路由/变量/卷/安全策略，并比对快照。
