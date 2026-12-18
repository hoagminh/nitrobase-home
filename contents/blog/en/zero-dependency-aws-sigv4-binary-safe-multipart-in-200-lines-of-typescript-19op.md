---
title: "Zero-Dependency AWS SigV4 & Binary-Safe Multipart in ~200 Lines of TypeScript"
description: "Pulling @aws-sdk/client-s3 into a self-hosted control plane just to verify an S3 bucket connection is..."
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

Pulling `@aws-sdk/client-s3` into a self-hosted control plane just to verify an S3 bucket connection is one of those dependency decisions that quietly costs you megabytes of `node_modules`, slower Docker builds, and transitive supply-chain noise.

In **Nitrobase**, bulk object transfers already go through `rclone`. All the Node.js control plane needs to do on its own is:

1. Sign one bodyless `ListBuckets` request to test an S3-compatible endpoint (AWS S3, Cloudflare R2, MinIO, Backblaze B2).
2. Build and parse binary-safe `multipart/form-data` payloads when talking to cloud-sync APIs (such as Appwrite exports and storage).

Instead of installing an SDK, Nitrobase implements both in two small, zero-dependency modules using only `node:crypto` and `Buffer`:

- [`src/server/services/cloud-sync/sigv4.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/sigv4.ts) (**97 lines**)
- [`src/server/services/cloud-sync/multipart.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/multipart.ts) (**112 lines**)

Here are the subtle edge cases that make "simple" hand-rolled HTTP protocols fail in productionâ€”and how those ~200 lines handle them cleanly.

---

## 1. AWS SigV4 in 97 lines (`sigv4.ts`)

AWS Signature Version 4 is straightforward conceptuallyâ€”hash the canonical request, build a `StringToSign`, derive a 4-step HMAC-SHA256 signing key, and attach the `Authorization` headerâ€”but two details trip up almost every first implementation:

### Trap A: `encodeURIComponent` is not RFC 3986 compliant

JavaScript's `encodeURIComponent` leaves `!`, `'`, `(`, `)`, and `*` unencoded. AWS SigV4 requires strict RFC 3986 percent-encoding for path segments and query parameters, or signatures fail with `SignatureDoesNotMatch` on keys or parameters containing those characters:

```ts
const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
```

Query parameters are encoded individually and sorted deterministically by keyâ€”and by value when keys repeatâ€”before joining with `&`.

### Trap B: Signing key derivation and testable clocks

`signS3Request()` derives the signing key through four chained HMAC-SHA256 steps (`AWS4${secretAccessKey}` -> `day` -> `region` -> `"s3"` -> `"aws4_request"`), signs `host`, `x-amz-content-sha256` (the SHA-256 of `""` for bodyless `GET`/`HEAD` requests), and `x-amz-date`, and accepts an optional `now?: Date` parameter so unit tests can assert exact signatures without mocking global `Date`:

```ts
const signingKey = hmac(
  hmac(
    hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region),
    service,
  ),
  "aws4_request",
);
```

And because the only S3 XML response Nitrobase reads in this path is `ListBuckets`, `parseBucketNames()` extracts `<Bucket>...<Name>...</Name></Bucket>` in 5 linesâ€”no XML parser dependency required.

---

## 2. Binary-safe RFC 7578 `multipart/form-data` in 112 lines (`multipart.ts`)

When migrating or exporting data from cloud providers, you often have to both **send** `multipart/form-data` requests and **parse** multipart HTTP responses containing arbitrary binary blobs.

### Trap A: String concatenation corrupts binary parts

Converting a `Buffer` to a UTF-8 string to concatenate `--boundary` headers silently corrupts non-UTF-8 bytes (`0xFF`, tarballs, encrypted archives, images). `buildMultipart()` keeps everything in `Buffer` chunks and joins them with `Buffer.concat(chunks)`:

- **Strict boundary validation:** Rejects boundaries outside RFC 7578's allowed character set and 1â€“70 byte length (`/^[A-Za-z0-9'()+_,./:=?-]{1,70}$/`).
- **Header injection guard (`quoteParam`):** Strips `\r` and `\n` and escapes `"` and `\` inside `Content-Disposition` `name` and `filename` parameters so untrusted filenames cannot inject extra headers.

### Trap B: Parsing multipart bodies directly on `Buffer` offsets

`parseMultipart(body: Buffer, boundary: string)` scans raw `Buffer` offsets with `body.indexOf(delimiter)` instead of decoding the whole payload as text:

1. Finds `--${boundary}` and stops cleanly when `--` immediately follows the delimiter.
2. Slices headers between `\r\n` and `\r\n\r\n`, decoding only the header block as UTF-8 and lowercasing header keys.
3. Finds the next `\r\n--${boundary}` marker and returns `body.subarray(headerEnd + 4, next)` as a zero-copy `Buffer` slice for the part payload.
4. Extracts both quoted (`name="foo\"bar"`) and bare (`name=foo`) `Content-Disposition` parameters via `dispositionParam()`.

---

## Why keeping this small pays off

Not every protocol needs a 20 MB dependency tree:

- **Zero external runtime dependencies** across both files (`node:crypto` + `Buffer` only).
- **Deterministic unit testing** via injected `now?: Date` in `signS3Request()` and pure `Buffer` round-trips (`buildMultipart` -> `parseMultipart`).
- **Clear boundary of responsibility:** Node.js handles lightweight control-plane checks and API framing; `rclone` handles heavy streaming transfers.

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
