"use strict";

const path = require("path");
const { normalizeLocale, getPresetMeta, getTypeMeta } = require("./i18n");

const VALID_KINDS = new Set(["delete", "modify", "insert", "question", "pin"]);

function normalizeAnnotation(raw, fallbackIdx = 0) {
    const it = Object.assign({}, raw || {});
    if (!it.id) {
        it.id = `r_${fallbackIdx}_${Date.now()}`;
    }
    it.kind = VALID_KINDS.has(it.kind) ? it.kind : "modify";
    it.page = Number.isFinite(Number(it.page)) && Number(it.page) >= 1 ? Math.floor(Number(it.page)) : 1;
    it.selectedText = typeof it.selectedText === "string" ? it.selectedText : "";
    it.contextBefore = typeof it.contextBefore === "string" ? it.contextBefore : "";
    it.contextAfter = typeof it.contextAfter === "string" ? it.contextAfter : "";
    it.comment = typeof it.comment === "string" ? it.comment : "";
    it.resolved = Boolean(it.resolved);
    it.aiReply = typeof it.aiReply === "string" ? it.aiReply : "";

    if (Array.isArray(it.pageRects) && it.pageRects.length > 0) {
        it.pageRects = it.pageRects
            .filter((pr) => pr && Number(pr.page) >= 1 && Array.isArray(pr.rects) && pr.rects.length > 0)
            .map((pr) => ({ page: Math.floor(Number(pr.page)), rects: pr.rects }));
        if (it.pageRects.length > 0) {
            it.page = it.pageRects[0].page;
            it.endPage = it.pageRects[it.pageRects.length - 1].page;
            it.rects = it.pageRects[0].rects;
        }
    } else {
        it.rects = Array.isArray(it.rects) ? it.rects : [];
        it.pageRects = it.rects.length > 0 ? [{ page: it.page, rects: it.rects }] : [];
        it.endPage = Number.isFinite(Number(it.endPage)) && Number(it.endPage) >= it.page
            ? Math.floor(Number(it.endPage))
            : it.page;
    }

    return it;
}

function getItemSortKey(item) {
    const page = item.page || 1;
    let y = 0;
    let x = 0;
    if (item.pageRects && item.pageRects.length > 0 && item.pageRects[0].rects && item.pageRects[0].rects.length > 0) {
        y = Number(item.pageRects[0].rects[0].y) || 0;
        x = Number(item.pageRects[0].rects[0].x) || 0;
    } else if (item.rects && item.rects.length > 0) {
        y = Number(item.rects[0].y) || 0;
        x = Number(item.rects[0].x) || 0;
    } else if (item.pinY !== undefined) {
        y = Number(item.pinY) || 0;
        x = Number(item.pinX) || 0;
    }
    return { page, y, x };
}

function sortAnnotationsForDocument(items) {
    return items
        .map((it, idx) => ({ it: normalizeAnnotation(it, idx), idx }))
        .sort((a, b) => {
            const ka = getItemSortKey(a.it);
            const kb = getItemSortKey(b.it);
            if (ka.page !== kb.page) return ka.page - kb.page;
            if (Math.abs(ka.y - kb.y) > 0.004) return ka.y - kb.y;
            if (Math.abs(ka.x - kb.x) > 0.004) return ka.x - kb.x;
            return a.idx - b.idx;
        })
        .map((x) => x.it);
}

function formatPageRange(it, locale) {
    const isZh = normalizeLocale(locale) === "zh-CN";
    const start = it.page || 1;
    const end = (it.endPage && it.endPage > start) ? it.endPage : start;
    if (isZh) {
        return end > start ? `第 ${start}–${end} 页` : `第 ${start} 页`;
    }
    return end > start ? `Pages ${start}–${end}` : `Page ${start}`;
}

function escapeInlineCode(s) {
    return String(s || "").replace(/`/g, "'").replace(/\r?\n/g, " ");
}

function sanitizeStem(fileName) {
    const base = path.posix.basename(String(fileName || "document.pdf").replace(/\\/g, "/"));
    const ext = path.posix.extname(base);
    const stem = ext ? base.slice(0, -ext.length) : base;
    return stem.replace(/[<>:"/\\|?*]+/g, "_");
}

/**
 * Format annotations into a structured bilingual `.review.md` checklist
 * with deterministic `<!-- pdfreview-id:<id> -->` anchors for two-way sync.
 */
function formatReviewMarkdown(displayPdfPath, rawItems, options = {}) {
    const locale = normalizeLocale(options.locale);
    const isZh = locale === "zh-CN";
    const presetMeta = getPresetMeta(options.preset || "general", locale);
    const sortByPage = options.sortByPage !== false;
    const normalized = (Array.isArray(rawItems) ? rawItems : []).map((it, idx) => normalizeAnnotation(it, idx));
    const items = sortByPage ? sortAnnotationsForDocument(normalized) : normalized;

    const pendingCount = items.filter((it) => !it.resolved).length;
    const resolvedCount = items.length - pendingCount;
    const nowStr = options.nowStr || new Date().toLocaleString(isZh ? "zh-CN" : "en-US", { hour12: false });

    const customRules = (options.customAiRules || "").trim();
    const ruleLines = customRules
        ? customRules.split(/\r?\n/).map((line) => (line.startsWith(">") ? line : `> ${line}`))
        : presetMeta.rules.map((line, i) => {
            if (i === 0) {
                return isZh
                    ? `> **AI 执行规则（${presetMeta.label}）**：${line}`
                    : `> **AI Agent Instructions (${presetMeta.label})**: ${line}`;
            }
            return `> ${line}`;
        });

    const lines = isZh
        ? [
            `# PDF 审阅批注单`,
            ``,
            `- **关联 PDF**：\`${escapeInlineCode(displayPdfPath)}\``,
            `- **审阅场景**：${presetMeta.label}`,
            `- **更新时间**：${nowStr}`,
            `- **批注统计**：共 ${items.length} 条（待处理 ${pendingCount} 条 · 已解决 ${resolvedCount} 条）`,
            ``,
            ...ruleLines,
            ``,
            `---`,
            ``
        ]
        : [
            `# PDF Review Checklist`,
            ``,
            `- **PDF Document**: \`${escapeInlineCode(displayPdfPath)}\``,
            `- **Review Preset**: ${presetMeta.label}`,
            `- **Updated**: ${nowStr}`,
            `- **Summary**: ${items.length} total (${pendingCount} open · ${resolvedCount} resolved)`,
            ``,
            ...ruleLines,
            ``,
            `---`,
            ``
        ];

    if (items.length === 0) {
        lines.push(
            isZh
                ? `*当前暂无审阅批注。在 VS Code 中打开对应 PDF 划词批注或贴便签后，本文件将自动实时更新。*`
                : `*No review comments yet. Select text or place a pin note in PDFReview to populate this checklist automatically.*`,
            ``
        );
        return lines.join("\n");
    }

    items.forEach((it, idx) => {
        const meta = getTypeMeta(it.kind, locale);
        const num = idx + 1;
        const checkbox = it.resolved ? "[x]" : "[ ]";
        const pageStr = formatPageRange(it, locale);

        if (isZh) {
            lines.push(`## - ${checkbox} 批注 #${num} | ${pageStr} | ${meta.badge} <!-- pdfreview-id:${it.id} -->`);
            if (it.selectedText) {
                lines.push(`- **选中精确原文**：\`${escapeInlineCode(it.selectedText)}\``);
            } else {
                const px = Math.round((it.pinX !== undefined ? it.pinX : 0.5) * 100);
                const py = Math.round((it.pinY !== undefined ? it.pinY : 0.5) * 100);
                lines.push(`- **定位方式**：页面定点便签（相对坐标 X=${px}%, Y=${py}%）`);
            }
            if (it.contextBefore || it.contextAfter) {
                const ctx = `${it.contextBefore || ""} 【>>> ${it.selectedText || "📌此处"} <<<】 ${it.contextAfter || ""}`.trim();
                lines.push(`- **上下文锚点**：\`${escapeInlineCode(ctx)}\``);
            }
            const noteStr = (it.comment && it.comment.trim()) ? it.comment.trim() : meta.defaultNote;
            lines.push(`- **审阅指令**：${noteStr}`);
            if (it.aiReply && it.aiReply.trim()) {
                lines.push(`- **AI 处理记录**：${it.aiReply.trim()}`);
            }
        } else {
            lines.push(`## - ${checkbox} Comment #${num} | ${pageStr} | ${meta.badge} <!-- pdfreview-id:${it.id} -->`);
            if (it.selectedText) {
                lines.push(`- **Excerpt**: \`${escapeInlineCode(it.selectedText)}\``);
            } else {
                const px = Math.round((it.pinX !== undefined ? it.pinX : 0.5) * 100);
                const py = Math.round((it.pinY !== undefined ? it.pinY : 0.5) * 100);
                lines.push(`- **Location**: Page Pin Note (X=${px}%, Y=${py}%)`);
            }
            if (it.contextBefore || it.contextAfter) {
                const ctx = `${it.contextBefore || ""} [>>> ${it.selectedText || "📌PIN"} <<<] ${it.contextAfter || ""}`.trim();
                lines.push(`- **Context Anchor**: \`${escapeInlineCode(ctx)}\``);
            }
            const noteStr = (it.comment && it.comment.trim()) ? it.comment.trim() : meta.defaultNote;
            lines.push(`- **Instruction**: ${noteStr}`);
            if (it.aiReply && it.aiReply.trim()) {
                lines.push(`- **AI Resolution**: ${it.aiReply.trim()}`);
            }
        }
        lines.push(``);
    });

    return lines.join("\n");
}

/**
 * Cross-language bidirectional Markdown parser: recognizes BOTH English and Chinese
 * review headings, `[ ]` / `[x]` checkboxes, `pdfreview-id` anchors, and AI resolution lines.
 */
function parseMarkdownSyncState(mdContent) {
    const byId = new Map();
    const byIndex = new Map();
    if (!mdContent || typeof mdContent !== "string") {
        return { byId, byIndex };
    }

    const lines = mdContent.split(/\r?\n/);
    const headingRe = /^##\s*-\s*\[([ xX])\]\s*(?:Comment|批注)\s*#(\d+)\b/i;
    const idRe = /<!--\s*(?:pdfreview|apt)-id:([^\s>]+)\s*-->/;
    const replyRe = /^-\s*\*\*(?:AI\s*Resolution|AI\s*处理记录)\*\*\s*[：:]\s*(.+)$/i;

    let currentEntry = null;
    for (const line of lines) {
        const m = line.match(headingRe);
        if (m) {
            const resolved = m[1].toLowerCase() === "x";
            const indexNum = parseInt(m[2], 10);
            const idMatch = line.match(idRe);
            const id = idMatch && idMatch[1] ? idMatch[1].trim() : null;
            currentEntry = { resolved, indexNum, id, aiReply: "" };
            if (id) byId.set(id, currentEntry);
            if (Number.isFinite(indexNum)) byIndex.set(indexNum, currentEntry);
            continue;
        }
        if (currentEntry) {
            const rm = line.match(replyRe);
            if (rm && rm[1]) {
                currentEntry.aiReply = rm[1].trim();
            }
        }
    }

    return { byId, byIndex };
}

function applyMarkdownSyncToAnnotations(rawItems, mdContent) {
    const { byId, byIndex } = parseMarkdownSyncState(mdContent);
    if (byId.size === 0 && byIndex.size === 0) {
        return { items: rawItems, changed: false };
    }

    let changed = false;
    const updated = rawItems.map((raw, idx) => {
        const it = normalizeAnnotation(raw, idx);
        const match = byId.get(it.id) || byIndex.get(idx + 1);
        if (!match) return it;
        if (Boolean(it.resolved) !== Boolean(match.resolved)) {
            it.resolved = Boolean(match.resolved);
            changed = true;
        }
        if (match.aiReply && match.aiReply !== it.aiReply) {
            it.aiReply = match.aiReply;
            changed = true;
        }
        return it;
    });

    return { items: updated, changed };
}

function buildAiClipboardPrompt(displayMdPath, items, options = {}) {
    const locale = normalizeLocale(options.locale);
    const isZh = locale === "zh-CN";
    const normalized = Array.isArray(items) ? items : [];
    const totalCount = normalized.length;
    const pendingCount = normalized.filter((x) => !x.resolved).length;
    const customTpl = (options.customClipboardPrompt || "").trim();

    if (customTpl) {
        return customTpl
            .replace(/\{mdPath\}/g, displayMdPath)
            .replace(/\{pendingCount\}/g, String(pendingCount))
            .replace(/\{totalCount\}/g, String(totalCount));
    }

    const presetMeta = getPresetMeta(options.preset || "general", locale);
    if (isZh) {
        return `请读取我刚在 PDFReview 中保存的审阅批注单 \`${displayMdPath}\`（共 ${totalCount} 条，待处理 ${pendingCount} 条），严格逐条处理${presetMeta.promptHint}：标【删除/修改/插入/定点便签】的定位对应源文件完成修改、重编/更新 PDF，并将批注单中已完成条目的 \`- [ ]\` 勾为 \`- [x]\`；标【疑问/先讨论】的先在对话框向我解释讨论，暂不擅自改稿。`;
    }
    return `Please read the PDFReview checklist \`${displayMdPath}\` (${totalCount} total, ${pendingCount} open) and address every open item${presetMeta.promptHint}: for [Delete / Modify / Insert After / Pin Note] items, locate and update the corresponding source file(s), rebuild the PDF, and check off \`- [ ]\` to \`- [x]\` in the checklist; for [Question] items, discuss and explain in chat first without modifying source files.`;
}

module.exports = {
    normalizeAnnotation,
    sortAnnotationsForDocument,
    formatPageRange,
    sanitizeStem,
    formatReviewMarkdown,
    parseMarkdownSyncState,
    applyMarkdownSyncToAnnotations,
    buildAiClipboardPrompt
};
