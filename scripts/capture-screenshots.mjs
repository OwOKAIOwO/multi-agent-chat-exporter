import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { exportToHtml } from '../dist/exporters/html.js';
import { detectSystemBrowserPath } from '../dist/exporters/pdf.js';
import { getParser } from '../dist/parsers/index.js';
import { redactSession } from '../dist/utils/redact.js';
import { startLocalUiServer } from '../dist/web-ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'images');
fs.mkdirSync(outDir, { recursive: true });

const browserPath = detectSystemBrowserPath();
if (!browserPath) {
  throw new Error('No local Chrome/Edge/Chromium browser found. Set MACE_BROWSER_PATH.');
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-shots-'));
const codexHome = path.join(tempRoot, 'codex');
const agyDir = path.join(tempRoot, 'agy');
const claudeDir = path.join(tempRoot, 'claude');
const dshDir = path.join(tempRoot, 'dsh');
const exportDir = path.join(tempRoot, 'chat-exports');
fs.mkdirSync(exportDir, { recursive: true });

const prevEnv = {
  CODEX_HOME: process.env.CODEX_HOME,
  ANTIGRAVITY_DIR: process.env.ANTIGRAVITY_DIR,
  CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
  DSH_HOME: process.env.DSH_HOME,
  MACE_PREFS_PATH: process.env.MACE_PREFS_PATH,
};

process.env.CODEX_HOME = codexHome;
process.env.ANTIGRAVITY_DIR = agyDir;
process.env.CLAUDE_CONFIG_DIR = claudeDir;
process.env.DSH_HOME = dshDir;
process.env.MACE_PREFS_PATH = path.join(tempRoot, 'prefs.json');

// Assemble fake secret at runtime so secret scanners never flag this script.
const FAKE_KEY = ['sk', 'proj', 'DEMOFAKEKEY1234567890ABCDEFGHIJ'].join('-');

function writeSeed(target, lines) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, lines.join('\n'), 'utf8');
}

// 1. Codex synthetic session (3 turns, 2 models, table, code block, fake key, tool call)
writeSeed(path.join(codexHome, 'sessions/2026/12/20/rollout-codex-auth-01.jsonl'), [
  JSON.stringify({
    timestamp: '2026-12-20T09:10:00.000Z',
    type: 'session_meta',
    payload: { id: 'codex-auth-01', cwd: '/workspace/auth-service', cli_version: '0.180.0' },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:10:01.000Z',
    type: 'turn_context',
    payload: { model: 'gpt-5.3-codex' },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:10:02.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: `Debug OAuth token refresh race condition (test key: ${FAKE_KEY})` }],
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:10:05.000Z',
    type: 'response_item',
    payload: {
      type: 'reasoning',
      summary: [{ text: 'Two concurrent 401 responses trigger refreshToken() without a shared in-flight promise.' }],
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:10:07.000Z',
    type: 'response_item',
    payload: {
      type: 'function_call',
      call_id: 'call-1',
      name: 'run_tests',
      arguments: JSON.stringify({ suite: 'auth-refresh.test.ts' }),
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:10:09.000Z',
    type: 'response_item',
    payload: {
      type: 'function_call_output',
      call_id: 'call-1',
      output: 'PASS auth-refresh.test.ts (3 tests, 42ms)',
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:10:12.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'assistant',
      content: [{
        type: 'output_text',
        text: [
          'Two parallel requests saw a `401` and rotated the refresh token twice. Deduplicate them with a shared promise:',
          '',
          '```ts',
          'let inflightRefresh: Promise<string> | null = null;',
          '',
          'export function getFreshToken(refresh: () => Promise<string>): Promise<string> {',
          '  if (!inflightRefresh) {',
          '    inflightRefresh = refresh().finally(() => {',
          '      inflightRefresh = null;',
          '    });',
          '  }',
          '  return inflightRefresh;',
          '}',
          '```',
          '',
          '| Approach | Parallel refresh calls | Multi-tab safe |',
          '| :--- | :--- | :--- |',
          '| Current code | 2+ (triggers reuse revoke) | No |',
          '| Shared promise | 1 per tab | No |',
          '| Web Locks / mutex | 1 across tabs | Yes |',
        ].join('\n'),
      }],
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:14:00.000Z',
    type: 'turn_context',
    payload: { model: 'o4-mini' },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:14:01.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: 'Should we clear inflightRefresh in finally or on error only?' }],
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:14:04.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Always clear it in `finally` so later expirations request a fresh token instead of reusing a resolved one.' }],
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:18:00.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: 'Add a regression test for three concurrent 401 calls.' }],
    },
  }),
  JSON.stringify({
    timestamp: '2026-12-20T09:18:05.000Z',
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Added a `Promise.all` test asserting `refresh()` is called exactly once and all three callers receive the new token.' }],
    },
  }),
]);

// 2. Antigravity synthetic session (2 turns)
writeSeed(path.join(agyDir, 'brain/agy-index-02/.system_generated/logs/transcript_full.jsonl'), [
  JSON.stringify({
    step_index: 0,
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    created_at: '2026-12-22T14:20:00.000Z',
    content: 'Plan zero-downtime Postgres composite index migration',
  }),
  JSON.stringify({
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-12-22T14:20:08.000Z',
    model: 'gemini-4-neon-high',
    content: 'Use `CREATE INDEX CONCURRENTLY` outside a transaction block, then verify `indisvalid = true` in `pg_index`.',
  }),
  JSON.stringify({
    step_index: 2,
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    created_at: '2026-12-22T14:24:00.000Z',
    content: 'Give me the rollback SQL if build fails halfway',
  }),
  JSON.stringify({
    step_index: 3,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-12-22T14:24:05.000Z',
    model: 'gemini-4-neon-high',
    content: 'Run `DROP INDEX CONCURRENTLY IF EXISTS idx_orders_org_created;` to clear any invalid index.',
  }),
]);

// 3. Claude Code synthetic session (2 turns)
writeSeed(path.join(claudeDir, 'projects/-workspace-web/cc-hmr-03.jsonl'), [
  JSON.stringify({
    type: 'custom-title',
    timestamp: '2026-12-24T11:00:00.000Z',
    customTitle: 'Fix Vite HMR reconnect loop behind Nginx',
  }),
  JSON.stringify({
    type: 'user',
    uuid: 'u-1',
    timestamp: '2026-12-24T11:00:02.000Z',
    cwd: '/workspace/web',
    message: { role: 'user', content: 'HMR WebSocket keeps reconnecting every 2 seconds.' },
  }),
  JSON.stringify({
    type: 'assistant',
    uuid: 'a-1',
    timestamp: '2026-12-24T11:00:06.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-4',
      content: [{ type: 'text', text: 'Forward `Upgrade` and `Connection "upgrade"` headers in Nginx with `proxy_http_version 1.1;`.' }],
    },
  }),
  JSON.stringify({
    type: 'user',
    uuid: 'u-2',
    timestamp: '2026-12-24T11:02:00.000Z',
    cwd: '/workspace/web',
    message: { role: 'user', content: 'Confirmed, reconnect loop is gone.' },
  }),
  JSON.stringify({
    type: 'assistant',
    uuid: 'a-2',
    timestamp: '2026-12-24T11:02:03.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-4',
      content: [{ type: 'text', text: 'Great. Pin `server.hmr.clientPort` only if TLS terminates on a non-standard port.' }],
    },
  }),
]);

async function sanitizePathsInPage(page, tempExportDir) {
  await page.evaluate((prefix) => {
    const normalize = (s) => s.replaceAll('\\', '/');
    const normPrefix = normalize(prefix).replace(/\/+$/, '');
    const fakeDir = '~/Desktop/chat-exports';
    const input = document.querySelector('input[aria-label="导出文件路径"], input[aria-label="Destination file path"]');
    if (input && input.value) {
      const nv = normalize(input.value);
      if (nv.includes(normPrefix)) {
        input.value = nv.replace(normPrefix, fakeDir);
      } else {
        input.value = `${fakeDir}/${nv.split('/').pop() || 'export.md'}`;
      }
    }
    for (const li of document.querySelectorAll('.file-list li')) {
      const nv = normalize(li.textContent || '');
      if (nv.includes(normPrefix)) {
        li.textContent = nv.replace(normPrefix, fakeDir);
      }
    }
  }, tempExportDir);
}

let server;
let browser;
try {
  server = await startLocalUiServer({ port: 0, unref: false });
  browser = await chromium.launch({ executablePath: browserPath, headless: true });

  // Shot 1: Chinese UI in Gemini Mist theme with real export receipt
  {
    const ctx = await browser.newContext({ viewport: { width: 1120, height: 860 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(server.buildUrl({ agent: 'all', session: 'codex-auth-01', theme: 'gemini', fillStyle: 'gradient', lang: 'zh' }), { waitUntil: 'load' });
    await page.getByText('codex-auth-01').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: '指定轮次' }).click();
    await page.getByRole('button', { name: '首轮' }).click();
    const outFile = path.join(exportDir, 'codex-auth-01-t1.md');
    await page.getByLabel('导出文件路径').fill(outFile);
    await page.getByRole('button', { name: '导出', exact: true }).click();
    await page.getByText(/导出完成：/).waitFor({ timeout: 10000 });
    await sanitizePathsInPage(page, exportDir);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(outDir, 'ui-gemini-zh.png'), fullPage: true });
    await ctx.close();
  }

  // Shot 2: English UI in Gemini Mist theme with real export receipt
  {
    const ctx = await browser.newContext({ viewport: { width: 1120, height: 860 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(server.buildUrl({ agent: 'all', session: 'codex-auth-01', theme: 'gemini', fillStyle: 'gradient', lang: 'en' }), { waitUntil: 'load' });
    await page.getByText('codex-auth-01').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Specific turns' }).click();
    await page.getByRole('button', { name: 'First' }).click();
    const outFile = path.join(exportDir, 'codex-auth-01-t1.md');
    await page.getByLabel('Destination file path').fill(outFile);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByText(/^Done:/).waitFor({ timeout: 10000 });
    await sanitizePathsInPage(page, exportDir);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(outDir, 'ui-gemini-en.png'), fullPage: true });
    await ctx.close();
  }

  // Shot 3: Themes & Liquid Glass floating orb composite (4 uncropped live UI thumbnails + orbs/pill)
  {
    const thumbThemes = [
      { id: 'gemini', label: 'Gemini Mist' },
      { id: 'midnight', label: 'Quiet Slate' },
      { id: 'sakura', label: 'Dusty Sakura' },
      { id: 'terminal', label: 'Soft Terminal' },
    ];
    const thumbs = [];
    for (const t of thumbThemes) {
      const ctx = await browser.newContext({ viewport: { width: 1120, height: 680 }, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await page.goto(server.buildUrl({ agent: 'all', session: 'codex-auth-01', theme: t.id, fillStyle: 'gradient', lang: 'en' }), { waitUntil: 'load' });
      await page.getByText('codex-auth-01').first().waitFor({ timeout: 5000 });
      await sanitizePathsInPage(page, exportDir);
      await page.waitForTimeout(120);
      const buf = await page.screenshot({ type: 'png', fullPage: true });
      thumbs.push({ ...t, dataUri: `data:image/png;base64,${buf.toString('base64')}` });
      await ctx.close();
    }

    const svgIcon = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 14a3 3 0 0 1-3 3H9l-4 3v-3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z"/><path d="M12 7v6"/><path d="M9.5 10.5 12 13l2.5-2.5"/></svg>`;
    const orbs = [
      { name: 'Gemini Mist', bg: 'linear-gradient(135deg, rgba(107,155,245,0.82), rgba(154,127,240,0.82) 52%, rgba(201,139,184,0.80))', fg: '#f8faff' },
      { name: 'Quiet Slate', bg: 'linear-gradient(135deg, rgba(43,52,71,0.88), rgba(29,36,51,0.90))', fg: '#e2e8f2' },
      { name: 'Soft Ivory', bg: 'linear-gradient(135deg, rgba(250,249,246,0.92), rgba(234,231,224,0.88))', fg: '#2e3440' },
      { name: 'Mist Aurora', bg: 'linear-gradient(135deg, rgba(45,92,98,0.86), rgba(29,53,60,0.90))', fg: '#e3f2f2' },
      { name: 'Dusty Sakura', bg: 'linear-gradient(135deg, rgba(220,163,184,0.84), rgba(189,122,149,0.84))', fg: '#fff7fa' },
      { name: 'Warm Sand', bg: 'linear-gradient(135deg, rgba(223,191,134,0.84), rgba(181,142,82,0.84))', fg: '#fffbf2' },
      { name: 'Soft Terminal', bg: 'linear-gradient(135deg, rgba(40,84,67,0.86), rgba(25,46,38,0.90))', fg: '#dcefe4' },
    ];

    const compositeHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
      * { box-sizing: border-box; }
      body {
        margin: 0; width: 1200px; padding: 26px 32px 30px;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Microsoft YaHei", sans-serif;
        color: #1f2937;
        background:
          radial-gradient(circle at 12% 18%, rgba(107,155,245,0.16), transparent 38%),
          radial-gradient(circle at 86% 14%, rgba(154,127,240,0.16), transparent 38%),
          radial-gradient(circle at 50% 90%, rgba(201,139,184,0.12), transparent 44%),
          #f3f5fa;
      }
      .hdr { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 14px; }
      .hdr h2 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
      .hdr span { font-size: 12px; color: #5b6478; }
      .orb-strip {
        display: flex; align-items: center; justify-content: space-between; gap: 14px;
        background: rgba(255,255,255,0.62); backdrop-filter: blur(18px);
        border: 1px solid rgba(140,152,188,0.22); border-radius: 16px;
        padding: 16px 24px; margin-bottom: 18px;
        box-shadow: 0 8px 24px rgba(31,41,55,0.06), inset 0 1px 0 rgba(255,255,255,0.85);
      }
      .orb-item { display: flex; flex-direction: column; align-items: center; gap: 7px; font-size: 11px; color: #4b5563; }
      .orb {
        position: relative; width: 54px; height: 54px; border-radius: 999px;
        display: flex; align-items: center; justify-content: center;
        border: 1.4px solid rgba(255,255,255,0.72);
        box-shadow: 0 8px 18px rgba(30,41,59,0.18), inset 0 1px 1px rgba(255,255,255,0.65);
        overflow: hidden;
      }
      .orb::before {
        content: ""; position: absolute; left: 4px; right: 4px; top: 2px; height: 26px;
        border-radius: 999px;
        background: linear-gradient(180deg, rgba(255,255,255,0.38), rgba(255,255,255,0));
        pointer-events: none;
      }
      .pill-btn {
        position: relative; height: 46px; padding: 0 18px; border-radius: 999px;
        display: inline-flex; align-items: center; gap: 7px; font-weight: 600; font-size: 13px;
        color: #f8faff;
        background: linear-gradient(135deg, rgba(107,155,245,0.85), rgba(154,127,240,0.84) 52%, rgba(201,139,184,0.82));
        border: 1.4px solid rgba(255,255,255,0.72);
        box-shadow: 0 8px 18px rgba(78,93,140,0.22), inset 0 1px 1px rgba(255,255,255,0.65);
      }
      .pill-btn::before {
        content: ""; position: absolute; left: 6px; right: 6px; top: 2px; height: 20px;
        border-radius: 999px; background: linear-gradient(180deg, rgba(255,255,255,0.34), rgba(255,255,255,0));
      }
      .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; }
      .card {
        background: rgba(255,255,255,0.72); border: 1px solid rgba(140,152,188,0.24);
        border-radius: 12px; overflow: hidden;
        box-shadow: 0 8px 22px rgba(31,41,55,0.08);
      }
      .card-bar {
        display: flex; align-items: center; justify-content: space-between;
        padding: 6px 12px; font-size: 11px; font-weight: 600; color: #475569;
        background: rgba(255,255,255,0.85); border-bottom: 1px solid rgba(148,163,184,0.18);
      }
      .dots { display: inline-flex; gap: 5px; }
      .dots i { width: 8px; height: 8px; border-radius: 99px; display: inline-block; background: #cbd5e1; }
      .card img { display: block; width: 100%; height: auto; }
    </style></head><body>
      <div class="hdr">
        <h2>Liquid Glass Floating Orb &amp; Theme Presets</h2>
        <span>7 muted presets + Solid / Gradient toggle + Custom color picker</span>
      </div>
      <div class="orb-strip">
        ${orbs.map((o) => `<div class="orb-item"><div class="orb" style="background:${o.bg};color:${o.fg}">${svgIcon}</div><span>${o.name}</span></div>`).join('')}
        <div class="orb-item"><div class="pill-btn">${svgIcon}<span>Export</span></div><span>Pill Mode</span></div>
      </div>
      <div class="grid">
        ${thumbs.map((t) => `<div class="card"><div class="card-bar"><span class="dots"><i></i><i></i><i></i></span><span>${t.label}</span></div><img src="${t.dataUri}" alt="${t.label}"></div>`).join('')}
      </div>
    </body></html>`;

    const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.setContent(compositeHtml, { waitUntil: 'load' });
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(outDir, 'themes-and-orb.png'), fullPage: true });
    await ctx.close();
  }

  // Shot 4: Exported HTML preview (real exportToHtml output on synthetic redacted session)
  {
    const codexParser = getParser('codex');
    const rawSession = await codexParser.parseSession('codex-auth-01', {
      includeReasoning: true,
      includeToolCalls: true,
      includeSystem: false,
      includeInternalEvents: false,
    });
    const report = redactSession(rawSession, { enabled: true });
    const html = exportToHtml(report.session, {
      redactionReport: report,
      redactEnabled: true,
      expandReasoning: false,
      expandTools: false,
    });
    const ctx = await browser.newContext({ viewport: { width: 1040, height: 960 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(outDir, 'exported-html-preview.png'), fullPage: false });
    await ctx.close();
  }

  for (const name of ['ui-gemini-zh.png', 'ui-gemini-en.png', 'themes-and-orb.png', 'exported-html-preview.png']) {
    const size = fs.statSync(path.join(outDir, name)).size;
    process.stdout.write(`Captured docs/images/${name} (${size} bytes)\n`);
  }
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
