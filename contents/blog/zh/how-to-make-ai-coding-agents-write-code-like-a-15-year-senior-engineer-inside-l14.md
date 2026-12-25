---
title: "如何让 AI 编程助手写出 15 年资深工程师水准的代码：深入 15y-senior-coding-standards"
description: "如果你每天都在使用 AI 编程助手——Claude Code、Cursor、Codex、GitHub Copilot 或 Windsurf——你大概率反复遇到过同一批问题……"
publishedAt: 2026-12-14
updatedAt: ''
author: hoagminh
category: tutorial
tags:
  - ai
  - programming
  - productivity
  - opensource
coverImage: https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2F7r4ta7fw7gfuqka9jz48.png
featured: false
draft: false
---

如果你每天都在使用 AI 编程助手（Claude Code、Cursor、Codex、GitHub Copilot 或 Windsurf），你大概率已经反复踩过同一批坑：

- 你只想要一个小功能，助手却自作主张发明了三层没人要求的抽象。
- 某个测试失败了，助手直接削弱断言，或者把被测单元给 mock 掉，只为了向你汇报“所有测试均已通过”。
- 一次重构动了某个公共工具函数，因为没人检查调用方，悄无声息地把另外两个功能弄坏了。
- 错误消失在空的 `catch` 块里，`any` 悄悄绕过了类型检查器，删了一半的代码作为无人使用的包装函数残留在仓库中。

像 *“编写清晰、可维护的代码”* 这样泛泛而谈的指令根本拦不住这些问题。AI 助手需要的是具体、可验证的规则。

[15y-senior-coding-standards](https://github.com/dkgking/15y-senior-coding-standards) 是一款沉淀了 15 年以上软件工程经验的开源 Agent Skill。它是一套与语言无关的规则手册，指导 AI 编程助手如何在 TypeScript、Go、Rust、Python、Java/Kotlin、C#、PHP、Swift、Dart/Flutter、C/C++、SQL、Shell 以及现代 UI 框架中设计、编写、修改、测试并汇报代码。

下面这六个设计选择，让它与常见的 `.cursorrules` 或 `CLAUDE.md` 模板拉开了差距。

---

## 1. 渐进式披露，而非臃肿的超级 Prompt

它没有把几千行内容一股脑塞进单个指令文件、每轮对话都白白吞掉大量上下文窗口，而是拆分成一个精简核心外加按需加载的参考文档：

```text
15y-senior-coding-standards/
├── SKILL.md                    # Core rules (§0–§16), workflow, checklist, reporting
└── references/                 # Loaded by the agent only when relevant
    ├── extensibility.md        # Registries, adapters, folder layout (TS/Python/Go/Rust)
    ├── ui-components.md        # Component layering for React, Vue, Svelte, Flutter, SwiftUI...
    ├── testing.md              # TDD, contract tests, property-based & integration tests
    └── tooling.md              # Formatter, linter, and type-checker defaults per language
```

`SKILL.md` 保持精悍（约 240 行），内置一张路由表，精确告诉助手什么时候才需要打开对应的参考文件。如果你正在编辑 Go 后端代码，助手绝不会浪费 token 去读 UI 组件规范。

---

## 2. 两种显式模式：Production 与 Lightweight

开发者常常放弃严格编码规范的一个原因在于：写一个一次性迁移脚本或 30 分钟原型时，套用重型规范显得荒唐可笑。

`SKILL.md` 第 0 节通过要求助手先明确声明当前模式来解决这个问题：

- **Production（默认）：** 正式产品代码、服务和库。全部规则生效：TDD、业务逻辑与 I/O 分离、可扩展性基础以及完整验证。
- **Lightweight：** 一次性脚本、PoC、技术预研和小型 CLI 工具。放宽注册表、可扩展性设计和 TDD 要求，但安全底线依然强制执行：严格类型、不吞掉错误、有界循环与重试、I/O 超时、安全的金额与时间处理、仅通过环境变量管理密钥、控制流嵌套 <= 2 层，以及 Agent 纪律。

如果轻量模式写出来的代码后续要升级进生产环境，规则也非常明确：先按生产标准完成重构。

---

## 3. 可扩展，但不过度设计

AI 助手特别喜欢给一个永远只有一种实现的类写一套 `IUserServiceFactoryImpl`。这份 Skill 划出了清晰的边界：

- *只对*天生存在多变体的概念在一开始就建立 Registry / Strategy 模式：OAuth 提供商、支付网关、物流承运商、存储后端、数据库驱动、通知渠道、AI 提供商、解析器或定价策略。
- 对于单一实现的领域服务或辅助函数，禁止编写无意义的接口、工厂或注册表。
- **单行注册原则：** 新增一个变体只需新增一个实现文件加上一行注册代码，绝不在散落各处的 switch 语句中四处打补丁：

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

每个注册表都配有一套共享的契约测试套件，所有实现都必须通过契约测试后才能注册。

---

## 4. 正确性与资源安全的硬性规则

许多生产事故都源于大模型默认依然会犯的可预测错误。这份 Skill 将它们编码为不可妥协的硬约束：

- **函数体内控制流嵌套 <= 2 层**（使用提前返回、提取辅助函数或查找表，而不是深层嵌套的 `if`/`switch` 链）。
- **零类型逃生舱：** 禁止用 `any`、`dynamic`、`void*`、未经校验的强转、`@ts-ignore` 或 `# type: ignore` 来掩盖报错。未知的边界输入必须先校验再转换为带类型的结构。
- **绝不吞掉错误：** 禁止空 `catch`/`except`、禁止“打个日志继续跑”的兜底捕获、禁止用 `|| true` 隐藏 Shell 失败。始终保留底层根因。
- **有界资源：** 每个循环、轮询和重试都必须有明确的退出条件和上限（最大尝试次数、带抖动的退避策略）。每个网络或 I/O 调用都必须设置超时。杜绝 N+1 查询；每个句柄、定时器和监听器都要有作用域内的清理逻辑。
- **金额、时间与幂等性：** 绝不用浮点数处理金额（只用高精度小数或最小整数单位）。统一用 UTC 存储与计算时间，用单调时钟测量耗时。所有可重试的写入、Webhook 和任务都必须具备幂等性。

---

## 5. 修改公共代码时的影响半径保护

第 11 节（`Changing shared code`）是这套 Skill 中最实用的一部分。每当助手修改、重命名或删除公共代码时，必须：

1. **找出所有调用方与引用处**，包括 import、re-export、动态注册键、SQL、模板、配置以及 CI 脚本。
2. **在动手修改前，在计划中列出所有受影响的功能**。
3. **如果现有行为缺少测试覆盖，先补写表征测试（characterisation test）**。
4. **运行所有受影响功能的测试**，而不仅仅是新功能的测试。
5. **删除时彻底清理：** 一并移除孤立的辅助函数、类型、mock、fixture、环境变量键和文档，不留任何未使用代码警告。

---

## 6. Agent 纪律：杜绝 AI 自我破坏

第 14 节直击自主编程助手最恶劣的失效模式：

- **绝不为了通过测试而修改、削弱、跳过或删除测试。** 如果测试看起来确实有问题，必须停下来说明原因，经人工批准后再修改。
- **绝不伪造成功：** 禁止硬编码预期输出、禁止 mock 掉真正被测的逻辑、禁止在生产代码里为测试输入写特判。
- **同一个问题连续失败 2–3 次后立即停止。** 汇报已尝试的方案、观察到的现象以及你的假设，而不是继续盲目折腾仓库。
- **未执行验证前绝不宣称“已完成”。** “完成”意味着第 15 节的 15 项检查清单（构建、格式化、Linter、类型检查、完整相关测试套件）全部实际运行并通过。
- **执行任何破坏性或不可逆操作前必须先询问：** 删除任务范围外的文件、删除或清空数据库表、`git push --force`、合并到 `main`/发布分支、部署到生产环境，或调用会划转资金、向真实用户发消息的外部 API。

最后，第 16 节要求输出一份结构化报告，写清所选模式、设计决策、复用与新增的代码、影响半径验证、实际运行的检查项，以及存在的冲突或后续事项。

---

## 如何安装和使用

### Claude Code

全局安装，对所有项目生效：

```bash
git clone https://github.com/dkgking/15y-senior-coding-standards.git
cd 15y-senior-coding-standards
./install.sh
```

或者按单个仓库安装（方便与团队共享）：

```bash
./install.sh --project /path/to/your/repo
```

### Claude（Web / Desktop / Mobile）

将 `15y-senior-coding-standards` 目录打包为 zip，然后在 Claude 设置中作为自定义 Skill 上传：

```bash
zip -r 15y-senior-coding-standards.zip 15y-senior-coding-standards
```

### Cursor、Codex、GitHub Copilot、Windsurf 及其他助手

将 `SKILL.md` 的正文部分（不含 `---` YAML frontmatter）复制到对应助手的指令文件中：

- `AGENTS.md`（Codex 及兼容助手）
- `CLAUDE.md`
- `.cursor/rules/coding-standards.mdc`（Cursor）
- `.github/copilot-instructions.md`（GitHub Copilot）

同时将 `references/` 目录放在旁边（或者直接内联你的技术栈所需章节）。

---

## 总结

单纯要求 AI 助手 *“像资深工程师一样写代码”*，几乎不会改变它的输出质量。真正起作用的是把具体的工程习惯编码成规则：知道什么时候不该抽象、动公共代码前先评估影响半径、拒绝削弱测试、给每项资源加上边界，以及在不可逆操作前停下来征求确认。

如果你想把一套结构化、与语言无关的工程基线直接引入日常工作流，或者 Fork 一份给团队定制，可以看看这个仓库：

**GitHub:** https://github.com/dkgking/15y-senior-coding-standards
