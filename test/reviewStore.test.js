"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { REVIEW_PRESETS, normalizeLocale } = require("../src/core/i18n");
const {
    sortAnnotationsForDocument,
    mergeLatexEditRecord,
    formatReviewMarkdown,
    parseMarkdownSyncState,
    applyMarkdownSyncToAnnotations,
    applyMarkdownSyncToLatexEdits,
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

test("region box annotations serialize snapshots, formulas, sourceRef and sync bidirectionally", () => {
    const items = [
        {
            id: "r_fig1",
            kind: "region",
            elementType: "figure",
            regionLabel: "Fig. 1",
            page: 1,
            region: { x: 0.52, y: 0.36, w: 0.41, h: 0.22 },
            contextBefore: "Nearby text/caption: Fig. 1. Overall architecture",
            comment: "Make arrow thicker and align labels",
            snapshotPath: "crops/Manuscript_r_fig1.png",
            sourceRef: { file: "sections/sec2.tex", line: 48 },
            resolved: false
        },
        {
            id: "r_eq4",
            kind: "region",
            elementType: "equation",
            regionLabel: "Eq. (4)",
            page: 1,
            region: { x: 0.52, y: 0.28, w: 0.40, h: 0.06 },
            comment: "Add regularization term",
            formulaLatex: "H^{(l+1)} = \\sigma\\left(\\sum_{k=0}^{K} \\theta_k T_k(\\tilde{L}_t) H^{(l)} W_k + \\lambda H^{(l)}\\right)",
            resolved: false
        }
    ];

    const sorted = sortAnnotationsForDocument(items);
    assert.deepEqual(sorted.map((x) => x.id), ["r_eq4", "r_fig1"]);

    const zhMd = formatReviewMarkdown("Manuscript.pdf", sorted, { locale: "zh-CN" });
    assert.match(zhMd, /∑ 【公式批注】 <!-- pdfreview-id:r_eq4 -->/);
    assert.match(zhMd, /🖼️ 【图片批注】 <!-- pdfreview-id:r_fig1 -->/);
    assert.match(zhMd, /!\[批注 #2 区域截图\]\(crops\/Manuscript_r_fig1\.png\)/);
    assert.match(zhMd, /\*\*LaTeX 源码定位\*\*：`sections\/sec2\.tex:48`/);
    assert.match(zhMd, /\$\$[\s\S]*\\sum_\{k=0\}\^\{K\}[\s\S]*\$\$/);

    const enMd = formatReviewMarkdown("Manuscript.pdf", sorted, { locale: "en" });
    assert.match(enMd, /🖼️ \[Figure Review\] <!-- pdfreview-id:r_fig1 -->/);
    assert.match(enMd, /!\[Comment #2 Region Snapshot\]\(crops\/Manuscript_r_fig1\.png\)/);

    const edited = zhMd
        .replace("## - [ ] 批注 #2", "## - [x] 批注 #2")
        .replace("- **审阅指令**：Make arrow thicker and align labels", "- **审阅指令**：Make arrow thicker and align labels\n- **AI 处理记录**：已加粗 Fig. 1 反馈箭头并重编。");
    const synced = applyMarkdownSyncToAnnotations(sorted, edited);
    assert.equal(synced.changed, true);
    assert.equal(synced.items[1].resolved, true);
    assert.equal(synced.items[1].aiReply, "已加粗 Fig. 1 反馈箭头并重编。");
});

test("direct LaTeX edits coalesce repeated saves, format AI audit trail, and sync [x] bidirectionally", () => {
    let edits = mergeLatexEditRecord([], {
        id: "le_1",
        file: "sections/sec2.tex",
        startLine: 41,
        endLine: 44,
        origin: "mathlive",
        label: "eq:stgn",
        before: "y = ax + b",
        after: "y = ax + b + c"
    });
    // Second write-back to same equation should preserve original `before` and update `after`
    edits = mergeLatexEditRecord(edits, {
        id: "le_2",
        file: "sections/sec2.tex",
        startLine: 41,
        endLine: 44,
        origin: "mathlive",
        label: "eq:stgn",
        before: "y = ax + b + c",
        after: "y = ax + b + \\lambda c"
    });
    assert.equal(edits.length, 1);
    assert.equal(edits[0].before, "y = ax + b");
    assert.equal(edits[0].after, "y = ax + b + \\lambda c");

    // Reverting back to original `before` automatically removes the no-op edit
    const reverted = mergeLatexEditRecord(edits, {
        id: "le_3",
        file: "sections/sec2.tex",
        startLine: 41,
        endLine: 44,
        origin: "mathlive",
        label: "eq:stgn",
        before: "y = ax + b + \\lambda c",
        after: "y = ax + b"
    });
    assert.equal(reverted.length, 0);

    const zhMd = formatReviewMarkdown("Manuscript.pdf", [], { locale: "zh-CN", latexEdits: edits });
    assert.match(zhMd, /工作痕迹 · 请 AI 审查核验与同步/);
    assert.match(zhMd, /### - \[ \] 直改 #1 \| `sections\/sec2\.tex:41-44` \| ∑ MathLive 直写 \(eq:stgn\) <!-- pdfreview-edit-id:le_1 -->/);
    assert.match(zhMd, /y = ax \+ b \+ \\lambda c/);

    const promptZh = buildAiClipboardPrompt("Manuscript.review.md", [], { locale: "zh-CN", latexEdits: edits });
    assert.match(promptZh, /记录了 1 条我在 \.tex 中直接修改的工作痕迹/);
    assert.match(promptZh, /审查语法、公式与上下文一致性/);

    const editedMd = zhMd
        .replace("### - [ ] 直改 #1", "### - [x] 直改 #1")
        .replace("```latex\n  y = ax + b + \\lambda c\n  ```", "```latex\n  y = ax + b + \\lambda c\n  ```\n- **AI 处理记录**：已复核量纲与符号定义一致，并同步至回复信。");
    const syncedEdits = applyMarkdownSyncToLatexEdits(edits, editedMd);
    assert.equal(syncedEdits.changed, true);
    assert.equal(syncedEdits.latexEdits[0].resolved, true);
    assert.equal(syncedEdits.latexEdits[0].aiReply, "已复核量纲与符号定义一致，并同步至回复信。");
});
