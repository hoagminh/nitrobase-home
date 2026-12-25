---
title: 监控、日志与网页终端
description: 实时服务器与容器遥测、指标聚合、内置告警规则、实时日志流以及基于 xterm.js 的网页终端。
---

Nitrobase 直接通过 SSH 或本地宿主机执行采集服务器与容器遥测数据，无需部署外部 Prometheus、Grafana 或宿主机 Agent。

## 服务器与容器监控

- **采集循环：** 每 `15s`（`MONITORING_INTERVAL_MS`，可通过 `MONITORING_ENABLED=true` 开关）轮询所有处于 Ready 状态的服务器，采集 CPU、平均负载、内存、Swap、磁盘使用率、网络 I/O 以及各容器的资源统计与状态。
- **数据保留与聚合：** 原始采样数据保留 `24` 小时（`METRICS_RAW_RETENTION_HOURS`），并按 `5` 分钟粒度聚合保存 `7` 天（`METRICS_ROLLUP_RETENTION_DAYS`），用于驱动 `1h`、`24h` 和 `7d` 历史图表。
- **内置告警规则：**
  - **磁盘使用率：** 达到 `85%`（`ALERT_DISK_PERCENT`）时触发告警，降至 `80%` 以下（`ALERT_HYSTERESIS_PERCENT=5`）自动恢复。
  - **内存使用率：** 达到 `90%`（`ALERT_MEMORY_PERCENT`）时触发告警，降至 `85%` 以下自动恢复。
  - **重启循环：** 容器在 `10` 分钟内重启 `3` 次时触发告警（`ALERT_RESTART_LOOP_COUNT`、`ALERT_RESTART_LOOP_WINDOW_MINUTES`）。
  - **OOM 终止与服务停止：** 直接通过容器状态巡检自动发现。
  - **服务器不可达：** 连续 `3` 个采集周期失败后触发告警（`ALERT_UNREACHABLE_FAILURES`）。
  - **代理网络自愈：** 自动修复脱离 `nitrobase-network` 的容器；若连续修复 `3` 次仍失败（`NETWORK_REPAIR_MAX_ATTEMPTS`），则触发 `network_flap` 告警。

## 实时容器日志

你可以在浏览器中实时流式查看容器的 stdout/stderr（`/api/apps/<appId>/logs`），也可以通过 REST API 或 MCP Server 获取脱敏后的末尾日志（`POST /api/v1/apps/{appId}/logs`）。所有敏感密钥值在离开服务器前都会自动脱敏处理。每位用户最多支持同时打开 `4` 个并发日志流（`APP_LOG_STREAMS_PER_USER`）。

## 交互式网页终端

通过 WebSockets 直接在浏览器中打开由 **xterm.js** 驱动的完整交互式 PTY 终端：

- **服务器终端**（需要 `server.terminal` 权限）：直接在托管 VPS 或 Localhost 上获得 Shell 访问。
- **容器终端**（需要 `app.terminal` 权限）：在任意运行中的应用容器内打开交互式 `docker exec` Shell。
- **安全机制：** 终端会话每 `30s` 重新校验一次登录态（`SESSION_REVALIDATE_INTERVAL_MS`），用户会话被吊销时会立即断开；闲置 `30` 分钟后自动断开（`TERMINAL_IDLE_TIMEOUT_MS`），且所有操作均记录在审计日志中。
