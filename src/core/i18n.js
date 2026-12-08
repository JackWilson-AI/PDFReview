"use strict";

function normalizeLocale(rawLocale, vscodeLang) {
    const val = (rawLocale || "auto").toLowerCase();
    if (val === "en" || val.startsWith("en-")) return "en";
    if (val === "zh" || val.startsWith("zh-")) return "zh-CN";
    const sys = (vscodeLang || "en").toLowerCase();
    return sys.startsWith("zh") ? "zh-CN" : "en";
}

const REVIEW_PRESETS = {
    general: {
        en: {
            label: "General Document",
            rules: [
                "Locate each open (`- [ ]`) review comment in the corresponding source file(s) (`.tex`, `.md`, `.typ`, `.docx`, etc.) using its PDF page, exact excerpt, and surrounding context anchor:",
                "1. For **🔴 [Delete] / 🔵 [Modify] / 🟢 [Insert After] / 📌 [Pin Note]**: apply the revision accurately, rebuild/update the PDF, and check off `- [ ]` to `- [x]` (optionally append `- **AI Resolution**: <summary>`).",
                "2. For **🟡 [Question]**: **do NOT edit the source file yet**—explain and discuss in chat first, then wait for confirmation."
            ],
            promptHint: ""
        },
        "zh-CN": {
            label: "通用文档审阅",
            rules: [
                "请根据每条待处理（`- [ ]`）批注的【PDF 页码】、【选中原文】与【上下文锚点】，在对应的源文件（`.tex` / `.md` / `.typ` / `.docx` 等）中精准定位：",
                "1. 标有 **🔴【删除】 / 🔵【修改/替换】 / 🟢【在此后插入】 / 📌【定点便签】** 的条目：逐条完成修改并重新编译/更新 PDF，将对应条目的 `- [ ]` 勾为 `- [x]`（可选补充一行 `- **AI 处理记录**：简述修改`）；",
                "2. 标有 **🟡【疑问/先讨论】** 的条目：**严禁擅自改稿**，请先在对话框向用户解释分析并给出建议，待确认后再动源码。"
            ],
            promptHint: ""
        }
    },
    paper_response: {
        en: {
            label: "Manuscript & Response Letter",
            rules: [
                "Locate each open (`- [ ]`) comment across the manuscript and/or response letter source files using its PDF page, excerpt, and context anchor:",
                "1. For **🔴 [Delete] / 🔵 [Modify] / 🟢 [Insert After] / 📌 [Pin Note]**: revise the source cleanly; if marked-up, clean, and rebuttal quotation copies coexist, keep them strictly synchronized, rebuild the PDF, and mark `- [x]`.",
                "2. For **🟡 [Question]**: **do NOT edit the source file yet**—analyze the concern and propose options in chat first."
            ],
            promptHint: " (keep manuscript, clean version, and response-letter quotes strictly in sync)"
        },
        "zh-CN": {
            label: "论文修改稿 & 审稿回复信",
            rules: [
                "请根据每条待处理（`- [ ]`）批注的【PDF 页码】、【选中原文】与【上下文锚点】，在论文修改稿与/或审稿回复信（Response Letter）源文件中精准定位：",
                "1. 标有 **🔴【删除】 / 🔵【修改/替换】 / 🟢【在此后插入】 / 📌【定点便签】** 的条目：执行修改；若项目同时包含标色修改稿、无痕终稿及回复信引用段落，请保持内容严格同步并重编 PDF，完成后勾为 `- [x]`；",
                "2. 标有 **🟡【疑问/先讨论】** 的条目：**严禁擅自改稿**，请先在对话框分析并给出候选方案。"
            ],
            promptHint: "（若涉及标色稿、无痕稿与审稿回复信引用段落请保持严格同步）"
        }
    },
    thesis: {
        en: {
            label: "Thesis / Dissertation",
            rules: [
                "Locate each open (`- [ ]`) comment in the matching thesis chapter source files using its PDF page, excerpt, and context anchor:",
                "1. For **🔴 [Delete] / 🔵 [Modify] / 🟢 [Insert After] / 📌 [Pin Note]**: apply edits while preserving cross-chapter terminology, symbol notation, figure/table numbers, and citations, rebuild the PDF, and mark `- [x]`.",
                "2. For **🟡 [Question]**: **do NOT edit the source file yet**—discuss in chat first."
            ],
            promptHint: " (maintain terminology, notation, and numbering consistency across chapters)"
        },
        "zh-CN": {
            label: "学位大论文",
            rules: [
                "请根据每条待处理（`- [ ]`）批注的【PDF 页码】、【选中原文】与【上下文锚点】，在大论文对应章节源文件中精准定位：",
                "1. 标有 **🔴【删除】 / 🔵【修改/替换】 / 🟢【在此后插入】 / 📌【定点便签】** 的条目：完成修订并保持全文术语、符号定义、图表编号及参考文献一致，重编 PDF 后勾为 `- [x]`；",
                "2. 标有 **🟡【疑问/先讨论】** 的条目：**严禁擅自改稿**，请先向用户解释讨论后再修订。"
            ],
            promptHint: "（请在对应章节源文件中修订并保持全文术语与编号一致）"
        }
    },
    proposal: {
        en: {
            label: "Proposal / Grant / RFC",
            rules: [
                "Locate each open (`- [ ]`) comment in the proposal, grant application, or RFC source files using its PDF page, excerpt, and context anchor:",
                "1. For **🔴 [Delete] / 🔵 [Modify] / 🟢 [Insert After] / 📌 [Pin Note]**: refine wording, technical metrics, milestones, or architecture while verifying numerical/budget consistency across sections, rebuild the PDF, and mark `- [x]`.",
                "2. For **🟡 [Question]**: **do NOT edit the source file yet**—clarify trade-offs and risks in chat first."
            ],
            promptHint: " (verify consistency of metrics, milestones, and budget figures across sections)"
        },
        "zh-CN": {
            label: "项目方案 / 申请书 / RFC",
            rules: [
                "请根据每条待处理（`- [ ]`）批注的【PDF 页码】、【选中原文】与【上下文锚点】，在项目方案/申请书/技术 RFC 源文件中精准定位：",
                "1. 标有 **🔴【删除】 / 🔵【修改/替换】 / 🟢【在此后插入】 / 📌【定点便签】** 的条目：按要求优化逻辑、技术指标、进度节点或表达，并核对全文指标/预算/里程碑一致性，更新 PDF 后勾为 `- [x]`；",
                "2. 标有 **🟡【疑问/先讨论】** 的条目：**严禁擅自改稿**，请先说明分析与风险点，待确认后再改稿。"
            ],
            promptHint: "（请核对全文技术指标、预算与里程碑节点的一致性）"
        }
    }
};

const TYPE_META = {
    delete: {
        en:      { badge: "🔴 [Delete]",       short: "🔴 Delete",   defaultNote: "Delete the selected text cleanly." },
        "zh-CN": { badge: "🔴 【删除】",        short: "🔴 删除",      defaultNote: "直接删除上述选中内容。" }
    },
    modify: {
        en:      { badge: "🔵 [Modify]",       short: "🔵 Modify",   defaultNote: "Revise and improve the selected text." },
        "zh-CN": { badge: "🔵 【修改/替换】",   short: "🔵 修改",      defaultNote: "按要求修改或优化此处表达。" }
    },
    insert: {
        en:      { badge: "🟢 [Insert After]", short: "🟢 Insert",   defaultNote: "Insert additional content right after this excerpt." },
        "zh-CN": { badge: "🟢 【在此后插入】",  short: "🟢 插入",      defaultNote: "在该处原文之后补充相关内容。" }
    },
    question: {
        en:      { badge: "🟡 [Question]",     short: "🟡 Question", defaultNote: "Explain this part and discuss first (do not edit yet)." },
        "zh-CN": { badge: "🟡 【疑问/先讨论】", short: "🟡 疑问",      defaultNote: "请先向我解释此处含义与背景（暂不改稿）。" }
    },
    pin: {
        en:      { badge: "📌 [Pin Note]",     short: "📌 Pin",      defaultNote: "Review the figure, equation, table, or layout at this position." },
        "zh-CN": { badge: "📌 【定点便签】",    short: "📌 便签",      defaultNote: "请查看该位置对应的图表、公式或版式问题。" }
    }
};

function getPresetMeta(presetKey, locale) {
    const loc = normalizeLocale(locale);
    const entry = REVIEW_PRESETS[presetKey] || REVIEW_PRESETS.general;
    return entry[loc] || entry.en;
}

function getTypeMeta(kind, locale) {
    const loc = normalizeLocale(locale);
    const entry = TYPE_META[kind] || TYPE_META.modify;
    return entry[loc] || entry.en;
}

function listPresets(locale) {
    const loc = normalizeLocale(locale);
    return Object.keys(REVIEW_PRESETS).map((key) => ({
        key,
        label: (REVIEW_PRESETS[key][loc] || REVIEW_PRESETS[key].en).label
    }));
}

module.exports = {
    normalizeLocale,
    REVIEW_PRESETS,
    TYPE_META,
    getPresetMeta,
    getTypeMeta,
    listPresets
};
