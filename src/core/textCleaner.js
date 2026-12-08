"use strict";

/**
 * Clean raw text extracted from PDF textLayer (handles LaTeX ligatures,
 * hyphenated cross-line English breaks, and spurious CJK inter-character spaces).
 */
function cleanPdfText(raw) {
    if (!raw || typeof raw !== "string") return "";

    let s = raw
        .replace(/\uFB00/g, "ff")
        .replace(/\uFB01/g, "fi")
        .replace(/\uFB02/g, "fl")
        .replace(/\uFB03/g, "ffi")
        .replace(/\uFB04/g, "ffl")
        .replace(/\u00A0/g, " ")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n");

    // Rejoin English words split across line breaks with a hyphen
    s = s.replace(/([A-Za-z])-\s*\n\s*([a-z])/g, "$1$2");

    // Collapse line breaks between adjacent CJK characters without inserting spaces
    s = s.replace(/([\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF])\s*\n+\s*([\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF])/g, "$1$2");

    // Flatten remaining line breaks
    s = s.replace(/\s*\n+\s*/g, " ");

    // Collapse spurious single spaces inserted between CJK characters by PDF exporters
    const cjkSpaceRe = /([\u3400-\u9FFF\uF900-\uFAFF])\s+([\u3400-\u9FFF\uF900-\uFAFF])/g;
    s = s.replace(cjkSpaceRe, "$1$2").replace(cjkSpaceRe, "$1$2");

    // Remove spurious spaces adjacent to CJK punctuation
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
    if (cjkCount > 0 && latinCount === 0) {
        dominant = "cjk";
    } else if (latinCount > 0 && cjkCount === 0) {
        dominant = "latin";
    } else if (cjkCount > 0 && latinCount > 0) {
        dominant = cjkCount * 2.5 >= latinCount ? "cjk" : "latin";
    }

    return {
        dominant,
        latinCount,
        cjkCount,
        hasTranslatableText: latinCount > 0 || cjkCount > 0
    };
}

function resolveEffectiveTargetLang(configuredTargetLang, uiLocale) {
    const cfg = (configuredTargetLang || "auto").trim();
    if (!cfg || cfg.toLowerCase() === "auto") {
        return (uiLocale || "en").toLowerCase().startsWith("zh") ? "zh-CN" : "en";
    }
    return cfg;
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

function getLangDisplayName(langCode, uiLocale) {
    const c = (langCode || "zh-CN").toLowerCase();
    const isZh = (uiLocale || "en").toLowerCase().startsWith("zh");
    if (c === "zh-cn" || c === "zh-hans" || c === "zh") return isZh ? "简体中文" : "Simplified Chinese";
    if (c === "zh-tw" || c === "zh-hant") return isZh ? "繁体中文" : "Traditional Chinese";
    if (c === "en" || c.startsWith("en-")) return isZh ? "英文" : "English";
    if (c === "ja") return isZh ? "日文" : "Japanese";
    if (c === "ko") return isZh ? "韩文" : "Korean";
    if (c === "fr") return isZh ? "法文" : "French";
    if (c === "de") return isZh ? "德文" : "German";
    return langCode || (isZh ? "简体中文" : "English");
}

module.exports = {
    cleanPdfText,
    analyzeTextLanguage,
    resolveEffectiveTargetLang,
    shouldAutoTranslate,
    getLangDisplayName
};
