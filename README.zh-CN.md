<div align="center">

<img src="./media/icon.png" alt="PDFReview Logo" width="88" height="88" />

# PDFReview

**面向论文修改稿、审稿回复信、大论文与项目方案的 VS Code 可视化 PDF 审阅与双轨实时翻译扩展（中/英双语 · 本地隐私模式 · Remote-SSH 原生）**

[![VS Code Marketplace](https://vsmarketplacebadges.dev/version-short/xd11012202.pdfreview-ai.svg?style=flat-square&label=VS%20Code%20Marketplace&color=007acc)](https://marketplace.visualstudio.com/items?itemName=xd11012202.pdfreview-ai)
[![VS Code Installs](https://vsmarketplacebadges.dev/installs-short/xd11012202.pdfreview-ai.svg?style=flat-square&label=VS%20Code%20Installs&color=0f766e)](https://marketplace.visualstudio.com/items?itemName=xd11012202.pdfreview-ai)
[![Open VSX Registry](https://img.shields.io/open-vsx/v/xd11012202/pdfreview-ai?style=flat-square&label=Open%20VSX&color=a60ee5&logo=eclipseide)](https://open-vsx.org/extension/xd11012202/pdfreview-ai)
[![Open VSX Downloads](https://img.shields.io/open-vsx/dt/xd11012202/pdfreview-ai?style=flat-square&label=Open%20VSX%20Downloads&color=7c3aed)](https://open-vsx.org/extension/xd11012202/pdfreview-ai)
[![GitHub Stars](https://img.shields.io/github/stars/JackWilson-AI/PDFReview?style=flat-square&color=eab308)](https://github.com/JackWilson-AI/PDFReview/stargazers)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)
[![Local-Only Privacy](https://img.shields.io/badge/privacy-Local--Only%20%26%20Ollama-15803d?style=flat-square)](#本地隐私模式与安全边界)
[![Bilingual](https://img.shields.io/badge/i18n-English%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-2563eb?style=flat-square)](#核心特性)
[![Remote-SSH](https://img.shields.io/badge/Remote--SSH-native-7c3aed?style=flat-square)](#核心特性)

[English](./README.md) · **简体中文** · [更新日志](./CHANGELOG.md) · [参与共创](./CONTRIBUTING.md) · [社区讨论](https://github.com/JackWilson-AI/PDFReview/discussions) · [姊妹项目：MarkReview](https://github.com/JackWilson-AI/MarkReview)

</div>

---

> **在任意 PDF 上划词翻译或 Word 式红笔批注 → 自动实时生成 `<文件名>.review.md` 审阅单 → 一键复制口令发给 Claude Code / Cursor / Antigravity / Codex 精准改底稿 → AI 勾选 `- [x]` 自动双向同步已解决 → 重编保页码无感热刷新。**

> **🆕 v0.2.1 最新更新 — 点击 PDF 秒级精准导航 LaTeX 源码（SyncTeX 全面重构）**：
> - **`Ctrl + 单击`（macOS 为 `Cmd + 单击`）**：在 PDF 任意段落/公式/图表上单击，0 延迟自动分屏定位到对应 `.tex` 精确行并蓝框闪烁。
> - **旁侧分屏直接单击联动**（新增配置 `pdfreview.synctex.clickJump`，默认 `auto`）：只要旁侧已打开 `.tex` 或点亮顶栏 **`</> LaTeX`** 联动开关，直接单击 PDF 即可自动同步跳转到 `.tex` 对应行，且完全不抢 PDF 焦点、不影响划词翻译与超链接。
> - **纯 JS SyncTeX 解析器重构**：按 `(` 盒子树精准解析，过滤段落尾伪标签与 `.cls`/`.sty` 系统文件，完整兼容 `pdflatex` / `xelatex` / `lualatex`、`=` 简写、中文/空格文件名与 `build/`/`out/` 目录；无 `.synctex.gz` 时自动回退**双栏防串栏同栏文本锚点匹配**。（[查看完整更新日志](./CHANGELOG.md)）

<div align="center">
  <img src="./media/demo.gif" alt="PDFReview v0.2.1 全功能实景演示" width="96%" />
  <br/>
  <sub>🎬 <a href="https://github.com/JackWilson-AI/PDFReview/releases/download/v0.2.1/PDFReview_Demo_v0.2.1.mp4">观看 / 下载 1280×720 高清完整演示视频（MP4 · v0.2.1 全功能）</a></sub>
</div>

---

## 为什么做 PDFReview？（适用场景）

市面上大多数 PDF 插件要么**只能翻译不能审阅改稿**，要么**直接改写并锁定 PDF 文件**（导致 LaTeX/Typst 重编报错，且无法驱动 AI Agent 反查修改底层源文件）。

**PDFReview** 是 [**MarkReview**](https://github.com/JackWilson-AI/MarkReview) 的 PDF 姊妹项目，专为**审阅并修改各类编译/导出型 PDF 文档**打造：

| 典型场景 | 对应底稿 | PDFReview 解决的核心痛点 |
| :--- | :--- | :--- |
| **期刊论文修改稿 & 审稿回复信** | `.tex` / Overleaf / LaTeX | 零锁 PDF 直接标删除线/修改/疑问/图注便签；自动生成带精确上下文锚点的 `.review.md`，让 AI 同步修改标色稿、无痕稿与回复信 |
| **学位大论文** | 分章节 `.tex` / `.typ` | 支持跨页高亮与真实 DOM 前后 80 字上下文提取，避免重复短语错位，AI 直接定位到对应章节源码 |
| **项目方案 / 申请书 / 技术 RFC** | `.md` / `.docx` / `.typ` | 中英文 PDF 智能清洗去空格；图表/预算表任意坐标 `📌 贴便签`；支持 **本地隐私模式 + 本机 Ollama 离线翻译**，保密文档零外传 |
| **日常英文文献精读** | 任意 `.pdf` | 划词秒出直译 + 难句一键 **`✨ AI精译`**（OpenAI 兼容 SSE 实时流式输出） |

---

## 核心特性

- **🔴🔵🟢🟡📌 Word 式可视化 PDF 审阅（完全不锁、不污染原 PDF）**
  - **文本选区 4 档语义批注**：`🔴 删除`（免打字一键画红删除线）、`🔵 修改`、`🟢 插入`、`🟡 疑问`（免打字可添加，明确指令 AI 先解释讨论、严禁擅自改稿）；
  - **气泡模式原地操作卡片（`✓` / `改` / `∑` / `</>` / `✕`）**：气泡模式下悬停或点击任意 `#1` / 图表框选标记，原地弹出完整深色批注卡片，直接勾选已解决、原地修改内容与类型、呼出公式编辑器、跳源码或删除，无需弹开右侧栏；
  - **可随时拖拽修正的图片 / 表格 / 公式区域框选（`▭ 框图/便签`）**：按住拖拽画框精准框选图片、子图、表格或公式（单击仍可落针），自动识别 `Fig. 1` / `Table I` / `Eq. (4)`；已画好的框支持随时拖拽移动或拉伸四角修正大小，且支持在设置里开关 **`pdfreview.review.captureRegionSnapshots`** 自动截取高清 PNG 写入 `.review.md` 供多模态 AI 直接看图修改；
  - **内置离线 MathLive 所见即所得公式编辑器 &「左 LaTeX 代码 / 右 PDF」分屏联动**：
    - 内置纯离线 MIT 版 **MathLive**（类 MathType 快捷符号栏 + 完整虚拟数学键盘 + 实时双向 LaTeX 代码框），零外网依赖；
    - 纯 Node.js 零依赖 **`.synctex.gz` 解析器**（原生兼容 `pdflatex` / `xelatex` / `lualatex` 盒子树与 `=` 简写）+ 同栏智能 `.tex` 文本兜底（Remote-SSH 原生可用）：在 PDF 任意位置 **`Ctrl + 单击`**（或旁侧已开 `.tex` / 开启 **`</> LaTeX`** 联动时**直接单击**），立即精准定位 `.tex` 对应行，自动把源公式读入 MathLive 编辑并支持原子化 **`✅ 直接写回 .tex`**（保留 `\label{...}`、`Ctrl+Z` 可撤回）与一键触发重编。
  - **缩放自适应 + 跨页高亮 + 精确 DOM 上下文**：放大缩小绝不漂移，跨两页选区完整标出 `第 2–3 页`，同页重复词（如 `Table 1`、`本项目`）也能 100% 精准锚定。
- **📝 自动实时生成 `.review.md` & 双向 `[x]` 状态同步**
  - 内置 4 套场景预设（`通用文档审阅` / `论文修改稿 & 审稿回复信` / `学位大论文` / `项目方案 / 申请书 / RFC`），也支持自定义 AI 规则与剪贴板口令；
  - 每次添加、编辑、删除或勾选批注，自动同步写入按页码排序的 `<文件名>.review.md` 与可迁移状态文件 `.<文件名>.pdfreview.json`（移动目录/发给合作者不丢批注）；
  - 当 AI（或你本人）在 `.review.md` 里将 `- [ ]` 勾为 `- [x]` 并写下 `- **AI 处理记录**：...` 时，插件**自动实时同步**回 PDF 高亮与右侧审阅清单，支持筛选「全部 / 待处理 / 已解决」、隐藏或一键清理已解决项。
- **🌐 双轨极速 + 自定义大模型实时流式翻译**
  - **Google 直译**：免配置，自动探测系统代理并建立安全隧道；
  - **自定义 OpenAI 兼容接口（SSE 实时流式）**：兼容 DeepSeek、OpenAI、Gemini、通义千问、中转站及本机 **Ollama / LM Studio**，逐字实时渲染，连续划词自动中断上一次未完成请求；
  - **DeepL 官方 API**：支持免费版（`:fx`）与专业版 Key；
  - **中英文 PDF 智能清洗 + 按需精译**：自动还原 LaTeX 连字（`ﬁ`/`ﬂ`）、拼合双栏断词、清理中文多余字间空格，侧栏/气泡一键 **`✨ AI精译`** 与 **`⇄ 互译`**。
- **🔒 本地隐私模式（Local-Only Privacy Mode）**
  - 开启 `pdfreview.privacy.localOnlyMode` 后，严格拦截一切云端翻译请求，仅允许纯本地审阅批注或本机 `localhost` Ollama 离线翻译。
- **🌐 Remote-SSH 原生友好 + 顶栏一键 `中 | EN` 双语切换**
  - `extensionKind: ["ui", "workspace"]` + 全链路 `vscode.workspace.fs`：在本地安装一次即可无缝审阅所有远程 Linux / GPU 服务器上的 PDF 并将 `.review.md` 写回远程目录，同时翻译走本机网络/代理。
  - 侧栏右上角一键 **`中 | EN`** 秒切界面与导出语言，且中英文 `.review.md` 100% 双向兼容解析。
- **⚡ 编译零锁保页码热刷新**
  - 内置 `%%EOF` 写完校验，LaTeX / Typst / Word 重编导出完成后原地热刷新并保持当前页码与缩放比例。

---

## 界面实景预览

| 悬浮气泡直译 + 自定义大模型 SSE 流式精译 | 气泡原地管理卡片（`✓ / 改 / ∑ / </> / ✕`）+ 可拖拽图表框选裁图 |
| :---: | :---: |
| <img src="./media/screenshots/01-review-and-translate.png" alt="划词翻译与AI流式精译" width="100%" /> | <img src="./media/screenshots/02-ai-streaming-and-pin.png" alt="气泡原地卡片与图表框选" width="100%" /> |
| **内置离线 MathLive 可视化公式编辑器** | **点击 PDF 秒跳 LaTeX 源码 50/50 分屏与修改痕迹（`v0.2.1`）** |
| <img src="./media/screenshots/03-markdown-two-way-sync.png" alt="MathLive可视化公式编辑器" width="100%" /> | <img src="./media/screenshots/05-latex-half-split.png" alt="点击PDF精准定位LaTeX分屏" width="100%" /> |
| **一键复制完整 AI 提示词（含 PDF 批注 + LaTeX 工作痕迹审查）** | **双向 `[x]` 同步 · 本地隐私模式 · 顶栏一键 `中 \| EN` 秒切** |
| <img src="./media/screenshots/06-ai-prompt-preview.png" alt="完整AI提示词预览" width="100%" /> | <img src="./media/screenshots/04-bilingual-en-mode.png" alt="英文双语模式与LaTeX修改痕迹" width="100%" /> |

---

## 快速安装

### 方式 1：扩展商店一键安装
- **VS Code**：在扩展栏（`Ctrl+Shift+X`）搜索 **`PDFReview`**（`xd11012202.pdfreview-ai`），或终端运行：
  ```bash
  code --install-extension xd11012202.pdfreview-ai
  ```
- **Cursor / Antigravity / Windsurf / VSCodium**：在内置 Open VSX 扩展栏搜索 **`PDFReview`**（`xd11012202.pdfreview-ai`）直接安装。

### 方式 2：离线 `.vsix` 安装
从 [GitHub Releases](https://github.com/JackWilson-AI/PDFReview/releases) 下载 `pdfreview-ai-0.2.1.vsix`，在扩展面板右上角 `...` → **「从 VSIX 安装...」** 选中安装即可。

---

## 自定义大模型 / 本地 Ollama 翻译配置

点击侧栏右上角 **`⚙ 设置`**（或在 VS Code 设置中搜索 `pdfreview`）：

| 服务商 | `pdfreview.translation.openai.baseUrl` | `model` | `apiKey` |
| :--- | :--- | :--- | :--- |
| **本机 Ollama（100% 离线保密）** | `http://localhost:11434/v1` | `qwen2.5:7b` | *（留空即可）* |
| **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat` | 你的 DeepSeek Key |
| **OpenAI / 兼容中转站** | `https://api.openai.com/v1` | `gpt-4o-mini` | 你的 API Key |
| **Gemini（OpenAI 兼容）** | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` | 你的 Gemini Key |
| **DeepL 官方 API** | *（填写 `pdfreview.translation.deepl.apiKey`）* | — | Free (`:fx`) 或 Pro Key |

---

## 本地隐私模式与安全边界

- 所有 PDF 解析、批注渲染与 `.review.md` 读写均 **100% 本地完成**，零遥测上报；
- 划词翻译默认仅发送用户主动划选的文本片段；如处理涉密/未公开稿件，建议开启 **`pdfreview.privacy.localOnlyMode`**（彻底禁止云端请求，仅允许纯本地审阅或本机 Ollama）。

---

## 常用快捷键

- `Enter`（批注框内）：直接存为 `🔵 修改`（或 `📌 便签`）；`Shift + Enter` 换行
- `Alt + 1 / 2 / 3 / 4`（批注框内）：分别快捷提交 `🔴 删除` / `🔵 修改` / `🟢 插入` / `🟡 疑问`
- `Ctrl + 单击`（macOS 为 `Cmd + 单击`，PDF 任意段落/公式/图表）：原生分屏直跳对应 `.tex` 源码精确行
- 直接单击 PDF（旁侧已打开 `.tex` 或开启顶栏 `</> LaTeX` 联动时）：自动同步定位 `.tex` 具体行（可通过 `pdfreview.synctex.clickJump` 自定义）
- `Ctrl + S`：保存 `.review.md` 并一键复制 AI 改稿口令
- `Esc`：退出框选/贴便签模式 / 关闭气泡卡片与公式编辑器

---

## 姊妹项目

如果你同时在 VS Code 中撰写/审改 **Markdown** 文档，需要矢量缩放预览与公式形式化验算（`SymPy` / `Z3` / `Lean 4`），欢迎体验姊妹插件 **[MarkReview](https://github.com/JackWilson-AI/MarkReview)**（`xd11012202.markreview-ai`）！

## 欢迎共创与贡献者

**PDFReview** 长期欢迎有实质性贡献的开源共创者！无论是接入更多翻译引擎、优化中英文/公式 PDF 清洗规则、扩展导出格式、新增界面语言，还是修复 Bug 与完善文档：

- 请先查看 **[贡献与共创指南（CONTRIBUTING.md）](./CONTRIBUTING.md)**（零依赖、`F5` 一键调试、`npm test` 即可验证）。
- 欢迎认领带有 [`good first issue`](https://github.com/JackWilson-AI/PDFReview/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) / [`help wanted`](https://github.com/JackWilson-AI/PDFReview/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) 标签的任务，或在 **[Discussions 讨论区](https://github.com/JackWilson-AI/PDFReview/discussions)** 发起功能共创与讨论。
- 每一份合入 `main` 分支的 Pull Request 都会**自动计入 GitHub 官方「贡献者」列表**与下方贡献者墙：
- **核心共创成员**：[@JackWilson-AI](https://github.com/JackWilson-AI)、[@zhenxing-Zhang](https://github.com/zhenxing-Zhang)、[@Echo-Beauty](https://github.com/Echo-Beauty)

<a href="https://github.com/JackWilson-AI/PDFReview/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=JackWilson-AI/PDFReview" alt="PDFReview 贡献者" />
</a>

---

## 开源协议与致谢

本项目基于 **[MIT License](./LICENSE)** 开源（第三方开源声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)），内置 [Mozilla PDF.js](https://github.com/mozilla/pdf.js)（Apache-2.0）与离线 [MathLive](https://github.com/arnog/mathlive)（MIT），并致谢 [vscode-pdf](https://github.com/tomoki1207/vscode-pdfviewer)（MIT）的自定义阅读器架构启发。如果 **PDFReview** 帮到了你的论文修改与技术审阅，欢迎点一颗 **⭐ Star**！
