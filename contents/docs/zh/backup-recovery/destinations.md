---
title: 存储目标（S3、R2、B2 与本地目录）
description: 使用 rclone 配置异地备份存储目标，支持 Amazon S3、Cloudflare R2、Backblaze B2 及本地服务器目录。
---

Nitrobase 通过固定版本的 `rclone` 容器（`rclone/rclone:1.71.1`）上传和下载备份，同时支持异地对象存储与本地服务器目录。将备份存放在异地可以确保即使服务器彻底损坏，你依然能够完整恢复数据。

## 支持的存储目标驱动

| 驱动 | 说明 | 关键配置字段 |
| :--- | :--- | :--- |
| **Cloudflare R2** | 免出站流量费的 S3 兼容对象存储（推荐）。 | Cloudflare Account ID（32 位十六进制字符）、Bucket、Prefix（可选）、Access Key ID、Secret Access Key。 |
| **S3-compatible** | Amazon S3、MinIO、RustFS、Wasabi、DigitalOcean Spaces 及其他 S3 API 存储。 | Endpoint URL、Region（可选）、Bucket、Prefix、Access Key ID、Secret Access Key、Path-style URLs（默认开启）、私有/明文 HTTP 端点开关。 |
| **Backblaze B2** | Backblaze B2 原生 API。 | Bucket、Prefix（可选）、Application Key ID、Application Key。 |
| **Server folder (`local`)** | 应用所在服务器上位于 `BACKUP_LOCAL_ROOT`（默认 `/var/backups/nitrobase`）下的目录。 | 可选子目录路径。适合快速本地回滚，但服务器故障时会一并丢失——请搭配异地存储目标使用。 |

## 添加与测试存储目标

1. 导航至 **Data → Destinations → Add destination**（需要 `destination.manage` 权限）。
2. 选择驱动并填写凭据（所有敏感字段均使用 AES-256-GCM Format v3 静态加密存储）。
3. 对于 S3 兼容端点，默认强制要求使用公网主机的 HTTPS（SSRF 防护）；仅当目标为私有局域网/自托管 S3（例如内网中的 MinIO 或 RustFS）时，才启用 **Private or plain-HTTP endpoint**。
4. 点击 **Test** 对存储目标进行端到端验证：Nitrobase 会依次执行三项检测——**写入测试文件**、**读回校验**以及**删除测试文件**——并在失败时报告具体的错误类别（`auth`、`not_found`、`permission`、`network`、`tls`）。
