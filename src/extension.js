"use strict";

const vscode = require("vscode");
const { PdfReviewProvider } = require("./pdfProvider");
const { normalizeLocale } = require("./core/i18n");

function getCurrentLocale() {
    const cfg = vscode.workspace.getConfiguration("pdfreview");
    return normalizeLocale(cfg.get("locale"), vscode.env.language);
}

async function bindAsDefaultPdfViewer() {
    const wbCfg = vscode.workspace.getConfiguration("workbench");
    const cur = Object.assign({}, wbCfg.get("editorAssociations") || {});
    cur["*.pdf"] = PdfReviewProvider.viewType;
    await wbCfg.update("editorAssociations", cur, vscode.ConfigurationTarget.Global);
    const isZh = getCurrentLocale() === "zh-CN";
    vscode.window.showInformationMessage(
        isZh
            ? "已将【PDFReview】设为默认 PDF 阅读器！"
            : "PDFReview is now set as your default PDF viewer."
    );
}

function activate(context) {
    const extensionRoot = vscode.Uri.file(context.extensionPath);
    const provider = new PdfReviewProvider(extensionRoot, context);

    context.subscriptions.push(
        vscode.window.registerCustomEditorProvider(PdfReviewProvider.viewType, provider, {
            webviewOptions: {
                enableFindWidget: false,
                retainContextWhenHidden: true
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("pdfreview.setDefaultViewer", async () => {
            await bindAsDefaultPdfViewer();
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("pdfreview.openSettings", () => {
            vscode.commands.executeCommand("workbench.action.openSettings", "@ext:xd11012202.pdfreview-ai");
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("pdfreview.openReviewMarkdown", async () => {
            const active = provider.activePreview;
            if (!active) {
                const isZh = getCurrentLocale() === "zh-CN";
                vscode.window.showInformationMessage(
                    isZh
                        ? "请先打开一个 PDF 标签页，再执行“打开当前 PDF 审阅批注单”。"
                        : "Open a PDF in PDFReview first to view its .review.md checklist."
                );
                return;
            }
            await active.openReviewMarkdownDocument();
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("pdfreview.openLatexSplit", async () => {
            const active = provider.activePreview;
            if (!active) {
                const isZh = getCurrentLocale() === "zh-CN";
                vscode.window.showInformationMessage(
                    isZh
                        ? "请先打开一个 PDF 标签页，再开启 LaTeX 双栏分屏模式。"
                        : "Open a PDF in PDFReview first to open LaTeX split mode."
                );
                return;
            }
            await active.openLatexSplitMode({ allowMainFallback: true });
        })
    );

    // Non-intrusive first-install prompt
    const promptFlag = "pdfreview.promptedDefaultPdf.v01";
    if (!context.globalState.get(promptFlag)) {
        context.globalState.update(promptFlag, true);
        try {
            const wbCfg = vscode.workspace.getConfiguration("workbench");
            const cur = wbCfg.get("editorAssociations") || {};
            if (cur["*.pdf"] !== PdfReviewProvider.viewType) {
                const isZh = getCurrentLocale() === "zh-CN";
                const msg = isZh
                    ? "是否将【PDFReview】设为默认 PDF 阅读器？"
                    : "Set PDFReview as your default PDF viewer?";
                const yesBtn = isZh ? "设为默认" : "Set as Default";
                const noBtn = isZh ? "暂不" : "Not Now";
                vscode.window.showInformationMessage(msg, yesBtn, noBtn).then((choice) => {
                    if (choice === yesBtn) {
                        bindAsDefaultPdfViewer();
                    }
                });
            }
        } catch (_) {}
    }
}

function deactivate() {}

module.exports = { activate, deactivate };
