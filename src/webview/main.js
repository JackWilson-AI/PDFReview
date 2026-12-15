"use strict";

(function () {
  const vscodeApi = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;

  function loadConfig() {
    const elem = document.getElementById("pdfreview-config");
    if (elem) return JSON.parse(elem.getAttribute("data-config"));
    throw new Error("PDFReview configuration missing.");
  }

  function cursorTools(name) { return name === "hand" ? 1 : 0; }
  function scrollMode(name) {
    switch (name) {
      case "vertical": return 0;
      case "horizontal": return 1;
      case "wrapped": return 2;
      default: return -1;
    }
  }
  function spreadMode(name) {
    switch (name) {
      case "none": return 0;
      case "odd": return 1;
      case "even": return 2;
      default: return -1;
    }
  }

  function cleanPdfText(raw) {
    if (!raw) return "";
    let s = raw
      .replace(/\uFB00/g, "ff")
      .replace(/\uFB01/g, "fi")
      .replace(/\uFB02/g, "fl")
      .replace(/\uFB03/g, "ffi")
      .replace(/\uFB04/g, "ffl")
      .replace(/\u00A0/g, " ")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n");
    s = s.replace(/([A-Za-z])-\s*\n\s*([a-z])/g, "$1$2");
    s = s.replace(/([\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF])\s*\n+\s*([\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF])/g, "$1$2");
    s = s.replace(/\s*\n+\s*/g, " ");
    const cjkSpaceRe = /([\u3400-\u9FFF\uF900-\uFAFF])\s+([\u3400-\u9FFF\uF900-\uFAFF])/g;
    s = s.replace(cjkSpaceRe, "$1$2").replace(cjkSpaceRe, "$1$2");
    s = s.replace(/([\u3400-\u9FFF\uF900-\uFAFF])\s+([，。；：！？、）》】])/g, "$1$2");
    s = s.replace(/([，。；：！？、）》】])\s+([\u3400-\u9FFF\uF900-\uFAFF])/g, "$1$2");
    s = s.replace(/([（《【])\s+([\u3400-\u9FFF\uF900-\uFAFF])/g, "$1$2");
    s = s.replace(/[ \t]{2,}/g, " ").trim();
    return s;
  }

  function analyzeTextLanguage(text) {
    const s = (text || "").trim();
    const latinCount = (s.match(/[A-Za-z]/g) || []).length;
    const cjkCount = (s.match(/[\u3400-\u9FFF\uF900-\uFAFF]/g) || []).length;
    let dominant = "symbol";
    if (cjkCount > 0 && latinCount === 0) dominant = "cjk";
    else if (latinCount > 0 && cjkCount === 0) dominant = "latin";
    else if (cjkCount > 0 && latinCount > 0) dominant = cjkCount * 2.5 >= latinCount ? "cjk" : "latin";
    return { dominant, latinCount, cjkCount, hasTranslatableText: latinCount > 0 || cjkCount > 0 };
  }

  function shouldAutoTranslate(text, targetLang) {
    const info = analyzeTextLanguage(text);
    if (!info.hasTranslatableText) {
      return { auto: false, reason: "symbol", suggestedTargetLang: targetLang || "zh-CN", info };
    }
    const tl = (targetLang || "zh-CN").toLowerCase();
    if (tl.startsWith("zh") && info.dominant === "cjk") {
      return { auto: false, reason: "already-target-zh", suggestedTargetLang: "en", info };
    }
    if (tl.startsWith("en") && info.dominant === "latin") {
      return { auto: false, reason: "already-target-en", suggestedTargetLang: "zh-CN", info };
    }
    return { auto: true, reason: "translate", suggestedTargetLang: targetLang || "zh-CN", info };
  }

  // Full EN / ZH-CN Bilingual UI Strings
  const UI_TEXT = {
    en: {
      brandTitle: "PDFReview",
      toggleOn: "Select: ON",
      toggleOff: "Select: OFF",
      modeSidebar: "Sidebar",
      modeBubble: "Bubble",
      pinBtn: "▭ Box / Pin",
      pinActive: "▭ Drag Box / Click (Esc)",
      mathBtn: "∑ Formula",
      latexBtn: "</> LaTeX",
      latexBtnActive: "</> LaTeX Sync: ON",
      latexBtnTitle: "Open LaTeX Split & toggle Click-to-LaTeX sync (Ctrl+Click always jumps)",
      latexSyncOffToast: "</> Click-to-LaTeX sync paused (Ctrl+Click still jumps anytime)",
      localOnlyBadge: "🔒 Local-Only",
      copyPromptBtn: (n, dirty) => `📋 Copy AI Prompt (${n}${dirty ? "*" : ""})`,
      copyPromptShort: "📋 Copy Prompt",
      settingsBtn: "⚙ Settings",
      toBubbleBtn: "Bubble",
      toSideBtn: "Sidebar",
      aiRefineBtn: "✨ AI Refine",
      flipToEnBtn: "→ EN",
      flipToZhBtn: "→ 中文",
      copyBtn: "Copy",
      copiedBtn: "Copied ✓",
      switchedLangToast: "🌐 Switched UI & .review.md to English",
      openMdBtn: "📄 .review.md",
      configCtaBtn: "⚙ Configure Model / Ollama in Settings",
      sideStatusIdle: "Selection Translate & Redline Review",
      sideTransIdle: "Select any text on the PDF: instant translation appears here, and you can add Word-style Delete / Modify / Insert / Question comments below.",
      sideSrcIdle: "(Select text or click 📌 Pin on any figure/equation…)",
      inputPlaceholder: "Write review note (🔴 Delete & 🟡 Question allow empty; Enter = Modify, Alt+1..4 shortcuts)",
      btnDelete: "🔴 Delete",
      btnModify: "🔵 Modify",
      btnInsert: "🟢 Insert",
      btnQuestion: "🟡 Question",
      kindLabels: {
        delete: "🔴 Delete",
        modify: "🔵 Modify",
        insert: "🟢 Insert",
        question: "🟡 Question",
        pin: "📌 Pin",
        region: "▭ Region"
      },
      regionTypes: {
        figure: "🖼️ Figure",
        table: "📊 Table",
        equation: "∑ Equation",
        area: "▭ Region"
      },
      regionLocation: "▭ Region Box",
      regionPrompt: "▭ Region captured! Pick Figure/Table/Equation below, enter your comment and press Enter:",
      regionUpdatedToast: "▭ Region box updated & synced",
      popSaveBtn: "Save",
      popCancelBtn: "Cancel",
      popFormulaBtn: "∑",
      popLatexBtn: "</>",
      popResolveTitle: "Toggle Resolved",
      popEditTitle: "Edit Comment",
      popFormulaTitle: "Visual Formula Editor (MathLive)",
      popLatexTitle: "Jump to LaTeX Source",
      popDeleteTitle: "Delete Comment",
      mathModalTitle: "∑ Visual Formula Editor (MathLive)",
      mathDraftPill: "📝 Review Formula Draft",
      mathSearchingPill: "🔎 Locating .tex equation…",
      mathLinkedPill: (file, line) => `📄 ${file}:${line}`,
      mathLatexLabel: "Live LaTeX Source (two-way synced with visual editor above)",
      mathKbdBtn: "⌨ Math Keyboard",
      mathApplyTexBtn: "✅ Write Back to .tex",
      mathBuildTexBtn: "⚡ Rebuild PDF",
      mathSaveAnnoBtn: "📝 Attach to Review / .review.md",
      mathCopyBtn: "📋 Copy LaTeX",
      mathSavedTexToast: (file, line, logged) => logged
        ? `✅ Updated ${file}:${line} & logged work trail to .review.md`
        : `✅ Updated ${file}:${line} (Ctrl+Z undoable)`,
      latexTrailHeader: (pending, total) => `📝 LaTeX Edit Trail (${pending} to audit / ${total})`,
      latexTrailSyncedToast: (file) => `📝 Logged ${file} edits into .review.md for AI audit`,
      latexTrailMathOrigin: "∑ MathLive",
      latexTrailManualOrigin: "✏️ .tex Edit",
      mathAttachedToast: "✅ Formula attached & synced to .review.md",
      mathEmptyToast: "✏️ Enter a formula first.",
      latexOpenedToast: (file, line, method, isAutoSync) => {
        const tag = method === "synctex" ? "SyncTeX" : (method === "text-anchor" ? "Text Match" : "Main");
        return isAutoSync
          ? `</> ${file}:${line} (${tag})`
          : `</> Jumped to ${file}:${line} (${tag})`;
      },
      formulaNoteDefault: "Update equation as specified below.",
      listHeader: (pending, total) => `Review List (${pending} open / ${total})`,
      syncOk: "✓ .review.md synced",
      syncDirty: "● Syncing…",
      syncUnsaved: "● Unsaved",
      filterAll: (n) => `All(${n})`,
      filterPending: (n) => `Open(${n})`,
      filterResolved: (n) => `Done(${n})`,
      hideDone: "Hide Done",
      showDone: "Show Done",
      purgeDone: "Purge Done",
      clearAll: "Clear",
      resolvedTag: "Done",
      editBtn: "Edit",
      emptyList: "No review comments yet. Select PDF text and click Delete / Modify / Insert / Question, or place a 📌 Pin. Changes auto-sync to .review.md.",
      emptyPending: "All review comments are resolved!",
      emptyResolved: "No resolved comments yet. When AI checks off - [x] in .review.md or you click ✓, items appear here.",
      defaultDeleteNote: "(Delete selected text)",
      defaultQuestionNote: "(Explain & discuss first, do not edit yet)",
      pageFmt: (s, e) => (e > s ? `Pages ${s}–${e}` : `Page ${s}`),
      contTag: (n, res) => `${res ? "✓ " : ""}#${n} cont.`,
      pinLocation: "📌 Page Pin Note",
      pinNearbyPrefix: "Nearby text/caption: ",
      pinPrompt: "📌 Pin placed! Enter your comment for this figure/equation/layout below and press Enter:",
      pinToast: "▭ Drag a rectangle over any figure, table, or equation, or single-click to pin (Esc to cancel)",
      needSelectionToast: "⚠️ Select text on the PDF or click 📌 Pin first.",
      needCommentToast: "✏️ Enter a comment before clicking Modify / Insert / Pin (Delete & Question allow empty).",
      addedToast: (n, label) => `Added #${n} ${label} (auto-synced to .review.md)`,
      switchedEngineToast: (name) => `Translation engine: ${name}`,
      openaiHintToast: "✨ Switched to AI Streaming: configure Base URL & Model in Settings (Ollama needs no API Key).",
      deeplHintToast: "🌐 Switched to DeepL: add your DeepL API Key in Settings.",
      localOnlyToast: "🔒 Local-Only Mode active: using localhost AI or offline review only.",
      syncedMdToast: "✅ Synced resolved states from .review.md",
      savedCopiedToast: (total, pending) => `📋 Saved ${total} comments (${pending} open) & copied AI prompt!`,
      savedToast: "💾 Saved .review.md",
      reloadedToast: "✅ PDF reloaded while preserving current page",
      purgedToast: (n) => `🧹 Purged ${n} resolved comment(s)`,
      noPurgeToast: "No resolved comments to purge.",
      clearedToast: "🧹 Cleared all comments & synced .review.md",
      translating: "Translating…",
      aiStreaming: "Streaming from custom model…",
      transStatusLoading: "🌐 Translating…",
      aiStatusLoading: "✨ AI Streaming…",
      transFailed: "⚠️ Translation Notice",
      readyTitle: "✏️ Ready to Review",
      readyHintSameZh: "Chinese selection ready for review (click ⇄ Flip or ✨ AI Refine to translate to English).",
      readyHintSameEn: "English selection ready for review (click ⇄ Flip or ✨ AI Refine to translate).",
      readyHintSymbol: "Symbol / equation selected. Click Delete / Modify / Insert / Question below to comment.",
      readyHintLocalOnly: "🔒 Local-Only Privacy Mode: ready for offline review (or configure localhost Ollama in Settings).",
      editingHeader: (label, pageStr) => `✏️ Editing (${label} · ${pageStr})`
    },
    "zh-CN": {
      brandTitle: "PDFReview",
      toggleOn: "划词: 开",
      toggleOff: "划词: 关",
      modeSidebar: "右侧栏",
      modeBubble: "气泡",
      pinBtn: "▭ 框图/便签",
      pinActive: "▭ 拖框/点针 (Esc)",
      mathBtn: "∑ 公式",
      latexBtn: "</> LaTeX",
      latexBtnActive: "</> LaTeX 联动: 开",
      latexBtnTitle: "开启 LaTeX 分屏并联动单击跳转（按住 Ctrl+单击 随时可用）",
      latexSyncOffToast: "</> 已暂停单击联动（Ctrl+单击 仍可随时精准跳转 LaTeX）",
      localOnlyBadge: "🔒 本地隐私",
      copyPromptBtn: (n, dirty) => `📋 复制AI口令 (${n}${dirty ? "*" : ""})`,
      copyPromptShort: "📋 复制AI口令",
      settingsBtn: "⚙ 设置",
      toBubbleBtn: "切气泡",
      toSideBtn: "侧栏",
      aiRefineBtn: "✨ AI精译",
      flipToEnBtn: "译→EN",
      flipToZhBtn: "译→中",
      copyBtn: "复制",
      copiedBtn: "已复制 ✓",
      switchedLangToast: "🌐 已切换界面与 .review.md 为简体中文",
      openMdBtn: "📄 .review.md",
      configCtaBtn: "⚙ 打开设置配置模型 / Ollama / Key",
      sideStatusIdle: "划词翻译 & Word 式审阅",
      sideTransIdle: "在左侧 PDF 划选任意词句：上方实时看翻译（支持 AI 流式精译），下方一键标【删除 / 修改 / 插入 / 疑问】。",
      sideSrcIdle: "（等待划词或点击顶部 📌 贴便签…）",
      inputPlaceholder: "输入审阅意见（🔴删除/🟡疑问可免填；Enter=存为修改，Alt+1..4 快捷提交）",
      btnDelete: "🔴 删除",
      btnModify: "🔵 修改",
      btnInsert: "🟢 插入",
      btnQuestion: "🟡 疑问",
      kindLabels: {
        delete: "🔴 删除",
        modify: "🔵 修改",
        insert: "🟢 插入",
        question: "🟡 疑问",
        pin: "📌 便签",
        region: "▭ 框选"
      },
      regionTypes: {
        figure: "🖼️ 图片",
        table: "📊 表格",
        equation: "∑ 公式",
        area: "▭ 区域"
      },
      regionLocation: "▭ 图表/区域框选",
      regionPrompt: "▭ 已框选区域！可在下方切换图片/表格/公式标签，输入批注意见后回车：",
      regionUpdatedToast: "▭ 框选区域已修正并自动同步",
      popSaveBtn: "保存",
      popCancelBtn: "取消",
      popFormulaBtn: "∑",
      popLatexBtn: "</>",
      popResolveTitle: "标记已解决 / 恢复",
      popEditTitle: "原地修改批注",
      popFormulaTitle: "可视化公式编辑器 (MathLive)",
      popLatexTitle: "分屏定位 LaTeX 源码",
      popDeleteTitle: "删除此批注",
      mathModalTitle: "∑ 可视化公式编辑器 (MathLive)",
      mathDraftPill: "📝 审阅公式草稿",
      mathSearchingPill: "🔎 正在定位 .tex 源公式…",
      mathLinkedPill: (file, line) => `📄 ${file}:${line}`,
      mathLatexLabel: "实时 LaTeX 代码（与上方所见即所得公式双向同步）",
      mathKbdBtn: "⌨ 完整数学键盘",
      mathApplyTexBtn: "✅ 直接写回 .tex 源码",
      mathBuildTexBtn: "⚡ 重编 PDF",
      mathSaveAnnoBtn: "📝 写入批注 / .review.md",
      mathCopyBtn: "📋 复制 LaTeX",
      mathSavedTexToast: (file, line, logged) => logged
        ? `✅ 已写回 ${file}:${line} 并记入 .review.md 供 AI 审查`
        : `✅ 已精准写回 ${file}:${line}（支持 Ctrl+Z 撤回）`,
      latexTrailHeader: (pending, total) => `📝 LaTeX 修改痕迹 (${pending}待审 / 共${total})`,
      latexTrailSyncedToast: (file) => `📝 已将 ${file} 的修改痕迹同步至 .review.md 供 AI 审查`,
      latexTrailMathOrigin: "∑ MathLive 直写",
      latexTrailManualOrigin: "✏️ .tex 手改",
      mathAttachedToast: "✅ 公式已写入批注并自动同步 .review.md",
      mathEmptyToast: "✏️ 请先在上方输入或编辑公式",
      latexOpenedToast: (file, line, method, isAutoSync) => {
        const tag = method === "synctex" ? "SyncTeX" : (method === "text-anchor" ? "文本匹配" : "主文件");
        return isAutoSync
          ? `</> ${file}:${line} (${tag})`
          : `</> 已定位到 ${file}:${line} (${tag})`;
      },
      formulaNoteDefault: "请按下方公式修改此处推导/表达式。",
      listHeader: (pending, total) => `审阅清单 (${pending}待办 / 共${total})`,
      syncOk: "✓ .review.md 已同步",
      syncDirty: "● 同步中…",
      syncUnsaved: "● 未保存",
      filterAll: (n) => `全部(${n})`,
      filterPending: (n) => `待处理(${n})`,
      filterResolved: (n) => `已解决(${n})`,
      hideDone: "隐已解",
      showDone: "显已解",
      purgeDone: "清已解",
      clearAll: "清空",
      resolvedTag: "已解决",
      editBtn: "改",
      emptyList: "暂无批注。划选 PDF 文字后点上方【删除/修改/插入/疑问】，或点顶部【📌贴便签】；所有更改自动同步到 .review.md。",
      emptyPending: "太棒了，当前没有待处理批注！",
      emptyResolved: "暂无已解决批注。AI 在 .review.md 勾成 - [x] 或手动点 ✓ 后将归入此处。",
      defaultDeleteNote: "（直接删除选中内容）",
      defaultQuestionNote: "（请先解释讨论，暂不改稿）",
      pageFmt: (s, e) => (e > s ? `第 ${s}–${e} 页` : `第 ${s} 页`),
      contTag: (n, res) => `${res ? "✓ " : ""}#${n}续`,
      pinLocation: "📌 页面定点便签",
      pinNearbyPrefix: "附近文本/图注: ",
      pinPrompt: "📌 已锁定页面落点，请在下方输入针对该图表/公式/版式的批注并回车：",
      pinToast: "▭ 按住左键拖拽框选图片/表格/公式，或单击直接贴便签（按 Esc 取消）",
      needSelectionToast: "⚠️ 请先在 PDF 上划选文字，或点顶部【📌贴便签】单击页面！",
      needCommentToast: "✏️ 请先填写修改/插入/便签要求后再提交（🔴删除与🟡疑问支持免填一键添加）",
      addedToast: (n, label) => `已添加 #${n} ${label}（已自动同步 .review.md）`,
      switchedEngineToast: (name) => `已切换翻译引擎：${name}`,
      openaiHintToast: "✨ 已切至 AI 流式模式：点侧栏【⚙ 设置】填 Base URL 与 Model（本地 Ollama 免填 Key）",
      deeplHintToast: "🌐 已切至 DeepL：请在【⚙ 设置】填写 DeepL API Key",
      localOnlyToast: "🔒 本地隐私模式已开启：仅允许纯本地审阅或本机 Ollama",
      syncedMdToast: "✅ 已从 .review.md 自动同步已解决状态",
      savedCopiedToast: (total, pending) => `📋 已保存 ${total} 条批注（待处理 ${pending} 条），AI 口令已复制！`,
      savedToast: "💾 已保存 .review.md",
      reloadedToast: "✅ PDF 已热刷新并保持当前页码",
      purgedToast: (n) => `🧹 已清理 ${n} 条已解决批注`,
      noPurgeToast: "当前没有可清理的已解决批注",
      clearedToast: "🧹 已清空全部批注并同步 .review.md",
      translating: "正在翻译…",
      aiStreaming: "正在连接自定义模型实时流式输出…",
      transStatusLoading: "🌐 翻译中…",
      aiStatusLoading: "✨ AI 实时流式…",
      transFailed: "⚠️ 翻译提示",
      readyTitle: "✏️ 审阅选区已就绪",
      readyHintSameZh: "已选中中文内容，可直接添加审阅批注（如需中译英请点上方【⇄ 互译】或【✨ AI精译】）。",
      readyHintSameEn: "已选中英文内容，可直接添加审阅批注（如需翻译请点上方【⇄ 互译】）。",
      readyHintSymbol: "已选中符号/公式编号，可直接点下方【删除 / 修改 / 插入 / 疑问】添加批注。",
      readyHintLocalOnly: "🔒 当前处于本地隐私模式：可直接离线审阅批注（或在设置中配置本机 Ollama 实现离线翻译）。",
      editingHeader: (label, pageStr) => `✏️ 编辑批注 (${label} · ${pageStr})`
    }
  };

  const ENGINE_ORDER = ["google", "openai", "deepl"];

  const savedState = (vscodeApi && vscodeApi.getState()) || {};
  let runtimeConfig = {
    locale: "en",
    localOnlyMode: false,
    enabledByDefault: true,
    targetLang: "zh-CN",
    defaultEngine: "google",
    openaiConfigured: false,
    openaiModel: "",
    deeplConfigured: false,
    autoSave: true,
    captureRegionSnapshots: true,
    clickJump: "auto",
    preset: "general",
    presets: []
  };

  let transEnabled  = savedState.transEnabled !== undefined ? savedState.transEnabled : true;
  let displayMode   = savedState.displayMode || "sidebar";
  let enginePref    = savedState.enginePref || "google";
  let filterMode    = savedState.filterMode || "all";
  let hideResolved  = savedState.hideResolved !== undefined ? savedState.hideResolved : false;
  let pinMode       = false;
  let latexSyncMode = false;
  let pdfClickCandidate = null;
  let plainClickSyncTimer = null;
  let lastExplicitLatexJumpAt = 0;
  let lastClickPingInfo = null;
  let dirtyUnsaved  = false;
  let autoSaveTimer = null;
  let saveSeq       = 0;

  let reqSeq          = 0;
  let mathReqSeq      = 0;
  let lastCleanSel    = "";
  let lastTransSource = "";
  let lastMouseX      = 200;
  let lastMouseY      = 150;

  let pendingTarget = null;
  let annotations   = [];
  let latexEdits    = [];
  let activeCardState = { mode: "idle" }; // idle | pin | region | ready | editing | translated | error

  // Feature 1: Bubble Mode In-Place Annotation Popover state
  let activePopoverId = null;
  let popoverEditMode = false;
  let popoverEditKind = "modify";
  let popoverEditElType = "figure";
  let popoverPinnedOpen = false;
  let popoverHideTimer = null;
  let popoverLastRect = null;

  // Feature 2: Visual MathLive Formula Modal state
  let mathModalOpen = false;
  let mathTargetAnnotationId = null;
  let mathLinkedSource = null; // { fileUriStr, displayFile, block }
  let mathUserEdited = false;

  // Feature 3: Live Rubber-band Region Draw state
  let regionDragState = null;
  let isTransformingRegion = false;

  function T() {
    return UI_TEXT[runtimeConfig.locale === "zh-CN" ? "zh-CN" : "en"];
  }

  function saveUiState() {
    if (vscodeApi) {
      vscodeApi.setState({ transEnabled, displayMode, enginePref, filterMode, hideResolved });
    }
  }

  function showToast(text, durationMs = 2400) {
    const toast = document.getElementById("pr-toast");
    if (!toast) return;
    toast.textContent = text;
    toast.classList.add("show");
    clearTimeout(toast._tid);
    toast._tid = setTimeout(() => toast.classList.remove("show"), durationMs);
  }

  function formatEngineButtonLabel() {
    const isZh = runtimeConfig.locale === "zh-CN";
    if (enginePref === "google") return isZh ? "Google直译" : "Google";
    if (enginePref === "deepl") return "DeepL";
    return runtimeConfig.openaiModel
      ? `✨ ${runtimeConfig.openaiModel.slice(0, 14)}`
      : (isZh ? "✨ AI流式" : "✨ AI Stream");
  }

  function formatPageRange(it) {
    const start = it.page || 1;
    const end = (it.endPage && it.endPage > start) ? it.endPage : start;
    return T().pageFmt(start, end);
  }

  function getRectsForPage(it, pageNum) {
    if (Array.isArray(it.pageRects) && it.pageRects.length > 0) {
      const hit = it.pageRects.find((p) => p.page === pageNum);
      return hit ? hit.rects : null;
    }
    if (it.page === pageNum && Array.isArray(it.rects) && it.rects.length > 0) {
      return it.rects;
    }
    return null;
  }

  function getItemSortY(it) {
    if (Array.isArray(it.pageRects) && it.pageRects[0] && it.pageRects[0].rects && it.pageRects[0].rects[0]) {
      return it.pageRects[0].rects[0].y || 0;
    }
    if (it.rects && it.rects[0]) return it.rects[0].y || 0;
    if (it.region && it.region.y !== undefined) return it.region.y || 0;
    if (it.pinY !== undefined) return it.pinY || 0;
    return 0;
  }

  function getItemCenterPct(it) {
    if (it.region && typeof it.region === "object") {
      return {
        xPct: Math.min(0.98, Math.max(0.02, (it.region.x || 0) + (it.region.w || 0) * 0.5)),
        yPct: Math.min(0.98, Math.max(0.02, (it.region.y || 0) + (it.region.h || 0) * 0.5))
      };
    }
    const r0 = (Array.isArray(it.pageRects) && it.pageRects[0] && it.pageRects[0].rects && it.pageRects[0].rects[0])
      || (Array.isArray(it.rects) && it.rects[0]);
    if (r0) {
      return {
        xPct: Math.min(0.98, Math.max(0.02, (r0.x || 0) + (r0.w || 0) * 0.5)),
        yPct: Math.min(0.98, Math.max(0.02, (r0.y || 0) + (r0.h || 0) * 0.5))
      };
    }
    return {
      xPct: it.pinX !== undefined ? it.pinX : 0.5,
      yPct: it.pinY !== undefined ? it.pinY : 0.5
    };
  }

  function getPagePdfDimensionsPt(pageNum) {
    try {
      if (window.PDFViewerApplication && PDFViewerApplication.pdfViewer) {
        const pv = PDFViewerApplication.pdfViewer.getPageView((Number(pageNum) || 1) - 1);
        if (pv && pv.pdfPage && Array.isArray(pv.pdfPage.view) && pv.pdfPage.view.length === 4) {
          const [vx0, vy0, vx1, vy1] = pv.pdfPage.view;
          const rot = ((pv.viewport && pv.viewport.rotation) || 0) % 360;
          const rawW = Math.abs(vx1 - vx0);
          const rawH = Math.abs(vy1 - vy0);
          const isSwapped = rot === 90 || rot === 270;
          return {
            pageWidthPt: +(isSwapped ? rawH : rawW).toFixed(2),
            pageHeightPt: +(isSwapped ? rawW : rawH).toFixed(2)
          };
        }
        if (pv && pv.viewport && pv.viewport.scale) {
          return {
            pageWidthPt: +(pv.viewport.width / pv.viewport.scale).toFixed(2),
            pageHeightPt: +(pv.viewport.height / pv.viewport.scale).toFixed(2)
          };
        }
      }
    } catch (_) {}
    return { pageWidthPt: 595.28, pageHeightPt: 841.89 };
  }

  function convertClientPointToSyncTexPt(pageEl, pageNum, clientX, clientY) {
    const pr = pageEl.getBoundingClientRect();
    const localX = Math.max(0, Math.min(pr.width, clientX - pr.left));
    const localY = Math.max(0, Math.min(pr.height, clientY - pr.top));
    const xPct = Math.min(0.995, Math.max(0.005, pr.width > 0 ? localX / pr.width : 0.5));
    const yPct = Math.min(0.995, Math.max(0.005, pr.height > 0 ? localY / pr.height : 0.5));
    const dims = getPagePdfDimensionsPt(pageNum);

    try {
      if (window.PDFViewerApplication && PDFViewerApplication.pdfViewer) {
        const pv = PDFViewerApplication.pdfViewer.getPageView((Number(pageNum) || 1) - 1);
        if (
          pv &&
          pv.viewport &&
          typeof pv.viewport.convertToPdfPoint === "function" &&
          pv.pdfPage &&
          Array.isArray(pv.pdfPage.view) &&
          pv.pdfPage.view.length === 4 &&
          pr.width > 0 &&
          pr.height > 0
        ) {
          const vpX = (localX / pr.width) * pv.viewport.width;
          const vpY = (localY / pr.height) * pv.viewport.height;
          const pt = pv.viewport.convertToPdfPoint(vpX, vpY);
          const [vx0, vy0, vx1, vy1] = pv.pdfPage.view;
          if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
            const pdfXPt = +(pt[0] - vx0).toFixed(2);
            const pdfYPt = +(vy1 - pt[1]).toFixed(2);
            if (pdfXPt >= -5 && pdfXPt <= Math.abs(vx1 - vx0) + 5 && pdfYPt >= -5 && pdfYPt <= Math.abs(vy1 - vy0) + 5) {
              return { xPct, yPct, pdfXPt, pdfYPt, pageWidthPt: dims.pageWidthPt, pageHeightPt: dims.pageHeightPt };
            }
          }
        }
      }
    } catch (_) {}

    return {
      xPct,
      yPct,
      pdfXPt: +(xPct * dims.pageWidthPt).toFixed(2),
      pdfYPt: +(yPct * dims.pageHeightPt).toFixed(2),
      pageWidthPt: dims.pageWidthPt,
      pageHeightPt: dims.pageHeightPt
    };
  }

  /**
   * Extract the exact clicked visual line (bounded to the same column in 2-column papers)
   * plus immediate above/below context lines for rock-solid text-anchor fallback when `.synctex.gz` is absent.
   */
  function captureClickTextContext(pageEl, clientX, clientY) {
    const pr = pageEl.getBoundingClientRect();
    const spans = [];
    pageEl.querySelectorAll(".textLayer span").forEach((sp) => {
      const r = sp.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const txt = (sp.textContent || "").trim();
      if (!txt) return;
      spans.push({
        text: txt,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        cx: (r.left + r.right) * 0.5,
        cy: (r.top + r.bottom) * 0.5,
        h: r.height
      });
    });

    if (spans.length === 0) {
      return { lineText: "", contextBefore: "", contextAfter: "" };
    }

    let best = null;
    let bestScore = Infinity;
    for (const s of spans) {
      const insideX = clientX >= s.left - 6 && clientX <= s.right + 6;
      const insideY = clientY >= s.top - 4 && clientY <= s.bottom + 4;
      if (insideX && insideY) {
        best = s;
        bestScore = 0;
        break;
      }
      const dx = clientX < s.left ? (s.left - clientX) : (clientX > s.right ? (clientX - s.right) : 0);
      const dy = clientY < s.top ? (s.top - clientY) : (clientY > s.bottom ? (clientY - s.bottom) : 0);
      if (dy > 42) continue;
      const sc = Math.hypot(dx * 0.35, dy * 3.0);
      if (sc < bestScore) {
        bestScore = sc;
        best = s;
      }
    }

    if (!best) {
      return { lineText: "", contextBefore: "", contextAfter: "" };
    }

    const gutterPx = Math.max(26, pr.width * 0.045);
    const lineTol = Math.max(7, best.h * 0.72);
    const sameLine = spans
      .filter((s) => Math.abs(s.cy - best.cy) <= lineTol)
      .sort((a, b) => a.left - b.left);

    // Split same-Y spans into horizontal column segments at column gutters
    const segments = [];
    for (const s of sameLine) {
      const cur = segments[segments.length - 1];
      if (!cur || s.left - cur.right > gutterPx) {
        segments.push({ left: s.left, right: s.right, items: [s] });
      } else {
        cur.right = Math.max(cur.right, s.right);
        cur.items.push(s);
      }
    }
    const chosenSeg = segments.find((seg) => seg.items.includes(best)) || { left: best.left, right: best.right, items: [best] };
    const lineText = cleanPdfText(chosenSeg.items.map((x) => x.text).join(" ")).slice(0, 180);

    const colLeft = chosenSeg.left - 18;
    const colRight = chosenSeg.right + 18;
    const lineStep = Math.max(12, best.h * 1.45);
    const collectAdjacentLine = (minCy, maxCy) => {
      const arr = spans
        .filter((s) => s.cy >= minCy && s.cy <= maxCy && s.right >= colLeft && s.left <= colRight)
        .sort((a, b) => (Math.abs(a.cy - b.cy) > lineTol ? a.cy - b.cy : a.left - b.left));
      return cleanPdfText(arr.map((x) => x.text).join(" ")).slice(0, 160);
    };

    const contextBefore = collectAdjacentLine(best.cy - lineStep * 2.1, best.cy - lineTol);
    const contextAfter = collectAdjacentLine(best.cy + lineTol, best.cy + lineStep * 2.1);

    return { lineText, contextBefore, contextAfter };
  }

  function showSyncTexClickPing(pageNum, xPct, yPct) {
    try {
      const pageEl = document.querySelector(`.page[data-page-number="${pageNum}"]`);
      if (!pageEl) return;
      const ring = document.createElement("div");
      ring.className = "pr-synctex-ping";
      ring.style.left = (xPct * 100) + "%";
      ring.style.top = (yPct * 100) + "%";
      pageEl.appendChild(ring);
      setTimeout(() => { try { ring.remove(); } catch (_) {} }, 620);
    } catch (_) {}
  }

  function jumpPdfPointToLatex(pageEl, clientX, clientY, opts = {}) {
    if (!vscodeApi || !pageEl) return;
    const pageNum = parseInt(pageEl.getAttribute("data-page-number"), 10) || 1;
    const geo = convertClientPointToSyncTexPt(pageEl, pageNum, clientX, clientY);
    const clickCtx = captureClickTextContext(pageEl, clientX, clientY);
    const selRaw = opts.useSelection ? ((window.getSelection() && window.getSelection().toString()) || "") : "";
    const selText = cleanPdfText(selRaw) || clickCtx.lineText;

    lastClickPingInfo = { page: pageNum, xPct: geo.xPct, yPct: geo.yPct, at: Date.now() };
    if (opts.explicit) {
      showSyncTexClickPing(pageNum, geo.xPct, geo.yPct);
    }

    triggerOpenLatexSource({
      page: pageNum,
      xPct: geo.xPct,
      yPct: geo.yPct,
      pdfXPt: geo.pdfXPt,
      pdfYPt: geo.pdfYPt,
      pageWidthPt: geo.pageWidthPt,
      pageHeightPt: geo.pageHeightPt,
      selectedText: selText,
      contextBefore: clickCtx.contextBefore,
      contextAfter: clickCtx.contextAfter,
      allowMainFallback: opts.allowMainFallback !== undefined ? Boolean(opts.allowMainFallback) : Boolean(opts.explicit),
      autoBubble: Boolean(opts.autoBubble),
      autoSyncOnly: Boolean(opts.autoSyncOnly),
      syncModeActive: Boolean(opts.syncModeActive),
      preserveFocus: opts.preserveFocus
    });
  }

  function captureVisiblePageAnchor() {
    try {
      const curPage = (window.PDFViewerApplication && PDFViewerApplication.pdfViewer)
        ? PDFViewerApplication.pdfViewer.currentPageNumber
        : 1;
      const pageEl = document.querySelector(`.page[data-page-number="${curPage}"]`);
      if (!pageEl) return null;
      const pr = pageEl.getBoundingClientRect();
      const vc = document.getElementById("viewerContainer");
      const vr = vc ? vc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
      const visTop = Math.max(pr.top + 16, vr.top + 48);
      const visBot = Math.min(pr.bottom - 16, vr.bottom - 24);
      const targetY = visBot > visTop ? (visTop + Math.min(110, (visBot - visTop) * 0.35)) : (pr.top + pr.height * 0.25);
      const targetX = pr.left + pr.width * 0.32;
      const geo = convertClientPointToSyncTexPt(pageEl, curPage, targetX, targetY);
      const clickCtx = captureClickTextContext(pageEl, targetX, targetY);
      return {
        page: curPage,
        xPct: geo.xPct,
        yPct: geo.yPct,
        pdfXPt: geo.pdfXPt,
        pdfYPt: geo.pdfYPt,
        pageWidthPt: geo.pageWidthPt,
        pageHeightPt: geo.pageHeightPt,
        selectedText: clickCtx.lineText,
        contextBefore: clickCtx.contextBefore,
        contextAfter: clickCtx.contextAfter
      };
    } catch (_) {
      return null;
    }
  }

  function formatItemKindLabel(it) {
    const t = T();
    if (it.kind === "region") {
      return (t.regionTypes && t.regionTypes[it.elementType]) || t.kindLabels.region;
    }
    return t.kindLabels[it.kind] || "";
  }

  function formatRegionBadgeShort(it, num) {
    const icon = it.elementType === "figure" ? "🖼️"
      : it.elementType === "table" ? "📊"
        : it.elementType === "equation" ? "∑"
          : "▭";
    const lbl = it.regionLabel ? ` ${it.regionLabel.slice(0, 14)}` : "";
    return `${it.resolved ? "✓ " : ""}${icon} #${num}${lbl}`;
  }

  function renderFormulaInto(containerEl, latex) {
    if (!containerEl || !latex) return;
    const trimmed = String(latex).trim();
    if (!trimmed) return;
    try {
      if (window.MathLive && typeof window.MathLive.convertLatexToMarkup === "function") {
        containerEl.innerHTML = window.MathLive.convertLatexToMarkup(trimmed);
        return;
      }
    } catch (_) {}
    const code = document.createElement("code");
    code.className = "pr-formula-chip-code";
    code.textContent = trimmed;
    containerEl.innerHTML = "";
    containerEl.appendChild(code);
  }

  function detectRegionMeta(pageEl, region) {
    const pageRect = pageEl.getBoundingClientRect();
    const boxLeft = pageRect.left + region.x * pageRect.width;
    const boxRight = pageRect.left + (region.x + region.w) * pageRect.width;
    const boxTop = pageRect.top + region.y * pageRect.height;
    const boxBottom = pageRect.top + (region.y + region.h) * pageRect.height;

    const inside = [];
    const captionBand = [];
    pageEl.querySelectorAll(".textLayer span").forEach((sp) => {
      const r = sp.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const text = (sp.textContent || "").trim();
      if (!text) return;
      const cx = (r.left + r.right) * 0.5;
      const cy = (r.top + r.bottom) * 0.5;
      if (cx >= boxLeft - 14 && cx <= boxRight + 14 && cy >= boxTop - 10 && cy <= boxBottom + 10) {
        inside.push(text);
      } else if (cx >= boxLeft - 24 && cx <= boxRight + 24 && cy >= boxTop - 44 && cy <= boxBottom + 56) {
        captionBand.push(text);
      }
    });

    const insideText = cleanPdfText(inside.join(" "));
    const bandText = cleanPdfText(captionBand.join(" "));
    const combined = `${bandText} ${insideText}`.trim();

    let elementType = "area";
    let regionLabel = "";

    const figM = combined.match(/(?:Fig(?:ure)?\.?\s*|图\s*)(\d+|[IVXLC]+)/i);
    const tabM = combined.match(/(?:Table\.?\s*|Tab\.?\s*|表\s*)(\d+|[IVXLC]+)/i);
    const eqM = combined.match(/(?:Eq(?:uation)?\.?\s*\(?|式\s*\(?)(\d+)\)?/i) || insideText.match(/\((\d{1,3})\)\s*$/);

    if (figM) {
      elementType = "figure";
      regionLabel = figM[0].trim();
    } else if (tabM) {
      elementType = "table";
      regionLabel = tabM[0].trim();
    } else if (eqM || /[∑∫∂≈≤≥≠∈ℝ∀∃αβγδθλμσω]/.test(insideText)) {
      elementType = "equation";
      regionLabel = eqM ? `Eq. (${eqM[1]})` : "";
    } else if (insideText.length < 40 && region.w > 0.16 && region.h > 0.08) {
      // Visually sparse graphical area -> very likely a figure/diagram
      elementType = "figure";
    }

    const nearby = (bandText || insideText).slice(0, 150);
    return {
      elementType,
      regionLabel,
      nearbyText: nearby
    };
  }

  function cropPageCanvasRegion(pageEl, region) {
    try {
      if (!runtimeConfig.captureRegionSnapshots) return "";
      const srcCanvas = pageEl && pageEl.querySelector(".canvasWrapper canvas");
      if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return "";
      const sx = Math.max(0, Math.floor(region.x * srcCanvas.width));
      const sy = Math.max(0, Math.floor(region.y * srcCanvas.height));
      const sw = Math.max(8, Math.min(srcCanvas.width - sx, Math.ceil(region.w * srcCanvas.width)));
      const sh = Math.max(8, Math.min(srcCanvas.height - sy, Math.ceil(region.h * srcCanvas.height)));
      const maxDim = 1100;
      const ratio = Math.min(1, maxDim / Math.max(sw, sh));
      const dw = Math.max(8, Math.round(sw * ratio));
      const dh = Math.max(8, Math.round(sh * ratio));

      const out = document.createElement("canvas");
      out.width = dw;
      out.height = dh;
      const ctx = out.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, dw, dh);
      ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, dw, dh);
      return out.toDataURL("image/png");
    } catch (_) {
      return "";
    }
  }

  function mergePageRects(rawRects, pageRect) {
    const merged = [];
    for (const r of rawRects) {
      const left   = Math.max(0, r.left - pageRect.left);
      const top    = Math.max(0, r.top - pageRect.top);
      const right  = Math.min(pageRect.width, r.right - pageRect.left);
      const bottom = Math.min(pageRect.height, r.bottom - pageRect.top);
      if (right <= left || bottom <= top) continue;

      const last = merged[merged.length - 1];
      if (last && Math.abs(last.top - top) < 4 && Math.abs(last.bottom - bottom) < 6 && left <= last.right + 18) {
        last.left   = Math.min(last.left, left);
        last.right  = Math.max(last.right, right);
        last.top    = Math.min(last.top, top);
        last.bottom = Math.max(last.bottom, bottom);
      } else {
        merged.push({ left, top, right, bottom });
      }
    }
    return merged.map((m) => ({
      x: +(m.left / pageRect.width).toFixed(5),
      y: +(m.top / pageRect.height).toFixed(5),
      w: +((m.right - m.left) / pageRect.width).toFixed(5),
      h: +((m.bottom - m.top) / pageRect.height).toFixed(5)
    }));
  }

  function rangeToSpacedText(range) {
    const frag = range.cloneContents();
    const walker = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT);
    const parts = [];
    let node;
    while ((node = walker.nextNode())) {
      const v = node.nodeValue || "";
      if (v) parts.push(v);
    }
    return cleanPdfText(parts.join(" "));
  }

  function extractExactContext(range, startPageEl, endPageEl, selectedClean) {
    let contextBefore = "";
    let contextAfter = "";
    try {
      const startTl = startPageEl && startPageEl.querySelector(".textLayer");
      if (startTl && startTl.contains(range.startContainer)) {
        const beforeRange = document.createRange();
        beforeRange.selectNodeContents(startTl);
        beforeRange.setEnd(range.startContainer, range.startOffset);
        const beforeText = rangeToSpacedText(beforeRange);
        contextBefore = beforeText.slice(Math.max(0, beforeText.length - 80)).trim();
      }
      const endTl = endPageEl && endPageEl.querySelector(".textLayer");
      if (endTl && endTl.contains(range.endContainer)) {
        const afterRange = document.createRange();
        afterRange.selectNodeContents(endTl);
        afterRange.setStart(range.endContainer, range.endOffset);
        const afterText = rangeToSpacedText(afterRange);
        contextAfter = afterText.slice(0, 80).trim();
      }
    } catch (_) {}

    if (!contextBefore && !contextAfter && startPageEl && selectedClean) {
      const tl = startPageEl.querySelector(".textLayer");
      if (tl) {
        const fullPageText = cleanPdfText(tl.innerText || tl.textContent || "");
        const idx = fullPageText.indexOf(selectedClean);
        if (idx >= 0) {
          contextBefore = fullPageText.slice(Math.max(0, idx - 80), idx).trim();
          contextAfter  = fullPageText.slice(idx + selectedClean.length, idx + selectedClean.length + 80).trim();
        }
      }
    }
    return { contextBefore, contextAfter };
  }

  function captureSelectionAnchor(sel) {
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const endEl   = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    let startPageEl = startEl && startEl.closest ? startEl.closest(".page[data-page-number]") : null;
    let endPageEl   = endEl && endEl.closest ? endEl.closest(".page[data-page-number]") : null;

    if (!startPageEl && !endPageEl) {
      const hit = document.elementFromPoint(lastMouseX, lastMouseY);
      startPageEl = hit && hit.closest ? hit.closest(".page[data-page-number]") : null;
    }
    if (!startPageEl) startPageEl = endPageEl;
    if (!endPageEl) endPageEl = startPageEl;
    if (!startPageEl) return null;

    const rawRects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
    const allPages = Array.from(document.querySelectorAll(".page[data-page-number]")).map((el) => ({
      el,
      pageNum: parseInt(el.getAttribute("data-page-number"), 10) || 1,
      rect: el.getBoundingClientRect()
    })).filter((p) => p.rect.width > 0 && p.rect.height > 0);

    const pageBucket = new Map();
    for (const r of rawRects) {
      const cx = (r.left + r.right) * 0.5;
      const cy = (r.top + r.bottom) * 0.5;
      const owner = allPages.find((p) =>
        cx >= p.rect.left - 4 && cx <= p.rect.right + 4 &&
        cy >= p.rect.top - 4 && cy <= p.rect.bottom + 4
      );
      if (!owner) continue;
      if (!pageBucket.has(owner.pageNum)) {
        pageBucket.set(owner.pageNum, { pageMeta: owner, rects: [] });
      }
      pageBucket.get(owner.pageNum).rects.push(r);
    }

    const pageRects = Array.from(pageBucket.values())
      .sort((a, b) => a.pageMeta.pageNum - b.pageMeta.pageNum)
      .map((entry) => ({
        page: entry.pageMeta.pageNum,
        rects: mergePageRects(entry.rects, entry.pageMeta.rect)
      }))
      .filter((entry) => entry.rects.length > 0);

    const startPageNum = pageRects.length > 0
      ? pageRects[0].page
      : (parseInt(startPageEl.getAttribute("data-page-number"), 10) || 1);
    const endPageNum = pageRects.length > 0
      ? pageRects[pageRects.length - 1].page
      : (parseInt(endPageEl.getAttribute("data-page-number"), 10) || startPageNum);

    const selectedClean = cleanPdfText(sel.toString());
    const { contextBefore, contextAfter } = extractExactContext(range, startPageEl, endPageEl, selectedClean);

    return {
      page: startPageNum,
      endPage: endPageNum,
      selectedText: selectedClean,
      contextBefore,
      contextAfter,
      rects: pageRects.length > 0 ? pageRects[0].rects : [],
      pageRects
    };
  }

  function capturePinAnchor(pageEl, clientX, clientY) {
    const pageNum  = parseInt(pageEl.getAttribute("data-page-number"), 10) || 1;
    const pageRect = pageEl.getBoundingClientRect();
    const xPct     = Math.min(0.98, Math.max(0.02, (clientX - pageRect.left) / pageRect.width));
    const yPct     = Math.min(0.98, Math.max(0.02, (clientY - pageRect.top) / pageRect.height));

    const nearby = [];
    pageEl.querySelectorAll(".textLayer span").forEach((sp) => {
      const r = sp.getBoundingClientRect();
      if (r.width > 0 && Math.abs((r.top + r.bottom) * 0.5 - clientY) < 48) {
        const t = (sp.textContent || "").trim();
        if (t) nearby.push(t);
      }
    });
    const nearbyStr = cleanPdfText(nearby.join(" ")).slice(0, 140);

    return {
      page: pageNum,
      endPage: pageNum,
      selectedText: "",
      contextBefore: nearbyStr ? (T().pinNearbyPrefix + nearbyStr) : "",
      contextAfter: "",
      rects: [],
      pageRects: [],
      pinX: +xPct.toFixed(4),
      pinY: +yPct.toFixed(4)
    };
  }

  function deleteAnnotationById(id) {
    const existing = annotations.find((x) => x.id === id);
    if (existing && existing.snapshotPath && vscodeApi) {
      vscodeApi.postMessage({ type: "delete-region-snapshot", snapshotPath: existing.snapshotPath });
    }
    annotations = annotations.filter((x) => x.id !== id);
    if (activePopoverId === id) closeAnnotationPopover();
    renderAllVisiblePages();
    scheduleAutoSave();
  }

  function toggleAnnotationResolved(id) {
    const it = annotations.find((x) => x.id === id);
    if (!it) return;
    it.resolved = !it.resolved;
    renderAllVisiblePages();
    scheduleAutoSave();
    if (activePopoverId === id) renderPopoverContent();
  }

  function triggerOpenLatexSource(query = {}) {
    if (!vscodeApi) return;
    const pageNum = query.page || (window.PDFViewerApplication && PDFViewerApplication.pdfViewer ? PDFViewerApplication.pdfViewer.currentPageNumber : 1);
    const dims = (query.pageWidthPt && query.pageHeightPt)
      ? { pageWidthPt: query.pageWidthPt, pageHeightPt: query.pageHeightPt }
      : getPagePdfDimensionsPt(pageNum);
    // In split mode, prefer bubble display so the PDF half isn't squeezed by the sidebar
    if (query.autoBubble && displayMode === "sidebar") {
      displayMode = "bubble";
      refreshUiMode();
    }
    vscodeApi.postMessage({
      type: "open-latex-source",
      page: pageNum,
      xPct: query.xPct,
      yPct: query.yPct,
      pdfXPt: query.pdfXPt,
      pdfYPt: query.pdfYPt,
      pageWidthPt: dims.pageWidthPt,
      pageHeightPt: dims.pageHeightPt,
      selectedText: query.selectedText || "",
      contextBefore: query.contextBefore || "",
      contextAfter: query.contextAfter || "",
      regionLabel: query.regionLabel || "",
      elementType: query.elementType || "",
      annotationId: query.annotationId || "",
      allowMainFallback: query.allowMainFallback !== undefined ? Boolean(query.allowMainFallback) : true,
      autoSyncOnly: Boolean(query.autoSyncOnly),
      syncModeActive: Boolean(query.syncModeActive),
      preserveFocus: query.preserveFocus
    });
  }

  function bindBadgePopoverHover(el, id) {
    el.addEventListener("mouseenter", () => {
      if (displayMode !== "bubble") return;
      if (popoverEditMode && activePopoverId) return;
      clearTimeout(popoverHideTimer);
      openAnnotationPopover(id, el.getBoundingClientRect(), { pinned: false, editMode: false });
    });
    el.addEventListener("mouseleave", () => {
      if (popoverPinnedOpen || popoverEditMode) return;
      clearTimeout(popoverHideTimer);
      popoverHideTimer = setTimeout(() => {
        if (!popoverPinnedOpen && !popoverEditMode) closeAnnotationPopover();
      }, 240);
    });
  }

  function attachRegionMoveResize(boxEl, badgeEl, pageEl, it) {
    const itId = it.id;
    const startTransform = (mode, startEvent) => {
      startEvent.preventDefault();
      startEvent.stopPropagation();
      const pageRect = pageEl.getBoundingClientRect();
      const liveStart = annotations.find((a) => a.id === itId) || it;
      const orig = Object.assign({}, liveStart.region);
      let curRegion = Object.assign({}, orig);
      const sx = startEvent.clientX;
      const sy = startEvent.clientY;
      let moved = false;
      isTransformingRegion = true;

      const onMove = (ev) => {
        const dxPx = ev.clientX - sx;
        const dyPx = ev.clientY - sy;
        if (!moved && Math.hypot(dxPx, dyPx) < 4) return;
        moved = true;
        closeAnnotationPopover();
        const dx = dxPx / pageRect.width;
        const dy = dyPx / pageRect.height;

        let { x, y, w, h } = orig;
        const minW = 0.025;
        const minH = 0.02;
        if (mode === "move") {
          x = Math.max(0, Math.min(1 - w, x + dx));
          y = Math.max(0, Math.min(1 - h, y + dy));
        } else {
          if (mode.includes("e")) {
            w = Math.max(minW, Math.min(1 - x, w + dx));
          }
          if (mode.includes("s")) {
            h = Math.max(minH, Math.min(1 - y, h + dy));
          }
          if (mode.includes("w")) {
            const nextX = Math.max(0, Math.min(x + w - minW, x + dx));
            w = w + (x - nextX);
            x = nextX;
          }
          if (mode.includes("n")) {
            const nextY = Math.max(0, Math.min(y + h - minH, y + dy));
            h = h + (y - nextY);
            y = nextY;
          }
        }
        curRegion = {
          x: +x.toFixed(5),
          y: +y.toFixed(5),
          w: +w.toFixed(5),
          h: +h.toFixed(5)
        };
        boxEl.style.left = (curRegion.x * 100) + "%";
        boxEl.style.top = (curRegion.y * 100) + "%";
        boxEl.style.width = (curRegion.w * 100) + "%";
        boxEl.style.height = (curRegion.h * 100) + "%";
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        isTransformingRegion = false;
        const live = annotations.find((a) => a.id === itId);
        if (!moved) {
          openAnnotationPopover(itId, badgeEl.getBoundingClientRect(), { pinned: true, editMode: false });
          return;
        }
        if (!live) return;
        live.region = curRegion;
        const meta = detectRegionMeta(pageEl, live.region);
        if (meta.nearbyText) live.contextBefore = T().pinNearbyPrefix + meta.nearbyText;
        if (!live.regionLabel && meta.regionLabel) live.regionLabel = meta.regionLabel;
        if (runtimeConfig.captureRegionSnapshots) {
          const dataUrl = cropPageCanvasRegion(pageEl, live.region);
          if (dataUrl) {
            live.snapshotPreviewUri = dataUrl;
            if (vscodeApi) vscodeApi.postMessage({ type: "save-region-snapshot", id: live.id, dataUrl });
          }
        }
        renderPageAnnotations(live.page, live.id);
        scheduleAutoSave();
        showToast(T().regionUpdatedToast, 1800);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    };

    badgeEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      startTransform("move", e);
    });
    boxEl.querySelectorAll(".pr-region-edge-hit").forEach((edge) => {
      edge.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        startTransform("move", e);
      });
    });
    boxEl.querySelectorAll(".pr-resize-handle").forEach((hEl) => {
      hEl.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        startTransform(hEl.dataset.dir || "se", e);
      });
    });
  }

  function renderPageAnnotations(pageNum, flashId) {
    const pageEl = document.querySelector(`.page[data-page-number="${pageNum}"]`);
    if (!pageEl) return;
    let layer = pageEl.querySelector(".pr-anno-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "pr-anno-layer";
      pageEl.appendChild(layer);
    }
    layer.innerHTML = "";
    const t = T();

    annotations.forEach((it, idx) => {
      if (hideResolved && it.resolved) return;
      const num = idx + 1;
      const resolvedCls = it.resolved ? " pr-resolved" : "";

      // 1. Draggable & Resizable Region Box (Figure / Table / Equation / Area)
      if (it.kind === "region" && it.region) {
        if (it.page !== pageNum) return;
        const elType = it.elementType || "area";
        const box = document.createElement("div");
        box.className = `pr-region-box el-${elType}` + resolvedCls + (flashId === it.id ? " pr-flash" : "");
        box.style.left = (it.region.x * 100) + "%";
        box.style.top = (it.region.y * 100) + "%";
        box.style.width = (it.region.w * 100) + "%";
        box.style.height = (it.region.h * 100) + "%";

        ["top", "bottom", "left", "right"].forEach((edgeName) => {
          const edge = document.createElement("div");
          edge.className = `pr-region-edge-hit pr-region-edge-${edgeName}`;
          box.appendChild(edge);
        });

        ["nw", "ne", "sw", "se"].forEach((dir) => {
          const handle = document.createElement("div");
          handle.className = `pr-resize-handle ${dir}`;
          handle.dataset.dir = dir;
          box.appendChild(handle);
        });

        const badge = document.createElement("div");
        badge.className = `pr-badge-tag pr-badge-region el-${elType}` + resolvedCls;
        badge.style.left = "0%";
        badge.style.top = "0%";
        badge.textContent = formatRegionBadgeShort(it, num);
        badge.title = `${it.resolved ? `[${t.resolvedTag}] ` : ""}${formatItemKindLabel(it)}: ${it.comment || t.editBtn}`;
        bindBadgePopoverHover(badge, it.id);
        box.appendChild(badge);

        attachRegionMoveResize(box, badge, pageEl, it);
        layer.appendChild(box);
        return;
      }

      // 2. Coordinate Pin Note
      if (it.kind === "pin" || (!getRectsForPage(it, pageNum) && (!it.pageRects || it.pageRects.length === 0) && (!it.rects || it.rects.length === 0))) {
        if (it.page !== pageNum) return;
        const px = (it.pinX !== undefined ? it.pinX : 0.5) * 100;
        const py = (it.pinY !== undefined ? it.pinY : 0.5) * 100;
        const pin = document.createElement("div");
        pin.className = "pr-badge-tag pr-badge-pin" + resolvedCls + (flashId === it.id ? " pr-flash" : "");
        pin.style.left = px + "%";
        pin.style.top  = py + "%";
        pin.textContent = it.resolved ? `✓ 📌 #${num}` : `📌 #${num}`;
        pin.title = (it.resolved ? `[${t.resolvedTag}] ` : "") + (it.comment || t.pinLocation);
        bindBadgePopoverHover(pin, it.id);
        pin.addEventListener("click", (e) => {
          e.stopPropagation();
          openAnnotationPopover(it.id, pin.getBoundingClientRect(), { pinned: true, editMode: false });
        });
        layer.appendChild(pin);
        return;
      }

      // 3. Text Selection Highlight + Badge
      const rects = getRectsForPage(it, pageNum);
      if (!rects || rects.length === 0) return;

      rects.forEach((r, rIdx) => {
        const box = document.createElement("div");
        box.className = `pr-hl-rect pr-hl-${it.kind}` + resolvedCls;
        box.style.left   = (r.x * 100) + "%";
        box.style.top    = (r.y * 100) + "%";
        box.style.width  = (r.w * 100) + "%";
        box.style.height = (r.h * 100) + "%";
        layer.appendChild(box);

        if (rIdx === 0) {
          const isContinuation = pageNum > it.page;
          const badge = document.createElement("div");
          badge.className = `pr-badge-tag pr-badge-${it.kind}` + resolvedCls + (isContinuation ? " pr-badge-cont" : "") + (flashId === it.id ? " pr-flash" : "");
          badge.style.left = ((r.x + r.w) * 100) + "%";
          badge.style.top  = (r.y * 100) + "%";
          badge.textContent = isContinuation ? t.contTag(num, it.resolved) : `${it.resolved ? "✓ " : ""}#${num}`;
          badge.title = `${it.resolved ? `[${t.resolvedTag}] ` : ""}${t.kindLabels[it.kind]}: ${it.comment || t.editBtn}`;
          bindBadgePopoverHover(badge, it.id);
          badge.addEventListener("click", (e) => {
            e.stopPropagation();
            openAnnotationPopover(it.id, badge.getBoundingClientRect(), { pinned: true, editMode: false });
          });
          layer.appendChild(badge);
        }
      });
    });
  }

  function renderAllVisiblePages(flashId) {
    document.querySelectorAll(".page[data-page-number]").forEach((p) => {
      const n = parseInt(p.getAttribute("data-page-number"), 10);
      if (n) renderPageAnnotations(n, flashId);
    });
  }

  function scheduleAutoSave() {
    saveSeq++;
    dirtyUnsaved = true;
    refreshSaveButtonCounts();
    if (!runtimeConfig.autoSave) return;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      triggerSaveToDisk({ silent: true, copyPrompt: false });
    }, 360);
  }

  function triggerSaveToDisk(opts = {}) {
    if (!vscodeApi) return;
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    const seqToSend = saveSeq;
    vscodeApi.postMessage({
      type: "save-annotations",
      saveSeq: seqToSend,
      items: annotations,
      silent: Boolean(opts.silent),
      copyPrompt: opts.copyPrompt !== undefined ? Boolean(opts.copyPrompt) : true,
      preset: runtimeConfig.preset || "general"
    });
  }

  function refreshSaveButtonCounts() {
    const t = T();
    const total = annotations.length;
    const pending = annotations.filter((x) => !x.resolved).length;
    const resolved = total - pending;
    const pendingEdits = latexEdits.filter((x) => !x.resolved).length;
    const totalPending = pending + pendingEdits;

    const btn = document.getElementById("pr-btn-save");
    const sideCnt = document.getElementById("pr-side-count");
    const syncBadge = document.getElementById("pr-sync-badge");
    const fAll = document.getElementById("pr-filter-all");
    const fPen = document.getElementById("pr-filter-pending");
    const fRes = document.getElementById("pr-filter-resolved");

    if (btn) {
      btn.textContent = t.copyPromptBtn(totalPending, dirtyUnsaved);
      btn.classList.toggle("dirty", dirtyUnsaved || totalPending > 0);
    }
    if (sideCnt) sideCnt.textContent = t.listHeader(pending, total);
    if (syncBadge) {
      if (dirtyUnsaved) {
        syncBadge.textContent = runtimeConfig.autoSave ? t.syncDirty : t.syncUnsaved;
        syncBadge.className = "pr-sync-badge dirty";
      } else {
        syncBadge.textContent = t.syncOk;
        syncBadge.className = "pr-sync-badge";
      }
    }
    if (fAll) { fAll.textContent = t.filterAll(total); fAll.classList.toggle("active-tab", filterMode === "all"); }
    if (fPen) { fPen.textContent = t.filterPending(pending); fPen.classList.toggle("active-tab", filterMode === "pending"); }
    if (fRes) { fRes.textContent = t.filterResolved(resolved); fRes.classList.toggle("active-tab", filterMode === "resolved"); }

    renderSidebarAnnotationList();
    renderLatexEditTrailList();
  }

  function renderLatexEditTrailList() {
    const wrap = document.getElementById("pr-latex-edits-wrap");
    const hdr = document.getElementById("pr-latex-edits-title");
    const listEl = document.getElementById("pr-latex-edits-list");
    const clearBtn = document.getElementById("pr-latex-edits-clear");
    if (!wrap || !listEl) return;
    const t = T();
    if (!Array.isArray(latexEdits) || latexEdits.length === 0) {
      wrap.classList.remove("show");
      listEl.innerHTML = "";
      return;
    }
    wrap.classList.add("show");
    const pending = latexEdits.filter((x) => !x.resolved).length;
    if (hdr) hdr.textContent = t.latexTrailHeader(pending, latexEdits.length);
    if (clearBtn) clearBtn.textContent = t.clearAll;

    listEl.innerHTML = "";
    latexEdits.forEach((ed, idx) => {
      const card = document.createElement("div");
      card.className = "pr-edit-trail-item" + (ed.resolved ? " is-resolved" : "");
      const lineRange = ed.endLine > ed.startLine ? `${ed.startLine}-${ed.endLine}` : `${ed.startLine}`;
      const originLbl = ed.origin === "mathlive" ? t.latexTrailMathOrigin : t.latexTrailManualOrigin;
      const lblTag = ed.label ? ` (${ed.label})` : "";
      card.innerHTML = `
        <div class="pr-anno-top">
          <span class="pr-anno-tag">#${idx + 1} ${originLbl} · ${ed.file}:${lineRange}${lblTag}${ed.resolved ? `<span class="pr-resolved-pill">${t.resolvedTag}</span>` : ""}</span>
          <span style="display:flex;gap:3px;flex-shrink:0;">
            <button class="pr-mini-btn pr-ed-resolve" title="${t.popResolveTitle}">${ed.resolved ? "↺" : "✓"}</button>
            <button class="pr-mini-btn pr-ed-jump" title="${t.popLatexTitle}">&lt;/&gt;</button>
            <button class="pr-mini-btn pr-ed-del" title="${t.popDeleteTitle}">✕</button>
          </span>
        </div>
        <div class="pr-edit-diff-box"></div>
      `;
      const diffBox = card.querySelector(".pr-edit-diff-box");
      if (ed.before) {
        const dEl = document.createElement("span");
        dEl.className = "pr-diff-del";
        dEl.textContent = "- " + ed.before.replace(/\s+/g, " ").slice(0, 120);
        diffBox.appendChild(dEl);
      }
      if (ed.after) {
        const aEl = document.createElement("span");
        aEl.className = "pr-diff-add";
        aEl.textContent = "+ " + ed.after.replace(/\s+/g, " ").slice(0, 120);
        diffBox.appendChild(aEl);
      }
      if (ed.aiReply) {
        const rEl = document.createElement("div");
        rEl.className = "pr-ai-reply";
        rEl.textContent = "🤖 " + ed.aiReply;
        card.appendChild(rEl);
      }
      card.querySelector(".pr-ed-resolve").addEventListener("click", (e) => {
        e.stopPropagation();
        if (vscodeApi) vscodeApi.postMessage({ type: "toggle-latex-edit-resolved", id: ed.id });
      });
      card.querySelector(".pr-ed-jump").addEventListener("click", (e) => {
        e.stopPropagation();
        if (vscodeApi) vscodeApi.postMessage({ type: "jump-latex-edit", file: ed.file, startLine: ed.startLine, endLine: ed.endLine });
      });
      card.querySelector(".pr-ed-del").addEventListener("click", (e) => {
        e.stopPropagation();
        if (vscodeApi) vscodeApi.postMessage({ type: "delete-latex-edit", id: ed.id });
      });
      listEl.appendChild(card);
    });
  }

  function renderSidebarAnnotationList() {
    const listEl = document.getElementById("pr-anno-list");
    if (!listEl) return;
    const t = T();

    const indexed = annotations.map((it, idx) => ({ it, num: idx + 1 }));
    const visible = indexed.filter(({ it }) => {
      if (filterMode === "pending") return !it.resolved;
      if (filterMode === "resolved") return Boolean(it.resolved);
      return true;
    });

    if (visible.length === 0) {
      const msg = annotations.length === 0
        ? t.emptyList
        : (filterMode === "pending" ? t.emptyPending : t.emptyResolved);
      listEl.innerHTML = `<div style="font-size:11.5px;color:#94a3b8;padding:8px 3px;line-height:1.5;">${msg}</div>`;
      return;
    }

    listEl.innerHTML = "";
    visible.forEach(({ it, num }) => {
      const card = document.createElement("div");
      const elCls = it.kind === "region" ? ` el-${it.elementType || "area"}` : "";
      card.className = `pr-anno-item kind-${it.kind}${elCls}` + (it.resolved ? " is-resolved" : "");
      const quote = it.kind === "region"
        ? `${it.regionLabel ? `${it.regionLabel} · ` : ""}${it.contextBefore || t.regionLocation}`
        : (it.selectedText ? `"${it.selectedText}"` : (it.contextBefore || t.pinLocation));
      const note = it.comment || (it.kind === "delete" ? t.defaultDeleteNote : t.defaultQuestionNote);

      card.innerHTML = `
        <div class="pr-anno-top">
          <span class="pr-anno-tag">#${num} ${formatItemKindLabel(it)} · ${formatPageRange(it)}${it.resolved ? `<span class="pr-resolved-pill">${t.resolvedTag}</span>` : ""}</span>
          <span style="display:flex;gap:3px;flex-shrink:0;">
            <button class="pr-mini-btn pr-item-resolve" title="${t.popResolveTitle}">${it.resolved ? "↺" : "✓"}</button>
            <button class="pr-mini-btn pr-item-edit" title="${t.popEditTitle}">${t.editBtn}</button>
            <button class="pr-mini-btn pr-item-math" title="${t.popFormulaTitle}">${t.popFormulaBtn}</button>
            <button class="pr-mini-btn pr-item-tex" title="${t.popLatexTitle}">&lt;/&gt;</button>
            <button class="pr-mini-btn pr-item-del" title="${t.popDeleteTitle}">✕</button>
          </span>
        </div>
        <div class="pr-anno-quote"></div>
        <div class="pr-anno-note"></div>
      `;
      card.querySelector(".pr-anno-quote").textContent = quote;
      card.querySelector(".pr-anno-note").textContent  = note;

      if (it.snapshotPreviewUri) {
        const thumbWrap = document.createElement("div");
        thumbWrap.className = "pr-pop-thumb-wrap";
        const img = document.createElement("img");
        img.src = it.snapshotPreviewUri;
        img.alt = quote;
        thumbWrap.appendChild(img);
        card.appendChild(thumbWrap);
      }

      if (it.formulaLatex) {
        const fChip = document.createElement("div");
        fChip.className = "pr-formula-chip";
        renderFormulaInto(fChip, it.formulaLatex);
        card.appendChild(fChip);
      }

      if (it.aiReply && it.aiReply.trim()) {
        const replyDiv = document.createElement("div");
        replyDiv.className = "pr-ai-reply";
        replyDiv.textContent = "🤖 " + it.aiReply.trim();
        card.appendChild(replyDiv);
      }

      card.addEventListener("click", () => jumpToAnnotation(it));
      card.querySelector(".pr-item-resolve").addEventListener("click", (e) => {
        e.stopPropagation();
        toggleAnnotationResolved(it.id);
      });
      card.querySelector(".pr-item-edit").addEventListener("click", (e) => {
        e.stopPropagation();
        editAnnotationPrompt(it.id);
      });
      card.querySelector(".pr-item-math").addEventListener("click", (e) => {
        e.stopPropagation();
        openMathModalForAnnotation(it);
      });
      card.querySelector(".pr-item-tex").addEventListener("click", (e) => {
        e.stopPropagation();
        const c = getItemCenterPct(it);
        triggerOpenLatexSource({
          page: it.page,
          xPct: c.xPct,
          yPct: c.yPct,
          selectedText: it.selectedText,
          contextBefore: it.contextBefore,
          contextAfter: it.contextAfter,
          regionLabel: it.regionLabel,
          elementType: it.elementType,
          annotationId: it.id,
          autoBubble: false
        });
      });
      card.querySelector(".pr-item-del").addEventListener("click", (e) => {
        e.stopPropagation();
        deleteAnnotationById(it.id);
      });
      listEl.appendChild(card);
    });
  }

  // =========================================================================
  // Feature 1: Bubble Mode In-Place Annotation Popover (✓ / Edit / ∑ / </> / ✕)
  // =========================================================================
  function closeAnnotationPopover() {
    clearTimeout(popoverHideTimer);
    activePopoverId = null;
    popoverEditMode = false;
    popoverPinnedOpen = false;
    const pop = document.getElementById("pr-anno-popover");
    if (pop) pop.style.display = "none";
  }

  function positionAnnotationPopover(anchorRect) {
    const pop = document.getElementById("pr-anno-popover");
    if (!pop || !anchorRect) return;
    const pw = pop.offsetWidth || 372;
    const ph = pop.offsetHeight || 190;
    const maxRight = document.body.classList.contains("pr-sidebar-mode")
      ? (window.innerWidth - (parseInt(getComputedStyle(document.documentElement).getPropertyValue("--pr-side-w"), 10) || 368) - 12)
      : (window.innerWidth - 14);
    let left = anchorRect.left;
    if (left + pw > maxRight) left = Math.max(10, maxRight - pw);
    if (left < 10) left = 10;
    let top = anchorRect.bottom + 8;
    if (top + ph > window.innerHeight - 12) {
      top = Math.max(42, anchorRect.top - ph - 8);
    }
    pop.style.left = left + "px";
    pop.style.top = top + "px";
  }

  function openAnnotationPopover(id, anchorRect, opts = {}) {
    const it = annotations.find((x) => x.id === id);
    if (!it) return;
    clearTimeout(popoverHideTimer);
    activePopoverId = id;
    popoverEditMode = Boolean(opts.editMode);
    popoverEditKind = it.kind;
    popoverEditElType = it.elementType || "figure";
    if (opts.pinned !== undefined) popoverPinnedOpen = Boolean(opts.pinned);
    if (anchorRect) popoverLastRect = anchorRect;

    const bubble = document.getElementById("pr-bubble");
    if (bubble) bubble.style.display = "none";

    renderPopoverContent();
    const pop = document.getElementById("pr-anno-popover");
    if (pop) {
      pop.style.display = "block";
      positionAnnotationPopover(popoverLastRect);
      if (popoverEditMode) {
        const inp = pop.querySelector(".pr-pop-edit-input");
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    }
  }

  function renderPopoverContent() {
    const pop = document.getElementById("pr-anno-popover");
    if (!pop || !activePopoverId) return;
    const idx = annotations.findIndex((x) => x.id === activePopoverId);
    if (idx < 0) { closeAnnotationPopover(); return; }
    const it = annotations[idx];
    const num = idx + 1;
    const t = T();

    pop.className = `kind-${it.kind}` + (it.resolved ? " is-resolved" : "");

    const quote = it.kind === "region"
      ? `${it.regionLabel ? `${it.regionLabel} · ` : ""}${it.contextBefore || t.regionLocation}`
      : (it.selectedText ? `"${it.selectedText}"` : (it.contextBefore || t.pinLocation));
    const note = it.comment || (it.kind === "delete" ? t.defaultDeleteNote : t.defaultQuestionNote);

    pop.innerHTML = `
      <div class="pr-pop-hdr">
        <span class="pr-pop-title">
          <span>#${num} ${formatItemKindLabel(it)} · ${formatPageRange(it)}</span>
          ${it.resolved ? `<span class="pr-resolved-pill">${t.resolvedTag}</span>` : ""}
        </span>
        <div class="pr-pop-actions">
          <button class="pr-mini-btn pr-pop-resolve ${it.resolved ? "done" : ""}" title="${t.popResolveTitle}">${it.resolved ? "↺" : "✓"}</button>
          <button class="pr-mini-btn pr-pop-edit ${popoverEditMode ? "active-tab" : ""}" title="${t.popEditTitle}">${t.editBtn}</button>
          <button class="pr-mini-btn ai-accent pr-pop-math" title="${t.popFormulaTitle}">${t.popFormulaBtn}</button>
          <button class="pr-mini-btn pr-pop-tex" title="${t.popLatexTitle}">&lt;/&gt;</button>
          <button class="pr-mini-btn pr-pop-del" title="${t.popDeleteTitle}">✕</button>
        </div>
      </div>
      <div class="pr-pop-body"></div>
    `;

    const body = pop.querySelector(".pr-pop-body");

    if (!popoverEditMode) {
      const qEl = document.createElement("div");
      qEl.className = "pr-pop-quote";
      qEl.textContent = quote;
      body.appendChild(qEl);

      if (it.snapshotPreviewUri) {
        const thumbWrap = document.createElement("div");
        thumbWrap.className = "pr-pop-thumb-wrap";
        const img = document.createElement("img");
        img.src = it.snapshotPreviewUri;
        img.alt = quote;
        thumbWrap.appendChild(img);
        body.appendChild(thumbWrap);
      }

      const nEl = document.createElement("div");
      nEl.className = "pr-pop-note";
      nEl.textContent = note;
      body.appendChild(nEl);

      if (it.formulaLatex) {
        const fChip = document.createElement("div");
        fChip.className = "pr-formula-chip";
        renderFormulaInto(fChip, it.formulaLatex);
        body.appendChild(fChip);
      }

      if (it.sourceRef && it.sourceRef.file) {
        const srcBadge = document.createElement("div");
        srcBadge.className = "pr-source-badge";
        srcBadge.textContent = `</> ${it.sourceRef.file}:${it.sourceRef.line}`;
        srcBadge.addEventListener("click", () => {
          const c = getItemCenterPct(it);
          triggerOpenLatexSource({
            page: it.page, xPct: c.xPct, yPct: c.yPct,
            selectedText: it.selectedText, contextBefore: it.contextBefore,
            contextAfter: it.contextAfter, regionLabel: it.regionLabel,
            elementType: it.elementType, annotationId: it.id, autoBubble: true
          });
        });
        body.appendChild(srcBadge);
      }

      if (it.aiReply && it.aiReply.trim()) {
        const rep = document.createElement("div");
        rep.className = "pr-ai-reply";
        rep.textContent = "🤖 " + it.aiReply.trim();
        body.appendChild(rep);
      }
    } else {
      // Inline Edit Form right inside the Bubble Popover!
      const editWrap = document.createElement("div");
      editWrap.className = "pr-pop-edit-area";

      const qEl = document.createElement("div");
      qEl.className = "pr-pop-quote";
      qEl.textContent = quote;
      editWrap.appendChild(qEl);

      if (it.kind === "region") {
        const elRow = document.createElement("div");
        elRow.className = "pr-eltype-row";
        ["figure", "table", "equation", "area"].forEach((et) => {
          const btn = document.createElement("button");
          btn.className = "pr-eltype-btn" + (popoverEditElType === et ? " active" : "");
          btn.dataset.eltype = et;
          btn.textContent = t.regionTypes[et];
          btn.addEventListener("click", () => {
            popoverEditElType = et;
            elRow.querySelectorAll(".pr-eltype-btn").forEach((b) => b.classList.toggle("active", b.dataset.eltype === et));
          });
          elRow.appendChild(btn);
        });
        editWrap.appendChild(elRow);
      } else if (it.kind !== "pin") {
        const kindRow = document.createElement("div");
        kindRow.className = "pr-action-row";
        [
          { k: "delete", cls: "pr-act-del", lbl: t.btnDelete },
          { k: "modify", cls: "pr-act-mod", lbl: t.btnModify },
          { k: "insert", cls: "pr-act-ins", lbl: t.btnInsert },
          { k: "question", cls: "pr-act-que", lbl: t.btnQuestion }
        ].forEach((opt) => {
          const b = document.createElement("button");
          b.className = `pr-act-btn ${opt.cls}`;
          b.style.opacity = popoverEditKind === opt.k ? "1" : "0.48";
          b.style.outline = popoverEditKind === opt.k ? "2px solid #fff" : "none";
          b.textContent = opt.lbl;
          b.addEventListener("click", () => {
            popoverEditKind = opt.k;
            kindRow.querySelectorAll(".pr-act-btn").forEach((btn, bi) => {
              const active = ["delete", "modify", "insert", "question"][bi] === opt.k;
              btn.style.opacity = active ? "1" : "0.48";
              btn.style.outline = active ? "2px solid #fff" : "none";
            });
          });
          kindRow.appendChild(b);
        });
        editWrap.appendChild(kindRow);
      }

      const ta = document.createElement("textarea");
      ta.className = "pr-note-input pr-pop-edit-input";
      ta.rows = 3;
      ta.value = it.comment || "";
      ta.placeholder = t.inputPlaceholder;
      editWrap.appendChild(ta);

      const btnRow = document.createElement("div");
      btnRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;";
      const mathBtn = document.createElement("button");
      mathBtn.className = "pr-mini-btn ai-accent";
      mathBtn.textContent = t.mathBtn;
      mathBtn.addEventListener("click", () => {
        it.comment = ta.value.trim();
        openMathModalForAnnotation(it);
      });

      const rightBtns = document.createElement("div");
      rightBtns.style.cssText = "display:flex;gap:5px;";
      const cancelBtn = document.createElement("button");
      cancelBtn.className = "pr-mini-btn";
      cancelBtn.textContent = t.popCancelBtn;
      cancelBtn.addEventListener("click", () => {
        popoverEditMode = false;
        renderPopoverContent();
        positionAnnotationPopover(popoverLastRect);
      });

      const saveEdit = () => {
        const val = ta.value.trim();
        const nextKind = it.kind === "region" ? "region" : (it.kind === "pin" ? "pin" : popoverEditKind);
        if ((nextKind === "modify" || nextKind === "insert" || nextKind === "pin" || nextKind === "region") && !val) {
          showToast(t.needCommentToast);
          ta.focus();
          return;
        }
        it.kind = nextKind;
        if (it.kind === "region") it.elementType = popoverEditElType;
        it.comment = val;
        popoverEditMode = false;
        renderAllVisiblePages(it.id);
        scheduleAutoSave();
        renderPopoverContent();
        positionAnnotationPopover(popoverLastRect);
      };

      const saveBtn = document.createElement("button");
      saveBtn.className = "pr-mini-btn primary";
      saveBtn.textContent = t.popSaveBtn;
      saveBtn.addEventListener("click", saveEdit);

      ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          saveEdit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          popoverEditMode = false;
          renderPopoverContent();
        }
      });

      rightBtns.appendChild(cancelBtn);
      rightBtns.appendChild(saveBtn);
      btnRow.appendChild(mathBtn);
      btnRow.appendChild(rightBtns);
      editWrap.appendChild(btnRow);
      body.appendChild(editWrap);
    }

    pop.querySelector(".pr-pop-resolve").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleAnnotationResolved(it.id);
    });
    pop.querySelector(".pr-pop-edit").addEventListener("click", (e) => {
      e.stopPropagation();
      popoverPinnedOpen = true;
      popoverEditMode = !popoverEditMode;
      popoverEditKind = it.kind;
      popoverEditElType = it.elementType || "figure";
      renderPopoverContent();
      positionAnnotationPopover(popoverLastRect);
      if (popoverEditMode) {
        const inp = pop.querySelector(".pr-pop-edit-input");
        if (inp) inp.focus();
      }
    });
    pop.querySelector(".pr-pop-math").addEventListener("click", (e) => {
      e.stopPropagation();
      openMathModalForAnnotation(it);
    });
    pop.querySelector(".pr-pop-tex").addEventListener("click", (e) => {
      e.stopPropagation();
      const c = getItemCenterPct(it);
      triggerOpenLatexSource({
        page: it.page, xPct: c.xPct, yPct: c.yPct,
        selectedText: it.selectedText, contextBefore: it.contextBefore,
        contextAfter: it.contextAfter, regionLabel: it.regionLabel,
        elementType: it.elementType, annotationId: it.id, autoBubble: true
      });
    });
    pop.querySelector(".pr-pop-del").addEventListener("click", (e) => {
      e.stopPropagation();
      deleteAnnotationById(it.id);
    });
  }

  // =========================================================================
  // Feature 2: Visual MathLive Formula Editor Modal (MathType-style)
  // =========================================================================
  function openMathModalForAnnotation(it) {
    const c = getItemCenterPct(it);
    openMathModal({
      annotationId: it.id,
      initialLatex: it.formulaLatex || "",
      query: {
        page: it.page,
        xPct: c.xPct,
        yPct: c.yPct,
        selectedText: it.selectedText,
        contextBefore: it.contextBefore,
        contextAfter: it.contextAfter,
        regionLabel: it.regionLabel,
        elementType: it.elementType || "equation"
      },
      autoResolveTex: true
    });
  }

  function openMathModal(opts = {}) {
    const t = T();
    const backdrop = document.getElementById("pr-math-backdrop");
    const mf = document.getElementById("pr-mathfield");
    const latexTa = document.getElementById("pr-math-latex");
    const srcPill = document.getElementById("pr-math-src-pill");
    const applyBtn = document.getElementById("pr-math-apply-tex");
    const buildBtn = document.getElementById("pr-math-build-tex");
    if (!backdrop || !mf || !latexTa) return;

    mathModalOpen = true;
    mathTargetAnnotationId = opts.annotationId || null;
    mathLinkedSource = null;
    mathUserEdited = false;

    const initVal = String(opts.initialLatex || "").trim();
    mf.value = initVal;
    latexTa.value = initVal;

    if (srcPill) {
      srcPill.className = "pr-math-src-pill";
      srcPill.textContent = opts.autoResolveTex && vscodeApi ? t.mathSearchingPill : t.mathDraftPill;
    }
    if (applyBtn) applyBtn.disabled = true;
    if (buildBtn) buildBtn.style.display = "none";

    backdrop.classList.add("show");
    setTimeout(() => { try { mf.focus(); } catch (_) {} }, 60);

    if (opts.autoResolveTex && vscodeApi && opts.query) {
      const reqId = ++mathReqSeq;
      const dims = getPagePdfDimensionsPt(opts.query.page);
      vscodeApi.postMessage(Object.assign({
        type: "resolve-formula-source",
        reqId,
        pageWidthPt: dims.pageWidthPt,
        pageHeightPt: dims.pageHeightPt
      }, opts.query));
    }
  }

  function closeMathModal() {
    mathModalOpen = false;
    const backdrop = document.getElementById("pr-math-backdrop");
    if (backdrop) backdrop.classList.remove("show");
    try {
      if (window.mathVirtualKeyboard && typeof window.mathVirtualKeyboard.hide === "function") {
        window.mathVirtualKeyboard.hide();
      }
    } catch (_) {}
  }

  function saveFormulaToAnnotation(latex) {
    const t = T();
    const clean = String(latex || "").trim();
    if (!clean) { showToast(t.mathEmptyToast); return; }

    if (mathTargetAnnotationId) {
      const existing = annotations.find((x) => x.id === mathTargetAnnotationId);
      if (existing) {
        existing.formulaLatex = clean;
        if (!existing.comment) existing.comment = t.formulaNoteDefault;
        if (mathLinkedSource && mathLinkedSource.displayFile && mathLinkedSource.block) {
          existing.sourceRef = { file: mathLinkedSource.displayFile, line: mathLinkedSource.block.startLine };
        }
        renderAllVisiblePages(existing.id);
        scheduleAutoSave();
        if (activePopoverId === existing.id) renderPopoverContent();
        closeMathModal();
        showToast(t.mathAttachedToast, 2200);
        return;
      }
    }

    const curInput = displayMode === "bubble"
      ? document.getElementById("pr-bubble-input")
      : document.getElementById("pr-side-input");
    const noteText = (curInput && curInput.value.trim()) || t.formulaNoteDefault;

    if (pendingTarget) {
      const kind = pendingTarget.isRegion ? "region" : (pendingTarget.pinX !== undefined ? "pin" : "modify");
      const targetId = "r_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const newItem = {
        id: targetId,
        kind,
        page: pendingTarget.page,
        endPage: pendingTarget.endPage || pendingTarget.page,
        selectedText: pendingTarget.selectedText || "",
        contextBefore: pendingTarget.contextBefore || "",
        contextAfter: pendingTarget.contextAfter || "",
        rects: pendingTarget.rects || [],
        pageRects: pendingTarget.pageRects || [],
        pinX: pendingTarget.pinX,
        pinY: pendingTarget.pinY,
        region: pendingTarget.region,
        elementType: pendingTarget.isRegion ? "equation" : undefined,
        regionLabel: pendingTarget.regionLabel || "",
        snapshotPreviewUri: pendingTarget.snapshotDataUrl || "",
        formulaLatex: clean,
        sourceRef: mathLinkedSource && mathLinkedSource.block
          ? { file: mathLinkedSource.displayFile, line: mathLinkedSource.block.startLine }
          : undefined,
        comment: noteText,
        resolved: false,
        aiReply: ""
      };
      annotations.push(newItem);
      if (pendingTarget.isRegion && pendingTarget.snapshotDataUrl && vscodeApi) {
        vscodeApi.postMessage({ type: "save-region-snapshot", id: targetId, dataUrl: pendingTarget.snapshotDataUrl });
      }
      if (curInput) curInput.value = "";
      renderAllVisiblePages(targetId);
      scheduleAutoSave();
      closeMathModal();
      showToast(t.mathAttachedToast, 2200);
      return;
    }

    // No prior selection: attach a standalone equation review item on current visible page
    const curPage = (window.PDFViewerApplication && PDFViewerApplication.pdfViewer) ? PDFViewerApplication.pdfViewer.currentPageNumber : 1;
    const targetId = "r_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    annotations.push({
      id: targetId,
      kind: "pin",
      page: curPage,
      endPage: curPage,
      selectedText: "",
      contextBefore: "",
      contextAfter: "",
      rects: [],
      pageRects: [],
      pinX: 0.5,
      pinY: 0.35,
      formulaLatex: clean,
      sourceRef: mathLinkedSource && mathLinkedSource.block
        ? { file: mathLinkedSource.displayFile, line: mathLinkedSource.block.startLine }
        : undefined,
      comment: noteText,
      resolved: false,
      aiReply: ""
    });
    renderAllVisiblePages(targetId);
    scheduleAutoSave();
    closeMathModal();
    showToast(t.mathAttachedToast, 2200);
  }

  function jumpToAnnotation(it) {
    if (!window.PDFViewerApplication || !PDFViewerApplication.pdfViewer) return;
    PDFViewerApplication.pdfViewer.currentPageNumber = it.page;
    setTimeout(() => {
      const pageEl = document.querySelector(`.page[data-page-number="${it.page}"]`);
      if (pageEl) {
        const yRatio = getItemSortY(it);
        const container = PDFViewerApplication.pdfViewer.container;
        const targetTop = pageEl.offsetTop + pageEl.clientHeight * Math.max(0, yRatio - 0.18);
        container.scrollTo({ top: targetTop, behavior: "smooth" });
        renderPageAnnotations(it.page, it.id);
      }
    }, 80);
  }

  function editAnnotationPrompt(id) {
    const it = annotations.find((x) => x.id === id);
    if (!it) return;
    const t = T();
    // In Bubble mode, edit directly inside the floating annotation popover — never force sidebar open!
    if (displayMode === "bubble") {
      openAnnotationPopover(id, popoverLastRect || { left: lastMouseX, top: lastMouseY, bottom: lastMouseY + 20 }, { pinned: true, editMode: true });
      return;
    }
    pendingTarget = {
      editingId: it.id,
      isRegion: it.kind === "region",
      page: it.page,
      endPage: it.endPage || it.page,
      selectedText: it.selectedText,
      contextBefore: it.contextBefore,
      contextAfter: it.contextAfter,
      rects: it.rects,
      pageRects: it.pageRects,
      pinX: it.pinX,
      pinY: it.pinY,
      region: it.region,
      elementType: it.elementType || "figure",
      regionLabel: it.regionLabel || "",
      snapshotDataUrl: it.snapshotPreviewUri || ""
    };
    syncRegionComposerBars();
    const sideSrc = document.getElementById("pr-side-src");
    const sideInp = document.getElementById("pr-side-input");
    const sideSt  = document.getElementById("pr-side-status");
    activeCardState = { mode: "editing", kind: it.kind, item: it };
    if (sideSt) sideSt.textContent = t.editingHeader(formatItemKindLabel(it), formatPageRange(it));
    if (sideSrc) sideSrc.textContent = it.selectedText || it.contextBefore || t.pinLocation;
    if (sideInp) {
      sideInp.value = it.comment || "";
      sideInp.focus();
    }
  }

  function syncRegionComposerBars() {
    const show = Boolean(pendingTarget && pendingTarget.isRegion);
    const activeEt = (pendingTarget && pendingTarget.elementType) || "figure";
    const thumbSrc = (pendingTarget && pendingTarget.snapshotDataUrl) || "";
    ["pr-bubble-region-bar", "pr-side-region-bar"].forEach((barId) => {
      const bar = document.getElementById(barId);
      if (!bar) return;
      bar.classList.toggle("show", show);
      bar.querySelectorAll(".pr-eltype-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.eltype === activeEt);
      });
      const thumb = bar.querySelector(".pr-region-composer-thumb");
      if (thumb) {
        if (show && thumbSrc) {
          thumb.src = thumbSrc;
          thumb.classList.add("show");
        } else {
          thumb.removeAttribute("src");
          thumb.classList.remove("show");
        }
      }
    });
  }

  function commitAnnotation(kind, inputEl) {
    const t = T();
    if (!pendingTarget) {
      showToast(t.needSelectionToast);
      return;
    }
    const finalKind = pendingTarget.isRegion ? "region" : kind;
    const comment = inputEl ? inputEl.value.trim() : "";
    if ((finalKind === "modify" || finalKind === "insert" || finalKind === "pin" || finalKind === "region") && !comment) {
      showToast(t.needCommentToast);
      if (inputEl) inputEl.focus();
      return;
    }

    let targetId;
    const affectedPages = new Set([pendingTarget.page]);
    if (Array.isArray(pendingTarget.pageRects)) {
      pendingTarget.pageRects.forEach((pr) => affectedPages.add(pr.page));
    }

    if (pendingTarget.editingId) {
      const existing = annotations.find((x) => x.id === pendingTarget.editingId);
      if (existing) {
        existing.kind = finalKind;
        if (finalKind === "region") {
          existing.elementType = pendingTarget.elementType || existing.elementType || "figure";
        }
        existing.comment = comment;
        existing.resolved = false;
        targetId = existing.id;
      }
      delete pendingTarget.editingId;
    } else {
      targetId = "r_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const created = {
        id: targetId,
        kind: finalKind,
        page: pendingTarget.page,
        endPage: pendingTarget.endPage || pendingTarget.page,
        selectedText: pendingTarget.selectedText || "",
        contextBefore: pendingTarget.contextBefore || "",
        contextAfter: pendingTarget.contextAfter || "",
        rects: pendingTarget.rects || [],
        pageRects: pendingTarget.pageRects || [],
        pinX: pendingTarget.pinX,
        pinY: pendingTarget.pinY,
        region: pendingTarget.region,
        elementType: pendingTarget.isRegion ? (pendingTarget.elementType || "figure") : undefined,
        regionLabel: pendingTarget.regionLabel || "",
        snapshotPreviewUri: pendingTarget.snapshotDataUrl || "",
        formulaLatex: pendingTarget.formulaLatex || "",
        comment,
        resolved: false,
        aiReply: ""
      };
      annotations.push(created);
      if (pendingTarget.isRegion && pendingTarget.snapshotDataUrl && vscodeApi) {
        vscodeApi.postMessage({ type: "save-region-snapshot", id: targetId, dataUrl: pendingTarget.snapshotDataUrl });
      }
    }

    if (inputEl) inputEl.value = "";
    try { window.getSelection().removeAllRanges(); } catch (_) {}
    const bubble = document.getElementById("pr-bubble");
    if (bubble && displayMode === "bubble") bubble.style.display = "none";

    const toastLabel = finalKind === "region"
      ? (t.regionTypes[(pendingTarget && pendingTarget.elementType) || "figure"] || t.kindLabels.region)
      : t.kindLabels[finalKind];

    if (pendingTarget && pendingTarget.isRegion) {
      pendingTarget = null;
      syncRegionComposerBars();
    }

    affectedPages.forEach((p) => renderPageAnnotations(p, targetId));
    scheduleAutoSave();
    showToast(t.addedToast(annotations.length, toastLabel), 2200);
  }

  function setPinMode(on) {
    const t = T();
    pinMode = on;
    document.body.classList.toggle("pr-pin-active", pinMode);
    const btn = document.getElementById("pr-btn-pin");
    if (btn) {
      btn.classList.toggle("active-pin", pinMode);
      btn.textContent = pinMode ? t.pinActive : t.pinBtn;
    }
    if (pinMode) showToast(t.pinToast);
  }

  function setStreamingVisual(isStreaming) {
    const bt = document.getElementById("pr-bubble-trans");
    const st = document.getElementById("pr-side-trans");
    if (bt) bt.classList.toggle("pr-streaming", isStreaming);
    if (st) st.classList.toggle("pr-streaming", isStreaming);
  }

  function setConfigCtaVisible(show) {
    const b = document.getElementById("pr-bubble-config-cta");
    const s = document.getElementById("pr-side-config-cta");
    if (b) b.classList.toggle("show", Boolean(show));
    if (s) s.classList.toggle("show", Boolean(show));
  }

  function requestTranslation(text, opts = {}) {
    if (!vscodeApi || !text) return;
    const t = T();
    const engine = opts.engine || (runtimeConfig.localOnlyMode ? "openai" : enginePref) || "google";
    const targetLang = opts.targetLang || runtimeConfig.targetLang || "zh-CN";
    const skipCache = Boolean(opts.skipCache);
    const myReqId = ++reqSeq;
    lastTransSource = text;

    const pageTag = pendingTarget
      ? `${formatPageRange(pendingTarget)} · "${text}"`
      : text;
    const loadingLabel = engine === "openai" ? t.aiStatusLoading : t.transStatusLoading;
    const loadingBody  = engine === "openai" ? t.aiStreaming : t.translating;

    setConfigCtaVisible(false);
    setStreamingVisual(engine === "openai");

    if (displayMode === "bubble") {
      showBubbleAt(lastMouseX, lastMouseY, loadingBody, pageTag, loadingLabel);
    }
    updateSidebar(loadingBody, pageTag, loadingLabel);

    vscodeApi.postMessage({
      type: "translate",
      reqId: myReqId,
      text,
      enginePref: engine,
      targetLang,
      skipCache
    });
  }

  function syncPresetDropdown() {
    const sel = document.getElementById("pr-preset-select");
    if (!sel) return;
    const presets = Array.isArray(runtimeConfig.presets) ? runtimeConfig.presets : [];
    sel.innerHTML = "";
    presets.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.key;
      opt.textContent = p.label;
      sel.appendChild(opt);
    });
    if (runtimeConfig.preset) sel.value = runtimeConfig.preset;
  }

  function refreshActiveCardLocale() {
    const t = T();
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    const st = activeCardState || { mode: "idle" };

    if (st.mode === "idle") {
      setTxt("pr-side-status", t.sideStatusIdle);
      setTxt("pr-side-trans", t.sideTransIdle);
      setTxt("pr-side-src", t.sideSrcIdle);
      return;
    }
    if (st.mode === "pin" && pendingTarget) {
      const desc = `${formatPageRange(pendingTarget)} ` + (pendingTarget.contextBefore ? `(${pendingTarget.contextBefore})` : "");
      updateSidebar(t.pinPrompt, desc, t.pinLocation);
      const bubble = document.getElementById("pr-bubble");
      if (bubble && bubble.style.display === "block") {
        setTxt("pr-bubble-engine", t.pinLocation);
        setTxt("pr-bubble-trans", t.pinPrompt);
        setTxt("pr-bubble-src", desc);
      }
      return;
    }
    if (st.mode === "region" && pendingTarget) {
      const lbl = pendingTarget.regionLabel ? `${pendingTarget.regionLabel} · ` : "";
      const desc = `${formatPageRange(pendingTarget)} · ${lbl}` + (pendingTarget.contextBefore || t.regionLocation);
      updateSidebar(t.regionPrompt, desc, t.regionLocation);
      const bubble = document.getElementById("pr-bubble");
      if (bubble && bubble.style.display === "block") {
        setTxt("pr-bubble-engine", t.regionLocation);
        setTxt("pr-bubble-trans", t.regionPrompt);
        setTxt("pr-bubble-src", desc);
      }
      return;
    }
    if (st.mode === "ready" && pendingTarget) {
      const pageTag = `${formatPageRange(pendingTarget)} · "${pendingTarget.selectedText || ""}"`;
      const hint = st.reason === "local-only"
        ? t.readyHintLocalOnly
        : st.reason === "already-target-zh"
          ? t.readyHintSameZh
          : st.reason === "already-target-en"
            ? t.readyHintSameEn
            : t.readyHintSymbol;
      updateSidebar(hint, pageTag, t.readyTitle);
      const bubble = document.getElementById("pr-bubble");
      if (bubble && bubble.style.display === "block") {
        setTxt("pr-bubble-engine", t.readyTitle);
        setTxt("pr-bubble-trans", hint);
        setTxt("pr-bubble-src", pageTag);
      }
      return;
    }
    if (st.mode === "editing" && st.item) {
      setTxt("pr-side-status", t.editingHeader(t.kindLabels[st.kind], formatPageRange(st.item)));
      return;
    }
    if ((st.mode === "translated" || st.mode === "error") && st.sourceText) {
      const srcTag = pendingTarget ? (`${formatPageRange(pendingTarget)} · ${st.sourceText}`) : st.sourceText;
      setTxt("pr-side-src", srcTag);
      setTxt("pr-bubble-src", srcTag);
      if (st.mode === "error") {
        setTxt("pr-side-status", t.transFailed);
        setTxt("pr-bubble-engine", t.transFailed);
      }
    }
  }

  function updateFlipButtonLabels() {
    const t = T();
    const src = (pendingTarget && pendingTarget.selectedText) || lastTransSource || "";
    const info = analyzeTextLanguage(src);
    const label = info.dominant === "cjk" ? t.flipToEnBtn : t.flipToZhBtn;
    const sBtn = document.getElementById("pr-side-rev");
    const bBtn = document.getElementById("pr-bubble-rev");
    if (sBtn) sBtn.textContent = label;
    if (bBtn) bBtn.textContent = label;
  }

  function applyLocaleToStaticUi() {
    const t = T();
    const isZh = runtimeConfig.locale === "zh-CN";
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    const langLabel = isZh ? "中 | EN" : "EN | 中";

    setTxt("pr-brand-title", t.brandTitle);
    setTxt("pr-lang-toggle", langLabel);
    setTxt("pr-pill-lang", langLabel);
    setTxt("pr-btn-math", t.mathBtn);
    const latexBtnEl = document.getElementById("pr-btn-latex");
    if (latexBtnEl) {
      latexBtnEl.textContent = latexSyncMode ? t.latexBtnActive : t.latexBtn;
      latexBtnEl.title = t.latexBtnTitle;
      latexBtnEl.classList.toggle("active-latex", latexSyncMode);
    }
    setTxt("pr-privacy-pill", t.localOnlyBadge);
    setTxt("pr-side-settings", t.settingsBtn);
    setTxt("pr-side-tobubble", t.toBubbleBtn);
    setTxt("pr-bubble-toside", t.toSideBtn);
    setTxt("pr-side-ai", t.aiRefineBtn);
    setTxt("pr-bubble-ai", t.aiRefineBtn);
    setTxt("pr-side-copy", t.copyBtn);
    setTxt("pr-bubble-copy", t.copyBtn);
    setTxt("pr-btn-open-md", t.openMdBtn);
    setTxt("pr-side-save", t.copyPromptShort);
    setTxt("pr-btn-purge-res", t.purgeDone);
    setTxt("pr-side-clear", t.clearAll);

    // MathLive modal labels
    setTxt("pr-math-title", t.mathModalTitle);
    setTxt("pr-math-latex-label", t.mathLatexLabel);
    setTxt("pr-math-kbd-btn", t.mathKbdBtn);
    setTxt("pr-math-apply-tex", t.mathApplyTexBtn);
    setTxt("pr-math-build-tex", t.mathBuildTexBtn);
    setTxt("pr-math-save-anno", t.mathSaveAnnoBtn);
    setTxt("pr-math-copy", t.mathCopyBtn);
    setTxt("pr-math-cancel", t.popCancelBtn);

    document.querySelectorAll(".pr-region-composer-bar .pr-eltype-btn").forEach((el) => {
      const et = el.dataset.eltype;
      if (t.regionTypes && t.regionTypes[et]) el.textContent = t.regionTypes[et];
    });

    if (activePopoverId) renderPopoverContent();

    const hideBtn = document.getElementById("pr-btn-hide-res");
    if (hideBtn) {
      hideBtn.textContent = hideResolved ? t.showDone : t.hideDone;
      hideBtn.classList.toggle("active-tab", hideResolved);
    }

    document.querySelectorAll(".pr-open-settings-btn.pr-cta-label").forEach((el) => {
      el.textContent = t.configCtaBtn;
    });

    ["pr-side-input", "pr-bubble-input"].forEach((id) => {
      const inp = document.getElementById(id);
      if (inp) inp.placeholder = t.inputPlaceholder;
    });

    document.querySelectorAll(".pr-act-del").forEach((el) => { el.textContent = t.btnDelete; });
    document.querySelectorAll(".pr-act-mod").forEach((el) => { el.textContent = t.btnModify; });
    document.querySelectorAll(".pr-act-ins").forEach((el) => { el.textContent = t.btnInsert; });
    document.querySelectorAll(".pr-act-que").forEach((el) => { el.textContent = t.btnQuestion; });

    updateFlipButtonLabels();
    refreshActiveCardLocale();
    syncPresetDropdown();
    refreshUiMode();
    refreshSaveButtonCounts();
    renderAllVisiblePages();
  }

  function refreshUiMode() {
    const t = T();
    const dot = document.getElementById("pr-dot");
    const tLbl = document.getElementById("pr-toggle-label");
    const mLbl = document.getElementById("pr-mode-label");
    const eBtn = document.getElementById("pr-btn-engine");
    const eLbl = document.getElementById("pr-engine-label");
    const pBtn = document.getElementById("pr-btn-pin");
    const lBtn = document.getElementById("pr-btn-latex");
    const privPill = document.getElementById("pr-privacy-pill");
    const bubble = document.getElementById("pr-bubble");

    if (dot) dot.className = transEnabled ? "pr-dot" : "pr-dot off";
    if (tLbl) tLbl.textContent = transEnabled ? t.toggleOn : t.toggleOff;
    if (mLbl) mLbl.textContent = displayMode === "sidebar" ? t.modeSidebar : t.modeBubble;
    if (eLbl) eLbl.textContent = formatEngineButtonLabel();
    if (eBtn) {
      eBtn.classList.toggle("engine-openai", enginePref === "openai");
      eBtn.classList.toggle("engine-deepl", enginePref === "deepl");
    }
    if (pBtn) pBtn.textContent = pinMode ? t.pinActive : t.pinBtn;
    if (lBtn) {
      lBtn.textContent = latexSyncMode ? t.latexBtnActive : t.latexBtn;
      lBtn.title = t.latexBtnTitle;
      lBtn.classList.toggle("active-latex", latexSyncMode);
    }
    document.body.classList.toggle("pr-latex-sync-active", latexSyncMode);
    if (privPill) privPill.classList.toggle("show", Boolean(runtimeConfig.localOnlyMode));

    if (transEnabled && displayMode === "sidebar") {
      document.body.classList.add("pr-sidebar-mode");
      if (bubble) bubble.style.display = "none";
    } else {
      document.body.classList.remove("pr-sidebar-mode");
      if (!transEnabled && bubble) bubble.style.display = "none";
    }
    if (window.PDFViewerApplication && PDFViewerApplication.pdfViewer) {
      try { PDFViewerApplication.eventBus.dispatch("resize", { source: window }); } catch (_) {}
    }
    saveUiState();
  }

  function buildUi() {
    // 1. Floating Control Pill
    const pill = document.createElement("div");
    pill.id = "pr-control-pill";
    pill.innerHTML = `
      <span id="pr-privacy-pill" class="pr-privacy-pill">🔒 Local-Only</span>
      <button id="pr-btn-toggle" class="pr-pill-btn">
        <span id="pr-dot" class="pr-dot"></span>
        <span id="pr-toggle-label">Select: ON</span>
      </button>
      <button id="pr-btn-mode" class="pr-pill-btn"><span id="pr-mode-label">Sidebar</span></button>
      <button id="pr-btn-engine" class="pr-pill-btn"><span id="pr-engine-label">Google</span></button>
      <button id="pr-btn-pin" class="pr-pill-btn">▭ Box / Pin</button>
      <button id="pr-btn-math" class="pr-pill-btn math-btn" title="Visual Formula Editor (MathLive)">∑ Formula</button>
      <button id="pr-btn-latex" class="pr-pill-btn latex-btn" title="Open LaTeX Split &amp; toggle Click-to-LaTeX sync (Ctrl+Click always jumps)">&lt;/&gt; LaTeX</button>
      <button id="pr-pill-lang" class="pr-pill-btn lang-btn" title="Switch UI & Review Language (EN / 中文)">EN | 中</button>
      <button id="pr-btn-save" class="pr-pill-btn save-btn">📋 Copy AI Prompt (0)</button>
    `;
    document.body.appendChild(pill);

    // 2. Floating Bubble
    const bubble = document.createElement("div");
    bubble.id = "pr-bubble";
    bubble.innerHTML = `
      <div class="pr-bubble-hdr">
        <span id="pr-bubble-engine">🌐 PDFReview</span>
        <div class="pr-bubble-actions">
          <button id="pr-bubble-ai" class="pr-mini-btn ai-accent">✨ AI Refine</button>
          <button id="pr-bubble-rev" class="pr-mini-btn">⇄ Flip</button>
          <button id="pr-bubble-math" class="pr-mini-btn ai-accent" title="Visual Formula Editor">∑</button>
          <button id="pr-bubble-tex" class="pr-mini-btn" title="Jump to LaTeX Source">&lt;/&gt;</button>
          <button id="pr-bubble-copy" class="pr-mini-btn">Copy</button>
          <button id="pr-bubble-toside" class="pr-mini-btn">Sidebar</button>
          <button id="pr-bubble-close" class="pr-mini-btn">✕</button>
        </div>
      </div>
      <div class="pr-bubble-body">
        <div id="pr-bubble-trans" class="pr-trans-text"></div>
        <div id="pr-bubble-config-cta" class="pr-config-cta">
          <button class="pr-mini-btn primary pr-open-settings-btn pr-cta-label">⚙ Configure in Settings</button>
        </div>
        <div id="pr-bubble-src" class="pr-src-preview"></div>
        <div class="pr-review-box">
          <div id="pr-bubble-region-bar" class="pr-region-composer-bar">
            <img class="pr-region-composer-thumb" alt="Region preview" />
            <div class="pr-eltype-row">
              <button class="pr-eltype-btn active" data-eltype="figure">🖼️ Figure</button>
              <button class="pr-eltype-btn" data-eltype="table">📊 Table</button>
              <button class="pr-eltype-btn" data-eltype="equation">∑ Equation</button>
              <button class="pr-eltype-btn" data-eltype="area">▭ Region</button>
            </div>
          </div>
          <textarea id="pr-bubble-input" class="pr-note-input" rows="2"></textarea>
          <div class="pr-action-row">
            <button class="pr-act-btn pr-act-del" data-kind="delete">🔴 Delete</button>
            <button class="pr-act-btn pr-act-mod" data-kind="modify">🔵 Modify</button>
            <button class="pr-act-btn pr-act-ins" data-kind="insert">🟢 Insert</button>
            <button class="pr-act-btn pr-act-que" data-kind="question">🟡 Question</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(bubble);

    // 3. Right Fixed Sidebar
    const sidebar = document.createElement("div");
    sidebar.id = "pr-sidebar";
    sidebar.innerHTML = `
      <div id="pr-side-resizer" title="Drag to resize sidebar"></div>
      <div class="pr-side-hdr">
        <span id="pr-brand-title">PDFReview · Review & Translate</span>
        <div style="display:flex;gap:4px;">
          <button id="pr-lang-toggle" class="pr-mini-btn pr-lang-btn" title="Switch EN / 中文">EN | 中</button>
          <button id="pr-side-settings" class="pr-mini-btn pr-open-settings-btn">⚙ Settings</button>
          <button id="pr-side-tobubble" class="pr-mini-btn">Bubble</button>
        </div>
      </div>
      <div class="pr-side-content">
        <div class="pr-card">
          <div class="pr-card-label">
            <span id="pr-side-status">Selection Translate & Redline Review</span>
            <div style="display:flex;gap:4px;">
              <button id="pr-side-ai" class="pr-mini-btn ai-accent">✨ AI Refine</button>
              <button id="pr-side-rev" class="pr-mini-btn">⇄ Flip</button>
              <button id="pr-side-math" class="pr-mini-btn ai-accent" title="Visual Formula Editor">∑</button>
              <button id="pr-side-tex" class="pr-mini-btn" title="Jump to LaTeX Source">&lt;/&gt;</button>
              <button id="pr-side-copy" class="pr-mini-btn">Copy</button>
            </div>
          </div>
          <div id="pr-side-trans" class="pr-side-trans"></div>
          <div id="pr-side-config-cta" class="pr-config-cta">
            <button class="pr-mini-btn primary pr-open-settings-btn pr-cta-label">⚙ Configure in Settings</button>
          </div>
          <div id="pr-side-src" class="pr-side-src"></div>
          <div class="pr-review-box">
            <div id="pr-side-region-bar" class="pr-region-composer-bar">
              <img class="pr-region-composer-thumb" alt="Region preview" />
              <div class="pr-eltype-row">
                <button class="pr-eltype-btn active" data-eltype="figure">🖼️ Figure</button>
                <button class="pr-eltype-btn" data-eltype="table">📊 Table</button>
                <button class="pr-eltype-btn" data-eltype="equation">∑ Equation</button>
                <button class="pr-eltype-btn" data-eltype="area">▭ Region</button>
              </div>
            </div>
            <textarea id="pr-side-input" class="pr-note-input" rows="2"></textarea>
            <div class="pr-action-row">
              <button class="pr-act-btn pr-act-del" data-kind="delete">🔴 Delete</button>
              <button class="pr-act-btn pr-act-mod" data-kind="modify">🔵 Modify</button>
              <button class="pr-act-btn pr-act-ins" data-kind="insert">🟢 Insert</button>
              <button class="pr-act-btn pr-act-que" data-kind="question">🟡 Question</button>
            </div>
          </div>
        </div>

        <div class="pr-card" style="flex:1;display:flex;flex-direction:column;min-height:200px;">
          <div class="pr-preset-row">
            <select id="pr-preset-select" class="pr-select"></select>
            <button id="pr-btn-open-md" class="pr-mini-btn">📄 .review.md</button>
            <span id="pr-sync-badge" class="pr-sync-badge">✓ .review.md synced</span>
          </div>
          <div class="pr-card-label" style="margin-bottom:4px;">
            <span id="pr-side-count">Review List (0 open / 0)</span>
            <button id="pr-side-save" class="pr-mini-btn primary">📋 Copy Prompt</button>
          </div>
          <div class="pr-filter-row">
            <div class="pr-filter-tabs">
              <button id="pr-filter-all" class="pr-mini-btn active-tab">All(0)</button>
              <button id="pr-filter-pending" class="pr-mini-btn">Open(0)</button>
              <button id="pr-filter-resolved" class="pr-mini-btn">Done(0)</button>
            </div>
            <div style="display:flex;gap:4px;">
              <button id="pr-btn-hide-res" class="pr-mini-btn">Hide Done</button>
              <button id="pr-btn-purge-res" class="pr-mini-btn">Purge Done</button>
              <button id="pr-side-clear" class="pr-mini-btn">Clear</button>
            </div>
          </div>
          <div id="pr-anno-list" style="flex:1;overflow-y:auto;"></div>
          <div id="pr-latex-edits-wrap">
            <div class="pr-edit-trail-hdr">
              <span id="pr-latex-edits-title">📝 LaTeX Edit Trail (0)</span>
              <button id="pr-latex-edits-clear" class="pr-mini-btn">Clear</button>
            </div>
            <div id="pr-latex-edits-list" style="max-height:170px;overflow-y:auto;"></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(sidebar);

    // 4. Feature 1: Bubble Mode In-Place Annotation Popover
    const popover = document.createElement("div");
    popover.id = "pr-anno-popover";
    document.body.appendChild(popover);
    popover.addEventListener("mouseenter", () => { clearTimeout(popoverHideTimer); });
    popover.addEventListener("mouseleave", () => {
      if (popoverPinnedOpen || popoverEditMode) return;
      clearTimeout(popoverHideTimer);
      popoverHideTimer = setTimeout(() => {
        if (!popoverPinnedOpen && !popoverEditMode) closeAnnotationPopover();
      }, 220);
    });

    // 5. Feature 2: Visual MathLive Formula Editor Modal
    const mathBackdrop = document.createElement("div");
    mathBackdrop.id = "pr-math-backdrop";
    mathBackdrop.innerHTML = `
      <div id="pr-math-modal" role="dialog" aria-modal="true">
        <div class="pr-math-hdr">
          <div class="pr-math-title-wrap">
            <span id="pr-math-title" class="pr-math-title">∑ Visual Formula Editor (MathLive)</span>
            <span id="pr-math-src-pill" class="pr-math-src-pill">📝 Review Formula Draft</span>
          </div>
          <button id="pr-math-close" class="pr-mini-btn">✕</button>
        </div>
        <div class="pr-math-body">
          <div class="pr-math-ribbon">
            <div class="pr-math-ribbon-row">
              <button class="pr-math-key" data-tpl="\\frac{#@}{#?}" title="Fraction">a/b</button>
              <button class="pr-math-key" data-tpl="^{#?}" title="Superscript">x²</button>
              <button class="pr-math-key" data-tpl="_{#?}" title="Subscript">xᵢ</button>
              <button class="pr-math-key" data-tpl="\\sqrt{#?}" title="Square Root">√x</button>
              <button class="pr-math-key" data-tpl="\\sum_{#?}^{#?}" title="Summation">∑</button>
              <button class="pr-math-key" data-tpl="\\int_{#?}^{#?}" title="Integral">∫</button>
              <button class="pr-math-key" data-tpl="\\frac{\\partial #?}{\\partial #?}" title="Partial Derivative">∂/∂x</button>
              <button class="pr-math-key" data-tpl="\\lim_{#? \\to #?}" title="Limit">lim</button>
              <button class="pr-math-key" data-tpl="\\begin{bmatrix} #? & #? \\\\ #? & #? \\end{bmatrix}" title="2x2 Matrix">[2×2]</button>
              <button class="pr-math-key" data-tpl="\\tilde{#?}" title="Tilde">x̃</button>
              <button class="pr-math-key" data-tpl="\\hat{#?}" title="Hat">x̂</button>
              <button class="pr-math-key" data-tpl="\\mathbb{R}" title="Real Set">ℝ</button>
              <button id="pr-math-kbd-btn" class="pr-math-key kbd-toggle" type="button">⌨ Math Keyboard</button>
            </div>
            <div class="pr-math-ribbon-row">
              <button class="pr-math-key" data-tpl="\\alpha">α</button>
              <button class="pr-math-key" data-tpl="\\beta">β</button>
              <button class="pr-math-key" data-tpl="\\gamma">γ</button>
              <button class="pr-math-key" data-tpl="\\delta">δ</button>
              <button class="pr-math-key" data-tpl="\\theta">θ</button>
              <button class="pr-math-key" data-tpl="\\lambda">λ</button>
              <button class="pr-math-key" data-tpl="\\mu">μ</button>
              <button class="pr-math-key" data-tpl="\\sigma">σ</button>
              <button class="pr-math-key" data-tpl="\\omega">ω</button>
              <button class="pr-math-key" data-tpl="\\Sigma">Σ</button>
              <button class="pr-math-key" data-tpl="\\Omega">Ω</button>
              <button class="pr-math-key" data-tpl="\\in">∈</button>
              <button class="pr-math-key" data-tpl="\\le">≤</button>
              <button class="pr-math-key" data-tpl="\\ge">≥</button>
              <button class="pr-math-key" data-tpl="\\neq">≠</button>
              <button class="pr-math-key" data-tpl="\\approx">≈</button>
              <button class="pr-math-key" data-tpl="\\to">→</button>
              <button class="pr-math-key" data-tpl="\\times">×</button>
              <button class="pr-math-key" data-tpl="\\pm">±</button>
              <button class="pr-math-key" data-tpl="\\infty">∞</button>
            </div>
          </div>
          <div class="pr-math-field-wrap">
            <math-field id="pr-mathfield" smart-fence="true" smart-superscript="true"></math-field>
          </div>
          <div class="pr-math-latex-label">
            <span id="pr-math-latex-label">Live LaTeX Source (two-way synced with visual editor above)</span>
          </div>
          <textarea id="pr-math-latex" rows="2" spellcheck="false" placeholder="e.g. H^{(l+1)} = \sigma\left(\sum_{k=0}^{K} \theta_k T_k(\tilde{L}_t) H^{(l)} W_k\right)"></textarea>
        </div>
        <div class="pr-math-footer">
          <div class="pr-math-footer-group">
            <button id="pr-math-apply-tex" class="pr-math-btn tex-save" disabled>✅ Write Back to .tex</button>
            <button id="pr-math-build-tex" class="pr-math-btn tex-build" style="display:none;">⚡ Rebuild PDF</button>
            <button id="pr-math-save-anno" class="pr-math-btn anno-save">📝 Attach to Review / .review.md</button>
          </div>
          <div class="pr-math-footer-group">
            <button id="pr-math-copy" class="pr-math-btn secondary">📋 Copy LaTeX</button>
            <button id="pr-math-cancel" class="pr-math-btn secondary">Cancel</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(mathBackdrop);

    const toast = document.createElement("div");
    toast.id = "pr-toast";
    document.body.appendChild(toast);

    [pill, bubble, sidebar, popover, mathBackdrop].forEach((el) => {
      el.addEventListener("mousedown", (e) => e.stopPropagation());
      el.addEventListener("mouseup", (e) => e.stopPropagation());
    });

    // Bind sidebar drag-resize handle ONCE
    const resizer = document.getElementById("pr-side-resizer");
    if (resizer) {
      resizer.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const onMove = (ev) => {
          const newW = Math.min(580, Math.max(260, window.innerWidth - ev.clientX));
          document.documentElement.style.setProperty("--pr-side-w", newW + "px");
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          if (window.PDFViewerApplication && PDFViewerApplication.pdfViewer) {
            try { PDFViewerApplication.eventBus.dispatch("resize", { source: window }); } catch (_) {}
          }
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
    }

    const handleLocaleToggle = () => {
      const nextLocale = runtimeConfig.locale === "zh-CN" ? "en" : "zh-CN";
      runtimeConfig.locale = nextLocale;
      applyLocaleToStaticUi();
      showToast(T().switchedLangToast, 1800);
      if (vscodeApi) vscodeApi.postMessage({ type: "set-locale", locale: nextLocale });
    };
    document.getElementById("pr-lang-toggle").addEventListener("click", handleLocaleToggle);
    document.getElementById("pr-pill-lang").addEventListener("click", handleLocaleToggle);

    document.getElementById("pr-btn-toggle").addEventListener("click", () => {
      transEnabled = !transEnabled;
      refreshUiMode();
    });
    document.getElementById("pr-btn-mode").addEventListener("click", () => {
      displayMode = displayMode === "sidebar" ? "bubble" : "sidebar";
      if (!transEnabled) transEnabled = true;
      refreshUiMode();
    });
    document.getElementById("pr-btn-engine").addEventListener("click", () => {
      if (runtimeConfig.localOnlyMode) {
        enginePref = "openai";
        refreshUiMode();
        showToast(T().localOnlyToast, 2600);
        return;
      }
      const idx = ENGINE_ORDER.indexOf(enginePref);
      enginePref = ENGINE_ORDER[(idx + 1) % ENGINE_ORDER.length];
      lastCleanSel = "";
      refreshUiMode();
      if (enginePref === "openai" && !runtimeConfig.openaiConfigured) {
        showToast(T().openaiHintToast, 3400);
      } else if (enginePref === "deepl" && !runtimeConfig.deeplConfigured) {
        showToast(T().deeplHintToast, 3000);
      } else {
        showToast(T().switchedEngineToast(formatEngineButtonLabel()), 1600);
      }
    });
    document.getElementById("pr-btn-pin").addEventListener("click", () => setPinMode(!pinMode));

    const openMathFromCurrentContext = () => {
      if (pendingTarget) {
        const c = getItemCenterPct(pendingTarget);
        openMathModal({
          annotationId: pendingTarget.editingId || null,
          initialLatex: pendingTarget.formulaLatex || "",
          query: {
            page: pendingTarget.page,
            xPct: c.xPct,
            yPct: c.yPct,
            selectedText: pendingTarget.selectedText || "",
            contextBefore: pendingTarget.contextBefore || "",
            contextAfter: pendingTarget.contextAfter || "",
            regionLabel: pendingTarget.regionLabel || "",
            elementType: pendingTarget.elementType || "equation"
          },
          autoResolveTex: true
        });
      } else {
        openMathModal({ annotationId: null, initialLatex: "", query: null, autoResolveTex: false });
      }
    };

    const openLatexFromCurrentContext = (autoBubble) => {
      if (pendingTarget) {
        const c = getItemCenterPct(pendingTarget);
        triggerOpenLatexSource({
          page: pendingTarget.page,
          xPct: c.xPct,
          yPct: c.yPct,
          selectedText: pendingTarget.selectedText || "",
          contextBefore: pendingTarget.contextBefore || "",
          contextAfter: pendingTarget.contextAfter || "",
          regionLabel: pendingTarget.regionLabel || "",
          elementType: pendingTarget.elementType || "",
          allowMainFallback: true,
          autoBubble
        });
      } else {
        const vis = captureVisiblePageAnchor();
        if (vis) {
          triggerOpenLatexSource(Object.assign({}, vis, { allowMainFallback: true, autoBubble }));
        } else {
          triggerOpenLatexSource({ allowMainFallback: true, autoBubble });
        }
      }
    };

    document.getElementById("pr-btn-math").addEventListener("click", openMathFromCurrentContext);
    document.getElementById("pr-bubble-math").addEventListener("click", openMathFromCurrentContext);
    document.getElementById("pr-side-math").addEventListener("click", openMathFromCurrentContext);
    document.getElementById("pr-btn-latex").addEventListener("click", () => {
      if (latexSyncMode) {
        latexSyncMode = false;
        refreshUiMode();
        showToast(T().latexSyncOffToast, 2200);
        return;
      }
      latexSyncMode = true;
      refreshUiMode();
      openLatexFromCurrentContext(true);
    });
    document.getElementById("pr-bubble-tex").addEventListener("click", () => openLatexFromCurrentContext(true));
    document.getElementById("pr-side-tex").addEventListener("click", () => openLatexFromCurrentContext(false));

    // Region element-type pickers in bubble & sidebar composer
    document.querySelectorAll(".pr-region-composer-bar .pr-eltype-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!pendingTarget) return;
        pendingTarget.elementType = btn.dataset.eltype || "figure";
        syncRegionComposerBars();
      });
    });

    // MathLive Modal event wiring
    const mf = document.getElementById("pr-mathfield");
    const mathLatexTa = document.getElementById("pr-math-latex");
    if (mf && mathLatexTa) {
      mf.addEventListener("input", () => {
        mathUserEdited = true;
        if (mathLatexTa.value !== mf.value) mathLatexTa.value = mf.value;
      });
      mathLatexTa.addEventListener("input", () => {
        mathUserEdited = true;
        if (mf.value !== mathLatexTa.value) mf.value = mathLatexTa.value;
      });
    }
    mathBackdrop.querySelectorAll(".pr-math-key[data-tpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!mf) return;
        mathUserEdited = true;
        const tpl = btn.dataset.tpl;
        try {
          if (typeof mf.executeCommand === "function") {
            mf.executeCommand(["insert", tpl]);
          } else {
            mf.value = (mf.value || "") + tpl.replace(/#[@?]/g, "");
          }
          mf.focus();
          if (mathLatexTa) mathLatexTa.value = mf.value;
        } catch (_) {}
      });
    });
    const kbdToggleBtn = document.getElementById("pr-math-kbd-btn");
    if (kbdToggleBtn) {
      kbdToggleBtn.addEventListener("click", () => {
        try {
          if (window.mathVirtualKeyboard) {
            if (window.mathVirtualKeyboard.visible) window.mathVirtualKeyboard.hide();
            else {
              if (mf) mf.focus();
              window.mathVirtualKeyboard.show();
            }
          }
        } catch (_) {}
      });
    }
    document.getElementById("pr-math-close").addEventListener("click", closeMathModal);
    document.getElementById("pr-math-cancel").addEventListener("click", closeMathModal);
    mathBackdrop.addEventListener("click", (e) => {
      if (e.target === mathBackdrop) closeMathModal();
    });
    document.getElementById("pr-math-copy").addEventListener("click", () => {
      const val = (mathLatexTa && mathLatexTa.value.trim()) || (mf && mf.value.trim()) || "";
      if (!val) { showToast(T().mathEmptyToast); return; }
      navigator.clipboard.writeText(val).then(() => showToast(T().copiedBtn, 1400));
    });
    document.getElementById("pr-math-save-anno").addEventListener("click", () => {
      const val = (mathLatexTa && mathLatexTa.value.trim()) || (mf && mf.value.trim()) || "";
      saveFormulaToAnnotation(val);
    });
    document.getElementById("pr-math-apply-tex").addEventListener("click", () => {
      const val = (mathLatexTa && mathLatexTa.value.trim()) || (mf && mf.value.trim()) || "";
      if (!val) { showToast(T().mathEmptyToast); return; }
      if (!mathLinkedSource || !mathLinkedSource.fileUriStr || !mathLinkedSource.block) return;
      if (vscodeApi) {
        vscodeApi.postMessage({
          type: "apply-formula-to-tex",
          fileUriStr: mathLinkedSource.fileUriStr,
          block: mathLinkedSource.block,
          newLatex: val
        });
      }
    });
    document.getElementById("pr-math-build-tex").addEventListener("click", () => {
      if (vscodeApi) vscodeApi.postMessage({ type: "trigger-latex-build" });
    });

    document.getElementById("pr-btn-save").addEventListener("click", () => triggerSaveToDisk({ silent: false, copyPrompt: true }));
    document.getElementById("pr-side-save").addEventListener("click", () => triggerSaveToDisk({ silent: false, copyPrompt: true }));
    document.getElementById("pr-btn-open-md").addEventListener("click", () => {
      if (vscodeApi) vscodeApi.postMessage({ type: "open-review-md" });
    });
    document.querySelectorAll(".pr-open-settings-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (vscodeApi) vscodeApi.postMessage({ type: "open-settings" });
      });
    });

    const triggerAiRefine = () => {
      const src = (pendingTarget && pendingTarget.selectedText) || lastTransSource;
      if (!src) { showToast(T().needSelectionToast); return; }
      const check = shouldAutoTranslate(src, runtimeConfig.targetLang);
      requestTranslation(src, { engine: "openai", targetLang: check.suggestedTargetLang, skipCache: true });
    };
    const triggerReverseTranslate = () => {
      const src = (pendingTarget && pendingTarget.selectedText) || lastTransSource;
      if (!src) { showToast(T().needSelectionToast); return; }
      const info = analyzeTextLanguage(src);
      const revTarget = info.dominant === "cjk" ? "en" : "zh-CN";
      requestTranslation(src, { engine: enginePref, targetLang: revTarget, skipCache: false });
    };
    document.getElementById("pr-bubble-ai").addEventListener("click", triggerAiRefine);
    document.getElementById("pr-side-ai").addEventListener("click", triggerAiRefine);
    document.getElementById("pr-bubble-rev").addEventListener("click", triggerReverseTranslate);
    document.getElementById("pr-side-rev").addEventListener("click", triggerReverseTranslate);

    document.getElementById("pr-preset-select").addEventListener("change", (e) => {
      runtimeConfig.preset = e.target.value;
      if (vscodeApi) vscodeApi.postMessage({ type: "set-preset", preset: runtimeConfig.preset });
    });

    document.getElementById("pr-filter-all").addEventListener("click", () => {
      filterMode = "all"; saveUiState(); refreshSaveButtonCounts();
    });
    document.getElementById("pr-filter-pending").addEventListener("click", () => {
      filterMode = "pending"; saveUiState(); refreshSaveButtonCounts();
    });
    document.getElementById("pr-filter-resolved").addEventListener("click", () => {
      filterMode = "resolved"; saveUiState(); refreshSaveButtonCounts();
    });
    document.getElementById("pr-btn-hide-res").addEventListener("click", () => {
      hideResolved = !hideResolved;
      applyLocaleToStaticUi();
      saveUiState();
    });
    document.getElementById("pr-btn-purge-res").addEventListener("click", () => {
      const before = annotations.length;
      const toRemove = annotations.filter((x) => x.resolved);
      if (toRemove.length === 0) { showToast(T().noPurgeToast); return; }
      toRemove.forEach((x) => {
        if (x.snapshotPath && vscodeApi) vscodeApi.postMessage({ type: "delete-region-snapshot", snapshotPath: x.snapshotPath });
      });
      annotations = annotations.filter((x) => !x.resolved);
      closeAnnotationPopover();
      renderAllVisiblePages();
      scheduleAutoSave();
      showToast(T().purgedToast(before - annotations.length));
    });
    document.getElementById("pr-latex-edits-clear").addEventListener("click", () => {
      if (vscodeApi) vscodeApi.postMessage({ type: "clear-latex-edits" });
    });
    document.getElementById("pr-side-clear").addEventListener("click", () => {
      if (!annotations.length) return;
      annotations.forEach((x) => {
        if (x.snapshotPath && vscodeApi) vscodeApi.postMessage({ type: "delete-region-snapshot", snapshotPath: x.snapshotPath });
      });
      saveSeq++;
      annotations = [];
      closeAnnotationPopover();
      renderAllVisiblePages();
      triggerSaveToDisk({ silent: true, copyPrompt: false });
      refreshSaveButtonCounts();
      showToast(T().clearedToast);
    });

    document.getElementById("pr-bubble-toside").addEventListener("click", () => { displayMode = "sidebar"; refreshUiMode(); });
    document.getElementById("pr-side-tobubble").addEventListener("click", () => { displayMode = "bubble"; refreshUiMode(); });
    document.getElementById("pr-bubble-close").addEventListener("click", () => { bubble.style.display = "none"; });

    bubble.querySelectorAll(".pr-act-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = pendingTarget && pendingTarget.isRegion
          ? "region"
          : (pendingTarget && pendingTarget.pinX !== undefined && btn.dataset.kind === "modify" ? "pin" : btn.dataset.kind);
        commitAnnotation(k, document.getElementById("pr-bubble-input"));
      });
    });
    sidebar.querySelectorAll(".pr-act-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = pendingTarget && pendingTarget.isRegion
          ? "region"
          : (pendingTarget && pendingTarget.pinX !== undefined && btn.dataset.kind === "modify" ? "pin" : btn.dataset.kind);
        commitAnnotation(k, document.getElementById("pr-side-input"));
      });
    });

    const altKindMap = { "1": "delete", "2": "modify", "3": "insert", "4": "question" };
    ["pr-bubble-input", "pr-side-input"].forEach((id) => {
      const inp = document.getElementById(id);
      inp.addEventListener("keydown", (e) => {
        if (e.altKey && altKindMap[e.key]) {
          e.preventDefault();
          commitAnnotation(pendingTarget && pendingTarget.isRegion ? "region" : altKindMap[e.key], inp);
          return;
        }
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const k = (pendingTarget && pendingTarget.isRegion) ? "region" : ((pendingTarget && pendingTarget.pinX !== undefined) ? "pin" : "modify");
          commitAnnotation(k, inp);
        }
      });
    });

    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        e.stopPropagation();
        triggerSaveToDisk({ silent: false, copyPrompt: true });
      } else if (e.key === "Escape") {
        if (mathModalOpen) { closeMathModal(); return; }
        if (pinMode) setPinMode(false);
        closeAnnotationPopover();
        bubble.style.display = "none";
      }
    }, true);

    function copyTextWithFeedback(text, btn) {
      if (!text) return;
      navigator.clipboard.writeText(text).then(() => {
        btn.textContent = T().copiedBtn;
        setTimeout(() => { btn.textContent = T().copyBtn; }, 1000);
      });
    }
    document.getElementById("pr-bubble-copy").addEventListener("click", (e) => {
      copyTextWithFeedback(document.getElementById("pr-bubble-trans").textContent, e.currentTarget);
    });
    document.getElementById("pr-side-copy").addEventListener("click", (e) => {
      copyTextWithFeedback(document.getElementById("pr-side-trans").textContent, e.currentTarget);
    });

    applyLocaleToStaticUi();
  }

  function showBubbleAt(x, y, transText, srcText, statusLabel) {
    const bubble = document.getElementById("pr-bubble");
    if (!bubble) return;
    document.getElementById("pr-bubble-engine").textContent = statusLabel || "🌐 PDFReview";
    document.getElementById("pr-bubble-trans").textContent = transText;
    if (srcText !== undefined) document.getElementById("pr-bubble-src").textContent = srcText;
    bubble.style.display = "block";

    const bw = bubble.offsetWidth || 410;
    const bh = bubble.offsetHeight || 240;
    const left = Math.min(Math.max(12, x - 24), window.innerWidth - bw - 16);
    let top  = y + 16;
    if (top + bh > window.innerHeight - 12) top = Math.max(42, y - bh - 12);
    bubble.style.left = left + "px";
    bubble.style.top  = top + "px";
  }

  function updateSidebar(transText, srcText, statusLabel) {
    const st = document.getElementById("pr-side-status");
    const tr = document.getElementById("pr-side-trans");
    const sr = document.getElementById("pr-side-src");
    if (!tr || !sr) return;
    if (st && statusLabel) st.textContent = statusLabel;
    tr.textContent = transText;
    if (srcText !== undefined) sr.textContent = srcText;
  }

  window.addEventListener("load", async function () {
    const config = loadConfig();
    if (config.runtimeConfig) {
      runtimeConfig = Object.assign(runtimeConfig, config.runtimeConfig);
      if (savedState.transEnabled === undefined) {
        transEnabled = runtimeConfig.enabledByDefault !== false;
      }
      if (!savedState.enginePref && runtimeConfig.defaultEngine) {
        enginePref = runtimeConfig.defaultEngine;
      }
      if (runtimeConfig.localOnlyMode) {
        enginePref = "openai";
      }
    }

    // Configure offline MathLive fonts & disable network audio
    try {
      const MFE = window.MathfieldElement || (window.MathLive && window.MathLive.MathfieldElement);
      if (MFE) {
        if (config.mathliveFontsUrl) MFE.fontsDirectory = config.mathliveFontsUrl;
        MFE.soundsDirectory = null;
      }
    } catch (_) {}

    buildUi();

    PDFViewerApplicationOptions.set("cMapUrl", config.cMapUrl);
    PDFViewerApplicationOptions.set("standardFontDataUrl", config.standardFontDataUrl);
    const makeLoadOpts = (url) => ({
      url: url || config.path,
      useWorkerFetch: false,
      cMapUrl: config.cMapUrl,
      cMapPacked: true,
      standardFontDataUrl: config.standardFontDataUrl
    });

    PDFViewerApplication.initializedPromise.then(() => {
      const defaults = config.defaults;
      const optsOnLoad = () => {
        PDFViewerApplication.pdfCursorTools.switchTool(cursorTools(defaults.cursor));
        PDFViewerApplication.pdfViewer.currentScaleValue = defaults.scale;
        PDFViewerApplication.pdfViewer.scrollMode = scrollMode(defaults.scrollMode);
        PDFViewerApplication.pdfViewer.spreadMode = spreadMode(defaults.spreadMode);
        if (defaults.sidebar) PDFViewerApplication.pdfSidebar.open();
        else PDFViewerApplication.pdfSidebar.close();
        PDFViewerApplication.eventBus.off("documentloaded", optsOnLoad);
      };
      PDFViewerApplication.eventBus.on("documentloaded", optsOnLoad);

      PDFViewerApplication.eventBus.on("pagerendered", (evt) => {
        if (evt && evt.pageNumber) renderPageAnnotations(evt.pageNumber);
      });

      PDFViewerApplication.open(config.path, {
        useWorkerFetch: false,
        cMapUrl: config.cMapUrl,
        cMapPacked: true,
        standardFontDataUrl: config.standardFontDataUrl
      }).then(() => {
        if (PDFViewerApplication.pdfDocument && PDFViewerApplication.pdfDocument._pdfInfo) {
          PDFViewerApplication.pdfDocument._pdfInfo.fingerprints = [config.path];
        }
        if (vscodeApi) vscodeApi.postMessage({ type: "webview-ready" });
      });
    });

    // Ctrl/Cmd + Double-Click fallback (deduplicated against Ctrl+Single-Click below)
    document.addEventListener("dblclick", (e) => {
      if (!vscodeApi || !(e.ctrlKey || e.metaKey)) return;
      if (Date.now() - lastExplicitLatexJumpAt < 450) return;
      const pageEl = e.target && e.target.closest ? e.target.closest(".page[data-page-number]") : null;
      if (!pageEl) return;
      e.preventDefault();
      lastExplicitLatexJumpAt = Date.now();
      jumpPdfPointToLatex(pageEl, e.clientX, e.clientY, {
        explicit: true,
        useSelection: true,
        allowMainFallback: true,
        autoBubble: true,
        preserveFocus: false
      });
    });

    // Region Box Rubber-Band Draw + Ctrl/Plain Click-to-LaTeX Tracking + Dismiss Popover
    document.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      if (plainClickSyncTimer) {
        clearTimeout(plainClickSyncTimer);
        plainClickSyncTimer = null;
      }
      pdfClickCandidate = null;
      if (!e.target.closest || (!e.target.closest("#pr-anno-popover") && !e.target.closest(".pr-badge-tag"))) {
        closeAnnotationPopover();
      }
      const pageEl = e.target && e.target.closest ? e.target.closest(".page[data-page-number]") : null;
      const isInteractiveOverlay = Boolean(
        e.target && e.target.closest && (
          e.target.closest(".pr-badge-tag") ||
          e.target.closest(".pr-region-edge-hit") ||
          e.target.closest(".pr-resize-handle") ||
          e.target.closest(".annotationLayer a") ||
          e.target.closest(".annotationLayer section") ||
          e.target.closest("#pr-anno-popover")
        )
      );

      if (pageEl && !isInteractiveOverlay && !pinMode) {
        const isCtrlClick = Boolean(e.ctrlKey || e.metaKey);
        if (isCtrlClick) {
          e.preventDefault();
          pdfClickCandidate = { pageEl, startX: e.clientX, startY: e.clientY, ctrl: true, time: Date.now() };
          return;
        }
        if (!e.shiftKey && !e.altKey) {
          pdfClickCandidate = { pageEl, startX: e.clientX, startY: e.clientY, ctrl: false, time: Date.now() };
        }
      }

      if (!pinMode) return;
      if (!pageEl) return;
      e.preventDefault();
      const pageRect = pageEl.getBoundingClientRect();
      const marquee = document.createElement("div");
      marquee.className = "pr-draw-marquee";
      marquee.style.left = (e.clientX - pageRect.left) + "px";
      marquee.style.top = (e.clientY - pageRect.top) + "px";
      marquee.style.width = "0px";
      marquee.style.height = "0px";
      pageEl.appendChild(marquee);
      regionDragState = {
        pageEl,
        pageRect,
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        marquee
      };
    });

    document.addEventListener("mousemove", (e) => {
      if (!regionDragState) return;
      regionDragState.curX = e.clientX;
      regionDragState.curY = e.clientY;
      const pr = regionDragState.pageRect;
      const x1 = Math.max(pr.left, Math.min(pr.right, regionDragState.startX));
      const y1 = Math.max(pr.top, Math.min(pr.bottom, regionDragState.startY));
      const x2 = Math.max(pr.left, Math.min(pr.right, e.clientX));
      const y2 = Math.max(pr.top, Math.min(pr.bottom, e.clientY));
      const left = Math.min(x1, x2) - pr.left;
      const top = Math.min(y1, y2) - pr.top;
      const w = Math.abs(x2 - x1);
      const h = Math.abs(y2 - y1);
      regionDragState.marquee.style.left = left + "px";
      regionDragState.marquee.style.top = top + "px";
      regionDragState.marquee.style.width = w + "px";
      regionDragState.marquee.style.height = h + "px";
    });

    document.addEventListener("mouseup", (e) => {
      if (!vscodeApi) return;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      const t = T();

      if (regionDragState) {
        const st = regionDragState;
        regionDragState = null;
        try { st.marquee.remove(); } catch (_) {}
        const pr = st.pageRect;
        const x1 = Math.max(pr.left, Math.min(pr.right, st.startX));
        const y1 = Math.max(pr.top, Math.min(pr.bottom, st.startY));
        const x2 = Math.max(pr.left, Math.min(pr.right, e.clientX));
        const y2 = Math.max(pr.top, Math.min(pr.bottom, e.clientY));
        const bw = Math.abs(x2 - x1);
        const bh = Math.abs(y2 - y1);
        setPinMode(false);

        if (bw >= 14 && bh >= 14) {
          // Dragged Region Box (Figure / Table / Equation / Area)
          const pageNum = parseInt(st.pageEl.getAttribute("data-page-number"), 10) || 1;
          const region = {
            x: +((Math.min(x1, x2) - pr.left) / pr.width).toFixed(5),
            y: +((Math.min(y1, y2) - pr.top) / pr.height).toFixed(5),
            w: +(bw / pr.width).toFixed(5),
            h: +(bh / pr.height).toFixed(5)
          };
          const meta = detectRegionMeta(st.pageEl, region);
          const snapshotDataUrl = cropPageCanvasRegion(st.pageEl, region);
          pendingTarget = {
            isRegion: true,
            page: pageNum,
            endPage: pageNum,
            selectedText: "",
            contextBefore: meta.nearbyText ? (t.pinNearbyPrefix + meta.nearbyText) : "",
            contextAfter: "",
            rects: [],
            pageRects: [],
            region,
            elementType: meta.elementType,
            regionLabel: meta.regionLabel,
            snapshotDataUrl
          };
          syncRegionComposerBars();
          activeCardState = { mode: "region" };
          updateFlipButtonLabels();
          const lbl = meta.regionLabel ? `${meta.regionLabel} · ` : "";
          const desc = `${formatPageRange(pendingTarget)} · ${lbl}` + (pendingTarget.contextBefore || t.regionLocation);
          if (displayMode === "bubble") {
            showBubbleAt(Math.max(x1, x2), Math.max(y1, y2), t.regionPrompt, desc, t.regionLocation);
            const bi = document.getElementById("pr-bubble-input");
            if (bi) bi.focus();
          } else {
            updateSidebar(t.regionPrompt, desc, t.regionLocation);
            const si = document.getElementById("pr-side-input");
            if (si) si.focus();
          }
        } else {
          // Single-click Pin Note
          pendingTarget = capturePinAnchor(st.pageEl, e.clientX, e.clientY);
          syncRegionComposerBars();
          activeCardState = { mode: "pin" };
          updateFlipButtonLabels();
          const desc = `${formatPageRange(pendingTarget)} ` + (pendingTarget.contextBefore ? `(${pendingTarget.contextBefore})` : "");
          if (displayMode === "bubble") {
            showBubbleAt(e.clientX, e.clientY, t.pinPrompt, desc, t.pinLocation);
            const bi = document.getElementById("pr-bubble-input");
            if (bi) bi.focus();
          } else {
            updateSidebar(t.pinPrompt, desc, t.pinLocation);
            const si = document.getElementById("pr-side-input");
            if (si) si.focus();
          }
        }
        return;
      }

      if (pinMode) {
        const pageEl = e.target && e.target.closest ? e.target.closest(".page[data-page-number]") : null;
        if (pageEl) {
          pendingTarget = capturePinAnchor(pageEl, e.clientX, e.clientY);
          syncRegionComposerBars();
          setPinMode(false);
          activeCardState = { mode: "pin" };
          updateFlipButtonLabels();
          const desc = `${formatPageRange(pendingTarget)} ` + (pendingTarget.contextBefore ? `(${pendingTarget.contextBefore})` : "");
          if (displayMode === "bubble") {
            showBubbleAt(e.clientX, e.clientY, t.pinPrompt, desc, t.pinLocation);
            const bi = document.getElementById("pr-bubble-input");
            if (bi) bi.focus();
          } else {
            updateSidebar(t.pinPrompt, desc, t.pinLocation);
            const si = document.getElementById("pr-side-input");
            if (si) si.focus();
          }
        }
        return;
      }

      const clickCand = pdfClickCandidate;
      pdfClickCandidate = null;
      if (clickCand && !pinMode && !mathModalOpen) {
        const moveDist = Math.hypot(e.clientX - clickCand.startX, e.clientY - clickCand.startY);
        const elapsed = Date.now() - clickCand.time;
        if (clickCand.ctrl && moveDist < 7) {
          // Ctrl/Cmd + Single-Click: instant SyncTeX / LaTeX jump (0ms delay, suppresses translation bubble)
          lastExplicitLatexJumpAt = Date.now();
          jumpPdfPointToLatex(clickCand.pageEl, e.clientX, e.clientY, {
            explicit: true,
            useSelection: false,
            allowMainFallback: true,
            autoBubble: true,
            preserveFocus: false
          });
          return;
        }
        if (!clickCand.ctrl && moveDist < 5 && elapsed < 450 && (latexSyncMode || runtimeConfig.clickJump !== "ctrlClick")) {
          const clickX = e.clientX;
          const clickY = e.clientY;
          const targetPageEl = clickCand.pageEl;
          if (plainClickSyncTimer) clearTimeout(plainClickSyncTimer);
          plainClickSyncTimer = setTimeout(() => {
            plainClickSyncTimer = null;
            if (pinMode || mathModalOpen || isTransformingRegion) return;
            const selNow = window.getSelection();
            const selStr = selNow ? selNow.toString().trim() : "";
            if (selStr.length > 0) return;
            jumpPdfPointToLatex(targetPageEl, clickX, clickY, {
              explicit: false,
              useSelection: false,
              allowMainFallback: false,
              autoBubble: false,
              autoSyncOnly: true,
              syncModeActive: latexSyncMode,
              preserveFocus: true
            });
          }, 165);
        }
      }

      if (!transEnabled) return;

      setTimeout(() => {
        const sel = window.getSelection();
        const raw = sel ? sel.toString() : "";
        const cleaned = cleanPdfText(raw);

        if (!cleaned || cleaned.length < 2) {
          if (!raw.trim() && displayMode === "bubble") {
            const bubble = document.getElementById("pr-bubble");
            if (bubble) bubble.style.display = "none";
          }
          return;
        }

        const anchor = captureSelectionAnchor(sel);
        if (anchor) {
          pendingTarget = anchor;
        } else {
          const curPage = (window.PDFViewerApplication && PDFViewerApplication.pdfViewer) ? PDFViewerApplication.pdfViewer.currentPageNumber : 1;
          pendingTarget = {
            page: curPage,
            endPage: curPage,
            selectedText: cleaned,
            contextBefore: "",
            contextAfter: "",
            rects: [],
            pageRects: []
          };
        }
        syncRegionComposerBars();

        const pageTag = `${formatPageRange(pendingTarget)} · "${cleaned}"`;
        updateFlipButtonLabels();

        // Local-Only Privacy Mode without localhost model configured -> offline review only
        if (runtimeConfig.localOnlyMode && !runtimeConfig.openaiConfigured) {
          setStreamingVisual(false);
          setConfigCtaVisible(false);
          lastTransSource = cleaned;
          activeCardState = { mode: "ready", reason: "local-only" };
          if (displayMode === "bubble") showBubbleAt(lastMouseX, lastMouseY, t.readyHintLocalOnly, pageTag, t.readyTitle);
          else updateSidebar(t.readyHintLocalOnly, pageTag, t.readyTitle);
          return;
        }

        const decision = shouldAutoTranslate(cleaned, runtimeConfig.targetLang);
        if (!decision.auto) {
          setStreamingVisual(false);
          setConfigCtaVisible(false);
          lastTransSource = cleaned;
          activeCardState = { mode: "ready", reason: decision.reason };
          const hint = decision.reason === "already-target-zh"
            ? t.readyHintSameZh
            : decision.reason === "already-target-en"
              ? t.readyHintSameEn
              : t.readyHintSymbol;
          if (displayMode === "bubble") showBubbleAt(lastMouseX, lastMouseY, hint, pageTag, t.readyTitle);
          else updateSidebar(hint, pageTag, t.readyTitle);
          return;
        }

        if (cleaned === lastCleanSel && displayMode === "sidebar") return;
        lastCleanSel = cleaned;
        requestTranslation(cleaned, {
          engine: runtimeConfig.localOnlyMode ? "openai" : enginePref,
          targetLang: decision.suggestedTargetLang
        });
      }, 30);
    });

    window.addEventListener("message", async function (event) {
      const msg = event.data;
      if (!msg || !msg.type) return;
      const t = T();

      if (msg.type === "config-updated" && msg.runtimeConfig) {
        runtimeConfig = Object.assign(runtimeConfig, msg.runtimeConfig);
        if (runtimeConfig.localOnlyMode) enginePref = "openai";
        applyLocaleToStaticUi();
        return;
      }

      if (msg.type === "init-annotations") {
        if (msg.runtimeConfig) {
          runtimeConfig = Object.assign(runtimeConfig, msg.runtimeConfig);
          if (runtimeConfig.localOnlyMode) enginePref = "openai";
          applyLocaleToStaticUi();
        }
        annotations = Array.isArray(msg.items) ? msg.items : [];
        latexEdits = Array.isArray(msg.latexEdits) ? msg.latexEdits : [];
        dirtyUnsaved = false;
        refreshSaveButtonCounts();
        renderAllVisiblePages();
        return;
      }

      if (msg.type === "sync-annotations") {
        if (!isTransformingRegion) {
          annotations = Array.isArray(msg.items) ? msg.items : [];
          if (Array.isArray(msg.latexEdits)) latexEdits = msg.latexEdits;
          dirtyUnsaved = false;
          refreshSaveButtonCounts();
          renderAllVisiblePages();
          if (activePopoverId) renderPopoverContent();
        }
        showToast(t.syncedMdToast, 2400);
        return;
      }

      if (msg.type === "save-ok") {
        const isLatest = msg.saveSeq === undefined || msg.saveSeq === saveSeq;
        if (isLatest && !isTransformingRegion) {
          if (Array.isArray(msg.items)) {
            const prevPreviews = new Map(annotations.filter((a) => a && a.snapshotPreviewUri).map((a) => [a.id, a.snapshotPreviewUri]));
            annotations = msg.items.map((it) => {
              if (!it.snapshotPreviewUri && prevPreviews.has(it.id)) {
                return Object.assign({}, it, { snapshotPreviewUri: prevPreviews.get(it.id) });
              }
              return it;
            });
          }
          if (Array.isArray(msg.latexEdits)) latexEdits = msg.latexEdits;
          dirtyUnsaved = false;
          refreshSaveButtonCounts();
          renderAllVisiblePages();
          if (activePopoverId) renderPopoverContent();
        }
        if (msg.copiedPrompt) {
          showToast(t.savedCopiedToast(msg.count, msg.pendingCount), 3400);
        } else if (!msg.silent) {
          showToast(t.savedToast, 1800);
        }
        return;
      }

      if (msg.type === "region-snapshot-saved") {
        const hit = annotations.find((x) => x.id === msg.id);
        if (hit) {
          hit.snapshotPath = msg.snapshotPath || hit.snapshotPath || "";
          if (msg.previewUri) hit.snapshotPreviewUri = msg.previewUri;
          scheduleAutoSave();
          if (activePopoverId === hit.id) renderPopoverContent();
        }
        return;
      }

      if (msg.type === "latex-source-result") {
        if (msg.ok) {
          const exactLine = msg.line || msg.startLine || 1;
          if (!msg.isAutoSync) {
            latexSyncMode = true;
            refreshUiMode();
          } else if (lastClickPingInfo && Date.now() - lastClickPingInfo.at < 2500) {
            showSyncTexClickPing(lastClickPingInfo.page, lastClickPingInfo.xPct, lastClickPingInfo.yPct);
          }
          if (msg.annotationId) {
            const ann = annotations.find((x) => x.id === msg.annotationId);
            if (ann) {
              ann.sourceRef = { file: msg.displayFile, line: exactLine };
              scheduleAutoSave();
              if (activePopoverId === ann.id) renderPopoverContent();
            }
          }
          showToast(t.latexOpenedToast(msg.displayFile, exactLine, msg.method, Boolean(msg.isAutoSync)), msg.isAutoSync ? 1700 : 2600);
        } else if (!msg.isAutoSync) {
          latexSyncMode = false;
          refreshUiMode();
          showToast(msg.message || "No .tex source found.", 3200);
        }
        return;
      }

      if (msg.type === "formula-source-resolved") {
        if (msg.reqId !== mathReqSeq) return;
        const srcPill = document.getElementById("pr-math-src-pill");
        const applyBtn = document.getElementById("pr-math-apply-tex");
        const buildBtn = document.getElementById("pr-math-build-tex");
        const mf = document.getElementById("pr-mathfield");
        const ta = document.getElementById("pr-math-latex");

        if (msg.found && msg.block && msg.block.kind === "equation") {
          mathLinkedSource = { fileUriStr: msg.fileUriStr, displayFile: msg.displayFile, block: msg.block };
          if (srcPill) {
            srcPill.className = "pr-math-src-pill linked";
            srcPill.textContent = t.mathLinkedPill(msg.displayFile, msg.block.startLine) + (msg.block.label ? ` (${msg.block.label})` : "");
          }
          if (applyBtn) applyBtn.disabled = false;
          if (buildBtn) buildBtn.style.display = "inline-block";
          if (!mathUserEdited && msg.block.innerLatex) {
            if (mf) mf.value = msg.block.innerLatex;
            if (ta) ta.value = msg.block.innerLatex;
          }
        } else if (msg.found && msg.displayFile) {
          if (srcPill) {
            srcPill.className = "pr-math-src-pill";
            srcPill.textContent = t.mathLinkedPill(msg.displayFile, msg.line || 1);
          }
          if (applyBtn) applyBtn.disabled = true;
        } else {
          if (srcPill) {
            srcPill.className = "pr-math-src-pill";
            srcPill.textContent = t.mathDraftPill;
          }
          if (applyBtn) applyBtn.disabled = true;
        }
        return;
      }

      if (msg.type === "latex-edits-updated") {
        latexEdits = Array.isArray(msg.latexEdits) ? msg.latexEdits : [];
        refreshSaveButtonCounts();
        if (msg.changedFile && msg.addedCount > 0) {
          showToast(t.latexTrailSyncedToast(msg.changedFile), 2400);
        }
        return;
      }

      if (msg.type === "formula-applied-to-tex") {
        if (msg.ok) {
          if (mathLinkedSource && msg.newBlock) mathLinkedSource.block = msg.newBlock;
          if (Array.isArray(msg.latexEdits)) {
            latexEdits = msg.latexEdits;
            refreshSaveButtonCounts();
          }
          showToast(t.mathSavedTexToast(msg.displayFile, msg.startLine, Boolean(msg.loggedToMd)), 3200);
        } else {
          showToast("⚠️ " + (msg.errorMsg || "Failed to update .tex"), 3200);
        }
        return;
      }

      if (msg.type === "latex-build-status") {
        showToast(msg.message || "", 2800);
        return;
      }

      if (msg.type === "translate-chunk") {
        if (msg.reqId !== reqSeq) return;
        const badge = "✨ " + (msg.engine || "AI Streaming");
        setStreamingVisual(true);
        if (displayMode === "bubble") {
          const bt = document.getElementById("pr-bubble-trans");
          const be = document.getElementById("pr-bubble-engine");
          if (bt) bt.textContent = msg.fullText;
          if (be) be.textContent = badge;
        }
        updateSidebar(msg.fullText, undefined, badge);
        return;
      }

      if (msg.type === "translate-result") {
        if (msg.reqId !== reqSeq) return;
        setStreamingVisual(false);
        const outText = msg.ok ? msg.translatedText : msg.errorMsg;
        const badge   = msg.ok ? ("🌐 " + (msg.engine || "PDFReview")) : t.transFailed;
        const srcTag  = pendingTarget ? (`${formatPageRange(pendingTarget)} · ${msg.sourceText}`) : msg.sourceText;
        activeCardState = { mode: msg.ok ? "translated" : "error", sourceText: msg.sourceText };
        updateFlipButtonLabels();
        setConfigCtaVisible(Boolean(!msg.ok && msg.needConfig));
        if (displayMode === "bubble") showBubbleAt(lastMouseX, lastMouseY, outText, srcTag, badge);
        updateSidebar(outText, srcTag, badge);
        return;
      }

      if (msg.type === "reload") {
        try {
          const prevScale = PDFViewerApplication.pdfViewer.currentScaleValue;
          const prevTop   = PDFViewerApplication.pdfViewer.container.scrollTop;
          const prevLeft  = PDFViewerApplication.pdfViewer.container.scrollLeft;

          const oldResetView = PDFViewerApplication.pdfViewer._resetView;
          PDFViewerApplication.pdfViewer._resetView = function () {
            this._firstPageCapability = (0, pdfjsLib.createPromiseCapability)();
            this._onePageRenderedCapability = (0, pdfjsLib.createPromiseCapability)();
            this._pagesCapability = (0, pdfjsLib.createPromiseCapability)();
            this.viewer.textContent = "";
          };

          const doc = await pdfjsLib.getDocument(makeLoadOpts(msg.url || config.path)).promise;
          doc._pdfInfo.fingerprints = [config.path];
          PDFViewerApplication.load(doc);
          PDFViewerApplication.pdfViewer._resetView = oldResetView;

          PDFViewerApplication.eventBus.on("pagesloaded", function restorePos() {
            PDFViewerApplication.eventBus.off("pagesloaded", restorePos);
            if (prevScale) PDFViewerApplication.pdfViewer.currentScaleValue = prevScale;
            setTimeout(() => {
              PDFViewerApplication.pdfViewer.container.scrollTop  = prevTop;
              PDFViewerApplication.pdfViewer.container.scrollLeft = prevLeft;
              renderAllVisiblePages();
            }, 70);
          });
          showToast(t.reloadedToast, 2000);
        } catch (err) {
          console.error("PDFReview safe reload failed:", err);
        }
      }
    });
  }, { once: true });
}());
