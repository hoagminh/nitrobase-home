---
title: 团队与基于角色的访问控制（RBAC）
description: 了解 Nitrobase 中的多租户团队、权限模型、角色层级、实例管理员与邀请链接。
---

Nitrobase 原生支持多租户架构。每台服务器、SSH 密钥、应用、独立数据库、备份目标、通知渠道以及 API 令牌都归属于某个**团队（Team）**。

## 团队角色

角色定义在 `src/config/permissions.ts` 中，并按层级划分权限（高权限成员可管理低权限成员；管理员无法降级所有者，且每个团队始终至少保留一名所有者）：

| 角色 | 权限等级 | 能力范围 |
| :--- | :---: | :--- |
| **Owner（所有者）** | 40 | 拥有全部团队权限，包括重命名/删除团队（`team.manage`）以及管理其他所有者。 |
| **Admin（管理员）** | 30 | 拥有除删除/重命名团队（`team.manage`）及管理所有者之外的所有团队权限。可管理服务器、SSH 密钥、成员、API 令牌、备份目标和通知渠道。 |
| **Developer（开发者）** | 20 | 部署、重新部署、启动/停止/重启应用；编辑和查看应用环境变量/密钥；打开容器终端；执行 SQL 与管理数据库（`database.manage`、`database.write`、`database.credentials.reveal`）；管理域名、Git 源码、定时任务与更新策略；创建、恢复、运行 Restore Drills（`backup.drill`）和下载备份；查看审计日志。**无法**管理服务器、SSH 密钥、备份目标、通知渠道、团队成员，也无法删除或迁移应用。 |
| **Viewer（只读成员）** | 10 | 仅拥有只读访问权限（`team.view`、`server.view`、`ssh_key.view`、`app.view`、`database.view`、`backup.view`、`monitoring.view`、`cloud_connection.view`）。所有密钥与凭据均保持隐藏。 |

## 实例管理员

在首次运行配置中创建的第一个账号为**实例管理员（Instance Administrator）**。实例级权限（`instance.manage`）绝不会通过团队角色授予，仅专属于实例管理员，涵盖以下操作：

- **Settings → Instance：** 配置面板域名、HTTPS 以及面板内 Nitrobase 升级。
- **Nitrobase 自备份：** 创建并下载加密的面板数据库备份。
- **团队创建：** 由 `TEAM_CREATION` 控制（默认为 `admins`，设为 `everyone` 则允许任意用户创建新团队）。

## 邀请团队成员

1. 打开 **Settings → Team**，选择目标角色并生成邀请链接。
2. 邀请链接将在 `INVITE_TTL_HOURS`（默认 **72 小时**）后自动过期。
3. 将邀请 URL 分享给团队成员（如果已配置 `APP_URL`，系统会生成完整的绝对 URL）。
4. 所有团队操作——包括发送邀请、变更角色和查看密钥——都会被记录在**审计日志（Audit Log）**中。
