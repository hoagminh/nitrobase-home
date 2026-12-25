---
title: 独立数据库
description: 部署并管理 PostgreSQL、MySQL、MariaDB、Valkey 和 MongoDB，内置网页控制台、连接字符串和私有应用关联。
---

在 **Data → Databases** 中，Nitrobase 支持使用官方 Docker 镜像部署独立数据库实例，并内置自动备份、浏览器内查询控制台以及私有应用关联功能。

## 支持的数据库引擎

| 引擎 | 默认版本 | 可用版本 | 默认端口 | 控制台 | 用户 / 数据库管理 | 原地升级策略 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **PostgreSQL** | `18.6` | `18.6`, `17.11`, `16.15`, `15.19`, `14.24` | `5432` | SQL (`psql`) | 支持（含数据库所有者） | 主版本内补丁升级（`redeploy` 回滚） |
| **MySQL** | `8.4.11` | `8.4.11`, `9.7.2` | `3306` | SQL (`mysql`) | 支持 | 主版本内补丁升级（`redeploy` 回滚） |
| **MariaDB** | `11.8.9` | `11.8.9`, `11.4.13`, `10.11.19` | `3306` | SQL (`mariadb`) | 支持 | 向前升级（`restore` 回滚） |
| **Valkey** | `9.1.2` | `9.1.2`, `9.0.6`, `8.1.10` | `6379` | Redis (`valkey-cli`) | 单一密码 | 向前升级（`restore` 回滚） |
| **MongoDB** | `8.0.32` | `8.0.32`, `9.0.2` | `27017` | JSON (`mongosh`) | 默认用户/数据库 | 主版本内补丁升级（`redeploy` 回滚） |

:::note[默认网络隔离]
独立数据库默认**不会**通过 Traefik 路由，而是运行在 Docker 的 `internal` 内部网络中。如果需要外部访问，请在 **Settings → Published ports** 中显式启用宿主机端口映射（或通过 SSH 隧道连接）。
:::

## 将数据库关联到应用

无需将数据库端口暴露到公网，你可以直接把数据库关联到同一台服务器上的任意应用：

1. 打开数据库详情页并切换到 **Links** 标签页（或在应用设置中发起关联）。
2. Nitrobase 会创建一个隔离的桥接网络（`nitrobase-link-<id>`），并仅按容器名称将数据库容器与已关联应用的容器接入该网络（因此名为 `db` 的数据库绝不会与应用自身的 `db` 服务发生名称冲突）。
3. Nitrobase 会自动注入连接环境变量——默认注入连接 URL（`DATABASE_URL`、`REDIS_URL` 或 `MONGODB_URL`），也可按需注入拆分后的独立变量（`PGHOST`/`PGPORT` 等、`MYSQL_*`、`REDIS_*`、`MONGODB_*`）。
4. 对于支持用户管理的引擎（PostgreSQL、MySQL、MariaDB），你可以使用专用的最小权限账号或主账号进行关联（需要 `database.write` 权限）。

## 内置网页控制台

每个数据库都在仪表盘中内置了带审计记录的网页控制台：

- **SQL 控制台（PostgreSQL / MySQL / MariaDB）：** 默认以只读模式运行在 `READ ONLY` 事务中，配备 15 秒语句超时（`DATABASE_CONSOLE_TIMEOUT_MS`）和 500 行返回上限（`DATABASE_CONSOLE_MAX_ROWS`）。执行写语句需要 `database.write` 权限。
- **命令控制台（Valkey / MongoDB）：** 每次执行单条命令或单个 JSON 命令文档（Valkey 只读模式下使用 `SCAN` 替代 `KEYS`）。
- **速率与并发限制：** 每个成员/令牌最多允许 2 个并发控制台执行，且每分钟最多 60 次。

## 备份与升级

每种引擎均采用各自原生的一致性备份策略（`postgres` 集群转储、`mysql`、`mariadb`、`redis` RDB 快照、`mongodb` 归档）。引擎与版本以 `<engine>@<tag>` 格式保存（例如 `postgres@18.6`），确保备份、恢复、克隆和跨服务器迁移都能精确保留原始版本。
