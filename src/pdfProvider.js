"use strict";

const { PdfReviewPanel } = require("./pdfPreview");

class PdfReviewProvider {
    constructor(extensionRoot, context) {
        this.extensionRoot = extensionRoot;
        this.context = context;
        this._previews = new Set();
        this._activePreview = undefined;
    }

    openCustomDocument(uri) {
        return { uri, dispose: () => {} };
    }

    async resolveCustomEditor(document, webviewEditor) {
        const preview = new PdfReviewPanel(this.extensionRoot, document.uri, webviewEditor, this.context);
        this._previews.add(preview);
        this.setActivePreview(preview);

        webviewEditor.onDidDispose(() => {
            preview.dispose();
            this._previews.delete(preview);
            if (this._activePreview === preview) {
                this._activePreview = undefined;
            }
        });

        webviewEditor.onDidChangeViewState(() => {
            if (webviewEditor.active) {
                this.setActivePreview(preview);
            } else if (this._activePreview === preview && !webviewEditor.active) {
                this._activePreview = undefined;
            }
        });
    }

    get activePreview() {
        return this._activePreview;
    }

    setActivePreview(value) {
        this._activePreview = value;
    }
}

PdfReviewProvider.viewType = "pdfreview.viewer";

module.exports = { PdfReviewProvider };
