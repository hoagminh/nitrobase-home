---
title: "AWS SigV4 & Multipart an toàn nhị phân không phụ thuộc ngoài trong ~200 dòng TypeScript"
description: "Việc kéo @aws-sdk/client-s3 vào một control plane tự host chỉ để kiểm tra kết nối S3 bucket là..."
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

Việc kéo `@aws-sdk/client-s3` vào một control plane tự host chỉ để kiểm tra kết nối S3 bucket là một trong những quyết định về dependency âm thầm ngốn thêm hàng megabyte `node_modules`, làm chậm quá trình build Docker và kéo theo hàng loạt nhiễu chuỗi cung ứng (supply-chain) bắc cầu.

Trong **Nitrobase**, việc truyền tải object khối lượng lớn vốn đã đi qua `rclone`. Tất cả những gì control plane Node.js cần tự xử lý chỉ là:

1. Ký một request `ListBuckets` không có body để kiểm thử endpoint tương thích S3 (AWS S3, Cloudflare R2, MinIO, Backblaze B2).
2. Tạo và phân tích (parse) các payload `multipart/form-data` an toàn nhị phân khi giao tiếp với các API đồng bộ đám mây (như export và storage của Appwrite).

Thay vì cài đặt cả một SDK, Nitrobase triển khai cả hai tác vụ này trong hai module nhỏ, không phụ thuộc ngoài, chỉ sử dụng `node:crypto` và `Buffer`:

- [`src/server/services/cloud-sync/sigv4.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/sigv4.ts) (**97 dòng**)
- [`src/server/services/cloud-sync/multipart.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/multipart.ts) (**112 dòng**)

Dưới đây là những trường hợp biên tinh vi khiến các giao thức HTTP tự viết tưởng chừng "đơn giản" dễ gặp lỗi trên production — và cách ~200 dòng code này xử lý chúng gọn gàng.

---

## 1. AWS SigV4 trong 97 dòng (`sigv4.ts`)

Về mặt khái niệm, AWS Signature Version 4 khá thẳng thắn — băm canonical request, dựng chuỗi `StringToSign`, dẫn xuất khóa ký HMAC-SHA256 qua 4 bước rồi gắn header `Authorization` — nhưng có hai chi tiết nhỏ khiến hầu như mọi bản triển khai đầu tay đều vấp phải:

### Cạm bẫy A: `encodeURIComponent` không tuân thủ RFC 3986

Hàm `encodeURIComponent` của JavaScript bỏ sót không mã hóa các ký tự `!`, `'`, `(`, `)` và `*`. AWS SigV4 yêu cầu mã hóa phần trăm (percent-encoding) nghiêm ngặt theo chuẩn RFC 3986 cho các phân đoạn đường dẫn (path segment) và tham số truy vấn (query parameter), nếu không chữ ký sẽ thất bại với lỗi `SignatureDoesNotMatch` khi key hoặc tham số chứa các ký tự này:

```ts
const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
```

Các tham số truy vấn được mã hóa riêng lẻ và sắp xếp nhất quán theo key — và theo value nếu key bị lặp lại — trước khi nối bằng `&`.

### Cạm bẫy B: Dẫn xuất khóa ký và khả năng kiểm thử thời gian

`signS3Request()` dẫn xuất khóa ký qua bốn bước HMAC-SHA256 nối tiếp (`AWS4${secretAccessKey}` -> `day` -> `region` -> `"s3"` -> `"aws4_request"`), ký các header `host`, `x-amz-content-sha256` (giá trị SHA-256 của `""` đối với các request `GET`/`HEAD` không có body) và `x-amz-date`, đồng thời nhận thêm tham số tùy chọn `now?: Date` để unit test có thể kiểm chứng chữ ký chính xác mà không cần mock `Date` toàn cục:

```ts
const signingKey = hmac(
  hmac(
    hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region),
    service,
  ),
  "aws4_request",
);
```

Và vì phản hồi S3 XML duy nhất mà Nitrobase đọc trong luồng này là `ListBuckets`, `parseBucketNames()` trích xuất `<Bucket>...<Name>...</Name></Bucket>` chỉ trong 5 dòng — không cần bất kỳ thư viện XML parser nào.

---

## 2. `multipart/form-data` chuẩn RFC 7578 an toàn nhị phân trong 112 dòng (`multipart.ts`)

Khi di chuyển (migrate) hoặc xuất dữ liệu từ các nhà cung cấp đám mây, bạn thường phải vừa **gửi** request `multipart/form-data` vừa **phân tích** HTTP response dạng multipart chứa các khối dữ liệu nhị phân bất kỳ.

### Cạm bẫy A: Nối chuỗi làm hỏng dữ liệu nhị phân

Việc chuyển đổi `Buffer` sang chuỗi UTF-8 để nối các header `--boundary` sẽ âm thầm làm hỏng các byte không phải UTF-8 (`0xFF`, file tarball, tệp nén mã hóa, hình ảnh). `buildMultipart()` giữ toàn bộ dữ liệu dưới dạng các đoạn `Buffer` và ghép chúng bằng `Buffer.concat(chunks)`:

- **Kiểm tra boundary nghiêm ngặt:** Từ chối các boundary nằm ngoài tập ký tự cho phép của RFC 7578 và giới hạn độ dài 1–70 byte (`/^[A-Za-z0-9'()+_,./:=?-]{1,70}$/`).
- **Chống chèn header (`quoteParam`):** Loại bỏ `\r` và `\n` đồng thời escape `"` và `\` bên trong tham số `name` và `filename` của `Content-Disposition` để tên tệp không đáng tin cậy không thể chèn thêm header giả mạo.

### Cạm bẫy B: Phân tích multipart body trực tiếp trên các offset của `Buffer`

`parseMultipart(body: Buffer, boundary: string)` quét trực tiếp các offset của `Buffer` thô bằng `body.indexOf(delimiter)` thay vì giải mã toàn bộ payload thành văn bản:

1. Tìm `--${boundary}` và dừng lại gọn gàng khi thấy `--` theo ngay sau dấu phân cách.
2. Cắt phần header nằm giữa `\r\n` và `\r\n\r\n`, chỉ giải mã khối header thành UTF-8 và chuyển tên key của header về chữ thường.
3. Tìm mốc `\r\n--${boundary}` tiếp theo và trả về `body.subarray(headerEnd + 4, next)` như một lát cắt `Buffer` không sao chép (zero-copy) cho payload của phần đó.
4. Trích xuất cả tham số `Content-Disposition` có dấu ngoặc kép (`name="foo\"bar"`) lẫn không ngoặc kép (`name=foo`) thông qua `dispositionParam()`.

---

## Vì sao giữ mã nguồn gọn nhẹ lại mang lại hiệu quả

Không phải giao thức nào cũng cần một cây dependency nặng 20 MB:

- **Không phụ thuộc runtime bên ngoài** ở cả hai tệp (chỉ dùng `node:crypto` + `Buffer`).
- **Unit test nhất quán** nhờ truyền `now?: Date` vào `signS3Request()` và kiểm thử khứ hồi thuần `Buffer` (`buildMultipart` -> `parseMultipart`).
- **Phân định trách nhiệm rõ ràng:** Node.js đảm nhận các bước kiểm tra control plane nhẹ nhàng và đóng gói API; `rclone` xử lý việc truyền tải streaming dung lượng lớn.

Mã nguồn Nitrobase: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
