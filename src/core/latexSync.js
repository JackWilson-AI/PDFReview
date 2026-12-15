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

const SYSTEM_TEX_DIR_RE = /(?:^|\/)(?:texmf(?:-dist|-local|-var|-config)?|texlive|miktex|texmfs)(?:\/|$)/i;
const SYSTEM_TEX_EXT_RE = /\.(?:cls|sty|clo|cfg|fd|def|aux|toc|lof|lot|bbl|blg|out|nav|snm|vrb|idx|ind|ilg|gls|glo|acn|acr|log|fls|fdb_latexmk|pdf|png|jpe?g|eps|svg|ttf|otf|pfb|enc|map)$/i;
const USER_TEX_EXT_RE = /\.(?:tex|ltx|rnw|rtex|dtx|tikz|pgf|bib)$/i;

function isSystemTexPath(filePath) {
    const norm = String(filePath || "").replace(/\\/g, "/").trim();
    if (!norm) return true;
    if (SYSTEM_TEX_DIR_RE.test(norm)) return true;
    if (SYSTEM_TEX_EXT_RE.test(norm)) return true;
    return false;
}

function isUserTexSource(filePath) {
    const norm = String(filePath || "").replace(/\\/g, "/").trim();
    if (!norm || isSystemTexPath(norm)) return false;
    // Accept explicit TeX-like extensions or extensionless \input paths (e.g. ./sections/method)
    const base = path.posix.basename(norm);
    return USER_TEX_EXT_RE.test(norm) || !base.includes(".");
}

/**
 * Parse SyncTeX text into an indexed structure per PDF page, preserving both
 * the flat record list and the hierarchical hbox tree for exact reverse search.
 * Supports SyncTeX `=` coordinate shorthand (`-synctex=1/2/-1`), pdflatex,
 * xelatex, and lualatex.
 *
 * SyncTeX units default to scaled points (sp): 65536 sp = 1 TeX pt, 72.27 TeX pt = 72 bp (PDF pt).
 * Scaling factor: unit * (mag / 1000) / 65536 * (72 / 72.27).
 */
function parseSyncTex(rawText) {
    const inputs = new Map();
    const pages = new Map();
    const pageHboxes = new Map();
    let unit = 1;
    let magnification = 1000;
    let xOffset = 0;
    let yOffset = 0;

    if (!rawText || typeof rawText !== "string") {
        return { inputs, pages, pageHboxes, ptScale: 1 / 65536, xOffset: 0, yOffset: 0 };
    }

    const lines = rawText.split(/\r?\n/);
    let currentPage = 0;
    let currentRecords = null;
    let currentHboxes = null;
    let boxStack = [];
    let lastH = 0;
    let lastV = 0;
    let inForm = 0;

    // Matches: kind tag,line[,col]:h,v[:W,H,D|:W] where h and v may use SyncTeX '=' shorthand
    const recordRe = /^([hv\[\(\$xkgr])(\d+),(\d+)(?:,-?\d+)?:(=|-?\d+),(=|-?\d+)(?::(-?\d+),(-?\d+),(-?\d+)|:(-?\d+))?/;

    const nearestOpenHbox = () => {
        for (let k = boxStack.length - 1; k >= 0; k--) {
            if (boxStack[k].kind === "(") return boxStack[k];
        }
        return null;
    };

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
        if (c0 === "<") {
            inForm++;
            continue;
        }
        if (c0 === ">") {
            if (inForm > 0) inForm--;
            continue;
        }
        if (c0 === "{") {
            const p = parseInt(line.slice(1), 10);
            if (Number.isFinite(p) && p >= 1) {
                currentPage = p;
                if (!pages.has(currentPage)) pages.set(currentPage, []);
                if (!pageHboxes.has(currentPage)) pageHboxes.set(currentPage, []);
                currentRecords = pages.get(currentPage);
                currentHboxes = pageHboxes.get(currentPage);
                boxStack = [];
                lastH = 0;
                lastV = 0;
            }
            continue;
        }
        if (c0 === "}") {
            currentPage = 0;
            currentRecords = null;
            currentHboxes = null;
            boxStack = [];
            continue;
        }
        if (!currentRecords || inForm > 0) continue;

        if (c0 === ")") {
            for (let k = boxStack.length - 1; k >= 0; k--) {
                if (boxStack[k].kind === "(") {
                    boxStack.splice(k, 1);
                    break;
                }
            }
            continue;
        }
        if (c0 === "]") {
            for (let k = boxStack.length - 1; k >= 0; k--) {
                if (boxStack[k].kind === "[") {
                    boxStack.splice(k, 1);
                    break;
                }
            }
            continue;
        }

        const m = line.match(recordRe);
        if (!m) continue;

        const kind = m[1];
        const tag = parseInt(m[2], 10);
        const srcLine = parseInt(m[3], 10);
        const parentBox = boxStack.length > 0 ? boxStack[boxStack.length - 1] : null;
        const h = m[4] === "=" ? (parentBox ? parentBox.h : lastH) : parseInt(m[4], 10);
        const v = m[5] === "=" ? (parentBox ? parentBox.v : lastV) : parseInt(m[5], 10);
        if (!Number.isFinite(h) || !Number.isFinite(v)) continue;
        lastH = h;
        lastV = v;

        const w = m[6] !== undefined ? parseInt(m[6], 10) : (m[9] !== undefined ? parseInt(m[9], 10) : 0);
        const ht = m[7] !== undefined ? parseInt(m[7], 10) : 0;
        const dp = m[8] !== undefined ? parseInt(m[8], 10) : 0;

        if (kind === "(" || kind === "[") {
            const boxObj = {
                kind,
                tag,
                line: srcLine,
                h,
                v,
                w,
                ht,
                dp,
                depth: boxStack.length,
                children: []
            };
            boxStack.push(boxObj);
            if (kind === "(" && srcLine > 0) {
                currentHboxes.push(boxObj);
            }
            if (srcLine > 0) {
                currentRecords.push({ kind, tag, line: srcLine, h, v, w, ht, dp });
            }
            continue;
        }

        if (!Number.isFinite(srcLine) || srcLine <= 0) continue;

        const parentHbox = nearestOpenHbox();
        const effHt = ht || (parentHbox ? parentHbox.ht : 0);
        const effDp = dp || (parentHbox ? parentHbox.dp : 0);
        const rec = { kind, tag, line: srcLine, h, v, w, ht: effHt, dp: effDp };
        currentRecords.push(rec);

        if (parentHbox) {
            parentHbox.children.push(rec);
        }
    }

    const ptScale = (unit * (magnification / 1000) / 65536) * (72 / 72.27);
    return { inputs, pages, pageHboxes, ptScale, xOffset, yOffset };
}

/**
 * Compute visual bounding box [left, right, top, bottom] in PDF points for a SyncTeX record.
 * Handles leftward kern geometry (`k`: [h - w, h]) and negative widths accurately.
 */
function getSyncTexRecordBoxPt(rec, scale, xOffPt, yOffPt) {
    const rx = rec.h * scale + xOffPt;
    const ryBase = rec.v * scale + yOffPt;
    const rw = rec.w * scale;
    const rht = Math.max(6, Math.abs(rec.ht * scale));
    const rdp = Math.max(2, Math.abs(rec.dp * scale));

    let left;
    let right;
    if (rec.kind === "k") {
        // SyncTeX kern `k`: (h, v) is the right edge; width W extends leftward to (h - W)
        const xOther = rx - rw;
        left = Math.min(rx, xOther);
        right = Math.max(rx, xOther);
    } else if (rw !== 0) {
        left = Math.min(rx, rx + rw);
        right = Math.max(rx, rx + rw);
    } else {
        left = rx;
        right = rx;
    }
    return {
        left,
        right,
        top: ryBase - rht,
        bottom: ryBase + rdp,
        rx,
        ryBase
    };
}

/**
 * Given a winning line-level `(` hbox and horizontal click coordinate `tx` (PDF pt),
 * return ranked (file, line) hits among its leaf children.
 * Properly filters TeX's paragraph-terminator artifact (where the enclosing `(` hbox,
 * leading `x` node, and trailing `\parfillskip` kern/glue carry the paragraph-end
 * line number while the real interior `k`/`g`/`x` tokens carry the exact source line).
 */
function resolveChildrenInHbox(hbox, parsed, tx, scale, xOffPt, yOffPt, maxPerHbox = 4) {
    const rawChildren = Array.isArray(hbox.children) ? hbox.children : [];
    const hboxRightPt = (hbox.h + Math.max(0, hbox.w)) * scale + xOffPt;

    const mapped = [];
    for (let i = 0; i < rawChildren.length; i++) {
        const c = rawChildren[i];
        const file = parsed.inputs.get(c.tag);
        if (!file) continue;
        mapped.push({
            rec: c,
            file,
            isUser: isUserTexSource(file),
            sameAsHbox: c.tag === hbox.tag && c.line === hbox.line,
            idx: i
        });
    }

    const userMapped = mapped.filter((m) => m.isUser);
    const pool = userMapped.length > 0 ? userMapped : mapped;
    if (pool.length === 0) {
        const hboxFile = parsed.inputs.get(hbox.tag);
        if (!hboxFile) return [];
        return [{
            file: hboxFile,
            line: hbox.line,
            kind: hbox.kind,
            method: "synctex",
            isUserSource: isUserTexSource(hboxFile),
            score: 10
        }];
    }

    // Separate specific tokens (tag/line differs from hbox's paragraph-end tag)
    const specific = pool.filter((m) => !m.sameAsHbox);
    let activePool = pool;
    if (specific.length > 0) {
        const firstSpecificIdx = specific[0].idx;
        const filtered = pool.filter((m) => {
            if (!m.sameAsHbox) return true;
            // Drop leading `x` tokens before first specific token (TeX paragraph-end artifact)
            if (m.idx < firstSpecificIdx && m.rec.kind === "x") return false;
            // Drop trailing right-margin parfillskip kern/glue at right edge of hbox
            const recX = m.rec.h * scale + xOffPt;
            if ((m.rec.kind === "k" || m.rec.kind === "g") && Math.abs(recX - hboxRightPt) <= 3.5) {
                return false;
            }
            // Drop any remaining same-as-hbox `x` if no interior same-as-hbox `k`/`g` exists
            return false;
        });
        if (filtered.length > 0) {
            activePool = filtered;
        }
    }

    const scored = [];
    for (const item of activePool) {
        const box = getSyncTexRecordBoxPt(item.rec, scale, xOffPt, yOffPt);
        const clampedX = Math.max(box.left, Math.min(tx, box.right));
        const dx = Math.abs(tx - clampedX);
        const isMath = item.rec.kind === "$";
        const isSpan = item.rec.kind === "k" || item.rec.kind === "h";
        const bonus = isMath ? 0.6 : (isSpan ? 0.92 : 1.0);
        scored.push({
            file: item.file,
            line: item.rec.line,
            kind: item.rec.kind,
            method: "synctex",
            isUserSource: item.isUser,
            score: dx * bonus
        });
    }

    scored.sort((a, b) => {
        if (a.isUserSource !== b.isUserSource) return a.isUserSource ? -1 : 1;
        return a.score - b.score;
    });

    const dedup = [];
    const seen = new Set();
    for (const s of scored) {
        const k = `${s.file}::${s.line}`;
        if (seen.has(k)) continue;
        seen.add(k);
        dedup.push(s);
        if (dedup.length >= maxPerHbox) break;
    }
    return dedup;
}

/**
 * Resolve a normalized (xPct, yPct) click/selection on `pageNum` into a ranked list
 * of SyncTeX candidates (user `.tex` files strictly prioritized over `.cls`/`.sty` files).
 */
function resolveSyncTexCandidates(parsed, pageNum, xPct, yPct, pageWidthPt = 595.28, pageHeightPt = 841.89, options = {}) {
    if (!parsed || !parsed.pages) return [];
    const pNum = Number(pageNum) || 1;
    const records = parsed.pages.get(pNum);
    if (!records || records.length === 0) return [];

    const scale = parsed.ptScale || (1 / 65536);
    const xOffPt = (parsed.xOffset || 0) * scale;
    const yOffPt = (parsed.yOffset || 0) * scale;
    const tx = Number.isFinite(Number(options.pdfXPt))
        ? Number(options.pdfXPt)
        : Math.max(0, Math.min(1, Number(xPct) || 0)) * (Number(pageWidthPt) || 595.28);
    const ty = Number.isFinite(Number(options.pdfYPt))
        ? Number(options.pdfYPt)
        : Math.max(0, Math.min(1, Number(yPct) || 0)) * (Number(pageHeightPt) || 841.89);

    const maxCandidates = Number(options.maxCandidates) || 8;
    const ranked = [];
    const seenKeys = new Set();
    const pushCandidate = (cand) => {
        if (!cand || !cand.file || !cand.line) return;
        const key = `${cand.file}::${cand.line}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        ranked.push(cand);
    };

    // Phase 1: Hierarchical hbox search (accurate for real pdflatex / xelatex / lualatex SyncTeX)
    const hboxes = parsed.pageHboxes ? parsed.pageHboxes.get(pNum) : null;
    if (Array.isArray(hboxes) && hboxes.length > 0) {
        const enclosing = [];
        const nearest = [];

        for (let i = 0; i < hboxes.length; i++) {
            const hb = hboxes[i];
            if (hb.w <= 0) continue;
            const hasUserChild = hb.children.some((c) => isUserTexSource(parsed.inputs.get(c.tag)));
            const hbIsUser = isUserTexSource(parsed.inputs.get(hb.tag));
            if (!hasUserChild && !hbIsUser) continue;

            const box = getSyncTexRecordBoxPt(hb, scale, xOffPt, yOffPt);
            const widthPt = Math.max(1, box.right - box.left);
            const heightPt = Math.max(1, box.bottom - box.top);

            // Skip giant page/column outer wrappers if they have no direct leaf children
            if (heightPt > 90 && hb.children.length === 0) continue;

            const isEnclosing = tx >= box.left - 8 && tx <= box.right + 8 && ty >= box.top - 4 && ty <= box.bottom + 4;
            const clampedX = Math.max(box.left, Math.min(tx, box.right));
            const clampedY = Math.max(box.top, Math.min(ty, box.bottom));
            const edgeDist = Math.hypot(tx - clampedX, (ty - clampedY) * 2.6);

            if (isEnclosing) {
                const area = widthPt * heightPt;
                // Strongly prefer line-level hboxes with leaf children and smaller area / greater depth
                const leafPenalty = hb.children.length > 0 ? 1.0 : 2.8;
                const bigBoxPenalty = heightPt > 70 ? 6.0 : 1.0;
                const cy = (box.top + box.bottom) * 0.5;
                const score = (area * 0.008 + Math.abs(ty - cy) * 2.4 - Math.min(10, hb.depth) * 0.5) * leafPenalty * bigBoxPenalty;
                enclosing.push({ hb, score });
            } else if (edgeDist <= 140) {
                const leafPenalty = hb.children.length > 0 ? 1.0 : 2.2;
                const bigBoxPenalty = heightPt > 70 ? 4.0 : 1.0;
                nearest.push({ hb, score: edgeDist * leafPenalty * bigBoxPenalty });
            }
        }

        enclosing.sort((a, b) => a.score - b.score);
        nearest.sort((a, b) => a.score - b.score);

        const topHboxes = enclosing.length > 0 ? enclosing.slice(0, 3) : nearest.slice(0, 3);
        for (const entry of topHboxes) {
            const hits = resolveChildrenInHbox(entry.hb, parsed, tx, scale, xOffPt, yOffPt, 4);
            for (const h of hits) {
                pushCandidate(h);
                if (ranked.length >= maxCandidates) break;
            }
            if (ranked.length >= maxCandidates) break;
        }
    }

    // Phase 2: Flat record search (handles synthetic/flat SyncTeX or supplements candidates)
    const flatEnclosing = [];
    const flatNearest = [];

    for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        const file = parsed.inputs.get(rec.tag);
        if (!file) continue;

        const isUser = isUserTexSource(file);
        const box = getSyncTexRecordBoxPt(rec, scale, xOffPt, yOffPt);
        const left = box.left;
        const right = Math.max(box.right, box.left + (rec.w === 0 ? 8 : 0));
        const top = box.top;
        const bottom = box.bottom;

        const isLeaf = rec.kind === "$" || rec.kind === "x" || rec.kind === "h" || rec.kind === "k" || rec.kind === "g";
        const isMath = rec.kind === "$";
        const sourcePenalty = isUser ? 1.0 : 12.0;

        if (tx >= left - 6 && tx <= right + 6 && ty >= top - 4 && ty <= bottom + 4) {
            const area = Math.max(1, (right - left) * (bottom - top));
            const cx = (left + right) * 0.5;
            const cy = (top + bottom) * 0.5;
            const dist = Math.hypot(tx - cx, (ty - cy) * 2.2);
            const bonus = isMath ? 0.45 : (isLeaf ? 0.72 : 1.3);
            const score = (area * 0.015 + dist) * bonus * sourcePenalty;
            flatEnclosing.push({ file, line: rec.line, kind: rec.kind, method: "synctex", isUserSource: isUser, score });
        } else {
            const clampedX = Math.max(left, Math.min(tx, right));
            const clampedY = Math.max(top, Math.min(ty, bottom));
            const edgeDist = Math.hypot(tx - clampedX, (ty - clampedY) * 2.0) * (isLeaf ? 0.92 : 1.15) * sourcePenalty;
            flatNearest.push({ file, line: rec.line, kind: rec.kind, method: "synctex", isUserSource: isUser, score: edgeDist });
        }
    }

    flatEnclosing.sort((a, b) => {
        if (a.isUserSource !== b.isUserSource) return a.isUserSource ? -1 : 1;
        return a.score - b.score;
    });
    flatNearest.sort((a, b) => {
        if (a.isUserSource !== b.isUserSource) return a.isUserSource ? -1 : 1;
        return a.score - b.score;
    });

    for (const c of flatEnclosing) {
        if (ranked.length >= maxCandidates) break;
        pushCandidate(c);
    }
    for (const c of flatNearest) {
        if (ranked.length >= maxCandidates) break;
        pushCandidate(c);
    }

    // Guarantee user source files always sort ahead of system .cls/.sty files
    const userFirst = ranked.filter((c) => c.isUserSource);
    const sysRest = ranked.filter((c) => !c.isUserSource);
    return [...userFirst, ...sysRest].slice(0, maxCandidates);
}

/**
 * Resolve a normalized (xPct, yPct) click/selection on `pageNum` to the best source file & line.
 */
function resolveSyncTexLocation(parsed, pageNum, xPct, yPct, pageWidthPt = 595.28, pageHeightPt = 841.89, options = {}) {
    const candidates = resolveSyncTexCandidates(parsed, pageNum, xPct, yPct, pageWidthPt, pageHeightPt, options);
    return candidates.length > 0 ? candidates[0] : null;
}

/**
 * Strip LaTeX comments and light formatting commands for fuzzy text matching.
 */
function stripLatexForSearch(line) {
    if (!line) return "";
    // Remove unescaped % comments
    let s = line.replace(/(^|[^\\])%.*$/, "$1");
    // Unwrap common inline & structural commands while preserving inner content
    for (let pass = 0; pass < 3; pass++) {
        s = s.replace(/\\(?:textbf|textit|emph|underline|texttt|textrm|mathrm|mathbf|mathit|text|mbox|hl|color|textcolor\{[^}]*\}|section\*?|subsection\*?|subsubsection\*?|paragraph\*?|caption\*?|title|author)\{([^{}]*)\}/g, " $1 ");
    }
    s = s.replace(/\\(?:cite|citep|citet|ref|eqref|autoref|label)\*?\{[^}]*\}/g, " ");
    s = s.replace(/\\[A-Za-z]+\*?(?:\[[^\]]*\])?/g, " ");
    s = s.replace(/[{}~$^_]/g, " ");
    return s.replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeQueryText(s) {
    return String(s || "")
        .replace(/^(?:nearby\s+text\/caption|附近文本\/图注)\s*[:：]\s*/i, "")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/[“”"'`~]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

function extractSearchTokens(text, limit = 16) {
    const rawParts = normalizeQueryText(text).split(/[^a-z0-9\u3400-\u9fff]+/i).filter(Boolean);
    const out = [];
    const seen = new Set();
    const add = (tok) => {
        if (!tok || seen.has(tok)) return;
        seen.add(tok);
        out.push(tok);
    };
    for (const part of rawParts) {
        if (/[\u3400-\u9fff]/.test(part)) {
            if (part.length >= 2 && part.length <= 6) {
                add(part);
            } else if (part.length > 6) {
                // Break long Chinese phrases into overlapping 3-char & 2-char n-grams for robust matching
                for (let i = 0; i <= part.length - 3 && out.length < limit; i += 2) {
                    add(part.slice(i, i + 3));
                }
                if (part.length >= 2) add(part.slice(-3));
            }
        } else if (part.length >= 4) {
            add(part);
        }
        if (out.length >= limit) break;
    }
    return out.slice(0, limit);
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
    const uniqueTokens = extractSearchTokens(selected || regionHint, 16);
    const ctxTokens = extractSearchTokens(`${ctxBefore} ${ctxAfter}`, 16);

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
        if (selected.length >= 3 || uniqueTokens.length >= 1) {
            for (let i = 0; i < stripped.length; i++) {
                if (!stripped[i]) continue;
                const win = `${stripped[i]} ${stripped[i + 1] || ""} ${stripped[i + 2] || ""}`.trim();
                const strippedCompact = stripped[i].replace(/\s+/g, "");
                const winCompact = win.replace(/\s+/g, "");
                const selectedCompact = selected.replace(/\s+/g, "");
                let score = 0;
                if (selected.length >= 5 && (stripped[i].includes(selected) || (selectedCompact.length >= 5 && strippedCompact.includes(selectedCompact)))) {
                    score += 75 + Math.min(30, selected.length * 0.5);
                } else if (selected.length >= 5 && (win.includes(selected) || (selectedCompact.length >= 5 && winCompact.includes(selectedCompact)))) {
                    score += 60 + Math.min(30, selected.length * 0.5);
                } else if (uniqueTokens.length > 0) {
                    let hit = 0;
                    let lineHit = 0;
                    for (const tk of uniqueTokens) {
                        if (win.includes(tk) || winCompact.includes(tk)) hit++;
                        if (stripped[i].includes(tk) || strippedCompact.includes(tk)) lineHit++;
                    }
                    if (lineHit === 0) continue;
                    const minNeeded = uniqueTokens.length === 1 ? 1 : Math.min(2, uniqueTokens.length);
                    if (hit >= minNeeded) {
                        score += (hit / uniqueTokens.length) * 42 + hit * 3 + lineHit * 4;
                    }
                }
                if (score > 0 && ctxTokens.length > 0) {
                    const wider = stripped.slice(Math.max(0, i - 3), Math.min(stripped.length, i + 6)).join(" ");
                    const widerCompact = wider.replace(/\s+/g, "");
                    let ctxHit = 0;
                    for (const ct of ctxTokens) {
                        if (wider.includes(ct) || widerCompact.includes(ct)) ctxHit++;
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
    const cleaned = String(rawInputPath || "")
        .replace(/\\/g, "/")
        .replace(/\/\.\//g, "/")
        .replace(/\/{2,}/g, "/")
        .trim();
    if (!cleaned) return "";
    // Absolute Windows path (e.g. C:/foo/main.tex) or POSIX absolute path (/home/user/main.tex)
    if (/^[A-Za-z]:\//.test(cleaned) || cleaned.startsWith("/")) {
        return path.posix.normalize(cleaned);
    }
    return path.posix.normalize(path.posix.join(String(pdfDirPosix || "/").replace(/\\/g, "/"), cleaned));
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
    isSystemTexPath,
    isUserTexSource,
    parseSyncTex,
    resolveSyncTexCandidates,
    resolveSyncTexLocation,
    stripLatexForSearch,
    detectElementReference,
    resolveTexByTextAnchor,
    extractLatexBlockAtLine,
    buildUpdatedEquationBlock,
    resolveSyncTexPathPosix,
    computeCompactTexDiff
};
