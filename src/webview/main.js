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
      pinBtn: "📌 Pin",
      pinActive: "📌 Click PDF (Esc)",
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
        pin: "📌 Pin"
      },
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
      pinToast: "📌 Click any figure, equation, table, or margin to place a pin (Esc to cancel)",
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
      pinBtn: "📌 贴便签",
      pinActive: "📌 点击落点 (Esc)",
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
        pin: "📌 便签"
      },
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
      pinToast: "📌 请在任意图片、公式、表格或空白处单击落点（按 Esc 取消）",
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
    preset: "general",
    presets: []
  };

  let transEnabled  = savedState.transEnabled !== undefined ? savedState.transEnabled : true;
  let displayMode   = savedState.displayMode || "sidebar";
  let enginePref    = savedState.enginePref || "google";
  let filterMode    = savedState.filterMode || "all";
  let hideResolved  = savedState.hideResolved !== undefined ? savedState.hideResolved : false;
  let pinMode       = false;
  let dirtyUnsaved  = false;
  let autoSaveTimer = null;
  let saveSeq       = 0;

  let reqSeq          = 0;
  let lastCleanSel    = "";
  let lastTransSource = "";
  let lastMouseX      = 200;
  let lastMouseY      = 150;

  let pendingTarget = null;
  let annotations   = [];
  let activeCardState = { mode: "idle" }; // idle | pin | ready | editing | translated | error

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
    if (Array.isArray(it.rects) && it.rects[0]) return it.rects[0].y || 0;
    if (it.pinY !== undefined) return it.pinY || 0;
    return 0;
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
        pin.addEventListener("click", (e) => { e.stopPropagation(); editAnnotationPrompt(it.id); });
        layer.appendChild(pin);
        return;
      }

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
          badge.addEventListener("click", (e) => { e.stopPropagation(); editAnnotationPrompt(it.id); });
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

    const btn = document.getElementById("pr-btn-save");
    const sideCnt = document.getElementById("pr-side-count");
    const syncBadge = document.getElementById("pr-sync-badge");
    const fAll = document.getElementById("pr-filter-all");
    const fPen = document.getElementById("pr-filter-pending");
    const fRes = document.getElementById("pr-filter-resolved");

    if (btn) {
      btn.textContent = t.copyPromptBtn(pending, dirtyUnsaved);
      btn.classList.toggle("dirty", dirtyUnsaved || pending > 0);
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
      card.className = `pr-anno-item kind-${it.kind}` + (it.resolved ? " is-resolved" : "");
      const quote = it.selectedText ? `"${it.selectedText}"` : (it.contextBefore || t.pinLocation);
      const note = it.comment || (it.kind === "delete" ? t.defaultDeleteNote : t.defaultQuestionNote);

      card.innerHTML = `
        <div class="pr-anno-top">
          <span class="pr-anno-tag">#${num} ${t.kindLabels[it.kind] || ""} · ${formatPageRange(it)}${it.resolved ? `<span class="pr-resolved-pill">${t.resolvedTag}</span>` : ""}</span>
          <span style="display:flex;gap:3px;flex-shrink:0;">
            <button class="pr-mini-btn pr-item-resolve">${it.resolved ? "↺" : "✓"}</button>
            <button class="pr-mini-btn pr-item-edit">${t.editBtn}</button>
            <button class="pr-mini-btn pr-item-del">✕</button>
          </span>
        </div>
        <div class="pr-anno-quote"></div>
        <div class="pr-anno-note"></div>
      `;
      card.querySelector(".pr-anno-quote").textContent = quote;
      card.querySelector(".pr-anno-note").textContent  = note;

      if (it.aiReply && it.aiReply.trim()) {
        const replyDiv = document.createElement("div");
        replyDiv.className = "pr-ai-reply";
        replyDiv.textContent = "🤖 " + it.aiReply.trim();
        card.appendChild(replyDiv);
      }

      card.addEventListener("click", () => jumpToAnnotation(it));
      card.querySelector(".pr-item-resolve").addEventListener("click", (e) => {
        e.stopPropagation();
        it.resolved = !it.resolved;
        renderAllVisiblePages();
        scheduleAutoSave();
      });
      card.querySelector(".pr-item-edit").addEventListener("click", (e) => {
        e.stopPropagation();
        editAnnotationPrompt(it.id);
      });
      card.querySelector(".pr-item-del").addEventListener("click", (e) => {
        e.stopPropagation();
        annotations = annotations.filter((x) => x.id !== it.id);
        renderAllVisiblePages();
        scheduleAutoSave();
      });
      listEl.appendChild(card);
    });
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
    if (displayMode !== "sidebar") {
      displayMode = "sidebar";
      refreshUiMode();
    }
    pendingTarget = {
      editingId: it.id,
      page: it.page,
      endPage: it.endPage || it.page,
      selectedText: it.selectedText,
      contextBefore: it.contextBefore,
      contextAfter: it.contextAfter,
      rects: it.rects,
      pageRects: it.pageRects,
      pinX: it.pinX,
      pinY: it.pinY
    };
    const sideSrc = document.getElementById("pr-side-src");
    const sideInp = document.getElementById("pr-side-input");
    const sideSt  = document.getElementById("pr-side-status");
    activeCardState = { mode: "editing", kind: it.kind, item: it };
    if (sideSt) sideSt.textContent = t.editingHeader(t.kindLabels[it.kind], formatPageRange(it));
    if (sideSrc) sideSrc.textContent = it.selectedText || it.contextBefore || t.pinLocation;
    if (sideInp) {
      sideInp.value = it.comment || "";
      sideInp.focus();
    }
  }

  function commitAnnotation(kind, inputEl) {
    const t = T();
    if (!pendingTarget) {
      showToast(t.needSelectionToast);
      return;
    }
    const comment = inputEl ? inputEl.value.trim() : "";
    if ((kind === "modify" || kind === "insert" || kind === "pin") && !comment) {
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
        existing.kind = kind;
        existing.comment = comment;
        existing.resolved = false;
        targetId = existing.id;
      }
      delete pendingTarget.editingId;
    } else {
      targetId = "r_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      annotations.push({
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
        comment,
        resolved: false,
        aiReply: ""
      });
    }

    if (inputEl) inputEl.value = "";
    try { window.getSelection().removeAllRanges(); } catch (_) {}
    const bubble = document.getElementById("pr-bubble");
    if (bubble && displayMode === "bubble") bubble.style.display = "none";

    affectedPages.forEach((p) => renderPageAnnotations(p, targetId));
    scheduleAutoSave();
    showToast(t.addedToast(annotations.length, t.kindLabels[kind]), 2200);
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
      <button id="pr-btn-pin" class="pr-pill-btn">📌 Pin</button>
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
              <button id="pr-side-copy" class="pr-mini-btn">Copy</button>
            </div>
          </div>
          <div id="pr-side-trans" class="pr-side-trans"></div>
          <div id="pr-side-config-cta" class="pr-config-cta">
            <button class="pr-mini-btn primary pr-open-settings-btn pr-cta-label">⚙ Configure in Settings</button>
          </div>
          <div id="pr-side-src" class="pr-side-src"></div>
          <div class="pr-review-box">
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
        </div>
      </div>
    `;
    document.body.appendChild(sidebar);

    const toast = document.createElement("div");
    toast.id = "pr-toast";
    document.body.appendChild(toast);

    [pill, bubble, sidebar].forEach((el) => {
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
      annotations = annotations.filter((x) => !x.resolved);
      if (annotations.length === before) { showToast(T().noPurgeToast); return; }
      renderAllVisiblePages();
      scheduleAutoSave();
      showToast(T().purgedToast(before - annotations.length));
    });
    document.getElementById("pr-side-clear").addEventListener("click", () => {
      if (!annotations.length) return;
      saveSeq++;
      annotations = [];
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
        const k = pendingTarget && pendingTarget.pinX !== undefined && btn.dataset.kind === "modify" ? "pin" : btn.dataset.kind;
        commitAnnotation(k, document.getElementById("pr-bubble-input"));
      });
    });
    sidebar.querySelectorAll(".pr-act-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = pendingTarget && pendingTarget.pinX !== undefined && btn.dataset.kind === "modify" ? "pin" : btn.dataset.kind;
        commitAnnotation(k, document.getElementById("pr-side-input"));
      });
    });

    const altKindMap = { "1": "delete", "2": "modify", "3": "insert", "4": "question" };
    ["pr-bubble-input", "pr-side-input"].forEach((id) => {
      const inp = document.getElementById(id);
      inp.addEventListener("keydown", (e) => {
        if (e.altKey && altKindMap[e.key]) {
          e.preventDefault();
          commitAnnotation(altKindMap[e.key], inp);
          return;
        }
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const k = (pendingTarget && pendingTarget.pinX !== undefined) ? "pin" : "modify";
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
        if (pinMode) setPinMode(false);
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

    document.addEventListener("mouseup", (e) => {
      if (!vscodeApi) return;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      const t = T();

      if (pinMode) {
        const pageEl = e.target && e.target.closest ? e.target.closest(".page[data-page-number]") : null;
        if (pageEl) {
          pendingTarget = capturePinAnchor(pageEl, e.clientX, e.clientY);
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
        dirtyUnsaved = false;
        refreshSaveButtonCounts();
        renderAllVisiblePages();
        return;
      }

      if (msg.type === "sync-annotations") {
        annotations = Array.isArray(msg.items) ? msg.items : [];
        dirtyUnsaved = false;
        refreshSaveButtonCounts();
        renderAllVisiblePages();
        showToast(t.syncedMdToast, 2400);
        return;
      }

      if (msg.type === "save-ok") {
        const isLatest = msg.saveSeq === undefined || msg.saveSeq === saveSeq;
        if (isLatest) {
          if (Array.isArray(msg.items)) annotations = msg.items;
          dirtyUnsaved = false;
          refreshSaveButtonCounts();
          renderAllVisiblePages();
        }
        if (msg.copiedPrompt) {
          showToast(t.savedCopiedToast(msg.count, msg.pendingCount), 3400);
        } else if (!msg.silent) {
          showToast(t.savedToast, 1800);
        }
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
