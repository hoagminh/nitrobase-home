---
title: "为什么仅靠正则表达式永远做不出安全的只读 SQL 控制台"
description: "几乎每个自托管管理面板最终都会加上一个带“只读”开关的“运行 SQL”标签页……"
publishedAt: "2026-11-25"
author: "nitrobase"
category: "engineering"
tags:
  - "postgres"
  - "mysql"
  - "security"
  - "devops"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fbcfb78tvodzelswjkzwf.png"
featured: false
draft: false
---

几乎每个自托管管理面板最终都会加上一个带**只读（Read-Only）**开关的“运行 SQL”标签页。

第一版原型几乎全都长一个样：去掉首尾空白，检查查询是不是以 `SELECT` 开头，然后通过管道塞进数据库容器里的 `psql` 或 `mysql`。

它能正常运转五分钟——直到有人发来下面任意一条语句：

```sql
-- 1. Client meta-command (runs a shell inside the container, not SQL)
\! id

-- 2. Transaction breakout
SELECT 1; COMMIT; DROP TABLE users;

-- 3. MySQL executable comment (looks like a comment, executes on the server)
/*!50000 DROP TABLE users */

-- 4. Postgres nested block comments & dollar quotes hiding semicolons
/* outer /* inner */ */ SELECT $$ ; $$; DELETE FROM sessions;
```

就算没人试图逃逸，在一张千万行大表上随手执行一句 `SELECT * FROM events`，也能把几个 GB 的数据一路流回控制平面，直接把面板打到 OOM 崩溃。

这就是 Nitrobase 中**数据库控制台**的设计出发点。

Nitrobase 刚刚发布，目前仍处于 **Beta** 阶段。它的控制台并不是为了替代完整的桌面端 SQL IDE。它的目标更聚焦：让你能够直接从浏览器查看生产环境的 PostgreSQL、MySQL 和 MariaDB 数据库，同时将只读安全强制落实在数据库引擎内部——而不仅仅依赖一段 JavaScript 解析器。

## 第一层：把 SQL 词法分析器当作护栏，绝不当作安全边界

在任何输入接触容器之前，Nitrobase 确实会先做一遍解析（`scanSql` 和 `checkConsoleSql`），使用的是感知方言的词法分析器，而不是简陋的 `.split(";")` 或 `^SELECT` 正则：

- **PostgreSQL 方言：** 支持嵌套块注释 `/* /* ... */ */`、美元符号引号字符串（`$$...$$` 与 `$tag$...$tag$`），以及 `E'...'` 反斜杠转义。
- **MySQL / MariaDB 方言：** 支持 `#` 行注释、反引号标识符，并识别服务端可执行注释（`/*! ... */` 以及 MariaDB 的 `/*M! ... */`）。
- **拦截客户端元命令：** 拒绝字符串与注释之外的任何反斜杠命令（`\!`、`\copy`、`\i`），并拦截 MySQL CLI 命令（`SYSTEM`、`SOURCE`、`TEE`、`PAGER`、`DELIMITER` 等）。
- **只读规则：** 在 Postgres 中拒绝事务控制语句（`BEGIN`、`COMMIT`、`ROLLBACK`、`SAVEPOINT`、`PREPARE`）以及会话/角色覆盖语句（`SET ROLE`、`SET SESSION AUTHORIZATION`、`SET TRANSACTION`、`SET default_transaction_read_only`）。在 MySQL/MariaDB 中，将语句限制在显式只读白名单内（`SELECT`、`SHOW`、`DESCRIBE`、`EXPLAIN`、`WITH`、`TABLE`、`VALUES`、`USE`），并禁止 `INTO OUTFILE` / `INTO DUMPFILE`。

既然词法分析器不是真正的安全边界，为什么还要费劲写一个完整的词法分析器？原因有两个：

1. **清晰即时的反馈：** 在拉起容器进程之前就能给出明确报错（例如针对未闭合的美元引号或 `mysql` 客户端命令返回具体错误码）。
2. **安全的审计日志（`maskSqlLiterals`）：** 写入日志前，所有字符串字面量和美元引号内容都会被替换为 `'…'`——因此即使在写入模式下执行 `ALTER ROLE app PASSWORD '...'`，明文凭据也绝不会泄露进审计历史。如果 SQL 根本无法完成分词（如引号未闭合），则采取故障关闭（fail closed）策略，将第一个引号之后的全部内容打码。

不过，任何解析器都可能存在边界漏洞——比如一个 `SELECT` 调用了带有副作用的易变函数（volatile function）。因此，真正的强制约束落在第二层。

## 第二层：在数据库引擎内部强制只读

当查询以只读模式运行时，Nitrobase **绝不会**以数据库超级用户或 root 账号登录。相反，每次部署后，它都会按引擎幂等地创建一个专用的最小权限角色（`nitrobase_console`）：

| 引擎 | 只读角色与隔离机制 | 事务与超时保护 |
|---|---|---|
| **PostgreSQL** | `nitrobase_console` 具备 `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`、`PASSWORD NULL`（禁止 TCP SCRAM 登录，仅限容器本地 Unix Socket）、`pg_read_all_data` + `pg_read_all_stats`，以及 `default_transaction_read_only = on` | 通过 `PGOPTIONS` 设置 `default_transaction_read_only=on` 与 `statement_timeout`；经由 `psql -c 'BEGIN' -c 'SET TRANSACTION READ ONLY' -c "SET LOCAL statement_timeout = ..." -c "$sql" -c 'ROLLBACK'` 执行 |
| **MySQL 8** | 通过 `--protocol=socket` 使用 `'nitrobase_console'@'localhost'`，启用 `SET PERSIST partial_revokes = ON`，执行 `GRANT SELECT, SHOW VIEW ON *.*`，再执行 `REVOKE SELECT, SHOW VIEW ON mysql.*`（无法读取 `mysql.user` 密码哈希） | `SET SESSION TRANSACTION READ ONLY`、`SET SESSION max_execution_time`、`START TRANSACTION READ ONLY`，最后以 `ROLLBACK` 结束 |
| **MariaDB** | 通过 `--protocol=socket` 使用 `'nitrobase_console'@'localhost'`（因 MariaDB 不支持 `partial_revokes`，Nitrobase 会在每次只读运行前按库刷新 `SELECT, SHOW VIEW` 授权，并排除 `mysql`、`information_schema`、`performance_schema`、`sys`） | `SET SESSION TRANSACTION READ ONLY`、`SET SESSION max_statement_time`、`START TRANSACTION READ ONLY`，最后以 `ROLLBACK` 结束 |

这里有两个看似不起眼、实则非常关键的细节：

1. **通过 `psql -c "$sql"` 传入 SQL（从 `stdin` 读取，绝不走 argv）：** 由于 `psql` 在 `-c` 内部绝不会解释反斜杠元命令，哪怕某条反斜杠意外绕过了前置校验，`\! sh` 也只会被当作非法 SQL 拒绝，而不会拉起 shell。同时，从 `stdin` 读取 SQL 能避免查询语句和密码暴露在宿主机的 `ps` 输出中（`MYSQL_PWD` 同样通过容器内环境变量传入，绝不作为 `-p` 参数传递）。
2. **封死 `mysql.*` 与 TCP 登录：** 一个拥有 `SELECT ON *.*` 的“只读”MySQL 用户，如果不显式收回 `mysql.*` 权限，依然可以读出 `mysql.user` 里的密码哈希。而给 Postgres 的 `nitrobase_console` 设置 `PASSWORD NULL`，则保证了它永远无法通过 TCP 认证——只能通过 `docker exec` 走本地 Unix Socket 访问。

## 第三层：在容器**内部**截断 stdout 与 stderr

阻止写入只解决了一半问题；防止巨型查询把控制平面打爆，是另一半问题。

如果你放任 `docker exec` 不受限制地输出，等数据传回 Node.js 后再截断，数据库客户端依然会把整张表读出来、序列化并通过 SSH 塞进内存。相反，Nitrobase 在容器内部用一个轻量的 POSIX `sh` 管道包裹了数据库客户端：

```text
docker exec -i <container> sh -c '...'
   │
   ├── stdout ──► head -c <maxBytes> ──► triggers SIGPIPE (stops DB client early)
   │                ▲
   │                └── appends "\n__nitrobase_exit_<nonce>__:<exitCode>" via FD 4
   │
   └── stderr ──► tail -c <maxErrorBytes> ──► drains NOTICE floods, keeps final ERROR
```

仔细看看这套文件描述符重定向带来了什么：

- **对 stdout 使用 `head -c`：** 一旦达到字节上限就立刻停止读取，并向 `psql` 或 `mysql` 发送 `SIGPIPE`，让失控的 `SELECT *` 在容器内部当场终止。
- **对 stderr 使用 `tail -c`：** 持续排空刷屏的 `NOTICE` 日志而不占面板内存，同时保留包含真正 `ERROR:` 信息的**末尾**字节。
- **每次运行独有的随机十六进制 nonce 标记（`__nitrobase_exit_<nonce>__:<status>`）：** 紧跟在客户端输出之后写入 stdout。查询结果无法伪造它；如果 `head -c` 在标记到达之前就截断了 stdout，Nitrobase 会立刻发现标记缺失并将结果标为已截断（同时 Node 侧还有第二层字节上限收集器兜底）。

针对 MySQL/MariaDB 的多语句脚本，Nitrobase 也在最后一条语句前使用了同样的 nonce 技巧（`SELECT '__nitrobase_result_<nonce>__' AS ...`），让解析器能干净地把最后一个结果集与前面语句的输出隔离开来。

## 这套设计仍然无法解决什么

只读事务和字节上限保护了数据完整性与面板内存，但无法完全防住数据库 CPU 或 I/O 飙升。一条没有索引的 `CROSS JOIN` 在触发 `statement_timeout` 或 `max_execution_time` 之前，依然会吃满 CPU。

此外，当用户显式将控制台切换至**写入模式（Write mode）**时，Nitrobase 会以数据库的主超级用户/root 账号连接——此时安全网是有意关闭的，依赖的是显式模式确认与字面量脱敏审计日志，而不是查询语句限制。

## 构建浏览器 SQL 控制台的检查清单

- 绝不要把正则表达式或 `.split(";")` 当作只读安全边界
- 拦截客户端元命令（`psql` 的 `\!`、`mysql` 的 `SYSTEM`/`SOURCE`），避免在 CLI argv 中传递原始 SQL 或密码
- 在专用的最小权限数据库角色下执行只读查询，并置于带服务端语句超时的 `READ ONLY` 事务中
- 禁止只读角色读取系统凭据表（`mysql.*`），并在可行时锁定为仅限本地 Socket 访问
- 在容器**内部**限制 stdout（`head -c` + `SIGPIPE`）和 stderr（`tail -c`），并用每次运行唯一的 nonce 标记准确检测截断
- 写入审计日志前对字符串字面量进行脱敏（遇到格式错误的 SQL 时执行故障关闭）

正则检查的只是查询**看起来像什么**；在容器内部强制落实角色、事务和流式上限，控制的才是它**真正能做什么**。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
