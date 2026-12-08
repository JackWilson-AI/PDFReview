# Changelog

All notable changes to **PDFReview** will be documented in this file.

## [0.1.0] - 2026-12-08

### Added
- **Word / MarkReview-Style Visual PDF Review**:
  - 5 semantic annotation types: `🔴 Delete` (one-click red strikethrough), `🔵 Modify`, `🟢 Insert After`, `🟡 Question` (discuss first, do not edit source), and `📌 Pin Note` for figures, equations, tables, and layouts.
  - Multi-page selection highlighting with zoom-invariant percentage overlays and exact DOM `Range` context extraction (80 chars before/after) to avoid ambiguity on repeated phrases.
  - Real-time auto-sync to structured `<filename>.review.md` checklists (sorted by page and reading order) plus portable `.<filename>.pdfreview.json` metadata.
  - **Bidirectional Markdown Resolution Sync**: checking off `- [ ]` → `- [x]` (and optional `- **AI Resolution**: ...`) in `.review.md` automatically updates PDF highlights and review cards in real time.
  - 4 built-in document scenario presets (`General Document`, `Manuscript & Response Letter`, `Thesis / Dissertation`, `Proposal / Grant / RFC`) plus customizable AI instruction and clipboard prompt templates.
- **Dual-Track & Streaming Translation**:
  - Zero-config Google Translate with automatic system proxy detection and HTTP CONNECT tunneling.
  - Universal **OpenAI-compatible LLM engine with real-time SSE token streaming** and automatic `AbortController` cancellation (supports DeepSeek, OpenAI, Gemini OpenAI-compat, Qwen, and pure offline localhost **Ollama / LM Studio**).
  - Official **DeepL Free / Pro API** support.
  - Smart CJK/English text cleaning (LaTeX ligature restoration, cross-line hyphen rejoining, CJK spurious space cleanup) and one-click `✨ AI Refine` / `⇄ Flip` actions.
- **Privacy-First & Remote-SSH Native**:
  - **Local-Only Privacy Mode** (`pdfreview.privacy.localOnlyMode`) strictly blocking all cloud translation endpoints while allowing offline review and localhost Ollama.
  - `extensionKind: ["ui", "workspace"]` with full `vscode.workspace.fs` remote URI support so installing locally once serves all Remote-SSH servers seamlessly.
  - Zero-lock PDF hot reload with `%%EOF` completeness check preserving current page and zoom level.
- **Full EN / 简体中文 Bilingual Experience**:
  - Instant `EN | 中` toggle right inside the viewer sidebar plus localized VS Code settings (`package.nls.json` / `package.nls.zh-cn.json`) and cross-language `.review.md` synchronization.
