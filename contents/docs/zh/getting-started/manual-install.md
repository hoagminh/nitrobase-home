---
title: 手动 Docker Compose 安装
description: 使用官方发布产物或本地 Git 源码通过 Docker Compose v2 手动安装 Nitrobase。
---

如果你希望对 compose 文件拥有完全的控制权，或者正在从本地 Git 源码进行构建，可以直接使用 Docker Compose v2 运行 Nitrobase。

## 前置条件

- 已安装 Docker Engine 及 Docker Compose v2（`docker compose`）。
- 已安装 OpenSSL CLI（`openssl`），用于生成随机密钥。

## 方式 A：使用官方发布产物

在一个空目录中，从 [GitHub Releases](https://github.com/AydenGroup/nitrobase/releases) 下载同一版本的 `docker-compose.prod.yml` 和 `.env.example`：

```bash
mkdir nitrobase && cd nitrobase
VERSION=0.3.0
BASE=https://github.com/AydenGroup/nitrobase/releases/download/v$VERSION
curl -fsSL -o compose.yaml "$BASE/docker-compose.prod.yml"
curl -fsSL -o .env "$BASE/env.example"

for key in ENCRYPTION_KEY SESSION_SECRET POSTGRES_PASSWORD; do
  sed -i.bak "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env
done
sed -i.bak "s|^NITROBASE_VERSION=.*|NITROBASE_VERSION=$VERSION|" .env
rm -f .env.bak && chmod 600 .env

# For pre-releases, enable pre-release update checks:
case "$VERSION" in *-*) echo "RELEASE_CHANNEL=prerelease" >> .env ;; esac

docker compose up -d
docker compose logs app | grep "Setup token"
```

## 方式 B：从本地 Git 源码构建

```bash
git clone https://github.com/AydenGroup/nitrobase.git && cd nitrobase
cp .env.example .env
for key in ENCRYPTION_KEY SESSION_SECRET POSTGRES_PASSWORD; do
  sed -i "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env
done
sed -i 's|^NITROBASE_IMAGE=.*|NITROBASE_IMAGE=nitrobase|; s|^NITROBASE_VERSION=.*|NITROBASE_VERSION=local|' .env
chmod 600 .env

docker compose -f docker-compose.prod.yml -f docker-compose.build.yml up -d --build
```

:::caution[请务必备份你的 ENCRYPTION_KEY]
将 `.env` 文件——尤其是其中的 `ENCRYPTION_KEY`——妥善保存在服务器外部的密码管理器中。一旦丢失 `ENCRYPTION_KEY`，已存储的凭据、SSH 密钥以及加密备份都将无法解密。
:::

## 核心环境变量

在 `src/config/server.ts` 中定义的任何运行时配置都可以写入 `.env` 文件（通过 `docker-compose.prod.yml` 中的 `env_file` 加载）。如果必填密钥缺失、长度不足 32 个字符，或仍为已知占位符，服务端将拒绝启动。

| 变量 | 是否必填 | 说明 |
| :--- | :--- | :--- |
| `DATABASE_URL` | **是** | PostgreSQL 连接字符串（在 `docker-compose.prod.yml` 中会自动基于 `POSTGRES_PASSWORD` 拼接）。 |
| `ENCRYPTION_KEY` | **是** | 至少 32 位随机字符。用于加密所有静态存储的密钥（AES-256-GCM + HKDF）。 |
| `ENCRYPTION_KEY_PREVIOUS` | 否 | 密钥轮换后保留的旧加密密钥列表，以逗号分隔（最新的在前），确保历史备份仍可恢复。 |
| `SESSION_SECRET` | **是** | 至少 32 位随机字符。用于封装签名会话 Cookie。 |
| `POSTGRES_PASSWORD` | **是*** | 供 `docker-compose.prod.yml` 中内置的 `postgres:16-alpine` 容器使用（建议使用十六进制随机字符串）。 |
| `NITROBASE_VERSION` | **是*** | 要运行的镜像标签（例如 `0.3.0`）。面板内升级时会自动更新该值。 |
| `NITROBASE_IMAGE` | 否 | 不含标签的面板镜像名称（默认 `ghcr.io/aydengroup/nitrobase`）。 |
| `PANEL_BIND` | 否 | 宿主机绑定地址与端口（默认 `0.0.0.0:3000`）。接入 HTTPS 后请设为 `127.0.0.1:3000`。 |
| `APP_URL` | 否 | 面板的公网访问 URL（例如 `https://panel.example.com`）。仅当该值以 `https://` 开头时，会话 Cookie 才会标记为 `Secure`。 |
| `TRUST_PROXY` | 否 | 当面板运行在 Traefik 或其他反向代理之后时设为 `true`，以便限流与审计日志能获取真实客户端 IP（`TRUSTED_PROXY_HOPS`，默认 `1`）。 |
| `ACME_EMAIL` | 否 | Let's Encrypt 注册邮箱（默认使用管理员邮箱）。 |
| `GITHUB_TOKEN` | 否 | 可选的 GitHub 令牌，用于在拉取模板版本列表时提升 API 速率限制。 |
| `SETUP_TOKEN` | 否 | 用于初始管理员注册或首次运行恢复的一次性令牌（至少 16 位字符）。若省略，Nitrobase 会自动生成并输出至日志。 |
| `RELEASE_CHANNEL` | 否 | 设为 `stable`（默认）或 `prerelease` 以接收测试版/预发布版的升级通知。 |

\* 使用 `docker-compose.prod.yml` 时为必填项。
