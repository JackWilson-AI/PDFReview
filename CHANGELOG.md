# Changelog

All notable changes to **PDFReview** will be documented in this file.

## [0.2.0] - 2026-12-10

### Added
- **Bubble Mode In-Place Annotation Cards (`✓` / `Edit` / `∑` / `</>` / `✕`)**:
  - Hovering or clicking any numbered marker (`#1`, `📌 #5`, or region box `🖼️ #6`) in Bubble Mode pops up a sleek dark annotation card directly beside the highlight—no forced sidebar toggle.
  - Supports instant resolve/reopen (`✓`), full in-place editing (text, red/blue/green/yellow kind or figure/table/equation tag), visual formula editing (`∑`), direct LaTeX jump (`</>`), and one-click deletion (`✕`).
- **Offline MathLive Visual Formula Editor (MathType-Style WYSIWYG) + Half-LaTeX / Half-PDF Split Mode**:
  - Bundled offline **MathLive (`0.111.4`, MIT)** with local KaTeX fonts and zero external network calls: click-to-insert MathType-style ribbon (fractions, powers, subscripts, roots, sums, integrals, partials, matrices, Greek letters) + full virtual math keyboard + two-way synced LaTeX code box.
  - Pure Node.js zero-dependency **`.synctex.gz` parser** + smart fuzzy `.tex` text/caption fallback (100% Remote-SSH native): click **`</> LaTeX`** or press **`Ctrl + Double-Click`** anywhere on the PDF to open native VS Code **Half-LaTeX / Half-PDF** side-by-side editing and highlight the exact `.tex` line/equation/figure/table block.
  - Auto-extracts `\begin{equation}` / `align` / `\[...\]` / inline `$...$` from `.tex` into MathLive and supports atomic, `Ctrl+Z`-undoable **direct write-back to `.tex`** (preserving `\label{...}`) plus one-click LaTeX Workshop rebuild (`⚡ Rebuild PDF`), or attaching `$$...$$` directly into `.review.md`.
  - **Automatic LaTeX Direct-Edit Work Trail (`pdfreview.review.trackLatexEdits`, default `true`)**: both MathLive `.tex` write-backs and manual `.tex` saves in split mode are automatically coalesced into compact Before/After hunks at the bottom of `.review.md` so AI agents can **audit syntax/math/consistency**, sync response letters/clean copies, and check off `- [x]` without silently reverting author changes.
- **Draggable & Resizable Figure / Table / Equation Region Box Annotations + Optional PNG Snapshots**:
  - Upgraded **`▭ Box / Pin`** tool: drag a rectangle over any figure, subfigure, table, or equation (or single-click to drop a pin). Automatically detects nearby captions (`Fig. 1`, `Table I`, `Eq. (4)`) and element types (`🖼️ Figure`, `📊 Table`, `∑ Equation`, `▭ Region`).
  - Anytime correction: drag box borders/badge to reposition or drag any of the 4 corner handles to resize; coordinates and crops re-sync automatically.
  - Configurable **`pdfreview.review.captureRegionSnapshots`** setting (default `true`): automatically crops high-DPI PNG thumbnails into `crops/` and embeds `![...](crops/...)` in `.review.md` for multimodal AI review.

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
