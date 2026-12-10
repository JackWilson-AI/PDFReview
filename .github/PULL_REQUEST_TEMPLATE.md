## Summary / 改动说明

<!-- Briefly describe what this PR does and why. / 简要说明本 PR 解决了什么问题或新增了什么功能。 -->

- Related Issue / 关联 Issue: Closes #

## Type of Change / 改动类型

- [ ] Bug fix / Bug 修复
- [ ] New feature / 新功能
- [ ] Translation engine or text-cleaning improvement / 翻译引擎或文本清洗优化
- [ ] i18n / Localization / 多语言本地化
- [ ] Documentation / 文档改进
- [ ] Tests or Refactor / 测试或重构

## Screenshots or Recording / 效果截图（涉及界面改动请附）

<!-- Paste before/after screenshots or a short GIF if UI behavior changed. -->

## Checklist / 提交前自检

- [ ] `npm test` passes locally / 本地 `npm test` 全部通过
- [ ] No new external runtime npm dependencies introduced / 未引入额外运行时 npm 依赖
- [ ] Respects `pdfreview.privacy.localOnlyMode` (no unexpected network calls) / 遵守本地隐私模式，无后台外联
- [ ] Uses `vscode.workspace.fs` for workspace I/O (Remote-SSH compatible) / 兼容 Remote-SSH
- [ ] Updated README / CHANGELOG / tests where appropriate / 已同步更新相关测试或文档
