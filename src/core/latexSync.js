"use strict";

const zlib = require("zlib");
const path = require("path");

/**
 * Pure Node.js SyncTeX parser + LaTeX source locator & equation block extractor.
 * Zero external dependencies; works natively on both local files and Remote-SSH workspaces.
 */

function decompressSyncTexBuffer(buffer) {
    if (!buffer || buffer.length === 0) return "";
    // Check gzip magic bytes 0x1f 0x8b
    if (buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
        return zlib.gunzipSync(buffer).toString("utf8");
    }
    return Buffer.isBuffer(buffer) ? buffer.toString("utf8") : String(buffer);
}

/**
 * Parse SyncTeX text into an indexed structure per PDF page.
 * SyncTeX units default to scaled points (sp): 65536 sp = 1 TeX pt, 72.27 TeX pt = 72 bp (PDF pt).
 * Scaling factor: unit * (mag / 1000) / 65536 * (72 / 72.27).
 */
function parseSyncTex(rawText) {
    const inputs = new Map();
    const pages = new Map();
    let unit = 1;
    let magnification = 1000;
    let xOffset = 0;
    let yOffset = 0;

    if (!rawText || typeof rawText !== "string") {
        return { inputs, pages, ptScale: 1 / 65536 };
    }

    const lines = rawText.split(/\r?\n/);
    let currentPage = 0;
    let currentRecords = null;

    // Helper: parse "tag,line[,col]:h,v[:W,H,D]"
    const recordRe = /^([hv\[\(\$xkgr])(\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+)(?::(-?\d+),(-?\d+),(-?\d+)|:(-?\d+))?/;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const c0 = line[0];

        if (c0 === "I" && line.startsWith("Input:")) {
            const firstColon = line.indexOf(":");
            const secondColon = line.indexOf(":", firstColon + 1);
            if (secondColon > firstColon) {
                const tag = parseInt(line.slice(firstColon + 1, secondColon), 10);
                const filePath = line.slice(secondColon + 1).trim();
                if (Number.isFinite(tag) && filePath) {
                    inputs.set(tag, filePath);
                }
            }
            continue;
        }
        if (c0 === "U" && line.startsWith("Unit:")) {
            const v = parseFloat(line.slice(5));
            if (Number.isFinite(v) && v > 0) unit = v;
            continue;
        }
        if (c0 === "M" && line.startsWith("Magnification:")) {
            const v = parseFloat(line.slice(14));
            if (Number.isFinite(v) && v > 0) magnification = v;
            continue;
        }
        if (c0 === "X" && line.startsWith("X Offset:")) {
            const v = parseFloat(line.slice(9));
            if (Number.isFinite(v)) xOffset = v;
            continue;
        }
        if (c0 === "Y" && line.startsWith("Y Offset:")) {
            const v = parseFloat(line.slice(9));
            if (Number.isFinite(v)) yOffset = v;
            continue;
        }
        if (c0 === "{") {
            const p = parseInt(line.slice(1), 10);
            if (Number.isFinite(p) && p >= 1) {
                currentPage = p;
                if (!pages.has(currentPage)) pages.set(currentPage, []);
                currentRecords = pages.get(currentPage);
            }
            continue;
        }
        if (c0 === "}") {
            currentPage = 0;
            currentRecords = null;
            continue;
        }
        if (!currentRecords) continue;

        const m = line.match(recordRe);
        if (!m) continue;

        const kind = m[1];
        const tag = parseInt(m[2], 10);
        const srcLine = parseInt(m[3], 10);
        if (!Number.isFinite(srcLine) || srcLine <= 0) continue;

        const h = parseInt(m[4], 10);
        const v = parseInt(m[5], 10);
        const w = m[6] !== undefined ? parseInt(m[6], 10) : (m[9] !== undefined ? parseInt(m[9], 10) : 0);
        const ht = m[7] !== undefined ? parseInt(m[7], 10) : 0;
        const dp = m[8] !== undefined ? parseInt(m[8], 10) : 0;

        currentRecords.push({ kind, tag, line: srcLine, h, v, w, ht, dp });
    }

    const ptScale = (unit * (magnification / 1000) / 65536) * (72 / 72.27);
    return { inputs, pages, ptScale, xOffset, yOffset };
}

/**
 * Resolve a normalized (xPct, yPct) click/selection on `pageNum` to a source file & line.
 */
function resolveSyncTexLocation(parsed, pageNum, xPct, yPct, pageWidthPt = 595.28, pageHeightPt = 841.89) {
    if (!parsed || !parsed.pages) return null;
    const records = parsed.pages.get(Number(pageNum) || 1);
    if (!records || records.length === 0) return null;

    const scale = parsed.ptScale || (1 / 65536);
    const xOffPt = (parsed.xOffset || 0) * scale;
    const yOffPt = (parsed.yOffset || 0) * scale;
    const tx = Math.max(0, Math.min(1, Number(xPct) || 0)) * (Number(pageWidthPt) || 595.28);
    const ty = Math.max(0, Math.min(1, Number(yPct) || 0)) * (Number(pageHeightPt) || 841.89);

    let bestEnclosing = null;
    let bestEnclosingScore = Infinity;
    let bestNearest = null;
    let bestNearestDist = Infinity;

    for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        const file = parsed.inputs.get(rec.tag);
        if (!file) continue;

        const rx = rec.h * scale + xOffPt;
        const ryBase = rec.v * scale + yOffPt;
        const rw = Math.max(0, rec.w * scale);
        const rht = Math.max(6, rec.ht * scale);
        const rdp = Math.max(2, rec.dp * scale);

        const left = rx;
        const right = rx + Math.max(rw, 10);
        const top = ryBase - rht;
        const bottom = ryBase + rdp;

        // Leaf math/hbox/kern nodes are preferred over huge outer vboxes
        const isLeaf = rec.kind === "$" || rec.kind === "x" || rec.kind === "h" || rec.kind === "k";
        const isMath = rec.kind === "$";

        if (tx >= left - 6 && tx <= right + 6 && ty >= top - 4 && ty <= bottom + 4) {
            const area = Math.max(1, (right - left) * (bottom - top));
            const cx = (left + right) * 0.5;
            const cy = (top + bottom) * 0.5;
            const dist = Math.hypot(tx - cx, (ty - cy) * 2.2);
            const bonus = isMath ? 0.45 : (isLeaf ? 0.72 : 1.3);
            const score = (area * 0.015 + dist) * bonus;
            if (score < bestEnclosingScore) {
                bestEnclosingScore = score;
                bestEnclosing = { file, line: rec.line, kind: rec.kind, method: "synctex" };
            }
        }

        const clampedX = Math.max(left, Math.min(tx, right));
        const clampedY = Math.max(top, Math.min(ty, bottom));
        const edgeDist = Math.hypot(tx - clampedX, (ty - clampedY) * 2.0) * (isLeaf ? 0.92 : 1.15);
        if (edgeDist < bestNearestDist) {
            bestNearestDist = edgeDist;
            bestNearest = { file, line: rec.line, kind: rec.kind, method: "synctex" };
        }
    }

    return bestEnclosing || bestNearest;
}

/**
 * Strip LaTeX comments and light formatting commands for fuzzy text matching.
 */
function stripLatexForSearch(line) {
    if (!line) return "";
    // Remove unescaped % comments
    let s = line.replace(/(^|[^\\])%.*$/, "$1");
    // Unwrap common inline commands while preserving inner content
    for (let pass = 0; pass < 3; pass++) {
        s = s.replace(/\\(?:textbf|textit|emph|underline|texttt|textrm|mathrm|mathbf|mathit|text|mbox|hl|color|textcolor\{[^}]*\})\{([^{}]*)\}/g, " $1 ");
    }
    s = s.replace(/\\(?:cite|citep|citet|ref|eqref|autoref|label)\*?\{[^}]*\}/g, " ");
    s = s.replace(/\\[A-Za-z]+\*?(?:\[[^\]]*\])?/g, " ");
    s = s.replace(/[{}~$^_]/g, " ");
    return s.replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeQueryText(s) {
    return String(s || "")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/[“”"'`~]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

function parseRomanOrInt(token) {
    if (!token) return null;
    const t = String(token).trim().toUpperCase();
    if (/^\d+$/.test(t)) return parseInt(t, 10);
    const romanMap = { I: 1, V: 5, X: 10, L: 50, C: 100 };
    if (!/^[IVXLC]+$/.test(t)) return null;
    let total = 0;
    for (let i = 0; i < t.length; i++) {
        const cur = romanMap[t[i]];
        const next = romanMap[t[i + 1]] || 0;
        total += cur < next ? -cur : cur;
    }
    return total > 0 ? total : null;
}

/**
 * Detect figure / table / equation number references from text or caption snippet.
 */
function detectElementReference(text) {
    const s = String(text || "");
    const figMatch = s.match(/(?:Fig(?:ure)?\.?\s*|图\s*)(\d+|[IVXLC]+)/i);
    if (figMatch) {
        return { elementType: "figure", ordinal: parseRomanOrInt(figMatch[1]), label: figMatch[0].trim() };
    }
    const tabMatch = s.match(/(?:Table\.?\s*|Tab\.?\s*|表\s*)(\d+|[IVXLC]+)/i);
    if (tabMatch) {
        return { elementType: "table", ordinal: parseRomanOrInt(tabMatch[1]), label: tabMatch[0].trim() };
    }
    const eqMatch = s.match(/(?:Eq(?:uation)?\.?\s*\(?|式\s*\(?|\()(\d+)\)?/i);
    if (eqMatch && /(?:Eq|Equation|式|\(\d+\))/i.test(eqMatch[0])) {
        return { elementType: "equation", ordinal: parseInt(eqMatch[1], 10), label: `Eq. (${eqMatch[1]})` };
    }
    return null;
}

/**
 * Fallback LaTeX locator when `.synctex.gz` is absent:
 * scans candidate `.tex` files using element ordinal/caption matching or fuzzy text + context anchors.
 * `texFiles`: Array<{ path: string, content: string }>
 */
function resolveTexByTextAnchor(texFiles, query = {}) {
    if (!Array.isArray(texFiles) || texFiles.length === 0) return null;

    const selected = normalizeQueryText(query.selectedText);
    const ctxBefore = normalizeQueryText(query.contextBefore);
    const ctxAfter = normalizeQueryText(query.contextAfter);
    const regionHint = String(query.regionLabel || query.contextBefore || query.selectedText || "");
    const elRef = query.elementType && ["figure", "table", "equation"].includes(query.elementType)
        ? (detectElementReference(regionHint) || { elementType: query.elementType, ordinal: null, label: query.regionLabel || "" })
        : detectElementReference(regionHint);

    // 1. Direct text-anchor search across stripped TeX lines (with 3-line rolling window)
    let bestMatch = null;
    let bestScore = 0;

    const searchTerms = [];
    if (selected.length >= 4) searchTerms.push({ text: selected, weight: 10 });
    // Also extract distinct meaningful words (>= 4 chars or CJK chunks >= 2 chars)
    const tokens = (selected || normalizeQueryText(regionHint))
        .split(/[^a-z0-9\u3400-\u9fff]+/i)
        .filter((w) => (/[\u3400-\u9fff]/.test(w) ? w.length >= 2 : w.length >= 4));
    const uniqueTokens = Array.from(new Set(tokens)).slice(0, 14);
    const ctxTokens = Array.from(new Set(
        `${ctxBefore} ${ctxAfter}`
            .split(/[^a-z0-9\u3400-\u9fff]+/i)
            .filter((w) => (/[\u3400-\u9fff]/.test(w) ? w.length >= 2 : w.length >= 4))
    )).slice(0, 16);

    for (const fileObj of texFiles) {
        if (!fileObj || typeof fileObj.content !== "string") continue;
        const lines = fileObj.content.split(/\r?\n/);
        const stripped = lines.map(stripLatexForSearch);

        // 1a. Element-specific environment search (figure / table / equation)
        if (elRef && elRef.elementType) {
            const envRe = elRef.elementType === "figure"
                ? /\\begin\{figure\*?\}/
                : elRef.elementType === "table"
                    ? /\\begin\{table\*?\}/
                    : /\\begin\{(equation|align|gather|multline)\*?\}/;
            let seenCount = 0;
            for (let i = 0; i < lines.length; i++) {
                if (envRe.test(lines[i])) {
                    seenCount++;
                    const blockSlice = lines.slice(i, Math.min(lines.length, i + 40)).join("\n");
                    const blockClean = stripLatexForSearch(blockSlice);
                    let score = 12;
                    if (elRef.ordinal && seenCount === elRef.ordinal) score += 35;
                    for (const tk of uniqueTokens) {
                        if (blockClean.includes(tk)) score += 6;
                    }
                    if (score > bestScore) {
                        bestScore = score;
                        bestMatch = { file: fileObj.path, line: i + 1, method: "text-anchor" };
                    }
                }
            }
        }

        // 1b. Rolling 3-line window text match (preferring the exact line where match begins)
        if (selected.length >= 4 || uniqueTokens.length >= 2) {
            for (let i = 0; i < stripped.length; i++) {
                if (!stripped[i]) continue;
                const win = `${stripped[i]} ${stripped[i + 1] || ""} ${stripped[i + 2] || ""}`.trim();
                let score = 0;
                if (selected.length >= 6 && stripped[i].includes(selected)) {
                    score += 75 + Math.min(30, selected.length * 0.5);
                } else if (selected.length >= 6 && win.includes(selected)) {
                    score += 60 + Math.min(30, selected.length * 0.5);
                } else {
                    let hit = 0;
                    let lineHit = 0;
                    for (const tk of uniqueTokens) {
                        if (win.includes(tk)) hit++;
                        if (stripped[i].includes(tk)) lineHit++;
                    }
                    if (lineHit === 0) continue;
                    if (uniqueTokens.length > 0 && hit >= Math.min(2, uniqueTokens.length)) {
                        score += (hit / uniqueTokens.length) * 42 + hit * 3 + lineHit * 4;
                    }
                }
                if (score > 0 && ctxTokens.length > 0) {
                    const wider = stripped.slice(Math.max(0, i - 3), Math.min(stripped.length, i + 6)).join(" ");
                    let ctxHit = 0;
                    for (const ct of ctxTokens) {
                        if (wider.includes(ct)) ctxHit++;
                    }
                    score += ctxHit * 4;
                }
                if (score > bestScore) {
                    bestScore = score;
                    bestMatch = { file: fileObj.path, line: i + 1, method: "text-anchor" };
                }
            }
        }
    }

    if (bestMatch && bestScore >= 18) {
        return bestMatch;
    }
    return null;
}

/**
 * Inspect lines around `lineNum` (1-based) in a `.tex` document to extract the surrounding
 * equation, figure, table, or paragraph block cleanly.
 */
function extractLatexBlockAtLine(texContent, lineNum) {
    if (typeof texContent !== "string" || !texContent) return null;
    const lines = texContent.split(/\r?\n/);
    const idx = Math.max(0, Math.min(lines.length - 1, (Number(lineNum) || 1) - 1));

    const mathEnvs = ["equation", "equation*", "align", "align*", "gather", "gather*", "multline", "multline*", "eqnarray", "eqnarray*", "flalign", "flalign*"];

    // Helper: search outward within +/- radius for \begin{env} ... \end{env}
    const findEnvironment = (envNames, radius = 35) => {
        const minI = Math.max(0, idx - radius);
        const maxI = Math.min(lines.length - 1, idx + radius);
        const beginRe = new RegExp(`\\\\begin\\{(${envNames.map((n) => n.replace("*", "\\*")).join("|")})\\}`);

        // First search upward from idx (including idx) for nearest unclosed \begin
        for (let start = idx; start >= minI; start--) {
            const bm = lines[start].match(beginRe);
            if (!bm) continue;
            const envName = bm[1];
            const endRe = new RegExp(`\\\\end\\{${envName.replace("*", "\\*")}\\}`);
            for (let end = start; end <= maxI; end++) {
                if (endRe.test(lines[end])) {
                    if (end >= idx) {
                        return { envName, start, end };
                    }
                    break;
                }
            }
        }
        // Also check 3 lines downward in case SyncTeX landed on the preceding intro sentence
        for (let start = idx + 1; start <= Math.min(lines.length - 1, idx + 4); start++) {
            const bm = lines[start].match(beginRe);
            if (!bm) continue;
            const envName = bm[1];
            const endRe = new RegExp(`\\\\end\\{${envName.replace("*", "\\*")}\\}`);
            for (let end = start; end <= Math.min(lines.length - 1, start + 35); end++) {
                if (endRe.test(lines[end])) {
                    return { envName, start, end };
                }
            }
        }
        return null;
    };

    // 1. Check display math environment (\begin{equation}...)
    const eqEnv = findEnvironment(mathEnvs, 25);
    if (eqEnv) {
        const rawBlock = lines.slice(eqEnv.start, eqEnv.end + 1).join("\n");
        const beginTag = `\\begin{${eqEnv.envName}}`;
        const endTag = `\\end{${eqEnv.envName}}`;
        const bPos = rawBlock.indexOf(beginTag);
        const ePos = rawBlock.lastIndexOf(endTag);
        const body = rawBlock.slice(bPos + beginTag.length, ePos);
        const labelMatch = body.match(/\\label\{([^}]+)\}/);
        const label = labelMatch ? labelMatch[1] : "";
        const innerLatex = body
            .replace(/\\label\{[^}]+\}/g, "")
            .replace(/^\s*\n|\n\s*$/g, "")
            .trim();

        return {
            kind: "equation",
            envName: eqEnv.envName,
            startLine: eqEnv.start + 1,
            endLine: eqEnv.end + 1,
            rawBlock,
            innerLatex,
            label,
            assetPath: ""
        };
    }

    // 2. Check \[ ... \] or $$ ... $$ display math around idx
    for (let start = idx; start >= Math.max(0, idx - 12); start--) {
        if (/\\\[/.test(lines[start]) || /\$\$/.test(lines[start])) {
            const isBracket = /\\\[/.test(lines[start]);
            const endRe = isBracket ? /\\\]/ : /\$\$/;
            for (let end = start; end <= Math.min(lines.length - 1, start + 18); end++) {
                const sameLineTwoDollars = !isBracket && end === start && (lines[start].match(/\$\$/g) || []).length >= 2;
                if (sameLineTwoDollars || (end > start && endRe.test(lines[end])) || (isBracket && end === start && endRe.test(lines[start]))) {
                    if (end >= idx) {
                        const rawBlock = lines.slice(start, end + 1).join("\n");
                        const openTok = isBracket ? "\\[" : "$$";
                        const closeTok = isBracket ? "\\]" : "$$";
                        const bPos = rawBlock.indexOf(openTok);
                        const ePos = rawBlock.lastIndexOf(closeTok);
                        const body = rawBlock.slice(bPos + openTok.length, ePos);
                        const labelMatch = body.match(/\\label\{([^}]+)\}/);
                        return {
                            kind: "equation",
                            envName: isBracket ? "bracket" : "dollars",
                            startLine: start + 1,
                            endLine: end + 1,
                            rawBlock,
                            innerLatex: body.replace(/\\label\{[^}]+\}/g, "").trim(),
                            label: labelMatch ? labelMatch[1] : "",
                            assetPath: ""
                        };
                    }
                    break;
                }
            }
        }
    }

    // 3. Check inline $ ... $ on the exact line
    const inlineMatch = lines[idx].match(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/);
    if (inlineMatch && inlineMatch[1] && inlineMatch[1].trim().length >= 2) {
        return {
            kind: "equation",
            envName: "inline",
            startLine: idx + 1,
            endLine: idx + 1,
            rawBlock: lines[idx],
            innerLatex: inlineMatch[1].trim(),
            inlineFullMatch: inlineMatch[0],
            label: "",
            assetPath: ""
        };
    }

    // 4. Check figure or table environment
    const figEnv = findEnvironment(["figure", "figure*", "wrapfigure", "subfigure"], 45);
    if (figEnv) {
        const rawBlock = lines.slice(figEnv.start, figEnv.end + 1).join("\n");
        const incMatch = rawBlock.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/);
        const labelMatch = rawBlock.match(/\\label\{([^}]+)\}/);
        return {
            kind: "figure",
            envName: figEnv.envName,
            startLine: figEnv.start + 1,
            endLine: figEnv.end + 1,
            rawBlock,
            innerLatex: "",
            label: labelMatch ? labelMatch[1] : "",
            assetPath: incMatch ? incMatch[1].trim() : ""
        };
    }

    const tabEnv = findEnvironment(["table", "table*", "longtable", "tabular", "tabularx"], 45);
    if (tabEnv) {
        const rawBlock = lines.slice(tabEnv.start, tabEnv.end + 1).join("\n");
        const labelMatch = rawBlock.match(/\\label\{([^}]+)\}/);
        return {
            kind: "table",
            envName: tabEnv.envName,
            startLine: tabEnv.start + 1,
            endLine: tabEnv.end + 1,
            rawBlock,
            innerLatex: "",
            label: labelMatch ? labelMatch[1] : "",
            assetPath: ""
        };
    }

    // 5. Fallback paragraph block
    let pStart = idx;
    let pEnd = idx;
    while (pStart > 0 && lines[pStart - 1].trim() !== "") pStart--;
    while (pEnd < lines.length - 1 && lines[pEnd + 1].trim() !== "") pEnd++;
    return {
        kind: "paragraph",
        envName: "",
        startLine: pStart + 1,
        endLine: pEnd + 1,
        rawBlock: lines.slice(pStart, pEnd + 1).join("\n"),
        innerLatex: "",
        label: "",
        assetPath: ""
    };
}

/**
 * Build the replacement snippet for an equation block while preserving `\begin{...}`,
 * indentation, and `\label{...}`.
 */
function buildUpdatedEquationBlock(blockInfo, newInnerLatex) {
    const cleanLatex = String(newInnerLatex || "").trim();
    if (!blockInfo || !cleanLatex) return null;

    if (blockInfo.envName === "inline" && blockInfo.rawBlock && blockInfo.inlineFullMatch) {
        return blockInfo.rawBlock.replace(blockInfo.inlineFullMatch, `$${cleanLatex}$`);
    }

    const rawLines = String(blockInfo.rawBlock || "").split(/\r?\n/);
    const indentMatch = (rawLines[0] || "").match(/^(\s*)/);
    const indent = indentMatch ? indentMatch[1] : "";
    const innerIndent = indent + "  ";

    if (blockInfo.envName === "bracket") {
        const labelPart = blockInfo.label ? `\n${innerIndent}\\label{${blockInfo.label}}` : "";
        return `${indent}\\[\n${innerIndent}${cleanLatex}${labelPart}\n${indent}\\]`;
    }
    if (blockInfo.envName === "dollars") {
        const labelPart = blockInfo.label ? `\n${innerIndent}\\label{${blockInfo.label}}` : "";
        return `${indent}$$\n${innerIndent}${cleanLatex}${labelPart}\n${indent}$$`;
    }
    if (blockInfo.envName) {
        const labelPart = blockInfo.label ? `\n${innerIndent}\\label{${blockInfo.label}}` : "";
        return `${indent}\\begin{${blockInfo.envName}}\n${innerIndent}${cleanLatex}${labelPart}\n${indent}\\end{${blockInfo.envName}}`;
    }
    return `${indent}\\begin{equation}\n${innerIndent}${cleanLatex}\n${indent}\\end{equation}`;
}

/**
 * Normalize a SyncTeX Input path relative to the directory containing the PDF.
 */
function resolveSyncTexPathPosix(pdfDirPosix, rawInputPath) {
    const cleaned = String(rawInputPath || "").replace(/\\/g, "/").replace(/\/\.\//g, "/");
    if (!cleaned) return "";
    // Absolute Windows path (e.g. C:/foo/main.tex) or POSIX absolute path (/home/user/main.tex)
    if (/^[A-Za-z]:\//.test(cleaned) || cleaned.startsWith("/")) {
        return path.posix.normalize(cleaned);
    }
    return path.posix.normalize(path.posix.join(pdfDirPosix.replace(/\\/g, "/"), cleaned));
}

function truncateSnippet(lines, maxLines = 8, maxChars = 420) {
    if (!Array.isArray(lines) || lines.length === 0) return "";
    const sliced = lines.slice(0, maxLines);
    let out = sliced.join("\n").trim();
    if (lines.length > maxLines) out += "\n…";
    if (out.length > maxChars) out = out.slice(0, maxChars - 1) + "…";
    return out;
}

/**
 * Compute compact line-level hunks between baseline `beforeText` and updated `afterText`.
 * Trims unchanged prefix/suffix in O(N) then runs exact LCS on narrow middle slices so
 * real-world LaTeX saves produce minimal, clean before/after hunks.
 */
function computeCompactTexDiff(beforeText, afterText, options = {}) {
    const maxHunks = Number(options.maxHunks) || 6;
    const bNorm = String(beforeText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const aNorm = String(afterText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    if (bNorm === aNorm) return [];

    const bLines = bNorm.split("\n");
    const aLines = aNorm.split("\n");

    let prefix = 0;
    const minLen = Math.min(bLines.length, aLines.length);
    while (prefix < minLen && bLines[prefix] === aLines[prefix]) prefix++;

    let bEnd = bLines.length - 1;
    let aEnd = aLines.length - 1;
    while (bEnd >= prefix && aEnd >= prefix && bLines[bEnd] === aLines[aEnd]) {
        bEnd--;
        aEnd--;
    }

    const bMid = bLines.slice(prefix, bEnd + 1);
    const aMid = aLines.slice(prefix, aEnd + 1);

    // Build edit ops on the narrow changed middle slice
    const ops = [];
    if (bMid.length * aMid.length <= 220000 && bMid.length > 0 && aMid.length > 0) {
        const m = bMid.length;
        const n = aMid.length;
        const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
        for (let i = m - 1; i >= 0; i--) {
            for (let j = n - 1; j >= 0; j--) {
                if (bMid[i] === aMid[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
                else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
            }
        }
        let i = 0;
        let j = 0;
        while (i < m || j < n) {
            if (i < m && j < n && bMid[i] === aMid[j]) {
                ops.push({ type: "eq", bIdx: prefix + i, aIdx: prefix + j, text: aMid[j] });
                i++;
                j++;
            } else if (i < m && (j === n || dp[i + 1][j] >= dp[i][j + 1])) {
                ops.push({ type: "del", bIdx: prefix + i, aIdx: prefix + j, text: bMid[i] });
                i++;
            } else {
                ops.push({ type: "add", bIdx: prefix + i, aIdx: prefix + j, text: aMid[j] });
                j++;
            }
        }
    } else {
        for (let i = 0; i < bMid.length; i++) ops.push({ type: "del", bIdx: prefix + i, aIdx: prefix, text: bMid[i] });
        for (let j = 0; j < aMid.length; j++) ops.push({ type: "add", bIdx: prefix + bMid.length, aIdx: prefix + j, text: aMid[j] });
    }

    // Group non-eq ops (bridging tiny 1-2 line unchanged gaps inside the same edit block)
    const rawHunks = [];
    let cur = null;
    let eqGap = [];

    const flushCur = () => {
        if (!cur) return;
        rawHunks.push(cur);
        cur = null;
        eqGap = [];
    };

    for (const op of ops) {
        if (op.type === "eq") {
            if (cur) {
                eqGap.push(op);
                if (eqGap.length > 2) flushCur();
            }
            continue;
        }
        if (!cur) {
            cur = {
                startLine: op.aIdx + 1,
                endLine: op.aIdx + 1,
                beforeLines: [],
                afterLines: []
            };
        } else if (eqGap.length > 0) {
            for (const g of eqGap) {
                cur.beforeLines.push(g.text);
                cur.afterLines.push(g.text);
                cur.endLine = Math.max(cur.endLine, g.aIdx + 1);
            }
            eqGap = [];
        }
        if (op.type === "del") {
            cur.beforeLines.push(op.text);
        } else {
            cur.afterLines.push(op.text);
            cur.endLine = Math.max(cur.endLine, op.aIdx + 1);
        }
    }
    flushCur();

    return rawHunks.slice(0, maxHunks).map((h) => ({
        startLine: h.startLine,
        endLine: Math.max(h.startLine, h.endLine),
        before: truncateSnippet(h.beforeLines),
        after: truncateSnippet(h.afterLines)
    })).filter((h) => h.before !== h.after);
}

module.exports = {
    decompressSyncTexBuffer,
    parseSyncTex,
    resolveSyncTexLocation,
    stripLatexForSearch,
    detectElementReference,
    resolveTexByTextAnchor,
    extractLatexBlockAtLine,
    buildUpdatedEquationBlock,
    resolveSyncTexPathPosix,
    computeCompactTexDiff
};
