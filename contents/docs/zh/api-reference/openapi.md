---
title: OpenAPI 3.1 规范
description: 从 Nitrobase 的 Zod 路由注册表自动生成的 OpenAPI 3.1.0 Schema，适用于 SDK 生成与 API 客户端。
---

Nitrobase 直接基于经 Zod 校验的 API 路由注册表（`src/server/api/v1.ts`）自动生成 **OpenAPI 3.1.0** 文档：

```text
GET https://<your-panel>/api/v1/openapi.json
```

## Schema 包含的内容

- 全部 `/api/v1` 路径、HTTP 方法、`operationId` 及摘要说明。
- 从 Zod 转换而来的路径参数与请求体的精确 JSON Schema 定义（`z.toJSONSchema`）。
- Bearer 认证安全方案（`bearerFormat: "nbk_…"`）。
- 每个操作所需的权限元数据（`x-permission`）。
- 根据 `APP_URL` 自动填充的服务器 URL。

你可以将 `/api/v1/openapi.json` 导入 Postman、Insomnia、Bruno、Scalar，或配合 `openapi-typescript` 等代码生成工具来生成强类型的 API 客户端。
