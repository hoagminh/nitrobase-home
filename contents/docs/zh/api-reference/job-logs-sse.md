---
title: 实时任务日志流（SSE）
description: 通过 Server-Sent Events（SSE）实时流式传输部署、构建与备份日志，并支持基于 Last-Event-ID 的断点续传。
---

部署、重新部署、启动、停止、重启、创建应用和备份等变更类端点会立即返回一个任务 ID（`deploymentId`）。你可以轮询 `GET /api/v1/jobs/{jobId}`，或通过 **Server-Sent Events（SSE）** 实时流式接收日志。

## 端点

```http
GET /api/v1/jobs/{jobId}/stream
Authorization: Bearer nbk_...
Accept: text/event-stream
```

需要 `server.view` 权限。

## 使用 `curl` 的示例

```bash
curl -N -H "Authorization: Bearer $TOKEN" \
  https://panel.example.com/api/v1/jobs/<jobId>/stream
```

## 事件流行为

- **`log` 事件：** 随着任务日志行产生实时推送（内存中最多缓冲 `JOB_MEMORY_LINES=2000` 行，并按批次刷新写入 PostgreSQL）。
- **`complete` 事件：** 任务结束（成功、失败或已取消）后发送一次，随后关闭连接流。
- **心跳保活：** 每 `15s`（`SSE_HEARTBEAT_MS`）发送一次保活心跳，防止在长时间拉取镜像或构建期间反向代理关闭空闲连接。
- **断点续传：** 重连时传入 `Last-Event-ID` 请求头，即可从上次收到的日志行继续接收，不会遗漏任何输出。
