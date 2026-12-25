---
title: 自动化 Restore Drills（恢复演练）
description: 通过在隔离的临时副本中实际执行恢复并比对存储卷、目录与数据库行数，验证应用和数据库备份确实可恢复。
---

即使备份归档通过了校验和检查，在真正需要恢复时依然可能失败。**Restore Drills**（自 Nitrobase v0.3.0 引入）填补了这一空白：它会将备份实际恢复到一个隐藏的临时副本中，将恢复出的数据与归档内容进行比对，并在验证完成后自动清理该副本。

## 校验归档与 Restore Drill 的区别

- **Verify archive（校验归档）：** 下载 `.tar.zst` 归档文件，校验其 SHA-256 哈希并将每个成员与 `manifest.json` 核对。它只能证明归档文件完整无损，而无法保证其中的数据可以正常恢复。
- **Restore drill（恢复演练）：** 在应用所在服务器（或你选择的其他就绪服务器）上，沿用与 *Restore as a new app* 相同的恢复路径，将备份恢复到一个隐藏的临时副本中，比对恢复后的文件与数据库内容，记录每一项检测结果，并在结束后自动删除该临时副本。

## Restore Drill 的运行流程

1. **预检与磁盘空间检查：** 在下载归档前，Nitrobase 会检查目标服务器是否有足够的可用磁盘空间来容纳归档文件、解压成员以及恢复副本（`BACKUP_DRILL_SPACE_FACTOR`，默认 `4`，外加 `BACKUP_DRILL_HEADROOM_MB`，默认 `1024` MiB），并在获取实际解压大小后再次复核。
2. **隔离的临时副本：** 该副本会被标记为演练应用，因此在应用列表与扫描中保持隐藏；它仅锁定自身副本（不影响服务器上的其他任务运行），但在活跃期间会计入服务器容量限制。
3. **仅启动数据库：** 临时副本中只会启动数据库服务及其在 `depends_on` 中声明的依赖服务。应用的 Web、Worker 和 Cron 服务**绝不会启动**，因此副本不会发送任何邮件或 Webhook，线上应用也绝不会被停止、锁定或修改。
4. **比对检查：**
   - **存储卷与绑定目录：** 比对每个已备份存储卷和目录的文件数量与总字节大小。
   - **PostgreSQL：** 精确比对 SQL 转储中存在的每一张表的行数。
   - **MySQL / MariaDB：** 验证转储中的每一张表均已存在，且由转储填充的表包含数据行。
   - **SQLite、Redis/Valkey、MongoDB：** 执行恢复与加载，并报告为 *loaded, not compared*（这些引擎暂未实现行级比对）。
5. **自动清理与兜底巡检：** 检查一结束——即使演练失败或被取消——临时副本也会立即被删除。后台巡检任务还会清理因意外重启而残留的演练副本。如果某个临时副本无法删除，该次演练将被标记为 **failed** 并触发告警。

:::caution[数据库内置任务与限制]
- **数据库内部调度器：** 存储在数据库内部的定时任务（如 `pg_cron`、MySQL events）会随转储一起恢复，并可能在演练运行期间在临时副本内触发——建议将演练安排在业务低峰期。
- **外部存储卷：** 包含标记为 `external` 的 Docker 存储卷的备份会被恢复演练（以及 *Restore as a new app*）拒绝。
- **应用启动验证：** Restore Drills 用于验证数据恢复与完整性；目前尚不会启动应用的 Web 容器或针对恢复后的数据测试 HTTP 端点。
:::

## 手动演练与定时演练

- **按需演练：** 打开应用的 **Backups** 标签页（或 **Data → Backups**），展开某条备份的操作菜单，选择 **Run restore drill**（可选指定另一台就绪服务器；服务器本地目录备份将在存放该目录的服务器上运行）。
- **定时演练：** 在应用的备份计划旁启用演练计划。定时演练仅在应用的定时备份处于启用状态时运行，且受 `BACKUP_DRILL_MIN_INTERVAL_MINUTES`（默认 `1440` 分钟 / 1 天）的最短间隔限制。如果定时演练到期时 Nitrobase 处于离线状态，`BACKUP_DRILL_CATCH_UP`（默认 `true`）会在启动时补跑一次错过的演练。
- **结果与告警：** 每次演练都会记录其状态（`passed`、`warning` / *passed with warnings*、`failed` 或 `cancelled`）以及最多 `BACKUP_DRILL_MAX_CHECKS`（`500`）条单项检查记录。`backup.drill_failed` 默认发送通知——包括定时演练被拒绝的情况（例如服务器已被移除或应用变更为 Git 应用）——而 `backup.drill_passed` 可作为可选通知开启。

## 权限、REST API 与 MCP

恢复演练使用独立的权限 `backup.drill`（需要同时具备 `backup.view`、`app.view` 和 `app.deploy`；独立数据库还需 `database.manage`）。该权限默认授予 **Developer** 角色和 **AI agent (operator)** 令牌预设，同时保持 `backup.restore` 不对外开放给 API。

- `POST /api/v1/backups/{backupId}/drills`（`start_backup_drill`）— 启动一次演练（`{ serverId? }`）；返回 `{ drillId, deploymentId }`。
- `GET /api/v1/apps/{appId}/drills`（`list_backup_drills`）— 列出应用的恢复演练及检查摘要。
- `GET /api/v1/drills/{drillId}`（`get_backup_drill`）— 查看单次演练的完整分项检查结果（`archive`、`volume`、`path`、`database`、`table`、`cleanup`）。

## 环境变量

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `BACKUP_DRILL_MIN_INTERVAL_MINUTES` | `1440` | 定时恢复演练之间的最小间隔（分钟，默认 1 天）。 |
| `BACKUP_DRILL_SPACE_FACTOR` | `4` | 下载前所需可用磁盘空间相对归档大小的倍数。 |
| `BACKUP_DRILL_HEADROOM_MB` | `1024` | 满足演练空间需求后额外保留的可用磁盘余量（MiB）。 |
| `BACKUP_DRILL_MAX_CHECKS` | `500` | 单次演练最多保存的单项检查条数（超出部分将汇总）。 |
| `BACKUP_DRILL_CATCH_UP` | `true` | 当 Nitrobase 离线错过定时演练时，启动时自动补跑一次。 |
