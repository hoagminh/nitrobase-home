---
title: "未经验证的备份只是心理安慰：Nitrobase 0.3.0 如何在不触碰生产环境的前提下运行自动化 Restore Drills"
description: "每个备份面板看起来都令人安心，直到你真正需要恢复数据的那一天。一个绿色的……"
publishedAt: "2026-12-11"
author: "nitrobase"
category: "release"
tags:
  - "devops"
  - "backups"
  - "docker"
  - "postgres"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fpkqv58uf95jlzfpcez8y.png"
featured: false
draft: false
---

每个备份面板看起来都令人安心，直到你真正需要恢复数据的那一天。

一个绿色的 `backup succeeded` 徽章，只能证明有一个归档文件上传到了 S3、R2 或 B2。它**并不能**证明：

- 归档文件没有在流式传输中途被截断，
- 每个卷的 tar 包解压后文件数与总字节数完全吻合，或者
- SQL 转储文件能够干净地导入全新数据库容器，并且每张表的行数据都完整无缺。

在 **Nitrobase `0.3.0`** 中，我们推出了 **Automated Restore Drills（自动化恢复演练）**（`src/server/services/backup/drill.ts`、`inspect.ts` 与 `src/features/backups/drill.server.ts`，并配有端到端 Supabase 冒烟测试套件）。无论是按需触发还是定时执行，Nitrobase 都会下载一份真实备份，将其恢复到一个临时隔离副本中，对照归档本身逐一校验每个卷与数据库表，随后彻底销毁临时副本并记录结构化审计报告——全程完全不触碰线上生产应用。

以下五个工程细节，让自动化恢复演练足够安全，可以直接跑在生产服务器上。

## 1. 下载第一个字节之前先做磁盘空间预检

恢复演练引发故障最快的方式，就是在下载和解压数 GB 归档时把 VPS 磁盘撑爆。

启动前，Nitrobase 会同时针对暂存工作目录和 Docker 数据根目录（`docker info --format '{{.DockerRootDir}}'`，回退到 `/var/lib/docker`）执行 `freeSpaceCommand()`：

```sh
for p in "$workDir" "$dockerRoot"; do
  while [ ! -e "$p" ] && [ "$p" != / ]; do p=$(dirname -- "$p"); done
  df -Pk -- "$p" | awk 'NR == 2 { print $4 }' || exit 1
done
```

向上回溯到最近的已存在父目录，可以妥善处理尚未创建的暂存目录；`parseFreeSpace()` 则取所有被检查文件系统中的**最小**可用空间。Nitrobase 会在下载前检查 `estimatedNeed(archiveBytes * factor + headroomBytes)`，并在读取清单（manifest）获得精确的 `restoredBytes` 后再次校验。

## 2. 隔离临时副本——并把清理本身纳入校验

恢复演练会启动一个临时隐藏应用（`drill-filter.ts` 会将其排除在常规应用列表、公开路由和监控噪声之外），把备份恢复到其中，运行全部校验项，最后通过 `teardownApp()` 清除所有容器和卷。

连清理步骤本身在演练结果中都有独立的 `cleanup` 校验项——如果删除临时副本失败，演练会明确暴露该问题，而不会默默泄漏数 GB 的孤儿 Docker 卷。

## 3. 行级 PostgreSQL 校验，且绝不信任转储文本

把恢复出来的数据库与*线上*生产数据库做比对是一个典型的竞态条件：备份完成后的每一秒，生产表的行数都在变化。

相反，`src/server/services/backup/inspect.ts` 会将**恢复后数据库的系统目录（catalog）**直接与**转储文件自身的快照**进行比对：

1. **从转储文件中统计预期行数（流式 `awk`）：** 在一个只读、无网络的工具容器内，`POSTGRES_EXPECTED_SCRIPT` 会扫描 `COPY <table> (...) FROM stdin;` 数据块直到 `\.`（并追踪多数据库集群转储中的 `\connect` 切换），如果转储在未结束的 `COPY` 块中截断，则会输出 `U`。
2. **从恢复后的系统目录统计实际行数（十六进制编码名称）：** 我们不会用从转储文件中解析出的表名去拼接 SQL，而是由 `POSTGRES_COUNTS_SQL` 严格从 `pg_class` 枚举基础表（`relkind = 'r'`，排除 `pg_*` 和 `information_schema`），使用 `SELECT count(*) FROM ONLY %I.%I` 统计行数（避免继承父表和 TimescaleDB hypertable 与子分区重复计数），并将 `current_database()`、schema 和表名**十六进制编码**后返回：
   ```sql
   SELECT encode(convert_to(current_database(), 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(n.nspname, 'UTF8'), 'hex') || ' ' ||
          encode(convert_to(c.relname, 'UTF8'), 'hex') || ' ' ||
          (xpath('/row/c/text()', query_to_xml(
            format('SELECT count(*) AS c FROM ONLY %I.%I', n.nspname, c.relname),
            false, true, ''
          )))[1]::text
   FROM pg_class c ...
   ```
   十六进制编码保证了即使表名包含空格、引号或换行符，也绝不会破坏按行解析。对于集群级转储，`postgresActualScript("cluster")` 会遍历 `pg_database` OID，并使用 `\connect :"drill_db"` 安全切换数据库。
3. **只比对备份中真正包含的对象：** 容器镜像自身创建的表（如扩展或初始化脚本生成的表）会被忽略，绝不会触发误报。

## 4. 感知 Inode 的卷与路径校验（注意硬链接）

对于 Docker 卷和绑定的应用路径，`drill.ts` 会在一个无网络的临时工具容器中以**只读**方式同时挂载成员 tar 包和恢复后的目标目录，比对普通文件数和总字节数：

- **成员 tar 包（`TAR_STATS`）：** 统计普通文件（`-`）及其大小，将硬链接（`h`）计入文件数但**不**累加字节数（因为在磁盘上它们共享目标文件的 inode）。
- **恢复后目录（`TARGET_STATS`）：** 执行 `find /dst -type f -printf '%D:%i %s\n'`，并按 `<device>:<inode>` 对字节数去重（`!seen[$1]++ { bytes += $2 }`）。

如果没有 inode 去重，任何包含硬链接的卷（在 Git 对象、包缓存或存储层中非常常见）都会导致字节数校验误报失败。

## 5. 诚实的校验状态与有界报告

每次演练都会将校验结果以 `jsonb` 数组存储在 `backup_drills` 中，包含四种明确状态：`passed`、`warning`（例如数据库恢复时出现 SQL 报错）、`failed` 和 `skipped`（始终附带编码化的 `reason`——绝不静默通过）。

由于大型数据库可能包含数百张表，`capChecks()` 会将存储行控制在合理范围内，同时保证**所有**非表级校验（`archive`、`volume`、`path`、`database`、`cleanup`）以及所有失败/警告的表都被优先保留，之后才对通过的表进行截断，并附上一条 `DRILL_CHECKS_TRUNCATED` 汇总条目。

## 我的自动化恢复演练构建清单

- [ ] 下载归档前，同时检查暂存路径和 Docker `DockerRootDir` 的剩余磁盘空间
- [ ] 恢复到无公开路由的隔离临时副本，并将清理过程记录为显式的 `cleanup` 校验项
- [ ] 将恢复后的表行数与转储文件自身快照比对——绝不与持续变化的线上数据库比对
- [ ] 从数据库系统目录枚举表（绝不把转储文本插值到 SQL 中），在 PostgreSQL 中使用 `FROM ONLY`，并在 stdout 上对标识符做十六进制编码
- [ ] 比对 tar 归档与解压后的卷时，按 `<device>:<inode>` 对硬链接字节数去重

备份任务只能告诉你“你写出了一份归档”。而恢复演练，才能证明“灾难来临时你真的能把业务拉回来”。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
