"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const {
    isLocalhostHost,
    buildChatCompletionsUrl,
    parseSseDataLine,
    mapTargetLangToDeepL,
    translateText,
    clearTranslationCache
} = require("../src/core/translator");

test("URL, DeepL language mapping, and SSE line helpers work accurately", () => {
    assert.equal(isLocalhostHost("localhost"), true);
    assert.equal(isLocalhostHost("127.0.0.1"), true);
    assert.equal(isLocalhostHost("api.openai.com"), false);
    assert.equal(buildChatCompletionsUrl("http://localhost:11434/v1/"), "http://localhost:11434/v1/chat/completions");
    assert.equal(mapTargetLangToDeepL("zh-CN"), "ZH-HANS");
    assert.equal(mapTargetLangToDeepL("en"), "EN-US");
    assert.deepEqual(parseSseDataLine("data: [DONE]"), { done: true, delta: "" });
    assert.deepEqual(
        parseSseDataLine('data: {"choices":[{"delta":{"content":"流式"}}]}'),
        { done: false, delta: "流式" }
    );
});

test("Local-Only Privacy Mode blocks cloud engines while allowing localhost Ollama", async () => {
    clearTranslationCache();
    await assert.rejects(
        () => translateText("Hello", { engine: "google", localOnlyMode: true }),
        /LOCAL_ONLY_BLOCKED:/
    );
    await assert.rejects(
        () => translateText("Hello", {
            engine: "openai",
            localOnlyMode: true,
            openaiConfig: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" }
        }),
        /LOCAL_ONLY_BLOCKED:/
    );
});

test("OpenAI-compatible SSE streaming works on localhost even in Local-Only Mode and supports cancellation", async () => {
    clearTranslationCache();
    let hits = 0;

    const server = http.createServer((req, res) => {
        hits++;
        if (req.url === "/slow/chat/completions") {
            res.writeHead(200, { "Content-Type": "text/event-stream" });
            res.write('data: {"choices":[{"delta":{"content":"part"}}]}\n\n');
            req.on("close", () => { try { res.end(); } catch (_) {} });
            return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write('data: {"choices":[{"delta":{"content":"本地"}}]}\n\n');
        setTimeout(() => {
            res.write('data: {"choices":[{"delta":{"content":"离线翻译"}}]}\n\n');
            res.write("data: [DONE]\n\n");
            res.end();
        }, 20);
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    try {
        const deltas = [];
        const res1 = await translateText("Local offline translation", {
            engine: "openai",
            targetLang: "zh-CN",
            localOnlyMode: true,
            openaiConfig: {
                baseUrl: `http://127.0.0.1:${port}/v1`,
                model: "qwen2.5:7b",
                stream: true
            },
            onChunk: (d) => deltas.push(d)
        });
        assert.equal(res1.translated, "本地离线翻译");
        assert.equal(res1.engine, "Local AI (qwen2.5:7b)");
        assert.deepEqual(deltas, ["本地", "离线翻译"]);
        assert.equal(hits, 1);

        // Cache hit
        const res2 = await translateText("Local offline translation", {
            engine: "openai",
            targetLang: "zh-CN",
            localOnlyMode: true,
            openaiConfig: {
                baseUrl: `http://127.0.0.1:${port}/v1`,
                model: "qwen2.5:7b",
                stream: true
            }
        });
        assert.equal(res2.cached, true);
        assert.equal(hits, 1);

        // Cancellation
        const ac = new AbortController();
        setTimeout(() => ac.abort(), 25);
        await assert.rejects(
            () => translateText("cancel", {
                engine: "openai",
                localOnlyMode: true,
                signal: ac.signal,
                openaiConfig: {
                    baseUrl: `http://127.0.0.1:${port}/slow`,
                    model: "qwen2.5:7b",
                    stream: true
                }
            }),
            /ABORTED/
        );
    } finally {
        server.close();
    }
});
