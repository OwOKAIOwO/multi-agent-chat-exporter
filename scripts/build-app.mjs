import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'src', 'app', 'main.ts');
const outHtml = path.join(root, 'dist', 'app.html');

const bundled = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  write: false,
  format: 'iife',
  minify: true,
  target: 'es2022',
  platform: 'browser',
});

const jsCode = bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const css = `
:root {
  color-scheme: light dark;
  --bg: var(--color-background-primary, #f6f7f9);
  --bg-grad: var(--bg);
  --surface: var(--color-background-secondary, #ffffff);
  --surface-alt: var(--color-background-tertiary, #f1f5f9);
  --fg: var(--color-text-primary, #1c2430);
  --fg-muted: var(--color-text-secondary, #5d6a7a);
  --border: var(--color-border-primary, #d8dee6);
  --accent: var(--color-text-info, #2563eb);
  --accent-bg: var(--color-background-info, #eff6ff);
  --ok-fg: var(--color-text-success, #065f46);
  --ok-bg: var(--color-background-success, #ecfdf5);
  --warn-fg: var(--color-text-warning, #92400e);
  --warn-bg: var(--color-background-warning, #fffbeb);
  --err-fg: var(--color-text-danger, #991b1b);
  --err-bg: var(--color-background-danger, #fef2f2);
  --shadow: 0 6px 24px rgba(15, 23, 42, 0.06);
  --surface-blur: 18px;
  --rim-highlight: rgba(255, 255, 255, 0.58);
  --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Noto Sans SC", "Microsoft YaHei", sans-serif);
}
:root[data-theme="gemini"] {
  color-scheme: light;
  --bg: #eef2fa;
  --bg-grad: radial-gradient(circle at 12% 14%, rgba(107, 155, 245, 0.24) 0%, transparent 48%), radial-gradient(circle at 86% 18%, rgba(154, 127, 240, 0.22) 0%, transparent 46%), radial-gradient(circle at 60% 92%, rgba(201, 139, 184, 0.18) 0%, transparent 48%), linear-gradient(145deg, #f3f6fc 0%, #f1effa 52%, #f6f2f8 100%);
  --surface: rgba(255, 255, 255, 0.66);
  --surface-alt: rgba(235, 240, 252, 0.72);
  --fg: #262c3a;
  --fg-muted: #5c657d;
  --border: rgba(122, 139, 194, 0.26);
  --accent: #627fe0;
  --accent-bg: rgba(107, 155, 245, 0.14);
  --ok-fg: #236b59;
  --ok-bg: rgba(52, 168, 139, 0.12);
  --warn-fg: #875c24;
  --warn-bg: rgba(217, 163, 74, 0.13);
  --err-fg: #943a4d;
  --err-bg: rgba(209, 98, 121, 0.12);
  --shadow: 0 10px 30px rgba(72, 89, 148, 0.10);
  --rim-highlight: rgba(255, 255, 255, 0.85);
}
:root[data-theme="midnight"] {
  color-scheme: dark;
  --bg: #171d29;
  --bg-grad: radial-gradient(circle at 14% 12%, rgba(109, 127, 184, 0.22) 0%, transparent 50%), linear-gradient(155deg, #1b2230 0%, #161b26 56%, #131722 100%);
  --surface: rgba(31, 39, 54, 0.68);
  --surface-alt: rgba(46, 56, 76, 0.68);
  --fg: #dce3f0;
  --fg-muted: #8f9bb3;
  --border: rgba(164, 180, 214, 0.18);
  --accent: #7f95d6;
  --accent-bg: rgba(127, 149, 214, 0.16);
  --ok-fg: #7fbca8;
  --ok-bg: rgba(94, 166, 145, 0.14);
  --warn-fg: #d6ba7d;
  --warn-bg: rgba(196, 163, 94, 0.14);
  --err-fg: #d9959d;
  --err-bg: rgba(199, 114, 126, 0.14);
  --shadow: 0 12px 32px rgba(6, 10, 18, 0.34);
  --rim-highlight: rgba(255, 255, 255, 0.16);
}
:root[data-theme="ivory"] {
  color-scheme: light;
  --bg: #f3f2ef;
  --bg-grad: linear-gradient(145deg, #f8f7f5 0%, #efede8 100%);
  --surface: rgba(255, 255, 255, 0.72);
  --surface-alt: rgba(239, 237, 232, 0.75);
  --fg: #2b2f36;
  --fg-muted: #6c717a;
  --border: rgba(130, 127, 118, 0.22);
  --accent: #5570a6;
  --accent-bg: rgba(85, 112, 166, 0.11);
  --ok-fg: #2b6b59;
  --ok-bg: rgba(43, 107, 89, 0.10);
  --warn-fg: #85602d;
  --warn-bg: rgba(181, 134, 67, 0.11);
  --err-fg: #94444a;
  --err-bg: rgba(181, 90, 96, 0.10);
  --shadow: 0 8px 26px rgba(45, 48, 56, 0.06);
  --rim-highlight: rgba(255, 255, 255, 0.88);
}
:root[data-theme="aurora"] {
  color-scheme: dark;
  --bg: #132126;
  --bg-grad: radial-gradient(circle at 82% 16%, rgba(92, 173, 168, 0.22) 0%, transparent 48%), linear-gradient(155deg, #16282e 0%, #142228 55%, #111c21 100%);
  --surface: rgba(25, 44, 50, 0.66);
  --surface-alt: rgba(39, 63, 70, 0.68);
  --fg: #d7e8e8;
  --fg-muted: #8aaab0;
  --border: rgba(124, 189, 186, 0.20);
  --accent: #5fb0aa;
  --accent-bg: rgba(95, 176, 170, 0.16);
  --ok-fg: #7bc4b6;
  --ok-bg: rgba(95, 176, 158, 0.14);
  --warn-fg: #d6c38d;
  --warn-bg: rgba(199, 174, 107, 0.14);
  --err-fg: #d999a3;
  --err-bg: rgba(199, 122, 135, 0.14);
  --shadow: 0 12px 32px rgba(4, 14, 18, 0.34);
  --rim-highlight: rgba(255, 255, 255, 0.15);
}
:root[data-theme="sakura"] {
  color-scheme: light;
  --bg: #f6eff2;
  --bg-grad: radial-gradient(circle at 18% 15%, rgba(219, 156, 180, 0.22) 0%, transparent 48%), linear-gradient(145deg, #f9f3f5 0%, #f3e9ee 100%);
  --surface: rgba(255, 252, 253, 0.68);
  --surface-alt: rgba(242, 229, 235, 0.72);
  --fg: #3b2d34;
  --fg-muted: #7d6471;
  --border: rgba(194, 143, 165, 0.26);
  --accent: #b86f8c;
  --accent-bg: rgba(184, 111, 140, 0.12);
  --ok-fg: #2f6c5d;
  --ok-bg: rgba(47, 108, 93, 0.10);
  --warn-fg: #8c5c39;
  --warn-bg: rgba(184, 124, 79, 0.11);
  --err-fg: #9c475a;
  --err-bg: rgba(184, 92, 114, 0.11);
  --shadow: 0 8px 26px rgba(120, 72, 94, 0.08);
  --rim-highlight: rgba(255, 255, 255, 0.85);
}
:root[data-theme="amber"] {
  color-scheme: light;
  --bg: #f5f1e8;
  --bg-grad: radial-gradient(circle at 80% 14%, rgba(209, 173, 114, 0.22) 0%, transparent 48%), linear-gradient(145deg, #f8f5ed 0%, #f0e9da 100%);
  --surface: rgba(255, 253, 249, 0.70);
  --surface-alt: rgba(240, 232, 213, 0.72);
  --fg: #383022;
  --fg-muted: #7a6b52;
  --border: rgba(184, 155, 108, 0.26);
  --accent: #b08344;
  --accent-bg: rgba(176, 131, 68, 0.12);
  --ok-fg: #356b58;
  --ok-bg: rgba(53, 107, 88, 0.10);
  --warn-fg: #8a6029;
  --warn-bg: rgba(181, 132, 62, 0.12);
  --err-fg: #964946;
  --err-bg: rgba(181, 95, 92, 0.11);
  --shadow: 0 8px 26px rgba(110, 86, 48, 0.08);
  --rim-highlight: rgba(255, 255, 255, 0.85);
}
:root[data-theme="terminal"] {
  color-scheme: dark;
  --bg: #141d18;
  --bg-grad: radial-gradient(circle at 18% 12%, rgba(92, 163, 128, 0.18) 0%, transparent 48%), linear-gradient(155deg, #17211c 0%, #121a16 58%, #0f1612 100%);
  --surface: rgba(24, 35, 29, 0.68);
  --surface-alt: rgba(36, 52, 43, 0.68);
  --fg: #d4e8dc;
  --fg-muted: #84a392;
  --border: rgba(118, 179, 147, 0.20);
  --accent: #62ab87;
  --accent-bg: rgba(98, 171, 135, 0.15);
  --ok-fg: #7bc49e;
  --ok-bg: rgba(98, 171, 135, 0.14);
  --warn-fg: #d1bd82;
  --warn-bg: rgba(189, 166, 98, 0.14);
  --err-fg: #d69696;
  --err-bg: rgba(196, 114, 114, 0.14);
  --shadow: 0 12px 32px rgba(4, 12, 8, 0.34);
  --rim-highlight: rgba(255, 255, 255, 0.14);
}
:root[data-fill="solid"] {
  --bg-grad: var(--bg);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: var(--bg-grad, var(--bg));
  color: var(--fg);
  font: 13px/1.5 var(--font);
  transition: background 0.2s ease, color 0.2s ease;
}
.shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  max-width: 1120px;
  margin: 0 auto;
  padding: 14px;
  gap: 12px;
}
.topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 11px 15px;
  box-shadow: var(--shadow), inset 0 1px 0 var(--rim-highlight);
  backdrop-filter: blur(var(--surface-blur)) saturate(145%);
  -webkit-backdrop-filter: blur(var(--surface-blur)) saturate(145%);
}
.brand h1 { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
.brand p { margin: 2px 0 0; font-size: 11.5px; color: var(--fg-muted); }
.filters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.color-swatches { display: inline-flex; align-items: center; gap: 4px; }
.color-swatch {
  display: inline-flex;
  align-items: center;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  overflow: hidden;
  border: 1px solid var(--border);
  box-shadow: inset 0 1px 0 var(--rim-highlight);
  cursor: pointer;
}
.color-swatch input[type="color"] {
  width: 36px;
  height: 36px;
  margin: -5px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.pill-toggle, .lang-btn {
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 12px;
  box-shadow: inset 0 1px 0 var(--rim-highlight);
}
input, select, button {
  font: inherit;
  color: var(--fg);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 5px 9px;
  transition: background 0.16s ease, border-color 0.16s ease, filter 0.16s ease;
}
input:focus, select:focus, button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
button { cursor: pointer; }
button:hover:not(:disabled) { background: var(--surface-alt); }
button:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-primary {
  background: var(--accent);
  color: #ffffff;
  border-color: transparent;
  font-weight: 600;
  padding: 8px 16px;
}
.btn-primary:hover:not(:disabled) { filter: brightness(0.92); background: var(--accent); }
.grid {
  display: grid;
  grid-template-columns: minmax(250px, 340px) minmax(0, 1fr);
  gap: 12px;
  flex: 1;
}
@media (max-width: 720px) {
  .grid { grid-template-columns: 1fr; }
}
.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 13px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  box-shadow: var(--shadow), inset 0 1px 0 var(--rim-highlight);
  backdrop-filter: blur(var(--surface-blur)) saturate(145%);
  -webkit-backdrop-filter: blur(var(--surface-blur)) saturate(145%);
}
.panel-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--fg-muted);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.session-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 520px;
  overflow-y: auto;
}
.session-card {
  text-align: left;
  width: 100%;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.session-card.active {
  border-color: var(--accent);
  background: var(--accent-bg);
}
.session-title {
  font-weight: 600;
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 11px;
  color: var(--fg-muted);
}
.pill {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  font-size: 10.5px;
}
.section {
  border-top: 1px solid var(--border);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.section:first-child { border-top: 0; padding-top: 0; }
.section-label { font-weight: 600; font-size: 12px; color: var(--fg); }
.seg-group { display: flex; flex-wrap: wrap; gap: 6px; }
.seg-btn {
  padding: 6px 11px;
  border-radius: 7px;
  background: var(--bg);
  border: 1px solid var(--border);
  font-size: 12px;
}
.seg-btn.active {
  background: var(--accent-bg);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.turn-box, .model-box {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px;
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.turn-actions { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.turn-actions button { padding: 3px 8px; font-size: 11.5px; }
.turn-list { max-height: 190px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
.check-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
}
.check-row input { margin-top: 3px; }
.check-grid { display: flex; flex-wrap: wrap; gap: 8px 14px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.row input[type="text"], .row input[type="number"] { flex: 1; min-width: 140px; }
.field { display: flex; flex-direction: column; gap: 4px; }
.field label { font-size: 11.5px; color: var(--fg-muted); }
.hint { font-size: 11.5px; color: var(--fg-muted); }
.result {
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.result-ok { background: var(--ok-bg); color: var(--ok-fg); border: 1px solid currentColor; }
.result-err { background: var(--err-bg); color: var(--err-fg); border: 1px solid currentColor; }
.warn-box {
  background: var(--warn-bg);
  color: var(--warn-fg);
  border: 1px solid var(--warn-fg);
  border-radius: 6px;
  padding: 6px 9px;
  font-size: 11.5px;
}
.file-list { margin: 0; padding-left: 18px; word-break: break-all; }
.mode-tabs {
  display: inline-flex;
  gap: 6px;
  align-self: flex-start;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 4px;
  box-shadow: var(--shadow), inset 0 1px 0 var(--rim-highlight);
  backdrop-filter: blur(var(--surface-blur)) saturate(145%);
  -webkit-backdrop-filter: blur(var(--surface-blur)) saturate(145%);
}
.mode-tab {
  border: 0;
  background: transparent;
  border-radius: 999px;
  padding: 6px 14px;
  font-size: 12.5px;
  color: var(--fg-muted);
}
.mode-tab.active {
  background: var(--accent-bg);
  color: var(--accent);
  font-weight: 600;
}
.import-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.import-textarea {
  width: 100%;
  min-height: 190px;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Noto Sans SC", monospace;
  font-size: 12px;
  line-height: 1.5;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--fg);
}
.import-textarea:focus {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.footer { font-size: 11px; color: var(--fg-muted); text-align: center; padding-bottom: 4px; }
.empty { padding: 18px 10px; text-align: center; color: var(--fg-muted); font-size: 12px; }
`;

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chat Exporter</title>
<style>${css}</style>
</head>
<body>
<div id="app" class="shell">
  <div class="empty">正在连接本地 Chat Exporter 服务…</div>
</div>
<script>${jsCode}</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outHtml), { recursive: true });
fs.writeFileSync(outHtml, html, 'utf8');
process.stdout.write(`Built ${outHtml} (${Buffer.byteLength(html, 'utf8')} bytes)\n`);
