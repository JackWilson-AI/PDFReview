"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("zlib");
const {
    decompressSyncTexBuffer,
    parseSyncTex,
    resolveSyncTexLocation,
    detectElementReference,
    resolveTexByTextAnchor,
    extractLatexBlockAtLine,
    buildUpdatedEquationBlock,
    resolveSyncTexPathPosix,
    computeCompactTexDiff
} = require("../src/core/latexSync");

test("SyncTeX parser decompresses gzip and resolves multi-file coordinates with math priority", () => {
    const sp = (pt) => Math.round(pt * 65536 * (72.27 / 72));
    const synctexSample = [
        "SyncTeX Version:1",
        "Input:1:./main.tex",
        "Input:2:./sections/method.tex",
        "Magnification:1000",
        "Unit:1",
        "X Offset:0",
        "Y Offset:0",
        "Content:",
        "{1",
        `[1,15:${sp(50)},${sp(120)}:${sp(480)},${sp(60)},${sp(20)}`,
        `h1,18:${sp(60)},${sp(110)}:${sp(220)},${sp(12)},${sp(4)}`,
        `$2,42:${sp(320)},${sp(260)}:${sp(180)},${sp(18)},${sp(6)}`,
        `h2,55:${sp(320)},${sp(420)}:${sp(210)},${sp(12)},${sp(4)}`,
        "}",
        "Postamble:"
    ].join("\n");

    const gz = zlib.gzipSync(Buffer.from(synctexSample, "utf8"));
    const decoded = decompressSyncTexBuffer(gz);
    const parsed = parseSyncTex(decoded);

    assert.equal(parsed.inputs.get(1), "./main.tex");
    assert.equal(parsed.inputs.get(2), "./sections/method.tex");

    // Click directly on equation at (x=380pt, y=255pt) on 595.28 x 841.89 page
    const eqHit = resolveSyncTexLocation(parsed, 1, 380 / 595.28, 255 / 841.89, 595.28, 841.89);
    assert.ok(eqHit);
    assert.equal(eqHit.file, "./sections/method.tex");
    assert.equal(eqHit.line, 42);
    assert.equal(eqHit.method, "synctex");

    // Click on intro text in main.tex
    const textHit = resolveSyncTexLocation(parsed, 1, 140 / 595.28, 108 / 841.89, 595.28, 841.89);
    assert.ok(textHit);
    assert.equal(textHit.file, "./main.tex");
    assert.equal(textHit.line, 18);
});

test("resolveTexByTextAnchor locates paragraphs, figures, and Roman-numeral tables without SyncTeX", () => {
    const texFiles = [
        {
            path: "/paper/main.tex",
            content: [
                "\\documentclass{IEEEtran}",
                "\\begin{document}",
                "\\section{Introduction}",
                "Extensive evaluations across three industrial testbeds demonstrate that our \\textbf{proposed model} achieves better accuracy while cutting latency.",
                "\\begin{figure}[t]",
                "  \\centering",
                "  \\includegraphics[width=0.95\\linewidth]{figs/arch.pdf}",
                "  \\caption{Overall architecture of the proposed Spectral-Temporal Graph Network.}",
                "  \\label{fig:arch}",
                "\\end{figure}",
                "\\begin{table}[t]",
                "  \\caption{F1 scores on SWaT, WADI, and SMD industrial benchmarks.}",
                "  \\label{tab:results}",
                "  \\begin{tabular}{lccc} LSTM-VAE & 87.2 & 74.5 & 6.8 \\\\ \\end{tabular}",
                "\\end{table}",
                "\\end{document}"
            ].join("\n")
        }
    ];

    const pHit = resolveTexByTextAnchor(texFiles, {
        selectedText: "achieves better accuracy",
        contextBefore: "proposed model",
        contextAfter: "while cutting latency"
    });
    assert.ok(pHit);
    assert.equal(pHit.line, 4);

    const figHit = resolveTexByTextAnchor(texFiles, {
        elementType: "figure",
        regionLabel: "Fig. 1",
        contextBefore: "Overall architecture Spectral-Temporal Graph Network"
    });
    assert.ok(figHit);
    assert.equal(figHit.line, 5);

    const tabHit = resolveTexByTextAnchor(texFiles, {
        elementType: "table",
        regionLabel: "Table I",
        contextBefore: "SWaT WADI SMD industrial benchmarks"
    });
    assert.ok(tabHit);
    assert.equal(tabHit.line, 11);

    assert.equal(detectElementReference("Table II: Complexity").ordinal, 2);
    assert.equal(detectElementReference("Fig. 3 Architecture").elementType, "figure");
    assert.equal(detectElementReference("Eq. (4)").ordinal, 4);
});

test("extractLatexBlockAtLine extracts equations, figures, tables and preserves labels on write-back", () => {
    const tex = [
        "The filtered representation obeys:",
        "  \\begin{equation}",
        "    H^{(l+1)} = \\sigma\\left(\\sum_{k=0}^{K} \\theta_k T_k(\\tilde{L}_t) H^{(l)} W_k\\right)",
        "    \\label{eq:stgn}",
        "  \\end{equation}",
        "",
        "See inline $X \\in \\mathbb{R}^{N \\times T}$ for details.",
        "",
        "\\begin{figure}[t]",
        "  \\includegraphics[width=\\linewidth]{figs/pipeline.pdf}",
        "  \\caption{Pipeline}",
        "  \\label{fig:pipe}",
        "\\end{figure}"
    ].join("\n");

    const eqBlock = extractLatexBlockAtLine(tex, 3);
    assert.equal(eqBlock.kind, "equation");
    assert.equal(eqBlock.envName, "equation");
    assert.equal(eqBlock.startLine, 2);
    assert.equal(eqBlock.endLine, 5);
    assert.equal(eqBlock.label, "eq:stgn");
    assert.match(eqBlock.innerLatex, /H\^\{\(l\+1\)\}/);
    assert.doesNotMatch(eqBlock.innerLatex, /\\label/);

    const updated = buildUpdatedEquationBlock(eqBlock, "H^{(l+1)} = \\sigma(A H^{(l)} W) + \\alpha H^{(l)}");
    assert.match(updated, /^  \\begin\{equation\}/);
    assert.match(updated, /\\alpha H\^\{\(l\)\}/);
    assert.match(updated, /\\label\{eq:stgn\}/);
    assert.match(updated, /  \\end\{equation\}$/);

    const inlineBlock = extractLatexBlockAtLine(tex, 7);
    assert.equal(inlineBlock.kind, "equation");
    assert.equal(inlineBlock.envName, "inline");
    assert.equal(inlineBlock.innerLatex, "X \\in \\mathbb{R}^{N \\times T}");
    const updatedInline = buildUpdatedEquationBlock(inlineBlock, "X \\in \\mathbb{R}^{N \\times M}");
    assert.equal(updatedInline, "See inline $X \\in \\mathbb{R}^{N \\times M}$ for details.");

    const figBlock = extractLatexBlockAtLine(tex, 10);
    assert.equal(figBlock.kind, "figure");
    assert.equal(figBlock.assetPath, "figs/pipeline.pdf");
    assert.equal(figBlock.label, "fig:pipe");
});

test("resolveSyncTexPathPosix normalizes local and Remote-SSH paths cleanly", () => {
    assert.equal(resolveSyncTexPathPosix("/home/user/paper", "./sections/sec2.tex"), "/home/user/paper/sections/sec2.tex");
    assert.equal(resolveSyncTexPathPosix("/e:/Work/Paper/build", "../main.tex"), "/e:/Work/Paper/main.tex");
    assert.equal(resolveSyncTexPathPosix("/home/user/paper", "/home/user/paper/main.tex"), "/home/user/paper/main.tex");
});

test("computeCompactTexDiff produces clean minimal hunks and returns empty on unchanged text", () => {
    const before = [
        "\\section{Method}",
        "Line 2 unchanged",
        "\\begin{equation}",
        "  y = a x + b",
        "\\end{equation}",
        "Line 6 unchanged",
        "Line 7 unchanged",
        "Line 8 unchanged",
        "Old conclusion sentence."
    ].join("\n");
    const after = [
        "\\section{Method}",
        "Line 2 unchanged",
        "\\begin{equation}",
        "  y = a x + b + \\lambda z",
        "\\end{equation}",
        "Line 6 unchanged",
        "Line 7 unchanged",
        "Line 8 unchanged",
        "New stronger conclusion sentence."
    ].join("\n");

    assert.deepEqual(computeCompactTexDiff(before, before), []);
    const hunks = computeCompactTexDiff(before, after);
    assert.equal(hunks.length, 2);
    assert.equal(hunks[0].startLine, 4);
    assert.match(hunks[0].before, /y = a x \+ b/);
    assert.match(hunks[0].after, /\\lambda z/);
    assert.equal(hunks[1].startLine, 9);
    assert.match(hunks[1].after, /New stronger conclusion/);
});
