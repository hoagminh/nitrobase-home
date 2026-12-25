---
title: 轮换 ENCRYPTION_KEY
description: 使用新的主密钥 ENCRYPTION_KEY 安全地重新加密 PostgreSQL 中存储的所有凭据与密钥。
---

由于 Nitrobase 中存储的所有敏感信息（SSH 密钥、服务器密码、应用环境变量、数据库凭据、备份目标密钥、Cloud Sync 令牌以及通知密钥）均由 `ENCRYPTION_KEY` 加密，若未先迁移数据库就直接修改 `.env`，将导致已存储的密钥无法解密。

请使用内置的 `scripts/rotate-encryption-key.ts` 脚本，以原子方式重新加密数据库中的所有密钥。

## 轮换步骤

1. **生成新的 32 字节密钥**（请妥善保存到你的密码管理器中）：
   ```bash
   openssl rand -hex 32
   ```

2. **停止面板容器**，确保轮换期间不会有新写入：
   ```bash
   cd /opt/nitrobase
   docker compose -f docker-compose.prod.yml stop app
   ```

3. **运行密钥轮换脚本**，将 `OLD_ENCRYPTION_KEY` 设为当前密钥，将 `ENCRYPTION_KEY` 设为新密钥：
   ```bash
   docker compose -f docker-compose.prod.yml run --rm \
     -e OLD_ENCRYPTION_KEY='<current-key>' \
     -e ENCRYPTION_KEY='<new-key>' \
     app bun scripts/rotate-encryption-key.ts
   ```

4. **更新 `.env` 文件：**
   - 将 `ENCRYPTION_KEY` 替换为新密钥。
   - 将旧密钥添加到 `ENCRYPTION_KEY_PREVIOUS`（多个密钥用逗号分隔，最新的排在最前），以确保轮换前创建的应用备份（`env.enc`）在过期前仍可正常解密和恢复：
     ```bash
     ENCRYPTION_KEY="<new-key>"
     ENCRYPTION_KEY_PREVIOUS="<current-key>"
     ```

5. **重新启动面板：**
   ```bash
   docker compose -f docker-compose.prod.yml up -d app
   ```

:::note[轮换前的面板自备份]
轮换之前生成的面板自备份归档（`.tar.gz.enc`）仍使用旧密钥加密。当你通过 `openssl` 手动解密或通过首次启动恢复（First-Run Restore）恢复较早的自备份时，请提供创建该备份时生效的旧密钥。
:::
