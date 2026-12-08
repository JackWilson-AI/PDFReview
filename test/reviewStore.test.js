"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { REVIEW_PRESETS, normalizeLocale } = require("../src/core/i18n");
const {
    sortAnnotationsForDocument,
    formatReviewMarkdown,
    parseMarkdownSyncState,
    applyMarkdownSyncToAnnotations,
    buildAiClipboardPrompt
} = require("../src/core/reviewStore");

test("normalizeLocale resolves auto, en, and zh-CN consistently", () => {
    assert.equal(normalizeLocale("auto", "zh-cn"), "zh-CN");
    assert.equal(normalizeLocale("auto", "en-US"), "en");
    assert.equal(normalizeLocale("en", "zh-cn"), "en");
    assert.equal(normalizeLocale("zh-CN", "en-US"), "zh-CN");
});

test("sortAnnotationsForDocument orders by page and top-to-bottom Y", () => {
    const items = [
        { id: "r3", kind: "modify", page: 5, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }] },
        { id: "r2", kind: "delete", page: 2, rects: [{ x: 0.1, y: 0.8, w: 0.3, h: 0.02 }] },
        { id: "r1", kind: "insert", page: 2, rects: [{ x: 0.1, y: 0.15, w: 0.3, h: 0.02 }] }
    ];
    assert.deepEqual(sortAnnotationsForDocument(items).map((x) => x.id), ["r1", "r2", "r3"]);
});

test("formatReviewMarkdown outputs clean bilingual checklists across all 4 presets", () => {
    const sample = [
        {
            id: "r_span",
            kind: "modify",
            page: 2,
            endPage: 3,
            pageRects: [
                { page: 2, rects: [{ x: 0.1, y: 0.85, w: 0.7, h: 0.03 }] },
                { page: 3, rects: [{ x: 0.1, y: 0.12, w: 0.5, h: 0.03 }] }
            ],
            selectedText: "achieves better accuracy",
            contextBefore: "Our model",
            contextAfter: "on all benchmarks.",
            comment: "Quantify as +3.2% gain.",
            resolved: false
        },
        {
            id: "r_pin",
            kind: "pin",
            page: 4,
            pinX: 0.45,
            pinY: 0.52,
            contextBefore: "Nearby text/caption: Fig. 2 System Architecture",
            comment: "Fix arrow direction",
            resolved: true,
            aiReply: "Updated Fig. 2 SVG and recompiled."
        }
    ];

    for (const preset of Object.keys(REVIEW_PRESETS)) {
        const enMd = formatReviewMarkdown("docs/Manuscript.pdf", sample, { preset, locale: "en" });
        assert.match(enMd, /# PDF Review Checklist/);
        assert.match(enMd, /## - \[ \] Comment #1 \| Pages 2–3 \| 🔵 \[Modify\] <!-- pdfreview-id:r_span -->/);
        assert.match(enMd, /## - \[x\] Comment #2 \| Page 4 \| 📌 \[Pin Note\] <!-- pdfreview-id:r_pin -->/);
        assert.match(enMd, /\*\*AI Resolution\*\*: Updated Fig\. 2 SVG/);

        const zhMd = formatReviewMarkdown("docs/Manuscript.pdf", sample, { preset, locale: "zh-CN" });
        assert.match(zhMd, /# PDF 审阅批注单/);
        assert.match(zhMd, /## - \[ \] 批注 #1 \| 第 2–3 页 \| 🔵 【修改\/替换】 <!-- pdfreview-id:r_span -->/);
        assert.match(zhMd, /## - \[x\] 批注 #2 \| 第 4 页 \| 📌 【定点便签】 <!-- pdfreview-id:r_pin -->/);
        assert.match(zhMd, /\*\*AI 处理记录\*\*：Updated Fig\. 2 SVG/);
    }
});

test("cross-language bidirectional Markdown sync parses both EN and ZH checkoffs and AI replies", () => {
    const items = [
        { id: "r_a", kind: "delete", page: 1, selectedText: "redundant sentence", comment: "", resolved: false },
        { id: "r_b", kind: "question", page: 2, selectedText: "Theorem 1", comment: "Check bound", resolved: false }
    ];

    const enEdited = formatReviewMarkdown("paper.pdf", items, { locale: "en" })
        .replace("## - [ ] Comment #1", "## - [x] Comment #1")
        .replace("- **Instruction**: Delete the selected text cleanly.", "- **Instruction**: Delete the selected text cleanly.\n- **AI Resolution**: Removed sentence in sec1.tex.");

    const syncedEn = applyMarkdownSyncToAnnotations(items, enEdited);
    assert.equal(syncedEn.changed, true);
    assert.equal(syncedEn.items[0].resolved, true);
    assert.equal(syncedEn.items[0].aiReply, "Removed sentence in sec1.tex.");
    assert.equal(syncedEn.items[1].resolved, false);

    const zhEdited = formatReviewMarkdown("paper.pdf", items, { locale: "zh-CN" })
        .replace("## - [ ] 批注 #2", "## - [x] 批注 #2")
        .replace("- **审阅指令**：Check bound", "- **审阅指令**：Check bound\n- **AI 处理记录**：已复核界限并补充说明。");

    const parsedZh = parseMarkdownSyncState(zhEdited);
    assert.equal(parsedZh.byId.get("r_b").resolved, true);
    assert.equal(parsedZh.byId.get("r_b").aiReply, "已复核界限并补充说明。");
});

test("buildAiClipboardPrompt generates localized and custom prompts", () => {
    const items = [{ id: "1", resolved: false }, { id: "2", resolved: true }];
    const en = buildAiClipboardPrompt("paper.review.md", items, { locale: "en", preset: "paper_response" });
    assert.match(en, /2 total, 1 open/);
    assert.match(en, /response-letter quotes/);

    const zh = buildAiClipboardPrompt("paper.review.md", items, { locale: "zh-CN", preset: "proposal" });
    assert.match(zh, /共 2 条，待处理 1 条/);

    const custom = buildAiClipboardPrompt("paper.review.md", items, {
        customClipboardPrompt: "Open {mdPath} ({pendingCount}/{totalCount})"
    });
    assert.equal(custom, "Open paper.review.md (1/2)");
});
