"use strict";

const fs = require("fs");
const path = require("path");
const vscode = require("vscode");
const { Disposable } = require("./disposable");
const { normalizeLocale, REVIEW_PRESETS, listPresets } = require("./core/i18n");
const { resolveEffectiveTargetLang } = require("./core/textCleaner");
const { translateText } = require("./core/translator");
const {
    normalizeAnnotation,
    sortAnnotationsForDocument,
    sanitizeStem,
    formatReviewMarkdown,
    applyMarkdownSyncToAnnotations,
    buildAiClipboardPrompt
} = require("./core/reviewStore");

function getUriBaseName(uri) {
    return path.posix.basename(uri.path || uri.fsPath || "document.pdf");
}

async function isDirectoryUri(uri) {
    try {
        const st = await vscode.workspace.fs.stat(uri);
        return Boolean(st && (st.type & vscode.FileType.Directory));
    } catch (_) {
        return false;
    }
}

async function fileExistsUri(uri) {
    try {
        const st = await vscode.workspace.fs.stat(uri);
        return Boolean(st && (st.type & vscode.FileType.File));
    } catch (_) {
        return false;
    }
}

async function readTextUri(uri) {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return Buffer.from(bytes).toString("utf8");
}

async function writeTextUri(uri, text) {
    await vscode.workspace.fs.writeFile(uri, Buffer.from(text, "utf8"));
}

async function isPdfCompleteUri(uri) {
    try {
        if (uri.scheme === "file") {
            const stat = fs.statSync(uri.fsPath);
            if (!stat || stat.size < 512) return false;
            const readLen = Math.min(128, stat.size);
            const buf = Buffer.alloc(readLen);
            const fd = fs.openSync(uri.fsPath, "r");
            try {
                fs.readSync(fd, buf, 0, readLen, stat.size - readLen);
            } finally {
                fs.closeSync(fd);
            }
            return buf.toString("latin1").includes("%%EOF");
        }
        const bytes = await vscode.workspace.fs.readFile(uri);
        if (!bytes || bytes.byteLength < 512) return false;
        const tailStart = Math.max(0, bytes.byteLength - 128);
        return Buffer.from(bytes.subarray(tailStart)).toString("latin1").includes("%%EOF");
    } catch (_) {
        return false;
    }
}

function escapeAttribute(value) {
    return value.toString().replace(/"/g, "&quot;");
}

function toDisplayPathUri(targetUri) {
    const folders = (vscode.workspace && Array.isArray(vscode.workspace.workspaceFolders))
        ? vscode.workspace.workspaceFolders
        : [];
    for (const wf of folders) {
        if (wf.uri.scheme === targetUri.scheme && wf.uri.authority === targetUri.authority) {
            const rootPath = wf.uri.path.replace(/\/+$/, "");
            const targetPath = targetUri.path;
            if (targetPath.toLowerCase().startsWith(rootPath.toLowerCase() + "/")) {
                return targetPath.slice(rootPath.length + 1);
            }
        }
    }
    return targetUri.scheme === "file" ? targetUri.fsPath : targetUri.path;
}

async function resolveReviewUris(pdfUri, customSaveDir) {
    const pdfDirUri = vscode.Uri.joinPath(pdfUri, "..");
    const safeBase = sanitizeStem(getUriBaseName(pdfUri));

    const makeUris = (dirUri) => ({
        dirUri,
        mdUri: vscode.Uri.joinPath(dirUri, `${safeBase}.review.md`),
        jsonUri: vscode.Uri.joinPath(dirUri, `.${safeBase}.pdfreview.json`)
    });

    const trimmed = (customSaveDir || "").trim();
    if (trimmed) {
        const cleanParts = trimmed.replace(/\\/g, "/").replace(/^\/+/, "").split("/").filter(Boolean);
        if (path.isAbsolute(trimmed) && pdfUri.scheme === "file") {
            return makeUris(vscode.Uri.file(trimmed));
        }
        if (trimmed.startsWith("/") && pdfUri.scheme !== "file") {
            return makeUris(pdfUri.with({ path: trimmed }));
        }
        return makeUris(vscode.Uri.joinPath(pdfDirUri, ...cleanParts));
    }

    const parentDirUri = vscode.Uri.joinPath(pdfDirUri, "..");
    const candidates = [
        vscode.Uri.joinPath(pdfDirUri, "_review"),
        vscode.Uri.joinPath(parentDirUri, "_review")
    ];

    const folders = (vscode.workspace && Array.isArray(vscode.workspace.workspaceFolders))
        ? vscode.workspace.workspaceFolders
        : [];
    for (const wf of folders) {
        if (wf.uri.scheme === pdfUri.scheme && wf.uri.authority === pdfUri.authority) {
            candidates.push(vscode.Uri.joinPath(wf.uri, "_review"));
        }
    }

    for (const c of candidates) {
        if (await isDirectoryUri(c)) {
            return makeUris(c);
        }
    }
    return makeUris(pdfDirUri);
}

class PdfReviewPanel extends Disposable {
    constructor(extensionRoot, resource, webviewEditor, context) {
        super();
        this.extensionRoot = extensionRoot;
        this.resource = resource;
        this.webviewEditor = webviewEditor;
        this.context = context;
        this._previewState = "Visible";
        this._reloadTimer = null;
        this._mdSyncTimer = null;
        this._retryCount = 0;
        this._activeTranslateAbort = null;
        this._currentAnnotations = [];
        this._lastWrittenMd = "";
        this._lastSelfMdWriteAt = 0;
        this._mdWatcher = null;

        const initialCfg = this._readConfig();
        const savedUiLocale = context && context.globalState ? context.globalState.get("pdfreview.uiLocaleOverride") : null;
        this._activeLocale = savedUiLocale ? normalizeLocale(savedUiLocale) : initialCfg.locale;
        this._activePreset = initialCfg.review.preset;

        const resourceRoot = vscode.Uri.joinPath(resource, "..");
        webviewEditor.webview.options = {
            enableScripts: true,
            localResourceRoots: [resourceRoot, extensionRoot]
        };

        this._register(webviewEditor.webview.onDidReceiveMessage(async (message) => {
            if (!message || !message.type) return;
            await this._handleWebviewMessage(message);
        }));

        this._register(webviewEditor.onDidChangeViewState(() => {
            this.update();
        }));

        this._register(webviewEditor.onDidDispose(() => {
            this._previewState = "Disposed";
            if (this._reloadTimer) clearTimeout(this._reloadTimer);
            if (this._mdSyncTimer) clearTimeout(this._mdSyncTimer);
            if (this._activeTranslateAbort) {
                try { this._activeTranslateAbort.abort(); } catch (_) {}
            }
            if (this._mdWatcher) {
                try { this._mdWatcher.dispose(); } catch (_) {}
                this._mdWatcher = null;
            }
        }));

        this._register(vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration("pdfreview")) {
                const cfg = this._readConfig();
                if (e.affectsConfiguration("pdfreview.locale")) {
                    this._activeLocale = cfg.locale;
                }
                this._setupMarkdownWatcher();
                if (this._previewState !== "Disposed") {
                    this.webviewEditor.webview.postMessage({
                        type: "config-updated",
                        runtimeConfig: this._buildWebviewRuntimeConfig(cfg)
                    });
                }
            }
        }));

        const pdfWatcher = this._register(vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(resourceRoot, getUriBaseName(resource))
        ));
        this._register(pdfWatcher.onDidChange(() => {
            this._retryCount = 0;
            this.scheduleSafeReload(550);
        }));
        this._register(pdfWatcher.onDidCreate(() => {
            this._retryCount = 0;
            this.scheduleSafeReload(550);
        }));
        this._register(pdfWatcher.onDidDelete(() => {
            this.webviewEditor.dispose();
        }));

        this._setupMarkdownWatcher();
        this.webviewEditor.webview.html = this.getWebviewContents();
        this.update();
    }

    _readConfig() {
        const cfg = vscode.workspace.getConfiguration("pdfreview");
        const locale = normalizeLocale(cfg.get("locale"), vscode.env.language);
        return {
            locale,
            scale: cfg.get("defaultScale") || "page-width",
            localOnlyMode: Boolean(cfg.get("privacy.localOnlyMode")),
            translation: {
                enabledByDefault: cfg.get("translation.enabledByDefault") !== false,
                targetLang: cfg.get("translation.targetLang") || "auto",
                defaultEngine: cfg.get("translation.defaultEngine") || "google",
                openai: {
                    baseUrl: cfg.get("translation.openai.baseUrl") || "",
                    apiKey: cfg.get("translation.openai.apiKey") || "",
                    model: cfg.get("translation.openai.model") || "",
                    systemPrompt: cfg.get("translation.openai.systemPrompt") || "",
                    stream: cfg.get("translation.openai.stream") !== false,
                    timeoutMs: Number(cfg.get("translation.openai.timeoutMs")) || 30000
                },
                deepl: {
                    apiKey: cfg.get("translation.deepl.apiKey") || ""
                }
            },
            review: {
                preset: cfg.get("review.preset") || "general",
                autoSave: cfg.get("review.autoSave") !== false,
                saveDir: cfg.get("review.saveDir") || "",
                sortByPage: cfg.get("review.sortByPage") !== false,
                customAiRules: cfg.get("review.customAiRules") || "",
                customClipboardPrompt: cfg.get("review.customClipboardPrompt") || ""
            }
        };
    }

    _buildWebviewRuntimeConfig(cfg) {
        const locale = this._activeLocale || cfg.locale;
        const openaiReady = Boolean((cfg.translation.openai.baseUrl || "").trim() && (cfg.translation.openai.model || "").trim());
        const deeplReady = Boolean((cfg.translation.deepl.apiKey || "").trim());
        return {
            locale,
            localOnlyMode: cfg.localOnlyMode,
            enabledByDefault: cfg.translation.enabledByDefault,
            targetLang: resolveEffectiveTargetLang(cfg.translation.targetLang, locale),
            defaultEngine: cfg.localOnlyMode ? "openai" : cfg.translation.defaultEngine,
            openaiConfigured: openaiReady,
            openaiModel: (cfg.translation.openai.model || "").trim(),
            deeplConfigured: deeplReady,
            autoSave: cfg.review.autoSave,
            preset: this._activePreset || cfg.review.preset,
            presets: listPresets(locale)
        };
    }

    async _resolveUris() {
        const cfg = this._readConfig();
        return resolveReviewUris(this.resource, cfg.review.saveDir);
    }

    async _setupMarkdownWatcher() {
        if (this._mdWatcher) {
            try { this._mdWatcher.dispose(); } catch (_) {}
            this._mdWatcher = null;
        }
        try {
            const uris = await this._resolveUris();
            if (this._previewState === "Disposed") return;
            const watcher = vscode.workspace.createFileSystemWatcher(
                new vscode.RelativePattern(uris.dirUri, getUriBaseName(uris.mdUri))
            );
            const triggerSync = () => {
                if (this._previewState === "Disposed") return;
                if (Date.now() - this._lastSelfMdWriteAt < 900) return;
                if (this._mdSyncTimer) clearTimeout(this._mdSyncTimer);
                this._mdSyncTimer = setTimeout(() => this._syncFromMarkdownFile(), 220);
            };
            watcher.onDidChange(triggerSync);
            watcher.onDidCreate(triggerSync);
            this._mdWatcher = watcher;
        } catch (_) {}
    }

    async _syncFromMarkdownFile() {
        if (this._previewState === "Disposed") return;
        try {
            const uris = await this._resolveUris();
            if (!(await fileExistsUri(uris.mdUri))) return;
            const mdText = await readTextUri(uris.mdUri);
            if (mdText === this._lastWrittenMd) return;
            if (!Array.isArray(this._currentAnnotations) || this._currentAnnotations.length === 0) return;

            const { items, changed } = applyMarkdownSyncToAnnotations(this._currentAnnotations, mdText);
            if (!changed) return;

            this._currentAnnotations = items;
            const payload = {
                schemaVersion: 1,
                pdfName: getUriBaseName(this.resource),
                pdfPath: toDisplayPathUri(this.resource),
                preset: this._activePreset,
                locale: this._activeLocale,
                updatedAt: new Date().toISOString(),
                items
            };
            await writeTextUri(uris.jsonUri, JSON.stringify(payload, null, 2));

            if (this._previewState !== "Disposed") {
                this.webviewEditor.webview.postMessage({
                    type: "sync-annotations",
                    items
                });
            }
        } catch (_) {}
    }

    async _loadSavedAnnotationsAsync() {
        const uris = await this._resolveUris();
        const pdfName = getUriBaseName(this.resource).toLowerCase();
        if (!(await fileExistsUri(uris.jsonUri))) {
            return { items: [], uris, loaded: false, preset: null };
        }
        const saved = JSON.parse(await readTextUri(uris.jsonUri));
        if (!saved || !Array.isArray(saved.items)) {
            return { items: [], uris, loaded: false, preset: null };
        }
        const savedName = (saved.pdfName || (saved.pdfPath ? path.posix.basename(String(saved.pdfPath).replace(/\\/g, "/")) : "")).toLowerCase();
        if (savedName && savedName !== pdfName) {
            return { items: [], uris, loaded: false, preset: null };
        }

        let items = saved.items.map((it, idx) => normalizeAnnotation(it, idx));
        if (await fileExistsUri(uris.mdUri)) {
            try {
                const mdText = await readTextUri(uris.mdUri);
                const synced = applyMarkdownSyncToAnnotations(items, mdText);
                items = synced.items;
            } catch (_) {}
        }

        return { items, uris, loaded: true, preset: saved.preset || null };
    }

    async _saveAnnotationsInternal(rawItems, opts = {}) {
        const cfg = this._readConfig();
        const preset = opts.preset || this._activePreset || cfg.review.preset;
        const locale = opts.locale || this._activeLocale || cfg.locale;
        this._activePreset = preset;

        const uris = await this._resolveUris();
        if (!(await isDirectoryUri(uris.dirUri))) {
            await vscode.workspace.fs.createDirectory(uris.dirUri);
        }

        const sortByPage = cfg.review.sortByPage;
        const normalized = (Array.isArray(rawItems) ? rawItems : []).map((it, idx) => normalizeAnnotation(it, idx));
        const items = sortByPage ? sortAnnotationsForDocument(normalized) : normalized;
        const displayPdf = toDisplayPathUri(this.resource);

        const payload = {
            schemaVersion: 1,
            pdfName: getUriBaseName(this.resource),
            pdfPath: displayPdf,
            preset,
            locale,
            updatedAt: new Date().toISOString(),
            items
        };
        await writeTextUri(uris.jsonUri, JSON.stringify(payload, null, 2));

        const mdContent = formatReviewMarkdown(displayPdf, items, {
            preset,
            locale,
            sortByPage,
            customAiRules: cfg.review.customAiRules
        });
        await writeTextUri(uris.mdUri, mdContent);

        this._currentAnnotations = items;
        this._lastWrittenMd = mdContent;
        this._lastSelfMdWriteAt = Date.now();
        return { uris, items, mdContent };
    }

    async openReviewMarkdownDocument() {
        const cfg = this._readConfig();
        const uris = await this._resolveUris();
        if (!(await fileExistsUri(uris.mdUri))) {
            await this._saveAnnotationsInternal(this._currentAnnotations, {
                preset: this._activePreset || cfg.review.preset,
                locale: this._activeLocale
            });
        }
        const doc = await vscode.workspace.openTextDocument(uris.mdUri);
        await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false });
    }

    async _handleWebviewMessage(message) {
        switch (message.type) {
            case "reopen-as-text": {
                vscode.commands.executeCommand("vscode.openWith", this.resource, "default", this.webviewEditor.viewColumn);
                break;
            }
            case "open-settings": {
                vscode.commands.executeCommand("workbench.action.openSettings", "@ext:xd11012202.pdfreview-ai");
                break;
            }
            case "open-review-md": {
                try {
                    await this.openReviewMarkdownDocument();
                } catch (err) {
                    vscode.window.showErrorMessage("PDFReview: " + (err && err.message ? err.message : String(err)));
                }
                break;
            }
            case "set-locale": {
                const nextLoc = normalizeLocale(message.locale);
                this._activeLocale = nextLoc;
                if (this.context && this.context.globalState) {
                    await this.context.globalState.update("pdfreview.uiLocaleOverride", nextLoc);
                }
                const cfg = this._readConfig();
                if (this._previewState !== "Disposed") {
                    this.webviewEditor.webview.postMessage({
                        type: "config-updated",
                        runtimeConfig: this._buildWebviewRuntimeConfig(cfg)
                    });
                }
                if (cfg.review.autoSave && this._currentAnnotations.length > 0) {
                    try {
                        await this._saveAnnotationsInternal(this._currentAnnotations, { locale: nextLoc });
                    } catch (_) {}
                }
                break;
            }
            case "set-preset": {
                if (message.preset && REVIEW_PRESETS[message.preset]) {
                    this._activePreset = message.preset;
                    const cfg = this._readConfig();
                    if (cfg.review.autoSave && this._currentAnnotations.length > 0) {
                        try {
                            const saved = await this._saveAnnotationsInternal(this._currentAnnotations, { preset: this._activePreset });
                            this.webviewEditor.webview.postMessage({
                                type: "save-ok",
                                silent: true,
                                count: saved.items.length,
                                pendingCount: saved.items.filter((x) => !x.resolved).length,
                                mdPath: toDisplayPathUri(saved.uris.mdUri),
                                copiedPrompt: false,
                                items: saved.items
                            });
                        } catch (_) {}
                    }
                }
                break;
            }
            case "webview-ready": {
                const cfg = this._readConfig();
                try {
                    const loaded = await this._loadSavedAnnotationsAsync();
                    if (loaded.preset && REVIEW_PRESETS[loaded.preset]) {
                        this._activePreset = loaded.preset;
                    }
                    this._currentAnnotations = loaded.items;
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "init-annotations",
                            items: loaded.items,
                            mdPath: toDisplayPathUri(loaded.uris.mdUri),
                            runtimeConfig: this._buildWebviewRuntimeConfig(cfg)
                        });
                    }
                } catch (_) {}
                break;
            }
            case "save-annotations": {
                try {
                    const cfg = this._readConfig();
                    const rawItems = Array.isArray(message.items) ? message.items : [];
                    const silent = Boolean(message.silent);
                    const copyPrompt = Boolean(message.copyPrompt);
                    const preset = message.preset || this._activePreset || cfg.review.preset;
                    const locale = this._activeLocale || cfg.locale;

                    const saved = await this._saveAnnotationsInternal(rawItems, { preset, locale });
                    const displayPath = toDisplayPathUri(saved.uris.mdUri);
                    const pendingCount = saved.items.filter((x) => !x.resolved).length;

                    let didCopyPrompt = false;
                    if (copyPrompt && saved.items.length > 0) {
                        const aiPrompt = buildAiClipboardPrompt(displayPath, saved.items, {
                            preset,
                            locale,
                            customClipboardPrompt: cfg.review.customClipboardPrompt
                        });
                        await vscode.env.clipboard.writeText(aiPrompt);
                        didCopyPrompt = true;
                    }

                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "save-ok",
                            saveSeq: message.saveSeq,
                            silent,
                            count: saved.items.length,
                            pendingCount,
                            mdPath: displayPath,
                            copiedPrompt: didCopyPrompt,
                            items: saved.items
                        });
                    }

                    if (!silent && didCopyPrompt) {
                        const isZh = locale === "zh-CN";
                        const openLabel = isZh ? "打开 .review.md" : "Open .review.md";
                        const infoMsg = isZh
                            ? `已保存 ${saved.items.length} 条审阅批注（待处理 ${pendingCount} 条）至 ${displayPath}，AI 改稿口令已复制到剪贴板！`
                            : `Saved ${saved.items.length} review comments (${pendingCount} open) to ${displayPath} and copied the AI prompt!`;
                        vscode.window.showInformationMessage(infoMsg, openLabel).then((choice) => {
                            if (choice === openLabel) {
                                this.openReviewMarkdownDocument();
                            }
                        });
                    }
                } catch (err) {
                    vscode.window.showErrorMessage("PDFReview Save Failed: " + (err && err.message ? err.message : String(err)));
                }
                break;
            }
            case "translate": {
                const reqId = message.reqId;
                const srcText = (message.text || "").trim();
                if (!srcText) return;

                if (this._activeTranslateAbort) {
                    try { this._activeTranslateAbort.abort(); } catch (_) {}
                }
                const ac = new AbortController();
                this._activeTranslateAbort = ac;

                const cfg = this._readConfig();
                const locale = this._activeLocale || cfg.locale;
                const preferEngine = message.enginePref || (cfg.localOnlyMode ? "openai" : cfg.translation.defaultEngine) || "google";
                const targetLang = message.targetLang || resolveEffectiveTargetLang(cfg.translation.targetLang, locale);
                const skipCache = Boolean(message.skipCache);

                try {
                    const res = await translateText(srcText, {
                        engine: preferEngine,
                        targetLang,
                        localOnlyMode: cfg.localOnlyMode,
                        openaiConfig: cfg.translation.openai,
                        deeplConfig: cfg.translation.deepl,
                        uiLocale: locale,
                        skipCache,
                        signal: ac.signal,
                        onChunk: (delta, fullText, engineLabel) => {
                            if (ac.signal.aborted || this._previewState === "Disposed") return;
                            this.webviewEditor.webview.postMessage({
                                type: "translate-chunk",
                                reqId,
                                delta,
                                fullText,
                                engine: engineLabel
                            });
                        }
                    });
                    if (!ac.signal.aborted && this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "translate-result",
                            reqId,
                            ok: true,
                            sourceText: srcText,
                            translatedText: res.translated,
                            engine: res.engine,
                            engineKind: preferEngine
                        });
                    }
                } catch (err) {
                    if (ac.signal.aborted || (err && err.message === "ABORTED")) return;
                    const rawMsg = err && err.message ? err.message : String(err);
                    const needConfig = rawMsg.startsWith("CONFIG_REQUIRED:") || rawMsg.startsWith("LOCAL_ONLY_BLOCKED:");
                    const cleanMsg = rawMsg.replace(/^(CONFIG_REQUIRED|LOCAL_ONLY_BLOCKED):/, "");
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "translate-result",
                            reqId,
                            ok: false,
                            needConfig,
                            sourceText: srcText,
                            errorMsg: cleanMsg,
                            engineKind: preferEngine
                        });
                    }
                } finally {
                    if (this._activeTranslateAbort === ac) {
                        this._activeTranslateAbort = null;
                    }
                }
                break;
            }
        }
    }

    scheduleSafeReload(delayMs) {
        if (this._previewState === "Disposed") return;
        if (this._reloadTimer) clearTimeout(this._reloadTimer);
        this._reloadTimer = setTimeout(async () => {
            if (this._previewState === "Disposed") return;
            if (await isPdfCompleteUri(this.resource)) {
                const bustUri = this.webviewEditor.webview.asWebviewUri(this.resource).toString() + "?t=" + Date.now();
                this.webviewEditor.webview.postMessage({ type: "reload", url: bustUri });
            } else if (this._retryCount < 16) {
                this._retryCount++;
                this.scheduleSafeReload(500);
            }
        }, delayMs);
    }

    update() {
        if (this._previewState === "Disposed") return;
        this._previewState = this.webviewEditor.active ? "Active" : "Visible";
    }

    getWebviewContents() {
        const webview = this.webviewEditor.webview;
        const docPath = webview.asWebviewUri(this.resource);
        const cspSource = webview.cspSource;
        const resolveAsUri = (...p) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionRoot, ...p));
        const myCfg = this._readConfig();

        const settings = {
            cMapUrl: resolveAsUri("lib", "pdfjs", "web", "cmaps/").toString(),
            standardFontDataUrl: resolveAsUri("lib", "pdfjs", "web", "standard_fonts/").toString(),
            path: docPath.toString(),
            runtimeConfig: this._buildWebviewRuntimeConfig(myCfg),
            defaults: {
                cursor: "select",
                scale: myCfg.scale || "page-width",
                sidebar: false,
                scrollMode: "vertical",
                spreadMode: "none"
            }
        };

        const head = `<!DOCTYPE html>
<html dir="ltr" mozdisallowselectionprint>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="google" content="notranslate">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src ${cspSource}; script-src 'unsafe-inline' ${cspSource}; style-src 'unsafe-inline' ${cspSource}; img-src blob: data: ${cspSource}; font-src data: ${cspSource};">
<meta id="pdfreview-config" data-config="${escapeAttribute(JSON.stringify(settings))}">
<title>PDFReview</title>
<link rel="resource" type="application/l10n" href="${resolveAsUri("lib", "pdfjs", "web", "locale", "locale.properties")}">
<link rel="stylesheet" href="${resolveAsUri("lib", "pdfjs", "web", "viewer.css")}">
<link rel="stylesheet" href="${resolveAsUri("src", "webview", "pdfreview.css")}">
<script src="${resolveAsUri("lib", "pdfjs", "build", "pdf.js")}"></script>
<script src="${resolveAsUri("lib", "pdfjs", "build", "pdf.worker.js")}"></script>
<script src="${resolveAsUri("lib", "pdfjs", "web", "viewer.js")}"></script>
<script src="${resolveAsUri("src", "webview", "main.js")}"></script>
</head>`;

        const body = `<body tabindex="1">
    <div id="outerContainer">
      <div id="sidebarContainer">
        <div id="toolbarSidebar">
          <div id="toolbarSidebarLeft">
            <div class="splitToolbarButton toggled">
              <button id="viewThumbnail" class="toolbarButton toggled" title="Show Thumbnails" tabindex="2" data-l10n-id="thumbs"><span data-l10n-id="thumbs_label">Thumbnails</span></button>
              <button id="viewOutline" class="toolbarButton" title="Show Document Outline" tabindex="3" data-l10n-id="document_outline"><span data-l10n-id="document_outline_label">Document Outline</span></button>
              <button id="viewAttachments" class="toolbarButton" title="Show Attachments" tabindex="4" data-l10n-id="attachments"><span data-l10n-id="attachments_label">Attachments</span></button>
              <button id="viewLayers" class="toolbarButton" title="Show Layers" tabindex="5" data-l10n-id="layers"><span data-l10n-id="layers_label">Layers</span></button>
            </div>
          </div>
          <div id="toolbarSidebarRight">
            <div id="outlineOptionsContainer" class="hidden">
              <div class="verticalToolbarSeparator"></div>
              <button id="currentOutlineItem" class="toolbarButton" disabled="disabled" title="Find Current Outline Item" tabindex="6" data-l10n-id="current_outline_item"><span data-l10n-id="current_outline_item_label">Current Outline Item</span></button>
            </div>
          </div>
        </div>
        <div id="sidebarContent">
          <div id="thumbnailView"></div>
          <div id="outlineView" class="hidden"></div>
          <div id="attachmentsView" class="hidden"></div>
          <div id="layersView" class="hidden"></div>
        </div>
        <div id="sidebarResizer"></div>
      </div>

      <div id="mainContainer">
        <div class="findbar hidden doorHanger" id="findbar">
          <div id="findbarInputContainer">
            <input id="findInput" class="toolbarField" title="Find" placeholder="Find in document…" tabindex="91" data-l10n-id="find_input">
            <div class="splitToolbarButton">
              <button id="findPrevious" class="toolbarButton findPrevious" title="Previous" tabindex="92" data-l10n-id="find_previous"><span data-l10n-id="find_previous_label">Previous</span></button>
              <div class="splitToolbarButtonSeparator"></div>
              <button id="findNext" class="toolbarButton findNext" title="Next" tabindex="93" data-l10n-id="find_next"><span data-l10n-id="find_next_label">Next</span></button>
            </div>
          </div>
          <div id="findbarOptionsOneContainer">
            <input type="checkbox" id="findHighlightAll" class="toolbarField" tabindex="94">
            <label for="findHighlightAll" class="toolbarLabel" data-l10n-id="find_highlight">Highlight all</label>
            <input type="checkbox" id="findMatchCase" class="toolbarField" tabindex="95">
            <label for="findMatchCase" class="toolbarLabel" data-l10n-id="find_match_case_label">Match case</label>
          </div>
          <div id="findbarOptionsTwoContainer">
            <input type="checkbox" id="findEntireWord" class="toolbarField" tabindex="96">
            <label for="findEntireWord" class="toolbarLabel" data-l10n-id="find_entire_word_label">Whole words</label>
            <span id="findResultsCount" class="toolbarLabel hidden"></span>
          </div>
          <div id="findbarMessageContainer"><span id="findMsg" class="toolbarLabel"></span></div>
        </div>

        <div id="secondaryToolbar" class="secondaryToolbar hidden doorHangerRight">
          <div id="secondaryToolbarButtonContainer">
            <button id="secondaryPresentationMode" class="secondaryToolbarButton presentationMode visibleLargeView" tabindex="51" data-l10n-id="presentation_mode"><span data-l10n-id="presentation_mode_label">Presentation Mode</span></button>
            <button id="secondaryOpenFile" class="secondaryToolbarButton openFile visibleLargeView" tabindex="52" data-l10n-id="open_file"><span data-l10n-id="open_file_label">Open</span></button>
            <button id="secondaryPrint" class="secondaryToolbarButton print visibleMediumView" tabindex="53" data-l10n-id="print"><span data-l10n-id="print_label">Print</span></button>
            <button id="secondaryDownload" class="secondaryToolbarButton download visibleMediumView" tabindex="54" data-l10n-id="download"><span data-l10n-id="download_label">Download</span></button>
            <a href="#" id="secondaryViewBookmark" class="secondaryToolbarButton bookmark visibleSmallView" tabindex="55" data-l10n-id="bookmark"><span data-l10n-id="bookmark_label">Current View</span></a>
            <div class="horizontalToolbarSeparator visibleLargeView"></div>
            <button id="firstPage" class="secondaryToolbarButton firstPage" tabindex="56" data-l10n-id="first_page"><span data-l10n-id="first_page_label">Go to First Page</span></button>
            <button id="lastPage" class="secondaryToolbarButton lastPage" tabindex="57" data-l10n-id="last_page"><span data-l10n-id="last_page_label">Go to Last Page</span></button>
            <div class="horizontalToolbarSeparator"></div>
            <button id="pageRotateCw" class="secondaryToolbarButton rotateCw" tabindex="58" data-l10n-id="page_rotate_cw"><span data-l10n-id="page_rotate_cw_label">Rotate Clockwise</span></button>
            <button id="pageRotateCcw" class="secondaryToolbarButton rotateCcw" tabindex="59" data-l10n-id="page_rotate_ccw"><span data-l10n-id="page_rotate_ccw_label">Rotate Counterclockwise</span></button>
            <div class="horizontalToolbarSeparator"></div>
            <button id="cursorSelectTool" class="secondaryToolbarButton selectTool toggled" tabindex="60" data-l10n-id="cursor_text_select_tool"><span data-l10n-id="cursor_text_select_tool_label">Text Selection Tool</span></button>
            <button id="cursorHandTool" class="secondaryToolbarButton handTool" tabindex="61" data-l10n-id="cursor_hand_tool"><span data-l10n-id="cursor_hand_tool_label">Hand Tool</span></button>
            <div class="horizontalToolbarSeparator"></div>
            <button id="scrollVertical" class="secondaryToolbarButton scrollModeButtons scrollVertical toggled" tabindex="62" data-l10n-id="scroll_vertical"><span data-l10n-id="scroll_vertical_label">Vertical Scrolling</span></button>
            <button id="scrollHorizontal" class="secondaryToolbarButton scrollModeButtons scrollHorizontal" tabindex="63" data-l10n-id="scroll_horizontal"><span data-l10n-id="scroll_horizontal_label">Horizontal Scrolling</span></button>
            <button id="scrollWrapped" class="secondaryToolbarButton scrollModeButtons scrollWrapped" tabindex="64" data-l10n-id="scroll_wrapped"><span data-l10n-id="scroll_wrapped_label">Wrapped Scrolling</span></button>
            <div class="horizontalToolbarSeparator scrollModeButtons"></div>
            <button id="spreadNone" class="secondaryToolbarButton spreadModeButtons spreadNone toggled" tabindex="65" data-l10n-id="spread_none"><span data-l10n-id="spread_none_label">No Spreads</span></button>
            <button id="spreadOdd" class="secondaryToolbarButton spreadModeButtons spreadOdd" tabindex="66" data-l10n-id="spread_odd"><span data-l10n-id="spread_odd_label">Odd Spreads</span></button>
            <button id="spreadEven" class="secondaryToolbarButton spreadModeButtons spreadEven" tabindex="67" data-l10n-id="spread_even"><span data-l10n-id="spread_even_label">Even Spreads</span></button>
            <div class="horizontalToolbarSeparator spreadModeButtons"></div>
            <button id="documentProperties" class="secondaryToolbarButton documentProperties" tabindex="68" data-l10n-id="document_properties"><span data-l10n-id="document_properties_label">Document Properties…</span></button>
          </div>
        </div>

        <div class="toolbar">
          <div id="toolbarContainer">
            <div id="toolbarViewer">
              <div id="toolbarViewerLeft">
                <button id="sidebarToggle" class="toolbarButton" title="Toggle Sidebar" tabindex="11" data-l10n-id="toggle_sidebar" aria-expanded="false" aria-controls="sidebarContainer"><span data-l10n-id="toggle_sidebar_label">Toggle Sidebar</span></button>
                <div class="toolbarButtonSpacer"></div>
                <button id="viewFind" class="toolbarButton" title="Find in Document" tabindex="12" data-l10n-id="findbar" aria-expanded="false" aria-controls="findbar"><span data-l10n-id="findbar_label">Find</span></button>
                <div class="splitToolbarButton hiddenSmallView">
                  <button class="toolbarButton pageUp" title="Previous Page" id="previous" tabindex="13" data-l10n-id="previous"><span data-l10n-id="previous_label">Previous</span></button>
                  <div class="splitToolbarButtonSeparator"></div>
                  <button class="toolbarButton pageDown" title="Next Page" id="next" tabindex="14" data-l10n-id="next"><span data-l10n-id="next_label">Next</span></button>
                </div>
                <input type="number" id="pageNumber" class="toolbarField pageNumber" title="Page" value="1" size="4" min="1" tabindex="15" data-l10n-id="page" autocomplete="off">
                <span id="numPages" class="toolbarLabel"></span>
              </div>
              <div id="toolbarViewerRight">
                <button id="presentationMode" class="toolbarButton presentationMode hiddenLargeView" tabindex="31" data-l10n-id="presentation_mode"><span data-l10n-id="presentation_mode_label">Presentation Mode</span></button>
                <button id="openFile" class="toolbarButton openFile hiddenLargeView" tabindex="32" data-l10n-id="open_file"><span data-l10n-id="open_file_label">Open</span></button>
                <button id="print" class="toolbarButton print hiddenMediumView" tabindex="33" data-l10n-id="print"><span data-l10n-id="print_label">Print</span></button>
                <button id="download" class="toolbarButton download hiddenMediumView" tabindex="34" data-l10n-id="download"><span data-l10n-id="download_label">Download</span></button>
                <a href="#" id="viewBookmark" class="toolbarButton bookmark hiddenSmallView" tabindex="35" data-l10n-id="bookmark"><span data-l10n-id="bookmark_label">Current View</span></a>
                <div class="verticalToolbarSeparator hiddenSmallView"></div>
                <button id="secondaryToolbarToggle" class="toolbarButton" tabindex="36" data-l10n-id="tools" aria-expanded="false" aria-controls="secondaryToolbar"><span data-l10n-id="tools_label">Tools</span></button>
              </div>
              <div id="toolbarViewerMiddle">
                <div class="splitToolbarButton">
                  <button id="zoomOut" class="toolbarButton zoomOut" tabindex="21" data-l10n-id="zoom_out"><span data-l10n-id="zoom_out_label">Zoom Out</span></button>
                  <div class="splitToolbarButtonSeparator"></div>
                  <button id="zoomIn" class="toolbarButton zoomIn" tabindex="22" data-l10n-id="zoom_in"><span data-l10n-id="zoom_in_label">Zoom In</span></button>
                </div>
                <span id="scaleSelectContainer" class="dropdownToolbarButton">
                  <select id="scaleSelect" title="Zoom" tabindex="23" data-l10n-id="zoom">
                    <option id="pageAutoOption" value="auto" selected="selected" data-l10n-id="page_scale_auto">Automatic Zoom</option>
                    <option id="pageActualOption" value="page-actual" data-l10n-id="page_scale_actual">Actual Size</option>
                    <option id="pageFitOption" value="page-fit" data-l10n-id="page_scale_fit">Page Fit</option>
                    <option id="pageWidthOption" value="page-width" data-l10n-id="page_scale_width">Page Width</option>
                    <option id="customScaleOption" value="custom" disabled="disabled" hidden="true"></option>
                    <option value="0.5" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 50 }'>50%</option>
                    <option value="0.75" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 75 }'>75%</option>
                    <option value="1" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 100 }'>100%</option>
                    <option value="1.25" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 125 }'>125%</option>
                    <option value="1.5" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 150 }'>150%</option>
                    <option value="2" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 200 }'>200%</option>
                    <option value="3" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 300 }'>300%</option>
                    <option value="4" data-l10n-id="page_scale_percent" data-l10n-args='{ "scale": 400 }'>400%</option>
                  </select>
                </span>
              </div>
            </div>
            <div id="loadingBar"><div class="progress"><div class="glimmer"></div></div></div>
          </div>
        </div>

        <div id="viewerContainer" tabindex="0">
          <div id="viewer" class="pdfViewer"></div>
        </div>

        <div id="errorWrapper" hidden='true'>
          <div id="errorMessageLeft">
            <span id="errorMessage"></span>
            <button id="errorShowMore" data-l10n-id="error_more_info">More Information</button>
            <button id="errorShowLess" data-l10n-id="error_less_info" hidden='true'>Less Information</button>
          </div>
          <div id="errorMessageRight"><button id="errorClose" data-l10n-id="error_close">Close</button></div>
          <div class="clearBoth"></div>
          <textarea id="errorMoreInfo" hidden='true' readonly="readonly"></textarea>
        </div>
      </div>

      <div id="overlayContainer" class="hidden">
        <div id="passwordOverlay" class="container hidden">
          <div class="dialog">
            <div class="row"><p id="passwordText" data-l10n-id="password_label">Enter the password to open this PDF file:</p></div>
            <div class="row"><input type="password" id="password" class="toolbarField"></div>
            <div class="buttonRow">
              <button id="passwordCancel" class="overlayButton"><span data-l10n-id="password_cancel">Cancel</span></button>
              <button id="passwordSubmit" class="overlayButton"><span data-l10n-id="password_ok">OK</span></button>
            </div>
          </div>
        </div>
        <div id="documentPropertiesOverlay" class="container hidden">
          <div class="dialog">
            <div class="row"><span data-l10n-id="document_properties_file_name">File name:</span> <p id="fileNameField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_file_size">File size:</span> <p id="fileSizeField">-</p></div>
            <div class="separator"></div>
            <div class="row"><span data-l10n-id="document_properties_title">Title:</span> <p id="titleField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_author">Author:</span> <p id="authorField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_subject">Subject:</span> <p id="subjectField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_keywords">Keywords:</span> <p id="keywordsField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_creation_date">Creation Date:</span> <p id="creationDateField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_modification_date">Modification Date:</span> <p id="modificationDateField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_creator">Creator:</span> <p id="creatorField">-</p></div>
            <div class="separator"></div>
            <div class="row"><span data-l10n-id="document_properties_producer">PDF Producer:</span> <p id="producerField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_version">PDF Version:</span> <p id="versionField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_page_count">Page Count:</span> <p id="pageCountField">-</p></div>
            <div class="row"><span data-l10n-id="document_properties_page_size">Page Size:</span> <p id="pageSizeField">-</p></div>
            <div class="separator"></div>
            <div class="row"><span data-l10n-id="document_properties_linearized">Fast Web View:</span> <p id="linearizedField">-</p></div>
            <div class="buttonRow"><button id="documentPropertiesClose" class="overlayButton"><span data-l10n-id="document_properties_close">Close</span></button></div>
          </div>
        </div>
        <div id="printServiceOverlay" class="container hidden">
          <div class="dialog">
            <div class="row"><span data-l10n-id="print_progress_message">Preparing document for printing…</span></div>
            <div class="row"><progress value="0" max="100"></progress><span data-l10n-id="print_progress_percent" data-l10n-args='{ "progress": 0 }' class="relative-progress">0%</span></div>
            <div class="buttonRow"><button id="printCancel" class="overlayButton"><span data-l10n-id="print_progress_close">Cancel</span></button></div>
          </div>
        </div>
      </div>
    </div>
    <div id="printContainer"></div>
</body>`;

        return head + body + "\n</html>";
    }
}

module.exports = { PdfReviewPanel };
