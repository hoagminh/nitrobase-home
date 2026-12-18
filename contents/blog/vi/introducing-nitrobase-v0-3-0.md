---
title: "Nitrobase v0.3.0: Diá»…n táº­p khÃ´i phá»¥c tá»± Ä‘á»™ng & 68 cÃ´ng cá»¥ MCP"
description: "XÃ¡c thá»±c báº£n sao lÆ°u PostgreSQL vÃ  Supabase cÃ³ thá»ƒ khÃ´i phá»¥c thÃ nh cÃ´ng vá»›i Restore Drills cÃ´ láº­p, thÃ´ng bÃ¡o Ä‘a ngÃ´n ngá»¯ vÃ  bá»™ cÃ´ng cá»¥ AI má»Ÿ rá»™ng."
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

Má»™t báº£n sao lÆ°u chÆ°a tá»«ng Ä‘Æ°á»£c khÃ´i phá»¥c thá»­ chá»‰ lÃ  sá»± ká»³ vá»ng. Trong **Nitrobase v0.3.0**, chÃºng tÃ´i ra máº¯t **Automated Restore Drills** giÃºp báº¡n kiá»ƒm chá»©ng toÃ n bá»™ quy trÃ¬nh khÃ´i phá»¥c trong container cÃ´ láº­p trÆ°á»›c khi sá»± cá»‘ thá»±c sá»± xáº£y ra.

## Táº¡i sao cáº§n Automated Restore Drills?

Kiá»ƒm tra file backup truyá»n thá»‘ng chá»‰ xÃ¡c nháº­n file tá»“n táº¡i. Restore Drill Ä‘i xa hÆ¡n nhiá»u:

1. Khá»Ÿi táº¡o má»™t container PostgreSQL táº¡m thá»i trÃªn VPS cá»§a báº¡n.
2. KhÃ´i phá»¥c báº£n sao lÆ°u mÃ£ hÃ³a má»›i nháº¥t vÃ o instance cÃ´ láº­p nÃ y.
3. Cháº¡y kiá»ƒm tra tÃ­nh toÃ n váº¹n vÃ  kháº£ nÄƒng káº¿t ná»‘i cá»§a cÆ¡ sá»Ÿ dá»¯ liá»‡u.
4. Dá»n dáº¹p container táº¡m vÃ  ghi nháº­n káº¿t quáº£ diá»…n táº­p.

:::tip[KhÃ´ng áº£nh hÆ°á»Ÿng Production]
Restore Drill cháº¡y hoÃ n toÃ n trong container vÃ  máº¡ng Docker cÃ´ láº­p. Há»‡ thá»‘ng PostgreSQL hoáº·c Supabase Ä‘ang cháº¡y thá»±c táº¿ khÃ´ng bá»‹ giÃ¡n Ä‘oáº¡n.
:::

## KÃ­ch hoáº¡t Drill qua API

Báº¡n cÃ³ thá»ƒ lÃªn lá»‹ch tá»± Ä‘á»™ng trÃªn dashboard hoáº·c gá»i trá»±c tiáº¿p qua REST API:

```bash
curl -X POST https://your-vps.example.com/api/apps/my-postgres/backups/drill \
  -H "Authorization: Bearer $NITROBASE_TOKEN"
```

## 68 cÃ´ng cá»¥ MCP & ThÃ´ng bÃ¡o Ä‘a ngÃ´n ngá»¯

Nitrobase v0.3.0 nÃ¢ng cáº¥p MCP server tÃ­ch há»£p lÃªn **68 cÃ´ng cá»¥**, cho phÃ©p AI agent kiá»ƒm tra tráº¡ng thÃ¡i server, kÃ­ch hoáº¡t restore drill vÃ  quáº£n lÃ½ á»©ng dá»¥ng an toÃ n theo phÃ¢n quyá»n RBAC.

NgoÃ i ra, há»‡ thá»‘ng thÃ´ng bÃ¡o Ä‘Ã£ há»— trá»£ `NOTIFY_LOCALE` vá»›i 4 ngÃ´n ngá»¯ `en`, `vi`, `de`, vÃ  `fr`.

## NÃ¢ng cáº¥p lÃªn v0.3.0

Cáº­p nháº­t Nitrobase chá»‰ vá»›i má»™t lá»‡nh:

```bash
curl -fsSL https://nitrobase.app/install.sh | bash
```

Náº¿u báº¡n cÃ³ gÃ³p Ã½ hoáº·c cÃ¢u há»i, hÃ£y tham gia [cá»™ng Ä‘á»“ng Discord](https://discord.gg/MAxGYSTFY) hoáº·c xem [tÃ i liá»‡u Restore Drills](/vi/docs/backup-recovery/restore-drills).
