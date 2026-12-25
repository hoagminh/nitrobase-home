---
title: "Nitrobase v0.3.0: Diễn tập khôi phục tự động & 68 công cụ MCP"
description: "Xác thực bản sao lưu PostgreSQL và Supabase có thể khôi phục thành công với Restore Drills cô lập, thông báo đa ngôn ngữ và bộ công cụ AI mở rộng."
publishedAt: "2026-12-17"
author: "nitrobase"
category: "release"
tags:
  - "v0.3.0"
  - "restore-drills"
  - "postgresql"
  - "mcp"
coverImage: "/uploads/blog-v0-3-0-cover.jpg"
featured: true
draft: false
---

Một bản sao lưu chưa từng được khôi phục thử chỉ là sự kỳ vọng. Trong **Nitrobase v0.3.0**, chúng tôi ra mắt **Automated Restore Drills** giúp bạn kiểm chứng toàn bộ quy trình khôi phục trong container cô lập trước khi sự cố thực sự xảy ra.

## Tại sao cần Automated Restore Drills?

Kiểm tra file backup truyền thống chỉ xác nhận file tồn tại. Restore Drill đi xa hơn nhiều:

1. Khởi tạo một container PostgreSQL tạm thời trên VPS của bạn.
2. Khôi phục bản sao lưu mã hóa mới nhất vào instance cô lập này.
3. Chạy kiểm tra tính toàn vẹn và khả năng kết nối của cơ sở dữ liệu.
4. Dọn dẹp container tạm và ghi nhận kết quả diễn tập.

:::tip[Không ảnh hưởng Production]
Restore Drill chạy hoàn toàn trong container và mạng Docker cô lập. Hệ thống PostgreSQL hoặc Supabase đang chạy thực tế không bị gián đoạn.
:::

## Kích hoạt Drill qua API

Bạn có thể lên lịch tự động trên dashboard hoặc gọi trực tiếp qua REST API:

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## 68 công cụ MCP & Thông báo đa ngôn ngữ

Nitrobase v0.3.0 nâng cấp MCP server tích hợp lên **68 công cụ**, cho phép AI agent kiểm tra trạng thái server, kích hoạt restore drill và quản lý ứng dụng an toàn theo phân quyền RBAC.

Ngoài ra, hệ thống thông báo đã hỗ trợ `NOTIFY_LOCALE` với 4 ngôn ngữ `en`, `vi`, `de`, và `fr`.

## Nâng cấp lên v0.3.0

Cập nhật Nitrobase chỉ với một lệnh:

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

Nếu bạn có góp ý hoặc câu hỏi, hãy tham gia [cộng đồng Discord](https://discord.gg/C6vPwEpNV7) hoặc xem [tài liệu Restore Drills](/vi/docs/backup-recovery/restore-drills).
