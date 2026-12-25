---
title: "约 200 行 TypeScript 实现零依赖 AWS SigV4 与二进制安全 Multipart"
description: "仅仅为了验证一个 S3 存储桶连接，就把 @aws-sdk/client-s3 拉进自托管控制平面……"
publishedAt: "2026-12-15"
author: "nitrobase"
category: "engineering"
tags:
  - "typescript"
  - "node"
  - "security"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Flg5w4xh877bn1frc35pk.png"
featured: false
draft: false
---

仅仅为了验证一个 S3 存储桶连接，就把 `@aws-sdk/client-s3` 拉进自托管控制平面，会多出好几 MB 的 `node_modules`、拖慢 Docker 构建速度，还会引入一大堆传递依赖的供应链噪音。

在 Nitrobase 中，大批量对象传输本来就由 `rclone` 负责。Node.js 控制平面自己真正需要做的只有两件事：

1. 签名一个无请求体的 `ListBuckets` 请求，用于测试 S3 兼容端点（AWS S3、Cloudflare R2、MinIO、Backblaze B2）。
2. 在对接云端同步 API（例如 Appwrite 导出与存储）时，构造并解析二进制安全的 `multipart/form-data` 载荷。

Nitrobase 没有安装任何 SDK，而是仅靠 `node:crypto` 和 `Buffer`，用两个小巧的零依赖模块实现了这两项能力：

- [`src/server/services/cloud-sync/sigv4.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/sigv4.ts)（97 行）
- [`src/server/services/cloud-sync/multipart.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/multipart.ts)（112 行）

下面记录了手写 HTTP 协议实现在生产环境中最容易踩中的边界陷阱，以及这约 200 行代码是如何一一化解的。

---

## 1. 97 行实现 AWS SigV4（`sigv4.ts`）

AWS Signature Version 4 在概念上非常直接（对规范请求做哈希、拼出 `StringToSign`、通过四步 HMAC-SHA256 派生签名密钥，最后附上 `Authorization` 请求头），但有两个细节几乎会绊倒每一个初次实现者：

### 陷阱 A：`encodeURIComponent` 不符合 RFC 3986

JavaScript 的 `encodeURIComponent` 不会编码 `!`、`'`、`(`、`)` 和 `*`。而 AWS SigV4 要求对路径段和查询参数严格执行 RFC 3986 百分号编码，否则只要键名或参数里包含这些字符，签名就会报错 `SignatureDoesNotMatch`：

```ts
const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
```

所有查询参数都会先逐个编码，再按键名（键名重复时按值）进行确定性排序，最后用 `&` 拼接。

### 陷阱 B：签名密钥派生与可测试时钟

`signS3Request()` 通过四级链式 HMAC-SHA256（`AWS4${secretAccessKey}` -> `day` -> `region` -> `"s3"` -> `"aws4_request"`）派生签名密钥，对 `host`、`x-amz-content-sha256`（无请求体的 `GET`/`HEAD` 请求使用 `""` 的 SHA-256）以及 `x-amz-date` 进行签名，并接受一个可选的 `now?: Date` 参数，让单元测试无需 mock 全局 `Date` 就能断言精确的签名结果：

```ts
const signingKey = hmac(
  hmac(
    hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region),
    service,
  ),
  "aws4_request",
);
```

由于 Nitrobase 在这条路径上唯一需要读取的 S3 XML 响应就是 `ListBuckets`，`parseBucketNames()` 只用 5 行代码就提取出了 `<Bucket>...<Name>...</Name></Bucket>`，完全不需要引入 XML 解析库。

---

## 2. 112 行实现二进制安全 RFC 7578 `multipart/form-data`（`multipart.ts`）

从云服务商迁移或导出数据时，你往往既要发送 `multipart/form-data` 请求，又要解析包含任意二进制块的多段 HTTP 响应。

### 陷阱 A：字符串拼接会破坏二进制分片

把 `Buffer` 转成 UTF-8 字符串去拼接 `--boundary` 头部，会静默破坏非 UTF-8 字节（`0xFF`、tar 包、加密归档、图片）。`buildMultipart()` 全程以 `Buffer` 块操作，最后用 `Buffer.concat(chunks)` 合并：

- **严格的 boundary 校验：** 拒绝超出 RFC 7578 允许字符集及 1–70 字节长度限制的 boundary（`/^[A-Za-z0-9'()+_,./:=?-]{1,70}$/`）。
- **请求头注入防护（`quoteParam`）：** 剥离 `Content-Disposition` 中 `name` 和 `filename` 参数里的 `\r` 和 `\n`，并转义 `"` 和 `\`，防止不受信任的文件名注入额外 HTTP 头。

### 陷阱 B：直接在 `Buffer` 偏移量上解析 multipart 请求体

`parseMultipart(body: Buffer, boundary: string)` 直接使用 `body.indexOf(delimiter)` 扫描原始 `Buffer` 偏移，而不是把整个载荷解码成文本：

1. 查找 `--${boundary}`，并在分隔符后紧跟 `--` 时停止。
2. 切出 `\r\n` 与 `\r\n\r\n` 之间的头部片段，仅将头部块按 UTF-8 解码并将头名转为小写。
3. 查找下一个 `\r\n--${boundary}` 标记，以零拷贝 `Buffer` 切片 `body.subarray(headerEnd + 4, next)` 返回该分片的载荷。
4. 通过 `dispositionParam()` 同时提取带引号（`name="foo\"bar"`）和无引号（`name=foo`）的 `Content-Disposition` 参数。

---

## 为什么保持精简物有所值

并不是每个协议都需要背上一棵 20 MB 的依赖树：

- **零外部运行时依赖：** 两个文件均只依赖 `node:crypto` 与 `Buffer`。
- **确定性单元测试：** 借助 `signS3Request()` 中注入的 `now?: Date` 以及纯 `Buffer` 往返测试（`buildMultipart` -> `parseMultipart`）。
- **职责边界清晰：** Node.js 负责轻量级的控制平面校验与 API 封包，`rclone` 负责繁重的流式传输。

Nitrobase 源码：[https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
