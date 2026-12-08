"use strict";

const child_process = require("child_process");
const http = require("http");
const https = require("https");
const querystring = require("querystring");
const tls = require("tls");
const { getLangDisplayName } = require("./textCleaner");

const keepAliveHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 6 });
const keepAliveHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 6 });

const MAX_CACHE_SIZE = 300;
const transCache = new Map();

function clearTranslationCache() {
    transCache.clear();
}

function setCache(key, value) {
    if (transCache.size >= MAX_CACHE_SIZE) {
        const oldest = transCache.keys().next().value;
        if (oldest !== undefined) transCache.delete(oldest);
    }
    transCache.set(key, value);
}

function isLocalhostHost(hostname) {
    const h = (hostname || "").toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h.endsWith(".local");
}

function decodeChunkedIfNeeded(head, bodyBuf) {
    if (!/transfer-encoding:\s*chunked/i.test(head)) {
        return bodyBuf.toString("utf8");
    }
    const outChunks = [];
    let pos = 0;
    while (pos < bodyBuf.length) {
        const crlf = bodyBuf.indexOf("\r\n", pos, "latin1");
        if (crlf < 0) break;
        const hexStr = bodyBuf.slice(pos, crlf).toString("latin1").split(";")[0].trim();
        const len = parseInt(hexStr, 16);
        if (!len || isNaN(len)) break;
        const start = crlf + 2;
        outChunks.push(bodyBuf.slice(start, start + len));
        pos = start + len + 2;
    }
    return Buffer.concat(outChunks).toString("utf8");
}

function detectLocalProxy() {
    const envP = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
    if (envP) {
        try {
            const u = new URL(envP.includes("://") ? envP : "http://" + envP);
            return { host: u.hostname, port: parseInt(u.port, 10) || 7890 };
        } catch (_) {}
    }
    if (process.platform === "win32") {
        try {
            const out = child_process.execSync(
                'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"',
                { encoding: "utf8", timeout: 1200, windowsHide: true }
            );
            const en = /ProxyEnable\s+REG_DWORD\s+0x1/i.test(out);
            const m = out.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
            if (en && m && m[1]) {
                let s = m[1].trim();
                if (s.includes("=")) {
                    const hm = s.match(/https?=([^;]+)/i);
                    if (hm) s = hm[1];
                }
                s = s.replace(/^https?:\/\//i, "");
                const parts = s.split(":");
                if (parts.length === 2) {
                    const port = parseInt(parts[1], 10);
                    if (parts[0] && port > 0) {
                        return { host: parts[0], port };
                    }
                }
            }
        } catch (_) {}
    }
    return null;
}

function attachAbort(signal, onAbort) {
    if (!signal) return () => {};
    if (signal.aborted) {
        onAbort();
        return () => {};
    }
    signal.addEventListener("abort", onAbort, { once: true });
    return () => signal.removeEventListener("abort", onAbort);
}

function buildChatCompletionsUrl(baseUrl) {
    const cleaned = (baseUrl || "").trim().replace(/\/+$/, "");
    if (!cleaned) return "";
    if (/\/chat\/completions$/i.test(cleaned)) return cleaned;
    return cleaned + "/chat/completions";
}

function parseSseDataLine(line) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(":")) return { done: false, delta: "" };
    if (!trimmed.startsWith("data:")) return { done: false, delta: "" };
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") return { done: true, delta: "" };
    try {
        const obj = JSON.parse(payload);
        const choice = obj && Array.isArray(obj.choices) ? obj.choices[0] : null;
        if (!choice) return { done: false, delta: "" };
        if (choice.delta && typeof choice.delta.content === "string") {
            return { done: false, delta: choice.delta.content };
        }
        if (choice.message && typeof choice.message.content === "string") {
            return { done: false, delta: choice.message.content };
        }
        if (typeof choice.text === "string") {
            return { done: false, delta: choice.text };
        }
    } catch (_) {}
    return { done: false, delta: "" };
}

function mapTargetLangToDeepL(langCode) {
    const c = (langCode || "zh-CN").toLowerCase();
    if (c.startsWith("zh-tw") || c.startsWith("zh-hant")) return "ZH-HANT";
    if (c.startsWith("zh")) return "ZH-HANS";
    if (c === "en-gb") return "EN-GB";
    if (c.startsWith("en")) return "EN-US";
    return c.toUpperCase();
}

function sendHttpRequestWithOptionalProxy(urlObj, method, headers, bodyStr, timeoutMs, signal, onResponse) {
    const isHttps = urlObj.protocol === "https:";
    const targetPort = urlObj.port ? parseInt(urlObj.port, 10) : (isHttps ? 443 : 80);
    const proxy = (isHttps && !isLocalhostHost(urlObj.hostname)) ? detectLocalProxy() : null;

    if (proxy) {
        return new Promise((resolve, reject) => {
            let activeReq = null;
            let detach = () => {};
            const creq = http.request({
                host: proxy.host,
                port: proxy.port,
                method: "CONNECT",
                path: `${urlObj.hostname}:${targetPort}`,
                timeout: Math.min(timeoutMs, 10000)
            });
            detach = attachAbort(signal, () => {
                try { creq.destroy(new Error("ABORTED")); } catch (_) {}
                if (activeReq) { try { activeReq.destroy(new Error("ABORTED")); } catch (_) {} }
            });

            creq.on("connect", (res, sock) => {
                if (signal && signal.aborted) {
                    sock.destroy();
                    detach();
                    return reject(new Error("ABORTED"));
                }
                if (res.statusCode !== 200) {
                    sock.destroy();
                    detach();
                    return reject(new Error("Proxy CONNECT HTTP " + res.statusCode));
                }
                const tlsSock = tls.connect({ socket: sock, servername: urlObj.hostname });
                activeReq = http.request({
                    hostname: urlObj.hostname,
                    port: targetPort,
                    path: urlObj.pathname + urlObj.search,
                    method,
                    agent: false,
                    headers: Object.assign({ Host: urlObj.host }, headers),
                    createConnection: () => tlsSock,
                    timeout: timeoutMs
                }, (apiRes) => onResponse(apiRes, detach, resolve, reject));

                activeReq.on("timeout", () => activeReq.destroy(new Error("Request timeout")));
                activeReq.on("error", (e) => { detach(); reject(e); });
                if (bodyStr) activeReq.write(bodyStr);
                activeReq.end();
            });
            creq.on("timeout", () => creq.destroy(new Error("Proxy connection timeout")));
            creq.on("error", (e) => { detach(); reject(e); });
            creq.end();
        });
    }

    return new Promise((resolve, reject) => {
        const client = isHttps ? https : http;
        let detach = () => {};
        const req = client.request({
            hostname: urlObj.hostname,
            port: targetPort,
            path: urlObj.pathname + urlObj.search,
            method,
            agent: isHttps ? keepAliveHttpsAgent : keepAliveHttpAgent,
            headers,
            timeout: timeoutMs
        }, (res) => onResponse(res, detach, resolve, reject));

        detach = attachAbort(signal, () => {
            try { req.destroy(new Error("ABORTED")); } catch (_) {}
        });
        req.on("timeout", () => req.destroy(new Error("Request timeout")));
        req.on("error", (e) => { detach(); reject(e); });
        if (bodyStr) req.write(bodyStr);
        req.end();
    });
}

function googleDirectTranslate(text, targetLang, signal) {
    if (signal && signal.aborted) return Promise.reject(new Error("ABORTED"));
    const postBody = querystring.stringify({ q: text });
    const urlObj = new URL(`https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(targetLang || "zh-CN")}`);
    const headers = {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "Content-Length": Buffer.byteLength(postBody),
        "User-Agent": "Mozilla/5.0"
    };

    function parseGoogleResponse(jsonStr) {
        const parsed = JSON.parse(jsonStr);
        if (Array.isArray(parsed)) {
            if (Array.isArray(parsed[0])) {
                return parsed.map((x) => (Array.isArray(x) ? x[0] : "")).join("");
            }
            if (typeof parsed[0] === "string") {
                return parsed[0];
            }
        }
        if (parsed && Array.isArray(parsed.sentences)) {
            return parsed.sentences.map((s) => s.trans || "").join("");
        }
        throw new Error("Unexpected Google Translate payload");
    }

    return sendHttpRequestWithOptionalProxy(urlObj, "POST", headers, postBody, 5000, signal, (res, detach, resolve, reject) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => {
            detach();
            if (signal && signal.aborted) return reject(new Error("ABORTED"));
            try {
                if (res.statusCode !== 200) return reject(new Error("Google HTTP " + res.statusCode));
                resolve({
                    translated: parseGoogleResponse(Buffer.concat(chunks).toString("utf8")),
                    engine: "Google Translate"
                });
            } catch (e) {
                reject(e);
            }
        });
        res.on("error", (e) => { detach(); reject(e); });
    });
}

function deeplTranslate(text, targetLang, deeplConfig, signal) {
    if (signal && signal.aborted) return Promise.reject(new Error("ABORTED"));
    const apiKey = ((deeplConfig && deeplConfig.apiKey) || "").trim();
    if (!apiKey) {
        return Promise.reject(new Error("CONFIG_REQUIRED:Configure `pdfreview.translation.deepl.apiKey` in Settings to use DeepL."));
    }
    const isFree = apiKey.endsWith(":fx");
    const host = isFree ? "api-free.deepl.com" : "api.deepl.com";
    const urlObj = new URL(`https://${host}/v2/translate`);
    const bodyStr = JSON.stringify({
        text: [text],
        target_lang: mapTargetLangToDeepL(targetLang)
    });
    const headers = {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        "Authorization": `DeepL-Auth-Key ${apiKey}`,
        "User-Agent": "PDFReview/0.1"
    };

    return sendHttpRequestWithOptionalProxy(urlObj, "POST", headers, bodyStr, 8000, signal, (res, detach, resolve, reject) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => {
            detach();
            if (signal && signal.aborted) return reject(new Error("ABORTED"));
            const body = Buffer.concat(chunks).toString("utf8");
            if (res.statusCode < 200 || res.statusCode >= 300) {
                return reject(new Error(`DeepL HTTP ${res.statusCode}: ${body.slice(0, 200)}`));
            }
            try {
                const parsed = JSON.parse(body);
                const tr = parsed && Array.isArray(parsed.translations) && parsed.translations[0] && parsed.translations[0].text;
                if (!tr) return reject(new Error("DeepL returned empty translation"));
                resolve({ translated: tr.trim(), engine: "DeepL" });
            } catch (e) {
                reject(e);
            }
        });
        res.on("error", (e) => { detach(); reject(e); });
    });
}

function openaiCompatibleTranslate(text, targetLang, openaiConfig, hooks = {}) {
    const signal = hooks.signal;
    const onChunk = typeof hooks.onChunk === "function" ? hooks.onChunk : null;
    const uiLocale = hooks.uiLocale || "en";
    if (signal && signal.aborted) return Promise.reject(new Error("ABORTED"));

    const endpointStr = buildChatCompletionsUrl(openaiConfig && openaiConfig.baseUrl);
    const model = ((openaiConfig && openaiConfig.model) || "").trim();
    const apiKey = ((openaiConfig && openaiConfig.apiKey) || "").trim();
    const stream = openaiConfig && openaiConfig.stream !== undefined ? Boolean(openaiConfig.stream) : true;
    const timeoutMs = Number(openaiConfig && openaiConfig.timeoutMs) > 1000 ? Number(openaiConfig.timeoutMs) : 30000;

    if (!endpointStr || !model) {
        return Promise.reject(
            new Error("CONFIG_REQUIRED:Configure `pdfreview.translation.openai.baseUrl` and `model` in Settings (leave API Key empty for local Ollama).")
        );
    }

    let urlObj;
    try {
        urlObj = new URL(endpointStr);
    } catch (_) {
        return Promise.reject(new Error("Invalid OpenAI-compatible Base URL: " + endpointStr));
    }

    if (hooks.localOnlyMode && !isLocalhostHost(urlObj.hostname)) {
        return Promise.reject(
            new Error("LOCAL_ONLY_BLOCKED:Local-Only Privacy Mode blocks external endpoints. Point Base URL to localhost (e.g. Ollama http://localhost:11434/v1) or disable Local-Only Mode.")
        );
    }

    const langName = getLangDisplayName(targetLang, uiLocale);
    const defaultSys = uiLocale === "zh-CN"
        ? "你是一位专业的学术与技术文档翻译专家。请将用户提供的文本准确、自然地翻译为{targetLang}。保持专业术语严谨，保留公式变量、编号与专有名词，仅直接输出译文，不要附加解释。"
        : "You are a precise academic and technical document translator. Translate the user's text naturally and accurately into {targetLang}. Preserve domain terminology, mathematical symbols, identifiers, and citations. Output only the translation without commentary.";
    const rawSys = (openaiConfig && openaiConfig.systemPrompt && openaiConfig.systemPrompt.trim())
        ? openaiConfig.systemPrompt.trim()
        : defaultSys;
    const systemPrompt = rawSys.replace(/\{targetLang\}/g, langName);

    const bodyStr = JSON.stringify({
        model,
        stream,
        temperature: 0.2,
        messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: text }
        ]
    });

    const headers = {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        "Accept": stream ? "text/event-stream, application/json" : "application/json",
        "User-Agent": "PDFReview/0.1"
    };
    if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
    }

    const engineLabel = isLocalhostHost(urlObj.hostname)
        ? `Local AI (${model})`
        : `AI (${model})`;

    return sendHttpRequestWithOptionalProxy(urlObj, "POST", headers, bodyStr, timeoutMs, signal, (res, detach, resolve, reject) => {
        const status = res.statusCode || 0;
        const contentType = String((res.headers && res.headers["content-type"]) || "").toLowerCase();

        if (status < 200 || status >= 300) {
            const errChunks = [];
            res.on("data", (d) => errChunks.push(d));
            res.on("end", () => {
                detach();
                const errBody = Buffer.concat(errChunks).toString("utf8").slice(0, 320);
                reject(new Error(`AI API HTTP ${status}: ${errBody || "Request failed"}`));
            });
            return;
        }

        if (stream && (contentType.includes("text/event-stream") || !contentType.includes("application/json"))) {
            let sseBuf = "";
            let fullText = "";
            let rawFallback = "";
            let sawSseEvent = false;

            res.setEncoding("utf8");
            res.on("data", (chunk) => {
                if (signal && signal.aborted) return;
                rawFallback += chunk;
                sseBuf += chunk;
                const lines = sseBuf.split(/\r?\n/);
                sseBuf = lines.pop() || "";

                for (const line of lines) {
                    if (line.trim().startsWith("data:")) sawSseEvent = true;
                    const parsed = parseSseDataLine(line);
                    if (parsed.delta) {
                        fullText += parsed.delta;
                        if (onChunk) onChunk(parsed.delta, fullText, engineLabel);
                    }
                }
            });
            res.on("end", () => {
                detach();
                if (signal && signal.aborted) return reject(new Error("ABORTED"));
                if (sseBuf.trim()) {
                    const parsed = parseSseDataLine(sseBuf);
                    if (parsed.delta) {
                        fullText += parsed.delta;
                        if (onChunk) onChunk(parsed.delta, fullText, engineLabel);
                    }
                }
                if (!fullText && !sawSseEvent && rawFallback.trim().startsWith("{")) {
                    try {
                        const j = JSON.parse(rawFallback);
                        const msg = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
                        if (msg) return resolve({ translated: msg.trim(), engine: engineLabel });
                    } catch (_) {}
                }
                if (!fullText.trim()) return reject(new Error("AI API returned empty response"));
                resolve({ translated: fullText.trim(), engine: engineLabel });
            });
            res.on("error", (e) => { detach(); reject(e); });
        } else {
            const chunks = [];
            res.on("data", (d) => chunks.push(d));
            res.on("end", () => {
                detach();
                if (signal && signal.aborted) return reject(new Error("ABORTED"));
                try {
                    const j = JSON.parse(Buffer.concat(chunks).toString("utf8"));
                    const content = j && j.choices && j.choices[0]
                        && ((j.choices[0].message && j.choices[0].message.content) || j.choices[0].text);
                    if (!content || !String(content).trim()) {
                        return reject(new Error("AI API returned empty content"));
                    }
                    resolve({ translated: String(content).trim(), engine: engineLabel });
                } catch (e) {
                    reject(new Error("Failed to parse AI API JSON: " + e.message));
                }
            });
            res.on("error", (e) => { detach(); reject(e); });
        }
    });
}

async function translateText(text, options = {}) {
    const mode = options.engine || "google";
    const targetLang = options.targetLang || "zh-CN";
    const localOnlyMode = Boolean(options.localOnlyMode);
    const openaiConfig = options.openaiConfig || {};
    const deeplConfig = options.deeplConfig || {};
    const skipCache = Boolean(options.skipCache);

    if (localOnlyMode && mode !== "openai") {
        throw new Error("LOCAL_ONLY_BLOCKED:Local-Only Privacy Mode is enabled. Switch engine to Local AI (Ollama on localhost) or disable Local-Only Mode in Settings.");
    }

    const modelKey = mode === "openai" ? `${openaiConfig.baseUrl || ""}|${openaiConfig.model || ""}` : "";
    const cacheKey = `${mode}::${targetLang}::${modelKey}::${text}`;

    if (!skipCache && transCache.has(cacheKey)) {
        const hit = transCache.get(cacheKey);
        return { translated: hit.translated, engine: hit.engine + " (cached)", cached: true };
    }

    let result;
    if (mode === "openai") {
        result = await openaiCompatibleTranslate(text, targetLang, openaiConfig, {
            signal: options.signal,
            onChunk: options.onChunk,
            localOnlyMode,
            uiLocale: options.uiLocale
        });
    } else if (mode === "deepl") {
        result = await deeplTranslate(text, targetLang, deeplConfig, options.signal);
    } else {
        result = await googleDirectTranslate(text, targetLang, options.signal);
    }

    setCache(cacheKey, result);
    return Object.assign({ cached: false }, result);
}

module.exports = {
    isLocalhostHost,
    detectLocalProxy,
    decodeChunkedIfNeeded,
    buildChatCompletionsUrl,
    parseSseDataLine,
    mapTargetLangToDeepL,
    googleDirectTranslate,
    deeplTranslate,
    openaiCompatibleTranslate,
    translateText,
    clearTranslationCache
};
