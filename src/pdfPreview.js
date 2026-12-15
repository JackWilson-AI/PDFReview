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
    normalizeLatexEdit,
    mergeLatexEditRecord,
    sortAnnotationsForDocument,
    sanitizeStem,
    formatReviewMarkdown,
    applyMarkdownSyncToAnnotations,
    applyMarkdownSyncToLatexEdits,
    buildAiClipboardPrompt
} = require("./core/reviewStore");
const {
    decompressSyncTexBuffer,
    isUserTexSource,
    parseSyncTex,
    resolveSyncTexCandidates,
    resolveSyncTexLocation,
    resolveTexByTextAnchor,
    extractLatexBlockAtLine,
    buildUpdatedEquationBlock,
    resolveSyncTexPathPosix,
    computeCompactTexDiff
} = require("./core/latexSync");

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
        this._currentLatexEdits = [];
        this._texBaselines = new Map();
        this._lastSelfTexWriteAt = 0;
        this._lastWrittenMd = "";
        this._lastSelfMdWriteAt = 0;
        this._mdWatcher = null;
        this._synctexCache = { mtime: -1, size: -1, uriStr: "", parsed: null };
        this._texHighlightDeco = null;
        this._texBlockHighlightDeco = null;

        const initialCfg = this._readConfig();
        const savedUiLocale = context && context.globalState ? context.globalState.get("pdfreview.uiLocaleOverride") : null;
        this._activeLocale = savedUiLocale ? normalizeLocale(savedUiLocale) : initialCfg.locale;
        this._activePreset = initialCfg.review.preset;

        const resourceRoot = vscode.Uri.joinPath(resource, "..");
        const parentRoot = vscode.Uri.joinPath(resourceRoot, "..");
        const wfRoots = (vscode.workspace && Array.isArray(vscode.workspace.workspaceFolders))
            ? vscode.workspace.workspaceFolders.map((wf) => wf.uri)
            : [];
        webviewEditor.webview.options = {
            enableScripts: true,
            localResourceRoots: [resourceRoot, parentRoot, extensionRoot, ...wfRoots]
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
            if (this._texHighlightDeco) {
                try { this._texHighlightDeco.dispose(); } catch (_) {}
                this._texHighlightDeco = null;
            }
            if (this._texBlockHighlightDeco) {
                try { this._texBlockHighlightDeco.dispose(); } catch (_) {}
                this._texBlockHighlightDeco = null;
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
            this._synctexCache = { mtime: -1, size: -1, uriStr: "", parsed: null };
            this._retryCount = 0;
            this.scheduleSafeReload(550);
        }));
        this._register(pdfWatcher.onDidCreate(() => {
            this._synctexCache = { mtime: -1, size: -1, uriStr: "", parsed: null };
            this._retryCount = 0;
            this.scheduleSafeReload(550);
        }));
        this._register(pdfWatcher.onDidDelete(() => {
            this.webviewEditor.dispose();
        }));

        // Seed baselines for already-open project .tex files and track future saves
        for (const openDoc of vscode.workspace.textDocuments) {
            this._seedTexBaseline(openDoc);
        }
        this._register(vscode.workspace.onDidOpenTextDocument((doc) => {
            this._seedTexBaseline(doc);
        }));
        this._register(vscode.workspace.onDidSaveTextDocument((doc) => {
            this._handleTexDocumentSaved(doc);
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
                captureRegionSnapshots: cfg.get("review.captureRegionSnapshots") !== false,
                trackLatexEdits: cfg.get("review.trackLatexEdits") !== false,
                customAiRules: cfg.get("review.customAiRules") || "",
                customClipboardPrompt: cfg.get("review.customClipboardPrompt") || ""
            },
            synctex: {
                clickJump: cfg.get("synctex.clickJump") || "auto"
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
            captureRegionSnapshots: cfg.review.captureRegionSnapshots,
            trackLatexEdits: cfg.review.trackLatexEdits,
            clickJump: (cfg.synctex && cfg.synctex.clickJump) || "auto",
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
            const hasAnnos = Array.isArray(this._currentAnnotations) && this._currentAnnotations.length > 0;
            const hasEdits = Array.isArray(this._currentLatexEdits) && this._currentLatexEdits.length > 0;
            if (!hasAnnos && !hasEdits) return;

            const annoSync = hasAnnos
                ? applyMarkdownSyncToAnnotations(this._currentAnnotations, mdText)
                : { items: this._currentAnnotations, changed: false };
            const editSync = hasEdits
                ? applyMarkdownSyncToLatexEdits(this._currentLatexEdits, mdText)
                : { latexEdits: this._currentLatexEdits, changed: false };
            if (!annoSync.changed && !editSync.changed) return;

            this._currentAnnotations = annoSync.items;
            this._currentLatexEdits = editSync.latexEdits;
            const payload = {
                schemaVersion: 2,
                pdfName: getUriBaseName(this.resource),
                pdfPath: toDisplayPathUri(this.resource),
                preset: this._activePreset,
                locale: this._activeLocale,
                updatedAt: new Date().toISOString(),
                items: this._currentAnnotations,
                latexEdits: this._currentLatexEdits
            };
            await writeTextUri(uris.jsonUri, JSON.stringify(payload, null, 2));

            if (this._previewState !== "Disposed") {
                this.webviewEditor.webview.postMessage({
                    type: "sync-annotations",
                    items: this._attachSnapshotPreviewUris(this._currentAnnotations, uris.dirUri),
                    latexEdits: this._currentLatexEdits
                });
            }
        } catch (_) {}
    }

    async _loadSavedAnnotationsAsync() {
        const uris = await this._resolveUris();
        const pdfName = getUriBaseName(this.resource).toLowerCase();
        if (!(await fileExistsUri(uris.jsonUri))) {
            return { items: [], latexEdits: [], uris, loaded: false, preset: null };
        }
        const saved = JSON.parse(await readTextUri(uris.jsonUri));
        if (!saved || !Array.isArray(saved.items)) {
            return { items: [], latexEdits: [], uris, loaded: false, preset: null };
        }
        const savedName = (saved.pdfName || (saved.pdfPath ? path.posix.basename(String(saved.pdfPath).replace(/\\/g, "/")) : "")).toLowerCase();
        if (savedName && savedName !== pdfName) {
            return { items: [], latexEdits: [], uris, loaded: false, preset: null };
        }

        let items = saved.items.map((it, idx) => normalizeAnnotation(it, idx));
        let latexEdits = Array.isArray(saved.latexEdits)
            ? saved.latexEdits.map((ed, idx) => normalizeLatexEdit(ed, idx))
            : [];
        if (await fileExistsUri(uris.mdUri)) {
            try {
                const mdText = await readTextUri(uris.mdUri);
                items = applyMarkdownSyncToAnnotations(items, mdText).items;
                latexEdits = applyMarkdownSyncToLatexEdits(latexEdits, mdText).latexEdits;
            } catch (_) {}
        }

        return { items, latexEdits, uris, loaded: true, preset: saved.preset || null };
    }

    _attachSnapshotPreviewUris(items, dirUri) {
        const webview = this.webviewEditor.webview;
        return (Array.isArray(items) ? items : []).map((it) => {
            if (!it || !it.snapshotPath) return it;
            try {
                const parts = String(it.snapshotPath).replace(/\\/g, "/").split("/").filter(Boolean);
                const snapUri = vscode.Uri.joinPath(dirUri, ...parts);
                return Object.assign({}, it, { snapshotPreviewUri: webview.asWebviewUri(snapUri).toString() });
            } catch (_) {
                return it;
            }
        });
    }

    _stripTransientFields(items) {
        return (Array.isArray(items) ? items : []).map((it) => {
            if (!it || typeof it !== "object") return it;
            const copy = Object.assign({}, it);
            delete copy.snapshotPreviewUri;
            return copy;
        });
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
        const cleanRaw = this._stripTransientFields(rawItems);
        const normalized = cleanRaw.map((it, idx) => normalizeAnnotation(it, idx));
        const items = sortByPage ? sortAnnotationsForDocument(normalized) : normalized;
        const latexEdits = Array.isArray(opts.latexEdits)
            ? opts.latexEdits.map((ed, idx) => normalizeLatexEdit(ed, idx))
            : this._currentLatexEdits;
        const displayPdf = toDisplayPathUri(this.resource);

        const payload = {
            schemaVersion: 2,
            pdfName: getUriBaseName(this.resource),
            pdfPath: displayPdf,
            preset,
            locale,
            updatedAt: new Date().toISOString(),
            items,
            latexEdits
        };
        await writeTextUri(uris.jsonUri, JSON.stringify(payload, null, 2));

        const mdContent = formatReviewMarkdown(displayPdf, items, {
            preset,
            locale,
            sortByPage,
            latexEdits,
            customAiRules: cfg.review.customAiRules
        });
        await writeTextUri(uris.mdUri, mdContent);

        this._currentAnnotations = items;
        this._currentLatexEdits = latexEdits;
        this._lastWrittenMd = mdContent;
        this._lastSelfMdWriteAt = Date.now();
        return { uris, items, latexEdits, itemsForWebview: this._attachSnapshotPreviewUris(items, uris.dirUri), mdContent };
    }

    _isProjectTexUri(uri) {
        if (!uri || !uri.path || !uri.path.toLowerCase().endsWith(".tex")) return false;
        if (uri.scheme !== this.resource.scheme || uri.authority !== this.resource.authority) return false;
        const pdfDirUri = vscode.Uri.joinPath(this.resource, "..");
        const pdfDirPath = pdfDirUri.path.replace(/\/+$/, "").toLowerCase();
        const dirBase = path.posix.basename(pdfDirPath);
        const rootDirPath = ["build", "out", "output", "aux", "dist", "pdf"].includes(dirBase)
            ? vscode.Uri.joinPath(pdfDirUri, "..").path.replace(/\/+$/, "").toLowerCase()
            : pdfDirPath;
        const targetPath = uri.path.toLowerCase();
        return targetPath.startsWith(rootDirPath + "/");
    }

    _seedTexBaseline(doc) {
        try {
            if (!doc || !doc.uri || !this._isProjectTexUri(doc.uri)) return;
            const key = doc.uri.toString();
            if (!this._texBaselines.has(key) && !doc.isDirty) {
                this._texBaselines.set(key, doc.getText());
            }
        } catch (_) {}
    }

    async _handleTexDocumentSaved(doc) {
        if (this._previewState === "Disposed") return;
        try {
            const cfg = this._readConfig();
            if (!cfg.review.trackLatexEdits) return;
            if (!doc || !doc.uri || !this._isProjectTexUri(doc.uri)) return;
            if (Date.now() - this._lastSelfTexWriteAt < 900) return;

            const key = doc.uri.toString();
            const currentText = doc.getText();
            if (!this._texBaselines.has(key)) {
                this._texBaselines.set(key, currentText);
                return;
            }
            const baseline = this._texBaselines.get(key);
            const displayFile = toDisplayPathUri(doc.uri);
            const hunks = computeCompactTexDiff(baseline, currentText);

            const prevManualForFile = this._currentLatexEdits.filter((e) => e.file === displayFile && e.origin === "manual");
            const keptOthers = this._currentLatexEdits.filter((e) => !(e.file === displayFile && e.origin === "manual"));

            const nextManual = hunks.map((h, i) => {
                const reused = prevManualForFile.find((p) => p.before === h.before && p.after === h.after);
                return normalizeLatexEdit({
                    id: reused ? reused.id : `le_m_${Date.now()}_${i}`,
                    file: displayFile,
                    startLine: h.startLine,
                    endLine: h.endLine,
                    origin: "manual",
                    label: "",
                    before: h.before,
                    after: h.after,
                    resolved: reused ? reused.resolved : false,
                    aiReply: reused ? reused.aiReply : ""
                }, i);
            });

            const nextEdits = [...keptOthers, ...nextManual];
            if (JSON.stringify(nextEdits) === JSON.stringify(this._currentLatexEdits)) return;

            const saved = await this._saveAnnotationsInternal(this._currentAnnotations, { latexEdits: nextEdits });
            if (this._previewState !== "Disposed") {
                this.webviewEditor.webview.postMessage({
                    type: "latex-edits-updated",
                    latexEdits: saved.latexEdits,
                    changedFile: displayFile,
                    addedCount: nextManual.length
                });
            }
        } catch (_) {}
    }

    _getRawPdfStem() {
        const base = getUriBaseName(this.resource);
        return base.replace(/\.pdf$/i, "");
    }

    _hasVisibleTexEditorBeside() {
        const pdfCol = this.webviewEditor.viewColumn || vscode.ViewColumn.One;
        for (const ed of vscode.window.visibleTextEditors) {
            if (ed && ed.document && ed.document.uri.path.toLowerCase().endsWith(".tex") && ed.viewColumn && ed.viewColumn !== pdfCol) {
                return true;
            }
        }
        return false;
    }

    async _loadSyncTexCached() {
        const pdfDirUri = vscode.Uri.joinPath(this.resource, "..");
        const parentDirUri = vscode.Uri.joinPath(pdfDirUri, "..");
        const rawStem = this._getRawPdfStem();
        const safeStem = sanitizeStem(getUriBaseName(this.resource));
        const stems = rawStem === safeStem ? [rawStem] : [rawStem, safeStem];

        const searchDirs = [
            pdfDirUri,
            parentDirUri,
            vscode.Uri.joinPath(pdfDirUri, "build"),
            vscode.Uri.joinPath(pdfDirUri, "out"),
            vscode.Uri.joinPath(pdfDirUri, "output"),
            vscode.Uri.joinPath(pdfDirUri, "aux"),
            vscode.Uri.joinPath(pdfDirUri, ".aux"),
            vscode.Uri.joinPath(parentDirUri, "build"),
            vscode.Uri.joinPath(parentDirUri, "out")
        ];

        const candidates = [];
        const seen = new Set();
        for (const dir of searchDirs) {
            for (const stem of stems) {
                if (!stem) continue;
                for (const ext of [".synctex.gz", ".synctex"]) {
                    const uri = vscode.Uri.joinPath(dir, `${stem}${ext}`);
                    const key = uri.toString();
                    if (!seen.has(key)) {
                        seen.add(key);
                        candidates.push(uri);
                    }
                }
            }
        }

        for (const uri of candidates) {
            try {
                const st = await vscode.workspace.fs.stat(uri);
                if (!st || !(st.type & vscode.FileType.File) || st.size === 0) continue;
                const uriStr = uri.toString();
                if (
                    this._synctexCache.uriStr === uriStr &&
                    this._synctexCache.mtime === st.mtime &&
                    this._synctexCache.size === st.size &&
                    this._synctexCache.parsed
                ) {
                    return this._synctexCache.parsed;
                }
                const bytes = await vscode.workspace.fs.readFile(uri);
                const text = decompressSyncTexBuffer(Buffer.from(bytes));
                const parsed = parseSyncTex(text);
                this._synctexCache = { mtime: st.mtime, size: st.size, uriStr, parsed };
                return parsed;
            } catch (_) {}
        }
        return null;
    }

    async _resolveSyncTexInputUri(rawInputPath) {
        const raw = String(rawInputPath || "").trim();
        if (!raw) return null;

        const pdfDirUri = vscode.Uri.joinPath(this.resource, "..");
        const parentDirUri = vscode.Uri.joinPath(pdfDirUri, "..");
        const pdfDirPosix = pdfDirUri.path || "/";
        const wfRoots = (vscode.workspace && Array.isArray(vscode.workspace.workspaceFolders))
            ? vscode.workspace.workspaceFolders
                .filter((wf) => wf.uri.scheme === this.resource.scheme && wf.uri.authority === this.resource.authority)
                .map((wf) => wf.uri)
            : [];
        const baseDirs = [pdfDirUri, parentDirUri, ...wfRoots];

        const normRaw = raw.replace(/\\/g, "/").replace(/\/\.\//g, "/").replace(/\/{2,}/g, "/");
        const baseNameOnly = path.posix.basename(normRaw);
        const pathVariants = baseNameOnly && !baseNameOnly.includes(".")
            ? [normRaw, `${normRaw}.tex`]
            : [normRaw];

        const candidates = [];
        const seen = new Set();
        const addCandidate = (uri) => {
            if (!uri) return;
            const key = uri.toString();
            if (seen.has(key)) return;
            seen.add(key);
            candidates.push(uri);
        };

        for (const pv of pathVariants) {
            const resolvedPosix = resolveSyncTexPathPosix(pdfDirPosix, pv);
            if (resolvedPosix) {
                if (this.resource.scheme === "file") {
                    if (/^[A-Za-z]:\//.test(resolvedPosix)) {
                        addCandidate(vscode.Uri.file(resolvedPosix));
                    } else if (resolvedPosix.startsWith("/") && process.platform === "win32" && /^\/[A-Za-z]:\//.test(resolvedPosix)) {
                        addCandidate(vscode.Uri.file(resolvedPosix.slice(1)));
                    } else {
                        addCandidate(vscode.Uri.file(resolvedPosix));
                    }
                } else {
                    const normPosix = resolvedPosix.startsWith("/") ? resolvedPosix : ("/" + resolvedPosix);
                    addCandidate(this.resource.with({ path: normPosix }));
                }
            }

            // Strip Overleaf `/compile/` prefix or leading `./` and try progressive trailing subpaths
            // across pdfDir, parentDir (for build/main.pdf), and workspace roots.
            const stripped = pv.replace(/^\/compile\//i, "").replace(/^\.\//, "").replace(/^[A-Za-z]:\//, "").replace(/^\/+/, "");
            const segs = stripped.split("/").filter((s) => s && s !== "." && s !== "..");
            // Try full relative path and trailing 1..4 segments (e.g. sections/method.tex, method.tex)
            const maxDepth = Math.min(segs.length, 4);
            for (let depth = maxDepth; depth >= 1; depth--) {
                const tail = segs.slice(segs.length - depth);
                for (const dir of baseDirs) {
                    addCandidate(vscode.Uri.joinPath(dir, ...tail));
                }
            }
        }

        for (const c of candidates) {
            if (await fileExistsUri(c)) return c;
        }
        return null;
    }

    async _collectCandidateTexFiles() {
        const pdfDirUri = vscode.Uri.joinPath(this.resource, "..");
        const parentDirUri = vscode.Uri.joinPath(pdfDirUri, "..");
        const dirName = path.posix.basename(pdfDirUri.path || "").toLowerCase();
        const searchDirs = [pdfDirUri];
        if (["build", "out", "output", "aux", "dist", "pdf"].includes(dirName)) {
            searchDirs.push(parentDirUri);
        }

        const subHints = [
            "sections", "section", "chapters", "chapter", "tex", "src",
            "content", "contents", "manuscript", "body", "paper", "parts", "includes", "subfiles"
        ];
        for (const sub of subHints) {
            searchDirs.push(vscode.Uri.joinPath(pdfDirUri, sub));
            if (searchDirs.includes(parentDirUri)) {
                searchDirs.push(vscode.Uri.joinPath(parentDirUri, sub));
            }
        }

        const seen = new Set();
        const result = [];
        const addTexUri = async (fileUri) => {
            if (result.length >= 60) return;
            const key = fileUri.toString();
            if (seen.has(key)) return;
            seen.add(key);
            try {
                const st = await vscode.workspace.fs.stat(fileUri);
                if (!st || !(st.type & vscode.FileType.File) || st.size > 512 * 1024) return;
                const content = await readTextUri(fileUri);
                result.push({ path: key, uri: fileUri, content });
            } catch (_) {}
        };

        for (const d of searchDirs) {
            if (result.length >= 60) break;
            let entries;
            try {
                entries = await vscode.workspace.fs.readDirectory(d);
            } catch (_) {
                continue;
            }
            for (const [name, type] of entries) {
                if (result.length >= 60) break;
                if (!(type & vscode.FileType.File)) continue;
                if (!name.toLowerCase().endsWith(".tex")) continue;
                await addTexUri(vscode.Uri.joinPath(d, name));
            }
        }

        // Supplement with recursive workspace .tex search so custom folder trees (e.g. 01_intro/) are covered too
        if (result.length < 60 && vscode.workspace && typeof vscode.workspace.findFiles === "function") {
            try {
                const wf = vscode.workspace.getWorkspaceFolder ? vscode.workspace.getWorkspaceFolder(this.resource) : null;
                const searchRoot = wf ? wf.uri : (["build", "out", "output", "aux", "dist", "pdf"].includes(dirName) ? parentDirUri : pdfDirUri);
                const found = await vscode.workspace.findFiles(
                    new vscode.RelativePattern(searchRoot, "**/*.tex"),
                    "**/{node_modules,.git,.vscode,build,out,output,aux}/**",
                    60
                );
                for (const u of found) {
                    if (result.length >= 60) break;
                    await addTexUri(u);
                }
            } catch (_) {}
        }

        return result;
    }

    async _findMainTexUri() {
        const pdfDirUri = vscode.Uri.joinPath(this.resource, "..");
        const rawStem = this._getRawPdfStem();
        const safeStem = sanitizeStem(getUriBaseName(this.resource));
        const direct = [
            vscode.Uri.joinPath(pdfDirUri, `${rawStem}.tex`),
            vscode.Uri.joinPath(pdfDirUri, "..", `${rawStem}.tex`),
            vscode.Uri.joinPath(pdfDirUri, `${safeStem}.tex`),
            vscode.Uri.joinPath(pdfDirUri, "..", `${safeStem}.tex`),
            vscode.Uri.joinPath(pdfDirUri, "main.tex"),
            vscode.Uri.joinPath(pdfDirUri, "..", "main.tex")
        ];
        for (const u of direct) {
            if (await fileExistsUri(u)) return u;
        }
        const texFiles = await this._collectCandidateTexFiles();
        const withDocClass = texFiles.find((f) => /\\documentclass\b/.test(f.content));
        if (withDocClass) return withDocClass.uri;
        return texFiles.length > 0 ? texFiles[0].uri : null;
    }

    async _resolveLatexTarget(query = {}) {
        // 1. Try exact SyncTeX resolution first (iterating ranked user-source candidates)
        if (query.page && query.xPct !== undefined && query.yPct !== undefined) {
            const parsed = await this._loadSyncTexCached();
            if (parsed) {
                const candidates = resolveSyncTexCandidates(
                    parsed,
                    query.page,
                    query.xPct,
                    query.yPct,
                    query.pageWidthPt,
                    query.pageHeightPt,
                    { pdfXPt: query.pdfXPt, pdfYPt: query.pdfYPt, maxCandidates: 8 }
                );
                // Strictly prefer user .tex candidates over TeX Live .cls/.sty files
                const userCandidates = candidates.filter((c) => c && c.file && (c.isUserSource !== false && isUserTexSource(c.file)));
                for (const hit of userCandidates) {
                    const resolvedUri = await this._resolveSyncTexInputUri(hit.file);
                    if (resolvedUri) {
                        const content = await readTextUri(resolvedUri);
                        const block = extractLatexBlockAtLine(content, hit.line);
                        return {
                            uri: resolvedUri,
                            displayFile: toDisplayPathUri(resolvedUri),
                            line: hit.line,
                            method: "synctex",
                            block
                        };
                    }
                }
            }
        }

        // 2. Fallback to fuzzy text/element anchor search across project .tex files
        const texFiles = await this._collectCandidateTexFiles();
        if (texFiles.length > 0 && (query.selectedText || query.contextBefore || query.contextAfter || query.regionLabel || query.elementType)) {
            const hit = resolveTexByTextAnchor(texFiles, query);
            if (hit && hit.file) {
                const fileObj = texFiles.find((f) => f.path === hit.file);
                if (fileObj) {
                    const block = extractLatexBlockAtLine(fileObj.content, hit.line);
                    return {
                        uri: fileObj.uri,
                        displayFile: toDisplayPathUri(fileObj.uri),
                        line: hit.line,
                        method: "text-anchor",
                        block
                    };
                }
            }
        }

        // 3. Fallback to main .tex file if user clicked top-bar LaTeX split button without specific target
        if (query.allowMainFallback) {
            const mainUri = await this._findMainTexUri();
            if (mainUri) {
                const content = await readTextUri(mainUri);
                const block = extractLatexBlockAtLine(content, 1);
                return {
                    uri: mainUri,
                    displayFile: toDisplayPathUri(mainUri),
                    line: 1,
                    method: "main-tex",
                    block
                };
            }
        }

        return null;
    }

    async _openTexSideBySide(texUri, startLine = 1, endLine = startLine, opts = {}) {
        const doc = await vscode.workspace.openTextDocument(texUri);
        this._seedTexBaseline(doc);
        const pdfCol = this.webviewEditor.viewColumn || vscode.ViewColumn.One;

        // Reuse any open .tex editor column different from PDFReview's column
        let targetCol = pdfCol === vscode.ViewColumn.One ? vscode.ViewColumn.Beside : vscode.ViewColumn.One;
        for (const ed of vscode.window.visibleTextEditors) {
            if (ed && ed.document && ed.document.uri.path.toLowerCase().endsWith(".tex") && ed.viewColumn && ed.viewColumn !== pdfCol) {
                targetCol = ed.viewColumn;
                break;
            }
        }

        const safeFocus = Math.max(0, Math.min(doc.lineCount - 1, (Number(opts.focusLine || startLine) || 1) - 1));
        const safeStart = Math.max(0, Math.min(doc.lineCount - 1, (Number(startLine) || safeFocus + 1) - 1));
        const safeEnd = Math.max(safeStart, Math.min(doc.lineCount - 1, (Number(endLine) || startLine || safeFocus + 1) - 1));

        const focusEndChar = doc.lineAt(safeFocus).text.length;
        const focusLineRange = new vscode.Range(safeFocus, 0, safeFocus, focusEndChar);
        const blockRange = new vscode.Range(safeStart, 0, safeEnd, doc.lineAt(safeEnd).text.length);
        const cursorPos = new vscode.Position(safeFocus, 0);

        const editor = await vscode.window.showTextDocument(doc, {
            viewColumn: targetCol,
            preserveFocus: Boolean(opts.preserveFocus),
            selection: opts.selectRange ? blockRange : new vscode.Range(cursorPos, cursorPos)
        });
        editor.revealRange(focusLineRange, vscode.TextEditorRevealType.InCenter);

        // Brief visual flash highlight on the exact matched LaTeX line (plus soft tint on enclosing block if equation/figure/table)
        try {
            if (this._texHighlightDeco) this._texHighlightDeco.dispose();
            if (this._texBlockHighlightDeco) this._texBlockHighlightDeco.dispose();
            this._texHighlightDeco = vscode.window.createTextEditorDecorationType({
                backgroundColor: "rgba(59, 130, 246, 0.28)",
                isWholeLine: true,
                border: "1px solid rgba(96, 165, 250, 0.85)"
            });
            editor.setDecorations(this._texHighlightDeco, [focusLineRange]);

            if (opts.highlightBlock && safeEnd > safeStart) {
                this._texBlockHighlightDeco = vscode.window.createTextEditorDecorationType({
                    backgroundColor: "rgba(59, 130, 246, 0.11)",
                    isWholeLine: true
                });
                editor.setDecorations(this._texBlockHighlightDeco, [blockRange]);
            }

            setTimeout(() => {
                if (this._texHighlightDeco) {
                    try { this._texHighlightDeco.dispose(); } catch (_) {}
                    this._texHighlightDeco = null;
                }
                if (this._texBlockHighlightDeco) {
                    try { this._texBlockHighlightDeco.dispose(); } catch (_) {}
                    this._texBlockHighlightDeco = null;
                }
            }, 2200);
        } catch (_) {}

        return editor;
    }

    async openLatexSplitMode(query = {}) {
        const cfg = this._readConfig();
        const clickJumpMode = (cfg.synctex && cfg.synctex.clickJump) || "auto";
        const isAutoSync = Boolean(query.autoSyncOnly);

        if (isAutoSync) {
            const syncActive = Boolean(query.syncModeActive);
            if (!syncActive) {
                if (clickJumpMode === "ctrlClick") return false;
                if (clickJumpMode === "auto" && !this._hasVisibleTexEditorBeside()) return false;
            }
        }

        const allowMainFallback = isAutoSync
            ? false
            : (query.allowMainFallback !== undefined ? Boolean(query.allowMainFallback) : true);
        const target = await this._resolveLatexTarget(Object.assign({}, query, { allowMainFallback }));
        const isZh = (this._activeLocale || "en") === "zh-CN";
        if (!target) {
            if (!isAutoSync && this._previewState !== "Disposed") {
                this.webviewEditor.webview.postMessage({
                    type: "latex-source-result",
                    ok: false,
                    isAutoSync: false,
                    message: isZh
                        ? "未在 PDF 附近目录找到关联的 .tex 或 .synctex.gz 源文件（建议用 -synctex=1 编译）"
                        : "No linked .tex or .synctex.gz source found near this PDF (tip: compile with -synctex=1)."
                });
            }
            return false;
        }

        const exactLine = target.line || (target.block ? target.block.startLine : 1);
        const blockKind = target.block ? target.block.kind : "paragraph";
        const isStructuredBlock = blockKind === "equation" || blockKind === "figure" || blockKind === "table";
        const sLine = target.block ? target.block.startLine : exactLine;
        const eLine = target.block ? target.block.endLine : exactLine;
        const preserveFocus = query.preserveFocus !== undefined ? Boolean(query.preserveFocus) : isAutoSync;

        await this._openTexSideBySide(target.uri, sLine, eLine, {
            focusLine: exactLine,
            highlightBlock: isStructuredBlock,
            preserveFocus
        });

        if (this._previewState !== "Disposed") {
            this.webviewEditor.webview.postMessage({
                type: "latex-source-result",
                ok: true,
                isAutoSync,
                annotationId: query.annotationId || "",
                displayFile: target.displayFile,
                line: exactLine,
                startLine: sLine,
                endLine: eLine,
                kind: blockKind,
                assetPath: target.block ? (target.block.assetPath || "") : "",
                method: target.method
            });
        }
        return true;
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
                                items: saved.itemsForWebview
                            });
                        } catch (_) {}
                    }
                }
                break;
            }
            case "save-region-snapshot": {
                try {
                    const cfg = this._readConfig();
                    if (!cfg.review.captureRegionSnapshots) return;
                    const dataUrl = String(message.dataUrl || "");
                    const b64Idx = dataUrl.indexOf("base64,");
                    if (b64Idx < 0) return;
                    const buf = Buffer.from(dataUrl.slice(b64Idx + 7), "base64");
                    if (buf.length < 64) return;
                    const uris = await this._resolveUris();
                    const cropsDir = vscode.Uri.joinPath(uris.dirUri, "crops");
                    if (!(await isDirectoryUri(cropsDir))) {
                        await vscode.workspace.fs.createDirectory(cropsDir);
                    }
                    const safeBase = sanitizeStem(getUriBaseName(this.resource));
                    const safeId = String(message.id || Date.now()).replace(/[^A-Za-z0-9_-]/g, "");
                    const fileName = `${safeBase}_${safeId}.png`;
                    const cropUri = vscode.Uri.joinPath(cropsDir, fileName);
                    await vscode.workspace.fs.writeFile(cropUri, buf);
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "region-snapshot-saved",
                            id: message.id,
                            snapshotPath: `crops/${fileName}`,
                            previewUri: this.webviewEditor.webview.asWebviewUri(cropUri).toString()
                        });
                    }
                } catch (_) {}
                break;
            }
            case "delete-region-snapshot": {
                try {
                    const rel = String(message.snapshotPath || "").replace(/\\/g, "/");
                    if (!rel || !rel.startsWith("crops/")) return;
                    const uris = await this._resolveUris();
                    const snapUri = vscode.Uri.joinPath(uris.dirUri, ...rel.split("/").filter(Boolean));
                    await vscode.workspace.fs.delete(snapUri, { useTrash: false });
                } catch (_) {}
                break;
            }
            case "open-latex-source": {
                try {
                    await this.openLatexSplitMode(message);
                } catch (err) {
                    vscode.window.showErrorMessage("PDFReview LaTeX: " + (err && err.message ? err.message : String(err)));
                }
                break;
            }
            case "resolve-formula-source": {
                try {
                    const target = await this._resolveLatexTarget(Object.assign({ allowMainFallback: false }, message));
                    if (this._previewState !== "Disposed") {
                        if (target && target.block) {
                            this.webviewEditor.webview.postMessage({
                                type: "formula-source-resolved",
                                reqId: message.reqId,
                                found: true,
                                fileUriStr: target.uri.toString(),
                                displayFile: target.displayFile,
                                line: target.line,
                                method: target.method,
                                block: target.block
                            });
                        } else {
                            this.webviewEditor.webview.postMessage({
                                type: "formula-source-resolved",
                                reqId: message.reqId,
                                found: false
                            });
                        }
                    }
                } catch (_) {
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "formula-source-resolved",
                            reqId: message.reqId,
                            found: false
                        });
                    }
                }
                break;
            }
            case "apply-formula-to-tex": {
                const isZh = (this._activeLocale || "en") === "zh-CN";
                try {
                    const cfg = this._readConfig();
                    const fileUri = vscode.Uri.parse(String(message.fileUriStr || ""));
                    const block = message.block;
                    const newLatex = String(message.newLatex || "").trim();
                    const beforeLatex = String((block && (block.innerLatex || block.rawBlock)) || "").trim();
                    const updatedSnippet = buildUpdatedEquationBlock(block, newLatex);
                    if (!updatedSnippet) {
                        throw new Error(isZh ? "公式内容为空或无法识别源公式块" : "Empty formula or unsupported equation block.");
                    }
                    const doc = await vscode.workspace.openTextDocument(fileUri);
                    this._seedTexBaseline(doc);
                    const sIdx = Math.max(0, Math.min(doc.lineCount - 1, (Number(block.startLine) || 1) - 1));
                    const eIdx = Math.max(sIdx, Math.min(doc.lineCount - 1, (Number(block.endLine) || block.startLine || 1) - 1));
                    const endChar = doc.lineAt(eIdx).text.length;
                    const replaceRange = new vscode.Range(sIdx, 0, eIdx, endChar);

                    this._lastSelfTexWriteAt = Date.now();
                    const edit = new vscode.WorkspaceEdit();
                    edit.replace(fileUri, replaceRange, updatedSnippet);
                    const applied = await vscode.workspace.applyEdit(edit);
                    if (!applied) {
                        throw new Error(isZh ? "写入 .tex 文件失败" : "Failed to apply WorkspaceEdit to .tex file.");
                    }
                    await doc.save();
                    // Advance baseline after MathLive self-write so later manual edits on other lines don't duplicate it
                    this._texBaselines.set(fileUri.toString(), doc.getText());

                    const displayFile = toDisplayPathUri(fileUri);
                    const newEndLine = sIdx + updatedSnippet.split(/\r?\n/).length;
                    await this._openTexSideBySide(fileUri, sIdx + 1, newEndLine, { preserveFocus: true });

                    let loggedToMd = false;
                    let latestEdits = this._currentLatexEdits;
                    if (cfg.review.trackLatexEdits && beforeLatex !== newLatex) {
                        const merged = mergeLatexEditRecord(this._currentLatexEdits, {
                            id: `le_ml_${Date.now()}`,
                            file: displayFile,
                            startLine: sIdx + 1,
                            endLine: newEndLine,
                            origin: "mathlive",
                            label: (block && block.label) || "",
                            before: beforeLatex,
                            after: newLatex,
                            resolved: false
                        });
                        const saved = await this._saveAnnotationsInternal(this._currentAnnotations, { latexEdits: merged });
                        latestEdits = saved.latexEdits;
                        loggedToMd = true;
                    }

                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "formula-applied-to-tex",
                            ok: true,
                            loggedToMd,
                            latexEdits: latestEdits,
                            displayFile,
                            startLine: sIdx + 1,
                            endLine: newEndLine,
                            newBlock: Object.assign({}, block, {
                                startLine: sIdx + 1,
                                endLine: newEndLine,
                                rawBlock: updatedSnippet,
                                innerLatex: newLatex,
                                inlineFullMatch: block.envName === "inline" ? `$${newLatex}$` : undefined
                            })
                        });
                    }
                } catch (err) {
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "formula-applied-to-tex",
                            ok: false,
                            errorMsg: err && err.message ? err.message : String(err)
                        });
                    }
                }
                break;
            }
            case "toggle-latex-edit-resolved": {
                try {
                    const nextEdits = this._currentLatexEdits.map((ed) => (
                        ed.id === message.id ? Object.assign({}, ed, { resolved: !ed.resolved }) : ed
                    ));
                    const saved = await this._saveAnnotationsInternal(this._currentAnnotations, { latexEdits: nextEdits });
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({ type: "latex-edits-updated", latexEdits: saved.latexEdits });
                    }
                } catch (_) {}
                break;
            }
            case "delete-latex-edit": {
                try {
                    const nextEdits = this._currentLatexEdits.filter((ed) => ed.id !== message.id);
                    const saved = await this._saveAnnotationsInternal(this._currentAnnotations, { latexEdits: nextEdits });
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({ type: "latex-edits-updated", latexEdits: saved.latexEdits });
                    }
                } catch (_) {}
                break;
            }
            case "clear-latex-edits": {
                try {
                    // Reset baselines to currently open saved text so cleared edits don't reappear on next save
                    for (const openDoc of vscode.workspace.textDocuments) {
                        if (this._isProjectTexUri(openDoc.uri) && !openDoc.isDirty) {
                            this._texBaselines.set(openDoc.uri.toString(), openDoc.getText());
                        }
                    }
                    const saved = await this._saveAnnotationsInternal(this._currentAnnotations, { latexEdits: [] });
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({ type: "latex-edits-updated", latexEdits: saved.latexEdits });
                    }
                } catch (_) {}
                break;
            }
            case "jump-latex-edit": {
                try {
                    const targetFile = String(message.file || "");
                    if (!targetFile) break;
                    const texFiles = await this._collectCandidateTexFiles();
                    const hit = texFiles.find((f) => toDisplayPathUri(f.uri) === targetFile || f.uri.path.endsWith("/" + targetFile));
                    if (hit) {
                        await this._openTexSideBySide(hit.uri, message.startLine || 1, message.endLine || message.startLine || 1, { preserveFocus: false });
                    }
                } catch (_) {}
                break;
            }
            case "trigger-latex-build": {
                const isZh = (this._activeLocale || "en") === "zh-CN";
                try {
                    const cmds = await vscode.commands.getCommands(true);
                    if (cmds.includes("latex-workshop.build")) {
                        await vscode.commands.executeCommand("latex-workshop.build");
                        if (this._previewState !== "Disposed") {
                            this.webviewEditor.webview.postMessage({
                                type: "latex-build-status",
                                ok: true,
                                message: isZh ? "⚡ 已触发 LaTeX Workshop 重编，完成后 PDF 将自动热刷新" : "⚡ Triggered LaTeX Workshop build; PDF will hot-reload automatically."
                            });
                        }
                    } else {
                        if (this._previewState !== "Disposed") {
                            this.webviewEditor.webview.postMessage({
                                type: "latex-build-status",
                                ok: false,
                                message: isZh ? "未检测到 LaTeX Workshop，请在左侧 .tex 手动编译，完成后 PDF 自动热刷新" : "LaTeX Workshop not detected. Build your .tex manually; PDF will hot-reload."
                            });
                        }
                    }
                } catch (_) {}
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
                    this._currentLatexEdits = loaded.latexEdits || [];
                    if (this._previewState !== "Disposed") {
                        this.webviewEditor.webview.postMessage({
                            type: "init-annotations",
                            items: this._attachSnapshotPreviewUris(loaded.items, loaded.uris.dirUri),
                            latexEdits: this._currentLatexEdits,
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
                    const pendingEdits = saved.latexEdits.filter((x) => !x.resolved).length;

                    let didCopyPrompt = false;
                    if (copyPrompt && (saved.items.length > 0 || saved.latexEdits.length > 0)) {
                        const aiPrompt = buildAiClipboardPrompt(displayPath, saved.items, {
                            preset,
                            locale,
                            latexEdits: saved.latexEdits,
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
                            pendingCount: pendingCount + pendingEdits,
                            mdPath: displayPath,
                            copiedPrompt: didCopyPrompt,
                            items: saved.itemsForWebview,
                            latexEdits: saved.latexEdits
                        });
                    }

                    if (!silent && didCopyPrompt) {
                        const isZh = locale === "zh-CN";
                        const openLabel = isZh ? "打开 .review.md" : "Open .review.md";
                        const editSuffixZh = saved.latexEdits.length > 0 ? ` + ${saved.latexEdits.length} 条 LaTeX 直改` : "";
                        const editSuffixEn = saved.latexEdits.length > 0 ? ` + ${saved.latexEdits.length} direct LaTeX edit(s)` : "";
                        const infoMsg = isZh
                            ? `已保存 ${saved.items.length} 条批注${editSuffixZh}至 ${displayPath}，AI 改稿口令已复制到剪贴板！`
                            : `Saved ${saved.items.length} comments${editSuffixEn} to ${displayPath} and copied the AI prompt!`;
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
            mathliveFontsUrl: resolveAsUri("lib", "mathlive", "fonts/").toString(),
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
<link rel="stylesheet" href="${resolveAsUri("lib", "mathlive", "mathlive-fonts.css")}">
<link rel="stylesheet" href="${resolveAsUri("lib", "mathlive", "mathlive-static.css")}">
<link rel="stylesheet" href="${resolveAsUri("src", "webview", "pdfreview.css")}">
<script src="${resolveAsUri("lib", "pdfjs", "build", "pdf.js")}"></script>
<script src="${resolveAsUri("lib", "pdfjs", "build", "pdf.worker.js")}"></script>
<script src="${resolveAsUri("lib", "pdfjs", "web", "viewer.js")}"></script>
<script src="${resolveAsUri("lib", "mathlive", "mathlive.min.js")}"></script>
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
