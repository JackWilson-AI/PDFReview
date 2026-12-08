#!/usr/bin/env python3
"""
Automated HD demo video, animated GIF, and screenshot recorder for PDFReview.
Uses Playwright Chromium to render a real two-column academic PDF inside the real
PDFReview PDF.js + main.js + pdfreview.css frontend, then converts via ffmpeg.
"""

import http.server
import json
import os
import pathlib
import shutil
import socketserver
import subprocess
import tempfile
import threading
import time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
MEDIA_DIR = ROOT / "media"
SHOTS_DIR = MEDIA_DIR / "screenshots"
DEMO_DIR = ROOT / "demo"

FFMPEG_CANDIDATES = [
    shutil.which("ffmpeg"),
    r"C:\Users\user\AppData\Local\kzip_sogou\ffmpeg.exe",
]
FFMPEG = next((p for p in FFMPEG_CANDIDATES if p and os.path.exists(p)), None)

SAMPLE_PAPER_HTML = """<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body {
    font-family: "Times New Roman", Georgia, serif;
    color: #111827;
    margin: 0;
    line-height: 1.42;
    font-size: 10.2pt;
  }
  .header-bar {
    display: flex;
    justify-content: space-between;
    font-size: 7.8pt;
    color: #475569;
    border-bottom: 1.5px solid #1e3a8a;
    padding-bottom: 4px;
    margin-bottom: 12px;
    font-family: Arial, sans-serif;
    letter-spacing: 0.3px;
  }
  h1 {
    font-size: 17.5pt;
    text-align: center;
    margin: 6px 0 8px 0;
    color: #0f172a;
    font-weight: 700;
    line-height: 1.24;
  }
  .authors {
    text-align: center;
    font-size: 9.8pt;
    color: #334155;
    margin-bottom: 14px;
  }
  .cols {
    column-count: 2;
    column-gap: 18px;
    text-align: justify;
  }
  h2 {
    font-size: 10.6pt;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    color: #1e3a8a;
    margin: 10px 0 4px 0;
    border-bottom: 0.6px solid #cbd5e1;
    padding-bottom: 2px;
    break-after: avoid;
  }
  p { margin: 0 0 7px 0; text-indent: 1.3em; }
  p.noindent { text-indent: 0; }
  .eq-box {
    margin: 8px 0;
    padding: 6px 10px;
    background: #f8fafc;
    border-left: 2.5px solid #2563eb;
    font-family: "Cambria Math", "Times New Roman", serif;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 10pt;
  }
  .fig-box {
    break-inside: avoid;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 8px;
    margin: 8px 0 9px 0;
    background: #ffffff;
  }
  .fig-caption {
    font-size: 8.6pt;
    color: #334155;
    margin-top: 6px;
    line-height: 1.35;
    text-indent: 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 8.7pt;
    margin: 7px 0 9px 0;
    break-inside: avoid;
  }
  th, td {
    border-top: 1px solid #94a3b8;
    border-bottom: 1px solid #94a3b8;
    padding: 3.5px 5px;
    text-align: center;
  }
  th { background: #eff6ff; color: #1e3a8a; font-weight: 700; }
</style>
</head>
<body>
  <div class="header-bar">
    <span>IEEE TRANSACTIONS ON INDUSTRIAL INFORMATICS, VOL. 22, NO. 12, 2026</span>
    <span>MANUSCRIPT PREPRINT · R1 REVISION</span>
  </div>
  <h1>Adaptive Spectral-Temporal Graph Networks for Real-Time Anomaly Detection in Industrial Cyber-Physical Systems</h1>
  <div class="authors">
    Xiangliang Xu<sup>1</sup>, Lin Chen<sup>1</sup>, and Wei Zhang<sup>2</sup><br/>
    <span style="font-size:8.6pt;color:#64748b;"><sup>1</sup>School of Automation Engineering · <sup>2</sup>Key Laboratory of Edge Intelligence</span>
  </div>

  <div class="cols">
    <p class="noindent"><strong><i>Abstract</i>—Real-time anomaly detection in industrial cyber-physical systems remains challenging under non-stationary sensor drift and strict edge latency budgets. In this paper, we present an adaptive spectral-temporal graph network that jointly models cross-sensor couplings and multi-scale temporal dynamics. Extensive evaluations across three industrial testbeds demonstrate that our proposed model achieves better accuracy while cutting edge inference latency by 41.8%.</strong></p>

    <p class="noindent" style="font-size:9pt;color:#334155;"><strong><i>Index Terms</i>—</strong>Anomaly detection, graph neural networks, industrial edge computing, spectral filtering, low-latency inference.</p>

    <h2>I. Introduction</h2>
    <p>Modern smart manufacturing lines deploy hundreds of tightly coupled sensors monitoring vibration, thermal gradients, and power harmonics. Although deep forecasting pipelines have made rapid progress, conventional recurrent architectures often suffer from severe distribution shifts during transient regime transitions.</p>
    <p>Furthermore, existing methods require heavy cloud offloading and redundant post-processing steps that unnecessarily inflate end-to-end alert latency. To overcome these limitations, we formulate a lightweight spectral filter bank coupled with a hardware-friendly temporal gating mechanism.</p>

    <h2>II. Spectral-Temporal Formulation</h2>
    <p>Given a multivariate sensor window <i>X</i> ∈ ℝ<sup>N×T</sup>, we construct a dynamic affinity graph whose normalized Laplacian <i>L</i><sub>t</sub> adapts online. The filtered representation obeys the recurrence in Eq. (4):</p>

    <div class="eq-box">
      <span><i>H</i><sup>(l+1)</sup> = σ( Σ<sub>k=0..K</sub> θ<sub>k</sub> T<sub>k</sub>(L̃<sub>t</sub>) H<sup>(l)</sup> W<sub>k</sub> + α H<sup>(l)</sup> )</span>
      <span>(4)</span>
    </div>

    <div class="fig-box">
      <svg viewBox="0 0 320 116" width="100%" height="106" xmlns="http://www.w3.org/2000/svg">
        <rect x="6" y="34" width="66" height="44" rx="6" fill="#eff6ff" stroke="#2563eb" stroke-width="1.5"/>
        <text x="39" y="53" font-size="9.5" font-family="Arial" fill="#1e3a8a" text-anchor="middle" font-weight="bold">Sensor</text>
        <text x="39" y="66" font-size="8.5" font-family="Arial" fill="#334155" text-anchor="middle">Window X</text>

        <line x1="72" y1="56" x2="96" y2="56" stroke="#475569" stroke-width="1.6"/>
        <polygon points="96,52 103,56 96,60" fill="#475569"/>

        <rect x="104" y="22" width="88" height="68" rx="6" fill="#f5f3ff" stroke="#7c3aed" stroke-width="1.6"/>
        <text x="148" y="45" font-size="9.5" font-family="Arial" fill="#5b21b6" text-anchor="middle" font-weight="bold">Spectral-Temporal</text>
        <text x="148" y="59" font-size="9" font-family="Arial" fill="#5b21b6" text-anchor="middle">Graph Filter</text>
        <text x="148" y="75" font-size="8" font-family="Arial" fill="#64748b" text-anchor="middle">Chebyshev K=3</text>

        <line x1="192" y1="56" x2="216" y2="56" stroke="#475569" stroke-width="1.6"/>
        <polygon points="216,52 223,56 216,60" fill="#475569"/>

        <rect x="224" y="34" width="88" height="44" rx="6" fill="#ecfdf5" stroke="#059669" stroke-width="1.5"/>
        <text x="268" y="53" font-size="9.5" font-family="Arial" fill="#065f46" text-anchor="middle" font-weight="bold">Edge Alert</text>
        <text x="268" y="66" font-size="8.5" font-family="Arial" fill="#334155" text-anchor="middle">Score &amp; Gate</text>

        <path d="M 268 78 L 268 102 L 148 102 L 148 92" fill="none" stroke="#dc2626" stroke-width="1.4" stroke-dasharray="3,2"/>
        <polygon points="144,95 148,89 152,95" fill="#dc2626"/>
        <text x="208" y="98" font-size="7.8" font-family="Arial" fill="#b91c1c" text-anchor="middle">Adaptive Drift Feedback</text>
      </svg>
      <p class="fig-caption"><strong>Fig. 1.</strong> Overall architecture of the proposed Spectral-Temporal Graph Network with online drift feedback for edge anomaly detection.</p>
    </div>

    <h2>III. Experimental Evaluation</h2>
    <p>Table I summarizes F1 scores and inference latency on the SWaT, WADI, and SMD industrial benchmarks. Our method reaches 95.6% F1 with a 2.4 ms per-window runtime on Jetson Orin Nano, clearly outperforming attention-based baselines.</p>

    <table>
      <thead>
        <tr><th>Method</th><th>SWaT F1</th><th>WADI F1</th><th>Latency (ms)</th></tr>
      </thead>
      <tbody>
        <tr><td>LSTM-VAE</td><td>87.2%</td><td>74.5%</td><td>6.8</td></tr>
        <tr><td>MTAD-GAT</td><td>91.8%</td><td>81.3%</td><td>9.4</td></tr>
        <tr><td>GDN</td><td>92.4%</td><td>83.1%</td><td>4.1</td></tr>
        <tr style="font-weight:bold;background:#f0fdf4;"><td>Ours (STGN)</td><td>95.6%</td><td>88.7%</td><td>2.4</td></tr>
      </tbody>
    </table>

    <p>Ablation results confirm that dynamic Laplacian adaptation contributes +2.9% F1 under sudden load switching without introducing extra memory footprint on embedded controllers.</p>
  </div>
</body>
</html>
"""


def build_demo_harness_html(pdf_url: str) -> str:
    config = {
        "cMapUrl": "/lib/pdfjs/web/cmaps/",
        "standardFontDataUrl": "/lib/pdfjs/web/standard_fonts/",
        "path": pdf_url,
        "runtimeConfig": {
            "locale": "zh-CN",
            "localOnlyMode": False,
            "enabledByDefault": True,
            "targetLang": "zh-CN",
            "defaultEngine": "google",
            "openaiConfigured": True,
            "openaiModel": "deepseek-chat",
            "deeplConfigured": False,
            "autoSave": True,
            "preset": "paper_response",
            "presets": [
                {"key": "general", "label": "通用文档审阅"},
                {"key": "paper_response", "label": "论文修改稿 & 审稿回复信"},
                {"key": "thesis", "label": "学位大论文"},
                {"key": "proposal", "label": "项目方案 / 申请书 / RFC"},
            ],
        },
        "defaults": {
            "cursor": "select",
            "scale": "1.12",
            "sidebar": False,
            "scrollMode": "vertical",
            "spreadMode": "none",
        },
    }
    cfg_attr = json.dumps(config).replace('"', "&quot;")

    return f"""<!DOCTYPE html>
<html dir="ltr">
<head>
<meta charset="utf-8">
<title>PDFReview Live Demo</title>
<meta id="pdfreview-config" data-config="{cfg_attr}">
<link rel="resource" type="application/l10n" href="/lib/pdfjs/web/locale/locale.properties">
<link rel="stylesheet" href="/lib/pdfjs/web/viewer.css">
<link rel="stylesheet" href="/src/webview/pdfreview.css">
<style>
  /* Sleek VS Code top tab bar + optional live .review.md drawer for demo */
  #demo-vsc-bar {{
    position: fixed; top: 0; left: 0; right: 0; height: 30px; z-index: 99995;
    background: #181f2e; border-bottom: 1px solid #2b3852;
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 12px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
    font-size: 12px; color: #cbd5e1; user-select: none;
  }}
  .demo-tabs {{ display: flex; gap: 2px; height: 100%; align-items: stretch; }}
  .demo-tab {{
    display: inline-flex; align-items: center; gap: 6px; padding: 0 12px;
    background: #0b1324; color: #f8fafc; border-top: 2px solid #3b82f6;
    font-weight: 600; font-size: 11.8px;
  }}
  .demo-tab.dim {{ background: transparent; border-top-color: transparent; color: #94a3b8; font-weight: 400; }}
  .demo-ssh-pill {{
    background: #0f766e; color: #ecfdf5; padding: 2px 9px; border-radius: 4px;
    font-size: 11px; font-weight: 600;
  }}
  body {{ padding-top: 30px; box-sizing: border-box; }}
  #outerContainer, #pr-sidebar {{ top: 30px !important; height: calc(100% - 30px) !important; }}
  #pr-control-pill {{ top: 68px !important; }}

  /* Live .review.md side preview drawer */
  #demo-md-drawer {{
    position: fixed; top: 30px; right: 0; width: 470px; height: calc(100% - 30px);
    background: #0d1117; color: #e6edf3; border-left: 2px solid #3b82f6;
    z-index: 99996; display: flex; flex-direction: column;
    transform: translateX(102%); transition: transform 0.32s cubic-bezier(.22,.61,.36,1);
    box-shadow: -12px 0 36px rgba(0,0,0,0.55);
    font-family: "Cascadia Code", Consolas, "Microsoft YaHei", monospace;
  }}
  #demo-md-drawer.open {{ transform: translateX(0); }}
  .demo-md-hdr {{
    padding: 8px 12px; background: #161b22; border-bottom: 1px solid #30363d;
    display: flex; justify-content: space-between; align-items: center;
    font-size: 12px; color: #93c5fd; font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
    font-weight: 600;
  }}
  #demo-md-code {{
    flex: 1; overflow-y: auto; padding: 12px 14px; margin: 0;
    font-size: 11.4px; line-height: 1.56; white-space: pre-wrap; word-break: break-word;
  }}
  .md-h1 {{ color: #60a5fa; font-weight: 700; }}
  .md-h2 {{ color: #fbbf24; font-weight: 700; }}
  .md-h2.done {{ color: #4ade80; }}
  .md-ai {{ color: #86efac; background: rgba(22,163,74,0.16); display: inline-block; padding: 1px 4px; border-radius: 3px; }}

  /* Scene caption overlay */
  #demo-caption {{
    position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%);
    z-index: 99998; background: rgba(11, 19, 36, 0.92); color: #f8fafc;
    border: 1px solid rgba(96, 165, 250, 0.45); border-radius: 22px;
    padding: 7px 18px; font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
    font-size: 13px; font-weight: 600; letter-spacing: 0.2px;
    box-shadow: 0 8px 26px rgba(0,0,0,0.48); pointer-events: none;
    transition: opacity 0.2s ease; white-space: nowrap;
  }}

  /* Animated demo pointer */
  #demo-cursor {{
    position: fixed; left: 400px; top: 300px; width: 18px; height: 18px;
    border-radius: 50%; background: rgba(59, 130, 246, 0.35);
    border: 2.5px solid #60a5fa; box-shadow: 0 0 12px rgba(96, 165, 250, 0.85);
    z-index: 99999; pointer-events: none; transform: translate(-50%, -50%);
    transition: left 0.38s cubic-bezier(.22,.61,.36,1), top 0.38s cubic-bezier(.22,.61,.36,1), transform 0.12s;
  }}
  #demo-cursor.click {{ transform: translate(-50%, -50%) scale(0.7); background: rgba(239, 68, 68, 0.65); border-color: #fca5a5; }}
</style>
<script>
  // Realistic mock VS Code Webview bridge for deterministic HD demo capture
  (function () {{
    let storedState = {{ displayMode: "bubble", transEnabled: true, enginePref: "google" }};
    let latestItems = [];
    let currentLocale = "zh-CN";
    let currentPreset = "paper_response";

    const PRESET_LIST = {{
      "zh-CN": [
        {{ key: "general", label: "通用文档审阅" }},
        {{ key: "paper_response", label: "论文修改稿 & 审稿回复信" }},
        {{ key: "thesis", label: "学位大论文" }},
        {{ key: "proposal", label: "项目方案 / 申请书 / RFC" }}
      ],
      "en": [
        {{ key: "general", label: "General Document" }},
        {{ key: "paper_response", label: "Paper & Rebuttal" }},
        {{ key: "thesis", label: "Thesis / Dissertation" }},
        {{ key: "proposal", label: "Proposal / RFC" }}
      ]
    }};

    function renderMdHtml(items) {{
      const isZh = currentLocale === "zh-CN";
      const pending = items.filter(x => !x.resolved).length;
      const done = items.length - pending;
      const lines = isZh ? [
        `<span class="md-h1"># PDF 审阅批注单</span>`,
        `- **关联 PDF**：\\`Manuscript.pdf\\``,
        `- **审阅场景**：论文修改稿 & 审稿回复信`,
        `- **批注统计**：共 ${{items.length}} 条（待处理 ${{pending}} 条 · 已解决 ${{done}} 条）`,
        ``,
        `---`,
        ``
      ] : [
        `<span class="md-h1"># PDF Review Checklist</span>`,
        `- **PDF Document**: \\`Manuscript.pdf\\``,
        `- **Review Preset**: Manuscript & Response Letter`,
        `- **Summary**: ${{items.length}} total (${{pending}} open · ${{done}} resolved)`,
        ``,
        `---`,
        ``
      ];
      const badgesZh = {{ delete: "🔴 【删除】", modify: "🔵 【修改/替换】", insert: "🟢 【在此后插入】", question: "🟡 【疑问/先讨论】", pin: "📌 【定点便签】" }};
      const badgesEn = {{ delete: "🔴 [Delete]", modify: "🔵 [Modify]", insert: "🟢 [Insert After]", question: "🟡 [Question]", pin: "📌 [Pin Note]" }};

      items.forEach((it, idx) => {{
        const cb = it.resolved ? "[x]" : "[ ]";
        const cls = it.resolved ? "md-h2 done" : "md-h2";
        const badge = (isZh ? badgesZh : badgesEn)[it.kind] || "";
        const head = isZh
          ? `## - ${{cb}} 批注 #${{idx + 1}} | 第 ${{it.page}} 页 | ${{badge}}`
          : `## - ${{cb}} Comment #${{idx + 1}} | Page ${{it.page}} | ${{badge}}`;
        lines.push(`<span class="${{cls}}">${{head}}</span>`);
        if (it.selectedText) {{
          lines.push(isZh ? `- **选中精确原文**：\\`${{it.selectedText}}\\` ` : `- **Excerpt**: \\`${{it.selectedText}}\\``);
        }} else {{
          lines.push(isZh ? `- **定位方式**：页面定点便签 (X=${{Math.round((it.pinX||0.5)*100)}}%, Y=${{Math.round((it.pinY||0.5)*100)}}%)` : `- **Location**: Page Pin Note`);
        }}
        if (it.contextBefore || it.contextAfter) {{
          lines.push(isZh
            ? `- **上下文锚点**：\\`${{it.contextBefore || ""}} 【>>> ${{it.selectedText || "📌此处"}} <<<】 ${{it.contextAfter || ""}}\\` `
            : `- **Context Anchor**: \\`${{it.contextBefore || ""}} [>>> ${{it.selectedText || "📌PIN"}} <<<] ${{it.contextAfter || ""}}\\``);
        }}
        const note = it.comment || (it.kind === "delete" ? (isZh ? "直接删除上述选中内容。" : "Delete selected text.") : (isZh ? "请先解释讨论，暂不改稿。" : "Explain first."));
        lines.push(isZh ? `- **审阅指令**：${{note}}` : `- **Instruction**: ${{note}}`);
        if (it.aiReply) {{
          lines.push(`<span class="md-ai">- **${{isZh ? "AI 处理记录" : "AI Resolution"}}**：${{it.aiReply}}</span>`);
        }}
        lines.push("");
      }});
      const el = document.getElementById("demo-md-code");
      if (el) el.innerHTML = lines.join("\\n");
    }}

    window.__demoApi = {{
      getItems: () => latestItems,
      openMdDrawer: (on) => {{
        renderMdHtml(latestItems);
        const d = document.getElementById("demo-md-drawer");
        if (d) d.classList.toggle("open", Boolean(on));
      }},
      simulateAiResolve: () => {{
        if (latestItems.length >= 2) {{
          latestItems[0].resolved = true;
          latestItems[0].aiReply = "已从 sec1.tex 删除冗余措辞，并同步更新回复信 R1-C2。";
          latestItems[1].resolved = true;
          latestItems[1].aiReply = "已定量改写为“F1 提升 +3.2% 并补充引用 Table I”，重编 PDF 完成。";
        }}
        renderMdHtml(latestItems);
        setTimeout(() => {{
          window.postMessage({{ type: "sync-annotations", items: latestItems }}, "*");
        }}, 360);
      }},
      enableLocalOnlyBadge: (on) => {{
        window.postMessage({{
          type: "config-updated",
          runtimeConfig: {{
            localOnlyMode: Boolean(on),
            openaiConfigured: true,
            openaiModel: on ? "ollama/qwen2.5:7b" : "deepseek-chat"
          }}
        }}, "*");
      }},
      triggerSafeHotReloadToast: () => {{
        const toast = document.getElementById("pr-toast");
        if (toast) {{
          toast.textContent = "✅ PDF 已零锁热刷新并保持当前页码（第 1 页 · 112%）";
          toast.classList.add("show");
          setTimeout(() => toast.classList.remove("show"), 2000);
        }}
      }},
      setCaption: (txt) => {{
        const c = document.getElementById("demo-caption");
        if (c) c.textContent = txt;
      }}
    }};

    window.acquireVsCodeApi = function () {{
      return {{
        getState: () => storedState,
        setState: (s) => {{ storedState = s; }},
        postMessage: (msg) => {{
          if (!msg || !msg.type) return;
          if (msg.type === "webview-ready") {{
            window.postMessage({{ type: "init-annotations", items: [], mdPath: "Manuscript.review.md" }}, "*");
            return;
          }}
          if (msg.type === "set-locale") {{
            currentLocale = msg.locale;
            window.postMessage({{
              type: "config-updated",
              runtimeConfig: {{
                locale: currentLocale,
                presets: PRESET_LIST[currentLocale] || PRESET_LIST.en,
                preset: currentPreset,
                targetLang: currentLocale === "zh-CN" ? "zh-CN" : "en"
              }}
            }}, "*");
            renderMdHtml(latestItems);
            return;
          }}
          if (msg.type === "set-preset") {{
            currentPreset = msg.preset;
            return;
          }}
          if (msg.type === "open-review-md") {{
            window.__demoApi.openMdDrawer(true);
            return;
          }}
          if (msg.type === "save-annotations") {{
            latestItems = JSON.parse(JSON.stringify(msg.items || []));
            renderMdHtml(latestItems);
            const pending = latestItems.filter(x => !x.resolved).length;
            setTimeout(() => {{
              window.postMessage({{
                type: "save-ok",
                saveSeq: msg.saveSeq,
                silent: msg.silent,
                count: latestItems.length,
                pendingCount: pending,
                copiedPrompt: Boolean(msg.copyPrompt),
                items: latestItems
              }}, "*");
            }}, 80);
            return;
          }}
          if (msg.type === "translate") {{
            const txt = msg.text || "";
            if (msg.enginePref === "openai") {{
              const full = "在三个工业测试平台上的广泛评估表明：所提出的自适应频谱-时间图网络模型在显著提升检测精度的同时，将边缘推理延迟降低了 41.8%。";
              const chunks = ["在三个工业测试平台上的", "广泛评估表明：", "所提出的自适应频谱-时间图网络模型", "在显著提升检测精度的同时，", "将边缘推理延迟降低了 41.8%。"];
              let acc = "";
              chunks.forEach((ck, i) => {{
                setTimeout(() => {{
                  acc += ck;
                  window.postMessage({{ type: "translate-chunk", reqId: msg.reqId, delta: ck, fullText: acc, engine: "AI (deepseek-chat)" }}, "*");
                  if (i === chunks.length - 1) {{
                    setTimeout(() => {{
                      window.postMessage({{ type: "translate-result", reqId: msg.reqId, ok: true, sourceText: txt, translatedText: acc, engine: "AI (deepseek-chat)" }}, "*");
                    }}, 140);
                  }}
                }}, 170 * (i + 1));
              }});
            }} else {{
              let tr = "实时工业信息物理系统中的异常检测在非平稳传感器漂移下仍具挑战性。";
              if (txt.toLowerCase().includes("extensive evaluations")) {{
                tr = "在三个工业测试平台上的广泛评估表明，我们提出的模型实现了更高的精度，同时将边缘推理延迟降低了 41.8%。";
              }} else if (txt.toLowerCase().includes("redundant post-processing")) {{
                tr = "冗余的后处理步骤不必要地增加了端到端告警延迟。";
              }} else if (txt.toLowerCase().includes("better accuracy")) {{
                tr = "实现更高的精度";
              }}
              setTimeout(() => {{
                window.postMessage({{ type: "translate-result", reqId: msg.reqId, ok: true, sourceText: txt, translatedText: tr, engine: "Google Translate" }}, "*");
              }}, 220);
            }}
          }}
        }}
      }};
    }};
  }})();
</script>
<script src="/lib/pdfjs/build/pdf.js"></script>
<script src="/lib/pdfjs/build/pdf.worker.js"></script>
<script src="/lib/pdfjs/web/viewer.js"></script>
<script src="/src/webview/main.js"></script>
</head>
<body tabindex="1">
  <div id="demo-vsc-bar">
    <div class="demo-tabs">
      <div class="demo-tab">📄 Manuscript.pdf <span style="font-size:10px;color:#60a5fa;font-weight:500;">· PDFReview</span></div>
      <div class="demo-tab dim">📝 Manuscript.review.md</div>
      <div class="demo-tab dim">⚙ main.tex</div>
    </div>
    <div style="display:flex;align-items:center;gap:8px;">
      <span class="demo-ssh-pill">⚡ Remote-SSH Native</span>
      <span style="color:#94a3b8;font-size:11px;">VS Code / Cursor / Antigravity</span>
    </div>
  </div>

  <div id="demo-md-drawer">
    <div class="demo-md-hdr">
      <span>📝 Manuscript.review.md（自动实时同步 · AI 双向勾选）</span>
      <span style="color:#4ade80;font-size:11px;">Live Auto-Sync</span>
    </div>
    <pre id="demo-md-code"></pre>
  </div>

  <div id="demo-caption">PDFReview · 划词双轨翻译 + Word 式 PDF 审阅批注 + 自动生成 .review.md</div>
  <div id="demo-cursor"></div>

  <div id="outerContainer">
    <div id="sidebarContainer"><div id="toolbarSidebar"><div id="toolbarSidebarLeft"><div class="splitToolbarButton toggled"><button id="viewThumbnail" class="toolbarButton toggled"></button><button id="viewOutline" class="toolbarButton"></button><button id="viewAttachments" class="toolbarButton"></button><button id="viewLayers" class="toolbarButton"></button></div></div><div id="toolbarSidebarRight"><div id="outlineOptionsContainer" class="hidden"><button id="currentOutlineItem" class="toolbarButton"></button></div></div></div><div id="sidebarContent"><div id="thumbnailView"></div><div id="outlineView" class="hidden"></div><div id="attachmentsView" class="hidden"></div><div id="layersView" class="hidden"></div></div><div id="sidebarResizer"></div></div>
    <div id="mainContainer">
      <div class="findbar hidden doorHanger" id="findbar"><div id="findbarInputContainer"><input id="findInput" class="toolbarField"><div class="splitToolbarButton"><button id="findPrevious" class="toolbarButton findPrevious"></button><button id="findNext" class="toolbarButton findNext"></button></div></div><div id="findbarOptionsOneContainer"><input type="checkbox" id="findHighlightAll"><input type="checkbox" id="findMatchCase"></div><div id="findbarOptionsTwoContainer"><input type="checkbox" id="findEntireWord"><span id="findResultsCount" class="toolbarLabel hidden"></span></div><div id="findbarMessageContainer"><span id="findMsg"></span></div></div>
      <div id="secondaryToolbar" class="secondaryToolbar hidden doorHangerRight"><div id="secondaryToolbarButtonContainer"><button id="secondaryPresentationMode"></button><button id="secondaryOpenFile"></button><button id="secondaryPrint"></button><button id="secondaryDownload"></button><a href="#" id="secondaryViewBookmark"></a><button id="firstPage"></button><button id="lastPage"></button><button id="pageRotateCw"></button><button id="pageRotateCcw"></button><button id="cursorSelectTool"></button><button id="cursorHandTool"></button><button id="scrollVertical"></button><button id="scrollHorizontal"></button><button id="scrollWrapped"></button><button id="spreadNone"></button><button id="spreadOdd"></button><button id="spreadEven"></button><button id="documentProperties"></button></div></div>
      <div class="toolbar"><div id="toolbarContainer"><div id="toolbarViewer"><div id="toolbarViewerLeft"><button id="sidebarToggle" class="toolbarButton"></button><button id="viewFind" class="toolbarButton"></button><div class="splitToolbarButton"><button id="previous" class="toolbarButton pageUp"></button><button id="next" class="toolbarButton pageDown"></button></div><input type="number" id="pageNumber" class="toolbarField pageNumber" value="1"><span id="numPages" class="toolbarLabel"></span></div><div id="toolbarViewerRight"><button id="presentationMode" class="toolbarButton"></button><button id="openFile" class="toolbarButton"></button><button id="print" class="toolbarButton"></button><button id="download" class="toolbarButton"></button><a href="#" id="viewBookmark" class="toolbarButton"></a><button id="secondaryToolbarToggle" class="toolbarButton"></button></div><div id="toolbarViewerMiddle"><div class="splitToolbarButton"><button id="zoomOut" class="toolbarButton zoomOut"></button><button id="zoomIn" class="toolbarButton zoomIn"></button></div><span id="scaleSelectContainer" class="dropdownToolbarButton"><select id="scaleSelect"><option id="pageAutoOption" value="auto">Automatic</option><option id="pageActualOption" value="page-actual">Actual</option><option id="pageFitOption" value="page-fit">Page Fit</option><option id="pageWidthOption" value="page-width" selected>Page Width</option><option id="customScaleOption" value="custom" disabled hidden></option></select></span></div></div><div id="loadingBar"><div class="progress"><div class="glimmer"></div></div></div></div></div>
      <div id="viewerContainer" tabindex="0"><div id="viewer" class="pdfViewer"></div></div>
      <div id="errorWrapper" hidden="true"><div id="errorMessageLeft"><span id="errorMessage"></span><button id="errorShowMore"></button><button id="errorShowLess" hidden="true"></button></div><div id="errorMessageRight"><button id="errorClose"></button></div><textarea id="errorMoreInfo" hidden="true"></textarea></div>
    </div>
    <div id="overlayContainer" class="hidden"><div id="passwordOverlay" class="container hidden"><input type="password" id="password"><button id="passwordCancel"></button><button id="passwordSubmit"></button></div><div id="documentPropertiesOverlay" class="container hidden"><p id="fileNameField"></p><p id="fileSizeField"></p><p id="titleField"></p><p id="authorField"></p><p id="subjectField"></p><p id="keywordsField"></p><p id="creationDateField"></p><p id="modificationDateField"></p><p id="creatorField"></p><p id="producerField"></p><p id="versionField"></p><p id="pageCountField"></p><p id="pageSizeField"></p><p id="linearizedField"></p><button id="documentPropertiesClose"></button></div><div id="printServiceOverlay" class="container hidden"><progress value="0" max="100"></progress><button id="printCancel"></button></div></div>
  </div>
  <div id="printContainer"></div>
</body>
</html>
"""


def select_pdf_phrase(page, phrase: str):
    """Select a phrase across PDF.js .textLayer spans (whitespace-tolerant) and dispatch mouseup."""
    coords = page.evaluate("""(phrase) => {
        const tl = document.querySelector('.page[data-page-number="1"] .textLayer');
        if (!tl) return null;
        const walker = document.createTreeWalker(tl, NodeFilter.SHOW_TEXT);
        const charMap = [];
        let compact = '';
        let n;
        while ((n = walker.nextNode())) {
            const val = n.nodeValue || '';
            for (let i = 0; i < val.length; i++) {
                if (!/\\s/.test(val[i])) {
                    charMap.push({ node: n, offset: i });
                    compact += val[i];
                }
            }
        }
        const needle = phrase.replace(/\\s+/g, '');
        const idx = compact.toLowerCase().indexOf(needle.toLowerCase());
        if (idx < 0) return null;
        const sPos = charMap[idx];
        const ePos = charMap[idx + needle.length - 1];
        if (!sPos || !ePos) return null;
        const range = document.createRange();
        range.setStart(sPos.node, sPos.offset);
        range.setEnd(ePos.node, ePos.offset + 1);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const rects = Array.from(range.getClientRects()).filter(r => r.width > 1 && r.height > 1);
        if (!rects.length) return null;
        const first = rects[0];
        const last = rects[rects.length - 1];
        return {
            x1: first.left + 4, y1: first.top + first.height / 2,
            x2: last.right - 2, y2: last.top + last.height / 2
        };
    }""", phrase)
    if not coords:
        raise RuntimeError(f"Phrase not found in PDF textLayer: {phrase}")

    # Animate demo cursor smoothly from start to end of selection
    page.evaluate("""([x1, y1]) => {
        const c = document.getElementById('demo-cursor');
        c.style.left = x1 + 'px'; c.style.top = y1 + 'px';
    }""", [coords["x1"], coords["y1"]])
    page.wait_for_timeout(320)
    page.evaluate("""([x2, y2]) => {
        const c = document.getElementById('demo-cursor');
        c.style.left = x2 + 'px'; c.style.top = y2 + 'px';
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x2, clientY: y2 }));
    }""", [coords["x2"], coords["y2"]])
    page.wait_for_timeout(420)


def move_and_click(page, selector: str, wait_ms: int = 380):
    box = page.locator(selector).bounding_box()
    if not box:
        raise RuntimeError(f"Element not visible: {selector}")
    cx = box["x"] + box["width"] / 2
    cy = box["y"] + box["height"] / 2
    page.evaluate("""([x, y]) => {
        const c = document.getElementById('demo-cursor');
        c.style.left = x + 'px'; c.style.top = y + 'px';
    }""", [cx, cy])
    page.wait_for_timeout(wait_ms)
    page.evaluate("""() => {
        const c = document.getElementById('demo-cursor');
        c.classList.add('click');
        setTimeout(() => c.classList.remove('click'), 180);
    }""")
    page.locator(selector).click()
    page.wait_for_timeout(240)


def main():
    if not FFMPEG:
        raise RuntimeError("ffmpeg not found!")

    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    DEMO_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = pathlib.Path(tempfile.mkdtemp(prefix="pdfreview_demo_"))

    try:
        # 1. Render crisp vector sample PDF via Playwright Chromium
        sample_pdf = tmp_dir / "Manuscript.pdf"
        with sync_playwright() as p:
            b = p.chromium.launch()
            pg = b.new_page()
            pg.set_content(SAMPLE_PAPER_HTML, wait_until="load")
            pg.pdf(path=str(sample_pdf), format="A4", print_background=True)
            b.close()

        demo_html_path = tmp_dir / "demo_harness.html"
        demo_html_path.write_text(build_demo_harness_html("/_demo/Manuscript.pdf"), encoding="utf-8")

        # 2. Local static HTTP server mapping /_demo/* -> tmp_dir and /* -> ROOT
        class DemoHandler(http.server.SimpleHTTPRequestHandler):
            def translate_path(self, req_path):
                clean = req_path.split("?", 1)[0]
                if clean.startswith("/_demo/"):
                    return str(tmp_dir / clean[len("/_demo/"):])
                return str(ROOT / clean.lstrip("/"))
            def log_message(self, format, *args):
                pass

        httpd = socketserver.TCPServer(("127.0.0.1", 0), DemoHandler)
        port = httpd.server_address[1]
        srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        srv_thread.start()

        video_dir = tmp_dir / "video"
        video_dir.mkdir(parents=True, exist_ok=True)

        # 3. Run interactive scripted recording at 1280x720
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(
                viewport={"width": 1280, "height": 720},
                record_video_dir=str(video_dir),
                record_video_size={"width": 1280, "height": 720},
            )
            page = context.new_page()
            page.goto(f"http://127.0.0.1:{port}/_demo/demo_harness.html", wait_until="domcontentloaded")
            page.wait_for_selector('.page[data-page-number="1"] .textLayer span', timeout=15000)
            page.wait_for_timeout(900)

            # Scene 1: Full-width PDF + Floating Bubble direct translation + ✨ AI SSE streaming + Copy
            page.evaluate("window.__demoApi.setCaption('① 全宽阅读 + 悬浮气泡划词翻译：极速直译 & ✨ AI 实时流式精译')")
            select_pdf_phrase(page, "Extensive evaluations across three industrial testbeds")
            page.wait_for_timeout(850)
            move_and_click(page, "#pr-bubble-ai", 340)
            page.wait_for_timeout(1450)
            page.screenshot(path=str(SHOTS_DIR / "01-review-and-translate.png"))
            move_and_click(page, "#pr-bubble-copy", 280)
            page.wait_for_timeout(420)

            # Scene 2: All 4 Word-style Text Redlines directly in the Floating Bubble (🔴删除 / 🔵修改 / 🟢插入 / 🟡疑问)
            page.evaluate("window.__demoApi.setCaption('② 悬浮气泡原地审阅：🔴免打字删除线 · 🔵修改 · 🟢插入 · 🟡疑问')")
            select_pdf_phrase(page, "strict edge latency budgets")
            page.wait_for_timeout(340)
            move_and_click(page, "#pr-bubble .pr-act-del", 300)
            page.wait_for_timeout(560)

            select_pdf_phrase(page, "achieves better accuracy")
            page.wait_for_timeout(300)
            page.locator("#pr-bubble-input").fill("量化为“F1 提升 +3.2%”并补充引用 Table I")
            page.wait_for_timeout(420)
            move_and_click(page, "#pr-bubble .pr-act-mod", 300)
            page.wait_for_timeout(560)

            select_pdf_phrase(page, "multi-scale temporal dynamics")
            page.wait_for_timeout(300)
            page.locator("#pr-bubble-input").fill("在此后补充一句：兼顾高频振动瞬态与慢变温漂特征")
            page.wait_for_timeout(420)
            move_and_click(page, "#pr-bubble .pr-act-ins", 300)
            page.wait_for_timeout(560)

            select_pdf_phrase(page, "cutting edge inference latency by 41.8%")
            page.wait_for_timeout(300)
            page.locator("#pr-bubble-input").fill("请先解释 41.8% 降幅对应的基线与硬件平台（暂不改稿）")
            page.wait_for_timeout(420)
            move_and_click(page, "#pr-bubble .pr-act-que", 300)
            page.wait_for_timeout(560)

            # Scene 3: Pin Note directly on Fig. 1 diagram -> Bubble pops beside Fig. 1!
            page.evaluate("window.__demoApi.setCaption('③ 📌 图表定点贴便签：任意坐标气泡批注 · 自动抓取图注与公式号')")
            move_and_click(page, "#pr-btn-pin", 320)
            page_box = page.locator('.page[data-page-number="1"]').bounding_box()
            pin_x = page_box["x"] + page_box["width"] * 0.62
            pin_y = 415
            page.evaluate("""([x, y]) => {
                const c = document.getElementById('demo-cursor');
                c.style.left = x + 'px'; c.style.top = y + 'px';
            }""", [pin_x, pin_y])
            page.wait_for_timeout(360)
            page.evaluate("""([x, y]) => {
                const c = document.getElementById('demo-cursor');
                c.classList.add('click');
                setTimeout(() => c.classList.remove('click'), 180);
                const target = document.elementFromPoint(x, y);
                if (target) {
                    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x, clientY: y }));
                }
            }""", [pin_x, pin_y])
            page.wait_for_timeout(420)
            page.locator("#pr-bubble-input").fill("Fig. 1 反馈箭头请标注自适应参数 α")
            page.wait_for_timeout(420)
            move_and_click(page, "#pr-bubble .pr-act-mod", 300)
            page.wait_for_timeout(580)

            # Scene 4: Cycle Engines (Google -> AI Stream -> DeepL) + Open Sidebar + Preset Switch + Jump-to-Flash
            page.evaluate("window.__demoApi.setCaption('④ 三引擎秒切 (Google / AI流式 / DeepL) · 一键展开审阅栏 & 场景预设')")
            move_and_click(page, "#pr-btn-engine", 280)
            page.wait_for_timeout(380)
            move_and_click(page, "#pr-btn-engine", 280)
            page.wait_for_timeout(380)
            move_and_click(page, "#pr-btn-engine", 280)
            page.wait_for_timeout(280)
            move_and_click(page, "#pr-btn-mode", 320)
            page.wait_for_timeout(650)

            # Switch scenario preset (Paper/Response -> Proposal -> Paper/Response)
            page.locator("#pr-preset-select").select_option("proposal")
            page.wait_for_timeout(520)
            page.locator("#pr-preset-select").select_option("paper_response")
            page.wait_for_timeout(420)

            # Click card #3 to demonstrate jump & pulse highlight
            move_and_click(page, "#pr-anno-list .pr-anno-item:nth-child(3)", 320)
            page.wait_for_timeout(650)
            page.screenshot(path=str(SHOTS_DIR / "02-ai-streaming-and-pin.png"))

            # Scene 5: Copy AI Prompt + Open live .review.md + Two-Way [x] Sync + Zero-Lock Hot Reload
            page.evaluate("window.__demoApi.setCaption('⑤ 自动生成 .review.md · 复制口令给 AI · 勾 [x] 双向同步已解决')")
            move_and_click(page, "#pr-btn-save", 320)
            page.wait_for_timeout(600)
            move_and_click(page, "#pr-btn-open-md", 320)
            page.wait_for_timeout(1050)
            page.evaluate("window.__demoApi.simulateAiResolve()")
            page.wait_for_timeout(1500)
            page.screenshot(path=str(SHOTS_DIR / "03-markdown-two-way-sync.png"))

            # Scene 6: Close drawer -> Status Filter (Open / All) + Hide Done Highlights + Hot Reload
            page.evaluate("window.__demoApi.openMdDrawer(false)")
            page.wait_for_timeout(500)
            page.evaluate("window.__demoApi.setCaption('⑥ 筛选待处理 / 已解决 · 一键隐藏已解决高亮 · 编译零锁保页码热刷新')")
            move_and_click(page, "#pr-filter-pending", 300)
            page.wait_for_timeout(600)
            move_and_click(page, "#pr-btn-hide-res", 300)
            page.wait_for_timeout(850)
            move_and_click(page, "#pr-btn-hide-res", 280)
            move_and_click(page, "#pr-filter-all", 280)
            page.evaluate("window.__demoApi.triggerSafeHotReloadToast()")
            page.wait_for_timeout(900)

            # Scene 7: Local-Only Privacy Mode (Ollama) + Top-Pill Instant 中 | EN Bilingual Switch!
            page.evaluate("window.__demoApi.setCaption('⑦ 🔒 Local-Only Privacy (Offline Ollama) · Top-Bar 中 | EN Bilingual Switch')")
            page.evaluate("window.__demoApi.enableLocalOnlyBadge(true)")
            page.wait_for_timeout(650)
            move_and_click(page, "#pr-pill-lang", 360)
            page.wait_for_timeout(1200)
            page.screenshot(path=str(SHOTS_DIR / "04-bilingual-en-mode.png"))
            page.wait_for_timeout(550)
            # Also peek English .review.md briefly to prove cross-language sync!
            move_and_click(page, "#pr-btn-open-md", 320)
            page.wait_for_timeout(1100)
            page.evaluate("window.__demoApi.openMdDrawer(false)")
            page.wait_for_timeout(450)

            video_path = pathlib.Path(page.video.path())
            context.close()
            browser.close()

        httpd.shutdown()

        # 4. Transcode WebM -> crisp H.264 MP4 + two-pass palette GIF
        mp4_out = DEMO_DIR / "PDFReview_Demo_v0.1.0.mp4"
        gif_out = MEDIA_DIR / "demo.gif"
        palette_png = tmp_dir / "palette.png"

        subprocess.run([
            FFMPEG, "-y", "-i", str(video_path),
            "-c:v", "libx264", "-preset", "slow", "-crf", "20",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            str(mp4_out)
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        subprocess.run([
            FFMPEG, "-y", "-i", str(mp4_out),
            "-filter_complex", "[0:v] fps=8,scale=880:-1:flags=lanczos,split [a][b];[a] palettegen=stats_mode=diff [p];[b][p] paletteuse=dither=bayer:bayer_scale=4",
            str(gif_out)
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        print(f"MP4: {mp4_out} ({mp4_out.stat().st_size / 1024 / 1024:.2f} MB)")
        print(f"GIF: {gif_out} ({gif_out.stat().st_size / 1024 / 1024:.2f} MB)")
        for s in sorted(SHOTS_DIR.glob("*.png")):
            print(f"SHOT: {s.name} ({s.stat().st_size / 1024:.1f} KB)")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
