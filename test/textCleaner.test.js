"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
    cleanPdfText,
    analyzeTextLanguage,
    resolveEffectiveTargetLang,
    shouldAutoTranslate,
    getLangDisplayName
} = require("../src/core/textCleaner");

test("cleanPdfText normalizes LaTeX ligatures and rejoins hyphenated breaks", () => {
    const raw = "Ef\uFB01cient algo-\nrithms for in\uFB02uence  maximi-\n zation.";
    assert.equal(cleanPdfText(raw), "Efficient algorithms for influence maximization.");
});

test("cleanPdfText strips spurious CJK inter-character and punctuation spaces", () => {
    const raw = "本 项 目 方 案 拟 在\n第 二 阶 段 完 成 验 证 ， 并 提 交 报 告 。";
    assert.equal(cleanPdfText(raw), "本项目方案拟在第二阶段完成验证，并提交报告。");
});

test("resolveEffectiveTargetLang adapts auto to UI locale", () => {
    assert.equal(resolveEffectiveTargetLang("auto", "zh-CN"), "zh-CN");
    assert.equal(resolveEffectiveTargetLang("auto", "en"), "en");
    assert.equal(resolveEffectiveTargetLang("ja", "en"), "ja");
});

test("shouldAutoTranslate skips same-language selections and suggests reverse translation", () => {
    const zh = shouldAutoTranslate("本项目技术路线与核心指标", "zh-CN");
    assert.equal(zh.auto, false);
    assert.equal(zh.reason, "already-target-zh");
    assert.equal(zh.suggestedTargetLang, "en");

    const en = shouldAutoTranslate("We address Reviewer #2 in Section 4.", "zh-CN");
    assert.equal(en.auto, true);
    assert.equal(en.suggestedTargetLang, "zh-CN");

    const sym = shouldAutoTranslate("(3.14) >= 0.05", "zh-CN");
    assert.equal(sym.auto, false);
    assert.equal(sym.reason, "symbol");
    assert.equal(analyzeTextLanguage("12345").dominant, "symbol");
});

test("getLangDisplayName localizes target language names", () => {
    assert.equal(getLangDisplayName("zh-CN", "zh-CN"), "简体中文");
    assert.equal(getLangDisplayName("zh-CN", "en"), "Simplified Chinese");
    assert.equal(getLangDisplayName("en", "zh-CN"), "英文");
});
