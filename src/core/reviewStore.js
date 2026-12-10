"use strict";

const path = require("path");
const { normalizeLocale, getPresetMeta, getTypeMeta, getRegionElementMeta } = require("./i18n");

const VALID_KINDS = new Set(["delete", "modify", "insert", "question", "pin", "region"]);
const VALID_ELEMENT_TYPES = new Set(["figure", "table", "equation", "area"]);

function clamp01(v, fallback = 0) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, n));
}

function normalizeLatexEdit(raw, fallbackIdx = 0) {
    const it = Object.assign({}, raw || {});
    if (!it.id) {
        it.id = `le_${fallbackIdx}_${Date.now()}`;
    }
    it.file = typeof it.file === "string" ? it.file.trim() : "";
    it.startLine = Number.isFinite(Number(it.startLine)) && Number(it.startLine) >= 1 ? Math.floor(Number(it.startLine)) : 1;
    it.endLine = Number.isFinite(Number(it.endLine)) && Number(it.endLine) >= it.startLine ? Math.floor(Number(it.endLine)) : it.startLine;
    it.origin = it.origin === "mathlive" ? "mathlive" : "manual";
    it.label = typeof it.label === "string" ? it.label.trim() : "";
    it.before = typeof it.before === "string" ? it.before.trim() : "";
    it.after = typeof it.after === "string" ? it.after.trim() : "";
    it.resolved = Boolean(it.resolved);
    it.aiReply = typeof it.aiReply === "string" ? it.aiReply.trim() : "";
    it.updatedAt = typeof it.updatedAt === "string" && it.updatedAt ? it.updatedAt : new Date().toISOString();
    return it;
}

function mergeLatexEditRecord(existingEdits, incoming) {
    const list = (Array.isArray(existingEdits) ? existingEdits : []).map((e, i) => normalizeLatexEdit(e, i));
    const inc = normalizeLatexEdit(incoming, list.length);
    if (!inc.file || (inc.before === inc.after && !inc.after)) return list;

    const matchIdx = list.findIndex((e) => {
        if (e.file !== inc.file || e.origin !== inc.origin) return false;
        if (inc.label && e.label && inc.label === e.label) return true;
        return Math.abs(e.startLine - inc.startLine) <= 2 && Math.abs(e.endLine - inc.endLine) <= 4;
    });

    if (matchIdx >= 0) {
        const prev = list[matchIdx];
        const origBefore = prev.before || inc.before;
        if (origBefore === inc.after) {
            // Reverted back to original baseline -> drop no-op edit
            return list.filter((_, i) => i !== matchIdx);
        }
        list[matchIdx] = Object.assign({}, prev, {
            startLine: inc.startLine,
            endLine: inc.endLine,
            label: inc.label || prev.label,
            before: origBefore,
            after: inc.after,
            resolved: false,
            updatedAt: inc.updatedAt
        });
        return list;
    }

    list.push(inc);
    return list;
}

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
    it.formulaLatex = typeof it.formulaLatex === "string" ? it.formulaLatex.trim() : "";
    it.snapshotPath = typeof it.snapshotPath === "string" ? it.snapshotPath.trim() : "";
    it.regionLabel = typeof it.regionLabel === "string" ? it.regionLabel.trim() : "";
    if (it.region && typeof it.region === "object") {
        const x = clamp01(it.region.x, 0.1);
        const y = clamp01(it.region.y, 0.1);
        const w = Math.max(0.015, Math.min(1 - x, clamp01(it.region.w, 0.2)));
        const h = Math.max(0.015, Math.min(1 - y, clamp01(it.region.h, 0.12)));
        it.region = {
            x: +x.toFixed(5),
            y: +y.toFixed(5),
            w: +w.toFixed(5),
            h: +h.toFixed(5)
        };
    } else {
        delete it.region;
    }
    if (it.kind === "region") {
        it.elementType = VALID_ELEMENT_TYPES.has(it.elementType) ? it.elementType : "area";
    } else if (it.elementType && VALID_ELEMENT_TYPES.has(it.elementType)) {
        it.elementType = it.elementType;
    } else {
        delete it.elementType;
    }
    if (it.sourceRef && typeof it.sourceRef === "object" && it.sourceRef.file) {
        it.sourceRef = {
            file: String(it.sourceRef.file),
            line: Math.max(1, Math.floor(Number(it.sourceRef.line) || 1))
        };
    } else {
        delete it.sourceRef;
    }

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
    } else if (item.region && typeof item.region === "object") {
        y = Number(item.region.y) || 0;
        x = Number(item.region.x) || 0;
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
    const latexEdits = (Array.isArray(options.latexEdits) ? options.latexEdits : [])
        .map((e, i) => normalizeLatexEdit(e, i))
        .filter((e) => e.file && (e.before || e.after));

    const pendingCount = items.filter((it) => !it.resolved).length;
    const resolvedCount = items.length - pendingCount;
    const pendingLatexCount = latexEdits.filter((e) => !e.resolved).length;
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

    const summaryZh = latexEdits.length > 0
        ? `共 ${items.length} 条批注（待处理 ${pendingCount} 条 · 已解决 ${resolvedCount} 条）｜LaTeX 直改 ${latexEdits.length} 条（待 AI 复核同步 ${pendingLatexCount} 条）`
        : `共 ${items.length} 条（待处理 ${pendingCount} 条 · 已解决 ${resolvedCount} 条）`;
    const summaryEn = latexEdits.length > 0
        ? `${items.length} comments (${pendingCount} open · ${resolvedCount} resolved) | ${latexEdits.length} direct LaTeX edits (${pendingLatexCount} open for AI sync)`
        : `${items.length} total (${pendingCount} open · ${resolvedCount} resolved)`;

    const lines = isZh
        ? [
            `# PDF 审阅批注单`,
            ``,
            `- **关联 PDF**：\`${escapeInlineCode(displayPdfPath)}\``,
            `- **审阅场景**：${presetMeta.label}`,
            `- **更新时间**：${nowStr}`,
            `- **批注统计**：${summaryZh}`,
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
            `- **Summary**: ${summaryEn}`,
            ``,
            ...ruleLines,
            ``,
            `---`,
            ``
        ];

    if (items.length === 0 && latexEdits.length === 0) {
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
        const badge = it.kind === "region"
            ? getRegionElementMeta(it.elementType, locale).badge
            : meta.badge;
        const num = idx + 1;
        const checkbox = it.resolved ? "[x]" : "[ ]";
        const pageStr = formatPageRange(it, locale);

        if (isZh) {
            lines.push(`## - ${checkbox} 批注 #${num} | ${pageStr} | ${badge} <!-- pdfreview-id:${it.id} -->`);
            if (it.kind === "region" && it.region) {
                const rx = Math.round(it.region.x * 100);
                const ry = Math.round(it.region.y * 100);
                const rw = Math.round(it.region.w * 100);
                const rh = Math.round(it.region.h * 100);
                const lbl = it.regionLabel ? ` · ${escapeInlineCode(it.regionLabel)}` : "";
                lines.push(`- **框选区域**：${getRegionElementMeta(it.elementType, locale).short}${lbl}（X=${rx}%, Y=${ry}%, W=${rw}%, H=${rh}%）`);
            } else if (it.selectedText) {
                lines.push(`- **选中精确原文**：\`${escapeInlineCode(it.selectedText)}\``);
            } else {
                const px = Math.round((it.pinX !== undefined ? it.pinX : 0.5) * 100);
                const py = Math.round((it.pinY !== undefined ? it.pinY : 0.5) * 100);
                lines.push(`- **定位方式**：页面定点便签（相对坐标 X=${px}%, Y=${py}%）`);
            }
            if (it.sourceRef && it.sourceRef.file) {
                lines.push(`- **LaTeX 源码定位**：\`${escapeInlineCode(it.sourceRef.file)}:${it.sourceRef.line}\``);
            }
            if (it.contextBefore || it.contextAfter) {
                const anchorTok = it.selectedText || it.regionLabel || (it.kind === "region" ? "▭框选区域" : "📌此处");
                const ctx = `${it.contextBefore || ""} 【>>> ${anchorTok} <<<】 ${it.contextAfter || ""}`.trim();
                lines.push(`- **上下文锚点**：\`${escapeInlineCode(ctx)}\``);
            }
            const noteStr = (it.comment && it.comment.trim()) ? it.comment.trim() : meta.defaultNote;
            lines.push(`- **审阅指令**：${noteStr}`);
            if (it.formulaLatex) {
                lines.push(`- **目标公式（LaTeX）**：`);
                lines.push(`  $$`);
                lines.push(`  ${it.formulaLatex}`);
                lines.push(`  $$`);
            }
            if (it.snapshotPath) {
                lines.push(`- **区域裁图**：![批注 #${num} 区域截图](${it.snapshotPath})`);
            }
            if (it.aiReply && it.aiReply.trim()) {
                lines.push(`- **AI 处理记录**：${it.aiReply.trim()}`);
            }
        } else {
            lines.push(`## - ${checkbox} Comment #${num} | ${pageStr} | ${badge} <!-- pdfreview-id:${it.id} -->`);
            if (it.kind === "region" && it.region) {
                const rx = Math.round(it.region.x * 100);
                const ry = Math.round(it.region.y * 100);
                const rw = Math.round(it.region.w * 100);
                const rh = Math.round(it.region.h * 100);
                const lbl = it.regionLabel ? ` · ${escapeInlineCode(it.regionLabel)}` : "";
                lines.push(`- **Region Box**: ${getRegionElementMeta(it.elementType, locale).short}${lbl} (X=${rx}%, Y=${ry}%, W=${rw}%, H=${rh}%)`);
            } else if (it.selectedText) {
                lines.push(`- **Excerpt**: \`${escapeInlineCode(it.selectedText)}\``);
            } else {
                const px = Math.round((it.pinX !== undefined ? it.pinX : 0.5) * 100);
                const py = Math.round((it.pinY !== undefined ? it.pinY : 0.5) * 100);
                lines.push(`- **Location**: Page Pin Note (X=${px}%, Y=${py}%)`);
            }
            if (it.sourceRef && it.sourceRef.file) {
                lines.push(`- **LaTeX Source**: \`${escapeInlineCode(it.sourceRef.file)}:${it.sourceRef.line}\``);
            }
            if (it.contextBefore || it.contextAfter) {
                const anchorTok = it.selectedText || it.regionLabel || (it.kind === "region" ? "▭REGION" : "📌PIN");
                const ctx = `${it.contextBefore || ""} [>>> ${anchorTok} <<<] ${it.contextAfter || ""}`.trim();
                lines.push(`- **Context Anchor**: \`${escapeInlineCode(ctx)}\``);
            }
            const noteStr = (it.comment && it.comment.trim()) ? it.comment.trim() : meta.defaultNote;
            lines.push(`- **Instruction**: ${noteStr}`);
            if (it.formulaLatex) {
                lines.push(`- **Target Formula (LaTeX)**:`);
                lines.push(`  $$`);
                lines.push(`  ${it.formulaLatex}`);
                lines.push(`  $$`);
            }
            if (it.snapshotPath) {
                lines.push(`- **Region Snapshot**: ![Comment #${num} Region Snapshot](${it.snapshotPath})`);
            }
            if (it.aiReply && it.aiReply.trim()) {
                lines.push(`- **AI Resolution**: ${it.aiReply.trim()}`);
            }
        }
        lines.push(``);
    });

    if (latexEdits.length > 0) {
        if (items.length > 0) {
            lines.push(`---`, ``);
        }
        if (isZh) {
            lines.push(
                `## 作者在 LaTeX 源码中的直接修改记录（工作痕迹 · 请 AI 审查核验与同步）`,
                ``,
                `> **AI 审查与同步规则**：以下源码修改已由作者亲自在 \`.tex\` 中保存（作为工作痕迹，未必完全正确）。请逐条**审查核验** LaTeX 语法、数学推导与全文符号/编号一致性：确认无误则保留改动、同步更新审稿回复信（Response Letter）或无痕稿并验证编译，完成后将 \`- [ ]\` 勾为 \`- [x]\`；若发现错误、笔误或逻辑隐患，请先指出问题并给出修正建议，不要静默回退或覆盖。`,
                ``
            );
        } else {
            lines.push(
                `## Author Direct LaTeX Edits (Work Trail — Please Audit, Verify & Sync)`,
                ``,
                `> **AI Audit & Sync Rules**: The edits below were saved directly in \`.tex\` by the author as a work trail (they may contain typos or math/syntax issues). Please **audit and verify** LaTeX syntax, math/logic, and cross-section consistency: if sound, keep them, synchronize any response letter or clean/marked copies, verify build, and check off \`- [ ]\` to \`- [x]\`; if you spot any error or risk, flag it and propose a fix before changing—do not silently revert.`,
                ``
            );
        }

        latexEdits.forEach((ed, idx) => {
            const num = idx + 1;
            const cb = ed.resolved ? "[x]" : "[ ]";
            const lineRange = ed.endLine > ed.startLine ? `${ed.startLine}-${ed.endLine}` : `${ed.startLine}`;
            const locTag = `\`${escapeInlineCode(ed.file)}:${lineRange}\``;
            const lblPart = ed.label ? ` (${escapeInlineCode(ed.label)})` : "";
            const originBadge = isZh
                ? (ed.origin === "mathlive" ? `∑ MathLive 直写${lblPart}` : `✏️ .tex 手动修改${lblPart}`)
                : (ed.origin === "mathlive" ? `∑ MathLive Write-Back${lblPart}` : `✏️ Manual .tex Edit${lblPart}`);

            if (isZh) {
                lines.push(`### - ${cb} 直改 #${num} | ${locTag} | ${originBadge} <!-- pdfreview-edit-id:${ed.id} -->`);
                if (ed.before) {
                    lines.push(`- **修改前（Before）**：`, `  \`\`\`latex`, ...ed.before.split(/\r?\n/).map((l) => `  ${l}`), `  \`\`\``);
                }
                if (ed.after) {
                    lines.push(`- **修改后（After）**：`, `  \`\`\`latex`, ...ed.after.split(/\r?\n/).map((l) => `  ${l}`), `  \`\`\``);
                }
                if (ed.aiReply) {
                    lines.push(`- **AI 处理记录**：${ed.aiReply}`);
                }
            } else {
                lines.push(`### - ${cb} Edit #${num} | ${locTag} | ${originBadge} <!-- pdfreview-edit-id:${ed.id} -->`);
                if (ed.before) {
                    lines.push(`- **Before**:`, `  \`\`\`latex`, ...ed.before.split(/\r?\n/).map((l) => `  ${l}`), `  \`\`\``);
                }
                if (ed.after) {
                    lines.push(`- **After**:`, `  \`\`\`latex`, ...ed.after.split(/\r?\n/).map((l) => `  ${l}`), `  \`\`\``);
                }
                if (ed.aiReply) {
                    lines.push(`- **AI Resolution**: ${ed.aiReply}`);
                }
            }
            lines.push(``);
        });
    }

    return lines.join("\n");
}

/**
 * Cross-language bidirectional Markdown parser: recognizes BOTH English and Chinese
 * review headings, `[ ]` / `[x]` checkboxes, `pdfreview-id` anchors, and AI resolution lines.
 */
function parseMarkdownSyncState(mdContent) {
    const byId = new Map();
    const byIndex = new Map();
    const editsById = new Map();
    const editsByIndex = new Map();
    if (!mdContent || typeof mdContent !== "string") {
        return { byId, byIndex, editsById, editsByIndex };
    }

    const lines = mdContent.split(/\r?\n/);
    const headingRe = /^##\s*-\s*\[([ xX])\]\s*(?:Comment|批注)\s*#(\d+)\b/i;
    const editHeadingRe = /^###\s*-\s*\[([ xX])\]\s*(?:Edit|直改)\s*#(\d+)\b/i;
    const idRe = /<!--\s*(?:pdfreview|apt)-id:([^\s>]+)\s*-->/;
    const editIdRe = /<!--\s*pdfreview-edit-id:([^\s>]+)\s*-->/;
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
        const em = line.match(editHeadingRe);
        if (em) {
            const resolved = em[1].toLowerCase() === "x";
            const indexNum = parseInt(em[2], 10);
            const idMatch = line.match(editIdRe);
            const id = idMatch && idMatch[1] ? idMatch[1].trim() : null;
            currentEntry = { resolved, indexNum, id, aiReply: "" };
            if (id) editsById.set(id, currentEntry);
            if (Number.isFinite(indexNum)) editsByIndex.set(indexNum, currentEntry);
            continue;
        }
        if (currentEntry) {
            const rm = line.match(replyRe);
            if (rm && rm[1]) {
                currentEntry.aiReply = rm[1].trim();
            }
        }
    }

    return { byId, byIndex, editsById, editsByIndex };
}

function applyMarkdownSyncToLatexEdits(rawEdits, mdContent) {
    const { editsById, editsByIndex } = parseMarkdownSyncState(mdContent);
    if (editsById.size === 0 && editsByIndex.size === 0) {
        return { latexEdits: Array.isArray(rawEdits) ? rawEdits : [], changed: false };
    }
    let changed = false;
    const updated = (Array.isArray(rawEdits) ? rawEdits : []).map((raw, idx) => {
        const ed = normalizeLatexEdit(raw, idx);
        const match = editsById.get(ed.id) || editsByIndex.get(idx + 1);
        if (!match) return ed;
        if (Boolean(ed.resolved) !== Boolean(match.resolved)) {
            ed.resolved = Boolean(match.resolved);
            changed = true;
        }
        if (match.aiReply && match.aiReply !== ed.aiReply) {
            ed.aiReply = match.aiReply;
            changed = true;
        }
        return ed;
    });
    return { latexEdits: updated, changed };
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
    const latexEdits = Array.isArray(options.latexEdits) ? options.latexEdits : [];
    const totalCount = normalized.length;
    const pendingCount = normalized.filter((x) => !x.resolved).length;
    const pendingEdits = latexEdits.filter((x) => !x.resolved).length;
    const customTpl = (options.customClipboardPrompt || "").trim();

    if (customTpl) {
        return customTpl
            .replace(/\{mdPath\}/g, displayMdPath)
            .replace(/\{pendingCount\}/g, String(pendingCount))
            .replace(/\{totalCount\}/g, String(totalCount));
    }

    const presetMeta = getPresetMeta(options.preset || "general", locale);
    if (isZh) {
        const editClause = pendingEdits > 0
            ? ` 此外，批注单底部还记录了 ${pendingEdits} 条我在 .tex 中直接修改的工作痕迹（未必完全正确），请一并审查语法、公式与上下文一致性：确认无误则保留并同步回复信/多版本稿后勾为 \`- [x]\`；若发现问题请先指出并给出修正建议，不要静默回退。`
            : "";
        return `请读取我刚在 PDFReview 中保存的审阅批注单 \`${displayMdPath}\`（共 ${totalCount} 条，待处理 ${pendingCount} 条），严格逐条处理${presetMeta.promptHint}：标【删除/修改/插入/定点便签/图表框选】的定位对应源文件完成修改、重编/更新 PDF，并将批注单中已完成条目的 \`- [ ]\` 勾为 \`- [x]\`；标【疑问/先讨论】的先在对话框向我解释讨论，暂不擅自改稿。${editClause}`;
    }
    const editClauseEn = pendingEdits > 0
        ? ` In addition, the bottom section logs ${pendingEdits} direct .tex edit(s) as my work trail (which may need review): please audit syntax, math, and consistency—keep & sync if sound (then check off \`- [x]\`), or flag any issues and propose fixes without silently reverting.`
        : "";
    return `Please read the PDFReview checklist \`${displayMdPath}\` (${totalCount} total, ${pendingCount} open) and address every open item${presetMeta.promptHint}: for [Delete / Modify / Insert After / Pin Note / Region Box] items, locate and update the corresponding source file(s), rebuild the PDF, and check off \`- [ ]\` to \`- [x]\` in the checklist; for [Question] items, discuss and explain in chat first without modifying source files.${editClauseEn}`;
}

module.exports = {
    normalizeAnnotation,
    normalizeLatexEdit,
    mergeLatexEditRecord,
    sortAnnotationsForDocument,
    formatPageRange,
    sanitizeStem,
    formatReviewMarkdown,
    parseMarkdownSyncState,
    applyMarkdownSyncToAnnotations,
    applyMarkdownSyncToLatexEdits,
    buildAiClipboardPrompt
};
