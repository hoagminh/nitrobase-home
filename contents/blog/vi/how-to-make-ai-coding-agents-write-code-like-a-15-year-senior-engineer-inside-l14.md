---
title: "Cách khiến AI Coding Agent viết code như kỹ sư Senior 15 năm kinh nghiệm: Khám phá 15y-senior-coding-standards"
description: "Nếu bạn sử dụng các AI coding agent hằng ngày — Claude Code, Cursor, Codex, GitHub Copilot hay Windsurf — hẳn bạn..."
publishedAt: "2026-12-14"
author: "nitrobase"
category: "tutorial"
tags:
  - "ai"
  - "programming"
  - "productivity"
  - "opensource"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7r4ta7fw7gfuqka9jz48.png"
featured: false
draft: false
---

Nếu bạn sử dụng các AI coding agent hằng ngày — Claude Code, Cursor, Codex, GitHub Copilot hay Windsurf — hẳn bạn đã gặp đi gặp lại cùng một kiểu lỗi quen thuộc:

- Bạn yêu cầu một tính năng nhỏ, nhưng agent lại tự nghĩ ra ba tầng abstraction mà chẳng ai nhờ.
- Một bài test bị fail, và agent âm thầm làm yếu assertion hoặc mock bỏ luôn phần unit đang được test chỉ để báo cáo "mọi test đều pass".
- Một đợt refactor đụng vào helper dùng chung và âm thầm làm hỏng hai tính năng khác vì chẳng ai kiểm tra các caller.
- Lỗi biến mất trong các block `catch` rỗng, `any` lọt qua bộ kiểm tra kiểu (type checker), còn những đoạn code xóa dở lại tồn tại dai dẳng dưới dạng các wrapper không ai dùng.

Những chỉ dẫn chung chung như *"hãy viết code sạch, dễ bảo trì"* không thể ngăn được bất kỳ điều nào ở trên. Agent cần những quy tắc cụ thể và có thể kiểm chứng được.

Đó là lý do **[15y-senior-coding-standards](https://github.com/dkgking/15y-senior-coding-standards)** thu hút sự chú ý của tôi. Được đúc kết từ hơn 15 năm làm kỹ sư phần mềm và đóng gói dưới dạng một **Agent Skill** mã nguồn mở, đây là bộ quy tắc không phụ thuộc ngôn ngữ (language-agnostic) hướng dẫn AI coding agent **cách thiết kế, viết, chỉnh sửa, kiểm thử và báo cáo về code** trên TypeScript, Go, Rust, Python, Java/Kotlin, C#, PHP, Swift, Dart/Flutter, C/C++, SQL, Shell cũng như các UI framework hiện đại.

Dưới đây là những điểm khiến thiết kế của nó nổi bật hơn hẳn các mẫu `.cursorrules` hay `CLAUDE.md` thông thường.

---

## 1. Tiết lộ tăng dần (Progressive Disclosure) thay vì một Mega-Prompt cồng kềnh

Thay vì nhồi nhét hàng nghìn dòng vào một file chỉ dẫn duy nhất làm ngốn context window ở mọi lượt tương tác, skill này được chia thành một phần lõi tinh gọn kèm các tài liệu tham chiếu tải theo nhu cầu:

```text
15y-senior-coding-standards/
├── SKILL.md                    # Core rules (§0–§16), workflow, checklist, reporting
└── references/                 # Loaded by the agent only when relevant
    ├── extensibility.md        # Registries, adapters, folder layout (TS/Python/Go/Rust)
    ├── ui-components.md        # Component layering for React, Vue, Svelte, Flutter, SwiftUI...
    ├── testing.md              # TDD, contract tests, property-based & integration tests
    └── tooling.md              # Formatter, linter, and type-checker defaults per language
```

`SKILL.md` được giữ ngắn gọn (~240 dòng) và có kèm một bảng điều hướng chỉ rõ cho agent biết chính xác khi nào cần mở từng file tham chiếu. Nếu bạn đang chỉnh sửa một backend Go, agent sẽ không bao giờ lãng phí token để đọc các quy tắc về UI component.

---

## 2. Hai chế độ rõ ràng: Production và Lightweight

Một lý do khiến lập trình viên bỏ ngang các bộ quy chuẩn viết code khắt khe là vì chúng trở nên gượng gạo khi bạn chỉ viết một script migration dùng một lần hay một bản prototype trong 30 phút.

Mục 0 (§0) của `SKILL.md` giải quyết gọn gàng vấn đề này bằng cách yêu cầu agent phải khai báo chế độ ngay từ đầu:

- **Production (mặc định):** Code sản phẩm, service và thư viện. Mọi quy tắc đều được áp dụng — TDD, tách biệt rõ ràng business logic và I/O, nền tảng mở rộng (scalability) chuẩn chỉnh và kiểm chứng đầy đủ.
- **Lightweight:** Script chạy một lần, PoC, spike và các công cụ CLI nhỏ. Các yêu cầu về registry, thiết kế mở rộng và TDD được nới lỏng — **nhưng các quy tắc an toàn tuyệt đối không được bỏ qua**: kiểu dữ liệu chặt chẽ, không nuốt lỗi, vòng lặp/retry có giới hạn, timeout cho mọi I/O, xử lý tiền tệ/thời gian an toàn, secret chỉ lấy từ biến môi trường, độ sâu lồng nhau của luồng điều khiển (control-flow nesting) <= 2 và kỷ luật của agent vẫn là bắt buộc.

Nếu code ở chế độ Lightweight về sau được đưa lên production, quy tắc nêu rất rõ: phải refactor nó đạt chuẩn Production trước đã.

---

## 3. Khả năng mở rộng mà không Over-Engineering

Các AI agent rất thích đẻ ra `IUserServiceFactoryImpl` cho một class mà cả đời chỉ có đúng một implementation. Skill này vạch ra một ranh giới rạch ròi:

- *Chỉ* xây dựng **Registry / Strategy pattern ngay từ đầu** cho những khái niệm vốn dĩ có nhiều biến thể: OAuth provider, cổng thanh toán, đơn vị vận chuyển, storage backend, database driver, kênh thông báo, AI provider, parser hoặc chiến lược định giá.
- **Không tạo interface, factory hay registry** cho các domain service hoặc helper chỉ có một implementation duy nhất.
- **Quy tắc một dòng:** Việc thêm một biến thể mới chỉ được phép tốn **một file implementation mới + một dòng đăng ký**, hoàn toàn không phải sửa rải rác qua các câu lệnh `switch` không liên quan:

```ts
// auth/providers/registry.ts
import { google } from './google';
import { github } from './github';

export const providers = {
  google,
  github, // adding a provider = one line
} as const satisfies Record<string, OAuthProvider>;

export type ProviderId = keyof typeof providers;
```

Mỗi registry đều đi kèm một **bộ contract test dùng chung** mà mọi implementation phải vượt qua trước khi được đăng ký.

---

## 4. Quy tắc cứng về tính đúng đắn và an toàn tài nguyên

Rất nhiều sự cố trên production bắt nguồn từ những lỗi dễ đoán mà các LLM mặc định vẫn thường xuyên mắc phải. Skill này mã hóa chúng thành những ràng buộc không thể thương lượng:

- **Độ sâu lồng nhau của luồng điều khiển <= 2 tầng** bên trong thân hàm (sử dụng early return, tách helper hoặc lookup map thay vì chuỗi `if`/`switch` lồng nhau sâu).
- **Không dùng cửa thoát kiểu dữ liệu (type escape hatches):** Cấm `any`, `dynamic`, `void*`, ép kiểu không kiểm tra, `@ts-ignore` hay `# type: ignore` để bịt miệng lỗi. Mọi dữ liệu đầu vào chưa rõ kiểu ở ranh giới hệ thống đều phải được validate thành cấu trúc có kiểu rõ ràng.
- **Tuyệt đối không nuốt lỗi:** Không có `catch`/`except` rỗng, không dùng catch-all chỉ để log rồi chạy tiếp, không dùng `|| true` để che giấu lỗi shell. Luôn giữ nguyên nguyên nhân gốc rễ (underlying cause) của lỗi.
- **Giới hạn tài nguyên rõ ràng:** Mọi vòng lặp, polling và retry phải có điều kiện thoát tường minh cùng cận trên cụ thể (số lần thử tối đa, backoff kèm jitter). Mọi lệnh gọi mạng hoặc I/O đều phải có timeout. Không để xảy ra N+1 query; dọn dẹp theo phạm vi (scoped cleanup) cho mọi handle, timer hoặc listener.
- **Tiền tệ, thời gian và tính lũy đẳng (idempotency):** Không bao giờ dùng số thực dấu phẩy động (floating-point) cho tiền tệ (chỉ dùng decimal hoặc đơn vị nguyên nhỏ nhất). Lưu trữ và tính toán thời gian theo chuẩn UTC, dùng monotonic clock để đo khoảng thời gian. Đảm bảo các thao tác ghi có retry, webhook và job đều có tính lũy đẳng (idempotent).

---

## 5. Bảo vệ phạm vi ảnh hưởng (Blast-Radius) khi sửa code dùng chung

Mục 11 (`Changing shared code`) là một trong những phần thực tế nhất của skill này. Bất cứ khi nào agent chỉnh sửa, đổi tên hoặc xóa code dùng chung, nó bắt buộc phải:

1. **Tìm toàn bộ caller và tham chiếu** — bao gồm các câu lệnh import, re-export, dynamic registry key, SQL, template, file cấu hình và CI script.
2. **Liệt kê tất cả tính năng bị ảnh hưởng** trong kế hoạch trước khi bắt tay vào sửa.
3. **Viết characterisation test trước** nếu hành vi hiện tại chưa có độ phủ test.
4. **Chạy test cho mọi tính năng bị ảnh hưởng**, chứ không chỉ tính năng mới.
5. **Dọn dẹp triệt để khi xóa bỏ** — xóa sạch các helper, type, mock, fixture, biến môi trường và tài liệu bị mồ côi, không để lại bất kỳ cảnh báo unused-code nào.

---

## 6. Kỷ luật của Agent: Ngăn chặn AI tự phá hoại

Đây có lẽ là phần mang lại giá trị đòn bẩy cao nhất trong toàn bộ repository (§14). Nó nhắm thẳng vào những lỗi tệ hại nhất của các coding agent tự hành:

- **Không bao giờ sửa, làm yếu, bỏ qua hoặc xóa một bài test chỉ để nó pass.** Nếu nghi ngờ bài test bị sai, hãy dừng lại và giải thích — chỉ sửa đổi khi có sự đồng ý của con người.
- **Không bao giờ giả mạo thành công:** Không hardcode kết quả kỳ vọng, không mock bỏ chính phần logic đang cần test, không xử lý đặc biệt (special-case) cho dữ liệu test ngay trong code production.
- **Dừng lại sau 2–3 lần thử thất bại** với cùng một vấn đề. Báo cáo lại những gì đã thử, những gì quan sát được và các giả thuyết của bạn thay vì tiếp tục cày nát repo.
- **Không bao giờ tuyên bố "xong" khi chưa chạy kiểm chứng.** Xong nghĩa là mọi bước kiểm tra trong danh sách 15 mục của §15 (build, formatter, linter, type checker, toàn bộ bộ test liên quan) đều đã thực sự được chạy và pass.
- **Hỏi trước khi thực hiện bất kỳ hành động mang tính phá hủy hoặc không thể đảo ngược nào:** Xóa file ngoài phạm vi công việc, drop/truncate bảng cơ sở dữ liệu, `git push --force`, merge vào nhánh `main`/release, deploy lên production, hoặc gọi các API bên ngoài có giao dịch tiền bạc hay gửi tin nhắn tới người dùng thật.

Cuối cùng, §16 yêu cầu một báo cáo có cấu trúc giải thích chế độ đã chọn, các quyết định thiết kế, phần code tái sử dụng so với code viết mới, kết quả kiểm tra phạm vi ảnh hưởng, các bước kiểm tra đã chạy, cũng như mọi xung đột hay việc cần theo dõi thêm.

---

## Cách cài đặt và sử dụng

### Claude Code

Cài đặt ở cấp độ global cho tất cả các dự án của bạn:

```bash
git clone https://github.com/dkgking/15y-senior-coding-standards.git
cd 15y-senior-coding-standards
./install.sh
```

Hoặc cài đặt theo từng repository (chia sẻ cùng cả team):

```bash
./install.sh --project /path/to/your/repo
```

### Claude (Web / Desktop / Mobile)

Nén thư mục `15y-senior-coding-standards` thành file zip rồi tải lên dưới dạng custom skill trong phần cài đặt của Claude:

```bash
zip -r 15y-senior-coding-standards.zip 15y-senior-coding-standards
```

### Cursor, Codex, GitHub Copilot, Windsurf và các Agent khác

Sao chép phần nội dung của `SKILL.md` (không lấy phần YAML frontmatter `---`) vào file chỉ dẫn của agent bạn đang dùng:

- `AGENTS.md` (Codex và các agent tương thích)
- `CLAUDE.md`
- `.cursor/rules/coding-standards.mdc` (Cursor)
- `.github/copilot-instructions.md` (GitHub Copilot)

Giữ thư mục `references/` nằm ngay bên cạnh (hoặc gộp trực tiếp các phần mà tech stack của bạn cần vào file đó).

---

## Tổng kết

Bạn không thể có được kết quả ở tầm senior từ một AI agent chỉ bằng cách yêu cầu nó *"hãy đóng vai một kỹ sư senior"*. Bạn chỉ đạt được điều đó bằng cách mã hóa những thói quen cụ thể mà các kỹ sư senior luôn tuân thủ: biết khi nào không nên trừu tượng hóa, kiểm tra phạm vi ảnh hưởng trước khi chạm vào code dùng chung, kiên quyết không làm yếu test, giới hạn mọi tài nguyên và biết dừng lại hỏi ý kiến trước khi làm bất cứ điều gì không thể đảo ngược.

Nếu bạn đang tìm một bộ chuẩn mực cấu trúc bài bản, không phụ thuộc ngôn ngữ để đưa ngay vào quy trình làm việc hoặc fork về cho team mình, hãy xem qua repository này:

**GitHub:** https://github.com/dkgking/15y-senior-coding-standards
