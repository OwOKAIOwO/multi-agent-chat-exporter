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
  --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans SC", "Microsoft YaHei", sans-serif);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--fg);
  font: 13px/1.5 var(--font);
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
  border-radius: 10px;
  padding: 10px 14px;
}
.brand h1 { margin: 0; font-size: 15px; font-weight: 700; }
.brand p { margin: 2px 0 0; font-size: 11.5px; color: var(--fg-muted); }
.filters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
input, select, button {
  font: inherit;
  color: var(--fg);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 5px 9px;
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
  border-radius: 10px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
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
