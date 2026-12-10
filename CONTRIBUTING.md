# Contributing to PDFReview / 参与 PDFReview 共创

Thank you for your interest in co-creating **PDFReview**! Every substantive contribution—code, translation engines, PDF text-cleaning rules, UI/UX polish, i18n locales, tests, or documentation—is warmly welcomed and automatically credited in GitHub's **Contributors** list, the README contributor wall, and Release Notes.

感谢你对 **PDFReview** 开源共创的兴趣！任何实质性贡献（代码功能、翻译引擎适配、PDF 文本清洗规则、界面交互打磨、多语言支持、单元测试或文档改进）都将在 PR 合并后**自动计入 GitHub 右侧「贡献者（Contributors）」榜单**、README 贡献者头像墙与 Release 致谢名单。

---

## How Co-Creation Works / 共创方式

1. **Pick a Task or Propose an Idea / 认领任务或提出想法**
   - Browse [Issues labeled `good first issue` or `help wanted`](https://github.com/JackWilson-AI/PDFReview/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and leave a comment to claim one.
   - For open-ended feature ideas, architecture RFCs, or Q&A, start a thread in [GitHub Discussions](https://github.com/JackWilson-AI/PDFReview/discussions).
2. **Fork & Branch / Fork 并新建分支**
   ```bash
   git clone https://github.com/<your-username>/PDFReview.git
   cd PDFReview
   git checkout -b feat/your-feature-name
   ```
3. **Develop & Debug in VS Code / 本地运行与调试**
   - **Zero runtime npm dependencies** — requires only **Node.js `>= 18`** and VS Code `>= 1.70.0`.
   - Open the folder in VS Code and press **`F5`** to launch an Extension Development Host window, then open any `.pdf` file to test live.
4. **Run Automated Tests / 运行自动化测试**
   ```bash
   npm test          # Runs built-in node --test suite under test/*.test.js
   npm run package   # Optional: verify VSIX packaging cleanly
   ```
5. **Open a Pull Request / 提交 Pull Request**
   - Push your branch to your fork and open a Pull Request targeting `main`.
   - Fill out the PR checklist and attach a screenshot or short GIF for UI changes.
   - Once CI passes and your PR is reviewed & merged into `main`, GitHub will **automatically add you to the repository's Contributors list**!

> **Note on Credit / 关于贡献署名**：GitHub's sidebar **Contributors** list is generated automatically from commits merged into `main` (including PR merges and `Co-authored-by:` trailers). Make sure your `git config user.email` matches an email verified on your GitHub account.

---

## Project Architecture Map / 核心代码导览

| Path | Responsibility | Great First Contributions |
| :--- | :--- | :--- |
| `src/core/translator.js` | Google Direct, OpenAI-compat SSE streaming, DeepL, proxy & local-only guard | Add new translation providers (e.g. LibreTranslate, Microsoft, Baidu, Youdao) |
| `src/core/textCleaner.js` | LaTeX ligature restoration, hyphen-wrap joining, CJK PDF space cleanup | Improve edge-case cleaning rules for math / multi-column / CJK PDFs |
| `src/core/reviewStore.js` | `.review.md` & `.<file>.pdfreview.json` generation and two-way `[x]` sync | New export formats (LaTeX rebuttal, CSV/HTML summary), custom presets |
| `src/core/i18n.js` & `package.nls.*.json` | UI strings, presets, and exported `.review.md` bilingual templates | Add new interface languages (`ja`, `zh-TW`, `de`, `fr`, `ko`, etc.) |
| `src/webview/main.js` & `pdfreview.css` | PDF.js viewer overlay, redline highlights, pins, sidebar, floating bubble | Shortcuts, search UX, outline/thumbnail improvements, theme polish |
| `src/pdfPreview.js` & `src/extension.js` | Custom Editor lifecycle, zero-lock `%%EOF` hot reload, `vscode.workspace.fs` | Remote-SSH edge cases, workspace commands, settings UX |
| `test/*.test.js` | Zero-dependency `node:test` unit test suite | Unit tests covering new features & bug fixes |

---

## Engineering Guardrails / 核心开发原则

Please keep these core principles in mind when contributing:

- **Zero External Runtime Dependencies**: Keep `PDFReview` lightweight and dependency-free at runtime (use Node.js built-ins and bundled `lib/pdfjs`).
- **Privacy First (`localOnlyMode`)**: Never send document data or telemetry to external servers in the background; any new translation provider **must** respect `pdfreview.privacy.localOnlyMode`.
- **Zero-Lock & Remote-SSH Safe**: Never mutate or lock the user's PDF file; use `vscode.workspace.fs` (not raw Node `fs`) for workspace file I/O so Remote-SSH stays native.
- **Keep `npm test` Green**: Add or update unit tests in `test/` for core logic changes.

---

## Code of Conduct / 社区准则

Be respectful, constructive, and collaborative. Welcome newcomers, review code thoughtfully, and focus on making **PDFReview** genuinely helpful for researchers, engineers, and writers everywhere.
