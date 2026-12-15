<div align="center">

<img src="./media/icon.png" alt="PDFReview Logo" width="88" height="88" />

# PDFReview

**Word-Style Visual PDF Review, Two-Way Markdown Checklists for AI Agents, & Real-Time Streaming Translation in VS Code**

[![VS Code Marketplace](https://vsmarketplacebadges.dev/version-short/xd11012202.pdfreview-ai.svg?style=flat-square&label=VS%20Code%20Marketplace&color=007acc)](https://marketplace.visualstudio.com/items?itemName=xd11012202.pdfreview-ai)
[![VS Code Installs](https://vsmarketplacebadges.dev/installs-short/xd11012202.pdfreview-ai.svg?style=flat-square&label=VS%20Code%20Installs&color=0f766e)](https://marketplace.visualstudio.com/items?itemName=xd11012202.pdfreview-ai)
[![Open VSX Registry](https://img.shields.io/open-vsx/v/xd11012202/pdfreview-ai?style=flat-square&label=Open%20VSX&color=a60ee5&logo=eclipseide)](https://open-vsx.org/extension/xd11012202/pdfreview-ai)
[![Open VSX Downloads](https://img.shields.io/open-vsx/dt/xd11012202/pdfreview-ai?style=flat-square&label=Open%20VSX%20Downloads&color=7c3aed)](https://open-vsx.org/extension/xd11012202/pdfreview-ai)
[![GitHub Stars](https://img.shields.io/github/stars/JackWilson-AI/PDFReview?style=flat-square&color=eab308)](https://github.com/JackWilson-AI/PDFReview/stargazers)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)
[![Local-Only Privacy](https://img.shields.io/badge/privacy-Local--Only%20%26%20Ollama-15803d?style=flat-square)](#privacy-first--local-only-mode)
[![Bilingual](https://img.shields.io/badge/i18n-English%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-2563eb?style=flat-square)](#key-features)
[![Remote-SSH](https://img.shields.io/badge/Remote--SSH-native-7c3aed?style=flat-square)](#key-features)

**English** · [简体中文](./README.zh-CN.md) · [Changelog](./CHANGELOG.md) · [Contributing](./CONTRIBUTING.md) · [Discussions](https://github.com/JackWilson-AI/PDFReview/discussions) · [Sister Project: MarkReview](https://github.com/JackWilson-AI/MarkReview)

</div>

---

> **Select text or drop a pin on any PDF → Instant dual-track translation & Word-style redline comments → Auto-synced `<file>.review.md` checklist → Paste one prompt to Claude Code / Cursor / Antigravity / Codex → AI edits your source files & checks off `- [x]` → Live zero-lock PDF hot reload.**

> **🆕 What's New in v0.2.1 — Instant Click-to-LaTeX SyncTeX Navigation**:
> - **`Ctrl + Click` (`Cmd + Click`)** anywhere on the PDF jumps immediately (0ms delay) to the exact `.tex` line in side-by-side split view.
> - **Auto Plain-Click Sync (`pdfreview.synctex.clickJump`, default `auto`)**: when a `.tex` editor is open side-by-side or **`</> LaTeX`** Sync is active, simply single-click any sentence/equation/figure on the PDF to follow along in `.tex` without stealing focus or disrupting text selection.
> - **Overhauled Pure-JS SyncTeX Parser**: full `pdflatex` / `xelatex` / `lualatex` hbox-tree parity, `=` shorthand, paragraph-end artifact filtering, `.cls`/`.sty` filtering, `build/`/`out/` + Overleaf path support, and same-column text-anchor fallback when `.synctex.gz` is absent. ([Full Changelog](./CHANGELOG.md))

<div align="center">
  <img src="./media/demo.gif" alt="PDFReview v0.2.1 Full Feature Demo" width="96%" />
  <br/>
  <sub>🎬 <a href="https://github.com/JackWilson-AI/PDFReview/releases/download/v0.2.1/PDFReview_Demo_v0.2.1.mp4">Watch / Download 1280×720 HD Demo Video (MP4, v0.2.1 Full Walkthrough)</a></sub>
</div>

---

## Why PDFReview?

Most PDF extensions either **only translate** (no review workflow) or **mutate/lock the PDF binary** (breaking LaTeX/Typst/Word rebuilds and failing to guide AI coding agents back to your source files).

**PDFReview** is the PDF sibling of [**MarkReview**](https://github.com/JackWilson-AI/MarkReview)—built for reviewing **manuscript revisions, reviewer response letters (rebuttals), dissertations/theses, technical RFCs, and grant/project proposals** right inside VS Code, Cursor, and Antigravity:

| Scenario | Source Files | How PDFReview Closes the Loop |
| :--- | :--- | :--- |
| **Manuscripts & Response Letters** | `.tex` / Overleaf / LaTeX | Redline the compiled PDF without locking it; keep marked-up manuscript, clean draft, and rebuttal quotes synchronized via `.review.md` |
| **Theses & Dissertations** | Multi-chapter `.tex` / `.typ` | Annotate across pages with exact 80-char DOM context anchors so AI finds the right chapter file immediately |
| **Project Proposals / Grants / RFCs** | `.md` / `.docx` / `.typ` | Clean Chinese & English PDF extraction, pin notes on architecture diagrams & budget tables, zero-cloud Local-Only Mode for confidential drafts |
| **Reading & Translating Literature** | Any `.pdf` | Instant selection translation (Google / DeepL) + on-demand **`✨ AI Refine`** via OpenAI-compatible SSE streaming or 100% offline localhost **Ollama** |

---

## Key Features

- **🔴🔵🟢🟡📌 Word-Style Visual Redline Review (Zero PDF Lock)**
  - **Text-selection annotations**: `🔴 Delete` (one-click red strikethrough, no typing required), `🔵 Modify`, `🟢 Insert After`, and `🟡 Question` (instructs AI to discuss first without editing source).
  - **Bubble Mode In-Place Cards (`✓` / `Edit` / `∑` / `</>` / `✕`)**: Hover or click any `#1` badge or region box right in Bubble Mode to view, resolve, edit inline, launch the formula editor, jump to `.tex`, or delete without ever forcing the sidebar open.
  - **Draggable & Resizable Figure / Table / Equation Region Boxes (`▭ Box / Pin`)**: Drag a rectangle over any figure, subfigure, table, or equation (or single-click for a pin). Auto-detects `Fig. 1` / `Table I` / `Eq. (4)` captions, lets you drag/resize anytime, and optionally crops high-DPI PNG snapshots into `crops/` (`pdfreview.review.captureRegionSnapshots`) for multimodal AI agents.
  - **Offline MathLive Visual Formula Editor (MathType-Style) & Half-LaTeX / Half-PDF Split (`</> LaTeX`)**:
    - Built-in 100% offline **MathLive** WYSIWYG math editor with a quick template ribbon + full virtual keyboard + live two-way LaTeX code box.
    - Pure Node.js zero-dependency **`.synctex.gz` parser** (full `pdflatex` / `xelatex` / `lualatex` hbox tree & `=` shorthand support) + same-column fuzzy `.tex` fallback: press **`Ctrl + Click`** anywhere on the PDF—or simply **plain-click** when a `.tex` editor is open side-by-side / **`</> LaTeX`** Sync is active—to jump directly to the exact `.tex` line, auto-load equations into MathLive, and write edits back atomically (`Ctrl+Z` undoable while preserving `\label{...}`).
  - **Zoom-Invariant & Multi-Page Highlights**: Percentage-based overlays re-attach cleanly on zoom and span across page boundaries (`Pages 2–3`).
  - **Exact DOM Context Anchors**: Captures 80 characters before and after the actual DOM selection range—zero ambiguity even when short phrases repeat multiple times on the same page.
- **📝 Live Auto-Synced `.review.md` & Two-Way `[x]` Resolution**
  - Every add, edit, delete, or check-off automatically updates `<filename>.review.md` (sorted in document reading order) and portable `.<filename>.pdfreview.json` (survives folder moves and team sharing).
  - Click **`📋 Copy AI Prompt`** (or press `Ctrl+S`) and paste into **Claude Code, Antigravity, Cursor, or Codex**.
  - When AI (or you) marks `- [ ]` → `- [x]` and writes `- **AI Resolution**: ...` inside `.review.md`, PDFReview **automatically syncs** the resolved status back to the PDF overlay and sidebar in real time.
- **🌐 Dual-Track & Real-Time Streaming Translation**
  - **Google Direct Translate**: Zero-config, automatically detects system HTTP proxy (`HTTPS_PROXY` / Windows Internet Settings) and tunnels over TLS.
  - **OpenAI-Compatible LLM (Real-Time SSE Streaming)**: Works with **OpenAI, DeepSeek, Gemini (OpenAI-compat), Qwen, OpenRouter, and local Ollama / LM Studio** (`http://localhost:11434/v1`). Streams tokens live with automatic `AbortController` cancellation on new selections.
  - **DeepL Official API**: Supports both Free (`:fx`) and Pro API keys.
  - **Smart CJK & LaTeX Cleaning**: Restores LaTeX ligatures (`ﬁ`, `ﬂ`), rejoins hyphenated line wraps, removes spurious CJK PDF spaces, and provides one-click **`✨ AI Refine`** & **`⇄ Flip`** (reverse language).
- **🔒 Privacy-First Local-Only Mode**
  - Enable `pdfreview.privacy.localOnlyMode` to strictly block all external cloud endpoints—only offline PDF review and `localhost` / `127.0.0.1` Ollama / LM Studio endpoints are permitted.
- **🌐 Remote-SSH Native & Instant `EN | 中` Bilingual UI**
  - `extensionKind: ["ui", "workspace"]` powered by `vscode.workspace.fs`: install locally once to review and save `.review.md` seamlessly on all Remote-SSH Linux / GPU servers while keeping translation on your local network/proxy.
  - Instant **`EN | 中`** toggle inside the sidebar switches UI, presets, and exported `.review.md` language in one click—with cross-language sync compatibility.
- **⚡ Zero-Lock Safe Hot Reload**
  - Verifies `%%EOF` completeness before reloading after LaTeX/Typst/Word recompilation, preserving your exact page, scroll position, and zoom level.

---

## Screenshots

| Dual-Track & Streaming AI Translation | Bubble Mode In-Place Card & Draggable Figure Box (`✓ / Edit / ∑ / </> / ✕`) |
| :---: | :---: |
| <img src="./media/screenshots/01-review-and-translate.png" alt="Review and Translate" width="100%" /> | <img src="./media/screenshots/02-ai-streaming-and-pin.png" alt="Bubble Card and Draggable Figure Region Box" width="100%" /> |
| **Offline MathLive Visual Formula Editor** | **Click-to-LaTeX SyncTeX 50/50 Split & Auto Edit Trail (`v0.2.1`)** |
| <img src="./media/screenshots/03-markdown-two-way-sync.png" alt="MathLive Visual Formula Editor" width="100%" /> | <img src="./media/screenshots/05-latex-half-split.png" alt="Click-to-LaTeX SyncTeX 50/50 Split Mode" width="100%" /> |
| **One-Click Full AI Prompt (PDF Review + LaTeX Audit Trail)** | **Two-Way `[x]` Sync, Local-Only Ollama & Instant `EN \| 中` Switch** |
| <img src="./media/screenshots/06-ai-prompt-preview.png" alt="Clipboard AI Prompt Preview" width="100%" /> | <img src="./media/screenshots/04-bilingual-en-mode.png" alt="Bilingual EN Mode with LaTeX Edit Trail" width="100%" /> |

---

## Quick Installation

### Option 1: Extension Marketplace
- **VS Code**: Search **`PDFReview`** (`xd11012202.pdfreview-ai`) in Extensions (`Ctrl+Shift+X`), or run:
  ```bash
  code --install-extension xd11012202.pdfreview-ai
  ```
- **Cursor / Antigravity / Windsurf / VSCodium**: Search **`PDFReview`** (`xd11012202.pdfreview-ai`) directly in the built-in Open VSX extension panel.

### Option 2: Offline `.vsix` Package
Download `pdfreview-ai-0.2.1.vsix` from [GitHub Releases](https://github.com/JackWilson-AI/PDFReview/releases) and install via **Extensions → `...` → Install from VSIX...**.

---

## Configuring Custom Streaming LLMs & Offline Ollama

Click **`⚙ Settings`** in the PDFReview sidebar (or search `pdfreview` in VS Code Settings):

| Provider | `pdfreview.translation.openai.baseUrl` | `model` | `apiKey` |
| :--- | :--- | :--- | :--- |
| **Local Ollama (100% Offline)** | `http://localhost:11434/v1` | `qwen2.5:7b` | *(leave empty)* |
| **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat` | Your DeepSeek Key |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4o-mini` | Your OpenAI Key |
| **Gemini (OpenAI-compat)** | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` | Your Gemini Key |
| **DeepL Official API** | *(set `pdfreview.translation.deepl.apiKey`)* | — | Free (`:fx`) or Pro Key |

---

## Keyboard Shortcuts

- `Enter` *(in review note box)*: Save as `🔵 Modify` (or `📌 Pin`); `Shift + Enter` inserts a newline
- `Alt + 1 / 2 / 3 / 4` *(in review note box)*: Submit `🔴 Delete` / `🔵 Modify` / `🟢 Insert` / `🟡 Question`
- `Ctrl + Click` (`Cmd + Click`) *(anywhere on PDF)*: Jump directly to the exact `.tex` line / equation / figure in native Half-LaTeX / Half-PDF split mode
- Plain Single-Click *(when `.tex` is open side-by-side or `</> LaTeX` Sync is active)*: Automatically navigate the side-by-side `.tex` editor to the exact clicked line (configurable via `pdfreview.synctex.clickJump`)
- `Ctrl + S` (`Cmd + S`): Sync `.review.md` and copy the AI agent prompt to clipboard
- `Esc`: Exit Box/Pin mode, close Popover / MathLive modal / floating bubble

---

## Building & Testing Locally

Zero external runtime npm dependencies—requires only Node.js (`>= 18`):

```bash
git clone https://github.com/JackWilson-AI/PDFReview.git
cd PDFReview
npm test        # Run built-in node:test suite
npm run package # Build pdfreview-ai-0.2.1.vsix
```

---

## Sister Project & Ecosystem

Reviewing **Markdown** documents with inline redlining, vector preview zoom (`− 100% +` & `Ctrl+Wheel`), and formal math verification (`SymPy` / `Z3` / `Lean 4`)? Check out our sister extension **[MarkReview](https://github.com/JackWilson-AI/MarkReview)** (`xd11012202.markreview-ai`)!

## Co-Creation & Contributors

**PDFReview** welcomes open-source co-creators! Whether you want to add a new translation engine, improve CJK/LaTeX text cleaning, build new export formats, localize the UI, or report bugs:

- Read the **[Contributing Guide](./CONTRIBUTING.md)** for local setup (`F5` debug, `npm test`, zero-dependency architecture).
- Claim an open task labeled [`good first issue`](https://github.com/JackWilson-AI/PDFReview/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) / [`help wanted`](https://github.com/JackWilson-AI/PDFReview/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22), or pitch ideas in **[Discussions](https://github.com/JackWilson-AI/PDFReview/discussions)**.
- Every merged PR is automatically credited in GitHub's **Contributors** list and below:
- **Core Co-Creators**: [@JackWilson-AI](https://github.com/JackWilson-AI), [@zhenxing-Zhang](https://github.com/zhenxing-Zhang), [@Echo-Beauty](https://github.com/Echo-Beauty)

<a href="https://github.com/JackWilson-AI/PDFReview/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=JackWilson-AI/PDFReview" alt="PDFReview Contributors" />
</a>

---

## License & Acknowledgments

Released under the **[MIT License](./LICENSE)** (see also [Third-Party Notices](./THIRD_PARTY_NOTICES.md)). Built with [Mozilla PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) and offline [MathLive](https://github.com/arnog/mathlive) (MIT), and inspired by the custom-editor viewer architecture of [vscode-pdf](https://github.com/tomoki1207/vscode-pdfviewer) (MIT).
