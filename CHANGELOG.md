# Changelog

All notable changes to **PDFReview** will be documented in this file.

## [0.2.1] - 2026-12-15

### Fixed & Improved — Click-to-LaTeX SyncTeX Navigation
- **Instant Click-to-LaTeX Navigation (`Ctrl + Click` & Auto Plain-Click Sync)**:
  - **`Ctrl + Click`** (`Cmd + Click` on macOS) anywhere on a PDF now jumps immediately (0ms delay) to the exact `.tex` line in side-by-side split view—no awkward double-click required (`Ctrl + Double-Click` remains supported).
  - **Automatic Plain-Click Sync (`pdfreview.synctex.clickJump`, default `"auto"`)**: whenever a `.tex` file is already open side-by-side or the top-bar **`</> LaTeX`** Sync toggle is active, plain single-clicking any sentence, equation, or figure on the PDF automatically scrolls and flashes the exact `.tex` line without stealing PDF focus or interfering with drag-selection, double-click translation, or PDF internal links.
  - Clicking **`</> LaTeX`** now jumps to the section currently visible on screen (instead of line 1 of `main.tex`), toggles live Click-to-LaTeX Sync (`</> LaTeX Sync: ON`), and renders a crisp blue click-ripple indicator on the PDF.
- **Overhauled Pure-JS SyncTeX Parser (100% Parity with TeX Live `pdflatex` & `xelatex`)**:
  - Added full **hierarchical `(` hbox tree resolution** and TeX **paragraph-terminator artifact filtering**, eliminating the classic SyncTeX off-by-N-lines / wrong-file jump caused by leading `x` and trailing `\parfillskip` nodes carrying the paragraph-end tag (including after `\input{sections/...}`).
  - Added full support for **SyncTeX `=` coordinate shorthand** (`-synctex=1/2/-1`), **leftward kern geometry (`k`: `[h - w, h]`)**, **XeLaTeX glue-only lines**, and PDF.js `convertToPdfPoint` MediaBox/rotation coordinates.
  - Filtered TeX system/generated files (`.cls`, `.sty`, `texmf-dist`, `.aux`, `.bbl`, `.toc`) so section headings, captions, and citations never jump into system packages, with multi-candidate ranked fallback.
- **Resilient `.synctex.gz` & `.tex` Discovery + Same-Column Text-Anchor Fallback**:
  - Searches exact raw PDF stems first (fixing filenames with spaces, parentheses, or CJK characters) across PDF directory, parent directory, and common LaTeX build dirs (`build/`, `out/`, `output/`, `aux/`), and invalidates SyncTeX cache on PDF rebuild.
  - Resolves Overleaf `/compile/` prefixes, extensionless `\input` paths, nested subpaths (`sections/method.tex`), and recursive workspace `**/*.tex` files.
  - Upgraded `.synctex.gz`-free fallback with **same-column visual line extraction** (no left/right column mixing in two-column IEEE/ACM papers), CJK n-gram matching, `\section`/`\caption` unwrapping, and exact-line cursor centering in `.tex`.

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
