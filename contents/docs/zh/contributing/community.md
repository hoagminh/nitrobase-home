---
title: 社区与贡献指南
description: 如何提交 Bug 报告、提出功能建议、贡献应用市场模板以及了解 Nitrobase 许可证。
---

欢迎提交代码贡献、Bug 报告、功能建议以及新的应用市场模板！

## 参与贡献的方式

- **GitHub 仓库：** 在 [github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase) 浏览源码与发布版本。
- **问题反馈与功能建议：** 在 [GitHub Issues](https://github.com/AydenGroup/nitrobase/issues) 提交 Bug 报告或提出新功能想法。
- **应用模板：** 新增一款自托管应用只需在 `templates/<id>/` 下添加一个目录，包含 `template.toml`、`docker-compose.yml`（或上游 `source.path`）、`logo.svg` 以及离线测试夹具（fixture）。详情请参阅 **Template Specification** 指南。
- **多语言翻译：** Nitrobase 使用 Lingui（目前支持英语和越南语）。新增语言只需添加对应区域配置并翻译 JSON 词条目录即可。

## 提交 Pull Request 前的准备

1. 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范。
2. 运行 `bun run typecheck`、`bun run check` 和 `bun run test`。
3. 如果新增或修改了 UI 或模板文案，请运行 `bun run i18n:extract`，更新翻译内容，并通过 `bun run i18n:check` 验证完整性。

## 许可证

Nitrobase 采用 **Functional Source License, Version 1.1, ALv2 Future License（`FSL-1.1-ALv2`）** 发布——可免费用于个人、公司或客户项目的使用、修改与自托管（不包括提供竞争性服务），每个版本在发布两年后将自动转为 **Apache 2.0** 许可证。
