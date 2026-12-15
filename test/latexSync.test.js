"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("zlib");
const {
    decompressSyncTexBuffer,
    isSystemTexPath,
    isUserTexSource,
    parseSyncTex,
    resolveSyncTexCandidates,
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

test("SyncTeX handles '=' coordinate shorthand, leftward kerns, and TeX paragraph-end tag artifacts", () => {
    const sp = (pt) => Math.round(pt * 65536 * (72.27 / 72));
    // Simulates real pdflatex/xelatex output:
    // - Line 1 hbox carries paragraph-end tag (1,19) from main.tex after \input{sections/method.tex}
    // - Leading x1,19 is paragraph-end artifact; interior k10,9 / x10,9 / g10,9 use '=' shorthand
    // - Line 2 is XeLaTeX-style (only g and trailing parfillskip k)
    const synctexSample = [
        "SyncTeX Version:1",
        "Input:1:./main.tex",
        "Input:2:d:/LaTeX/texlive/2024/texmf-dist/tex/latex/base/article.cls",
        "Input:10:./sections/method.tex",
        "Magnification:1000",
        "Unit:1",
        "X Offset:0",
        "Y Offset:0",
        "Content:",
        "{1",
        `(1,19:${sp(72)},${sp(520)}:${sp(228)},${sp(8)},${sp(2)}`,
        `x1,19:${sp(90)},=`,
        `k10,9:${sp(98)},=:${sp(8)}`,
        `x10,9:${sp(130)},=`,
        `k10,9:${sp(138)},=:${sp(8)}`,
        `x10,9:${sp(290)},=`,
        `k1,19:${sp(300)},=:${sp(10)}`,
        ")",
        `(1,12:=,${sp(314)}:${sp(228)},${sp(8)},${sp(2)}`,
        `g1,11:${sp(114)},=`,
        `g1,11:${sp(134)},=`,
        `g1,11:${sp(154)},=`,
        `k1,12:${sp(300)},=:${sp(88)}`,
        `g1,12:=,=`,
        ")",
        "}"
    ].join("\n");

    const parsed = parseSyncTex(synctexSample);

    // Click near the first word of line 9 in method.tex (where leading x1,19 sits!)
    const hit1 = resolveSyncTexLocation(parsed, 1, 91 / 612, 518 / 792, 612, 792);
    assert.ok(hit1);
    assert.equal(hit1.file, "./sections/method.tex");
    assert.equal(hit1.line, 9);

    // Click on XeLaTeX-style glue-only line (must resolve main.tex:11, NOT paragraph-end line 12)
    const hit2 = resolveSyncTexLocation(parsed, 1, 120 / 612, 312 / 792, 612, 792);
    assert.ok(hit2);
    assert.equal(hit2.file, "./main.tex");
    assert.equal(hit2.line, 11);
});

test("SyncTeX prioritizes user .tex files over system .cls/.sty/.aux files", () => {
    const sp = (pt) => Math.round(pt * 65536 * (72.27 / 72));
    assert.equal(isSystemTexPath("d:/LaTeX/texlive/2024/texmf-dist/tex/latex/base/article.cls"), true);
    assert.equal(isSystemTexPath("./IEEEtran.cls"), true);
    assert.equal(isSystemTexPath("./main.aux"), true);
    assert.equal(isUserTexSource("./sections/intro.tex"), true);
    assert.equal(isUserTexSource("./sections/method"), true);
    assert.equal(isUserTexSource("./IEEEtran.cls"), false);

    const synctexSample = [
        "SyncTeX Version:1",
        "Input:1:./main.tex",
        "Input:2:/usr/local/texlive/2024/texmf-dist/tex/latex/IEEEtran/IEEEtran.cls",
        "Magnification:1000",
        "Unit:1",
        "X Offset:0",
        "Y Offset:0",
        "Content:",
        "{1",
        `(2,1200:${sp(72)},${sp(200)}:${sp(220)},${sp(12)},${sp(3)}`,
        `x2,1205:${sp(100)},=`,
        `x1,24:${sp(115)},=`,
        `x2,1206:${sp(120)},=`,
        ")",
        "}"
    ].join("\n");

    const parsed = parseSyncTex(synctexSample);
    const cands = resolveSyncTexCandidates(parsed, 1, 102 / 612, 198 / 792, 612, 792);
    assert.ok(cands.length > 0);
    assert.equal(cands[0].file, "./main.tex");
    assert.equal(cands[0].line, 24);
});

test("resolveTexByTextAnchor matches Chinese sentences, section headers, and strips Nearby prefix", () => {
    const texFiles = [
        {
            path: "/paper/ch2.tex",
            content: [
                "\\section{基于时空图神经网络的异常检测方法}",
                "针对工业控制系统多维时序数据的高维耦合特性，本文提出了一种自适应谱图卷积模块。",
                "该模块能够在低延迟条件下准确捕捉关键节点的瞬态波动。"
            ].join("\n")
        }
    ];

    const secHit = resolveTexByTextAnchor(texFiles, {
        selectedText: "基于时空图神经网络的异常检测方法"
    });
    assert.ok(secHit);
    assert.equal(secHit.line, 1);

    const zhHit = resolveTexByTextAnchor(texFiles, {
        selectedText: "",
        contextBefore: "附近文本/图注: 本文提出了一种自适应谱图卷积模块"
    });
    assert.ok(zhHit);
    assert.equal(zhHit.line, 2);
});
