import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { chromium } from 'playwright-core';
import { detectSystemBrowserPath } from '../dist/exporters/pdf.js';
import {
  GeminiParser,
  parseGeminiTakeoutHtml,
  parseGeminiTakeoutJson,
  parsePastedTranscript,
} from '../dist/parsers/gemini.js';
import { readLauncherPrefs, startLocalUiServer } from '../dist/web-ui.js';

let tempRoot;
let geminiDir;
let prevPrefsPath;
let prevGeminiDir;
let prevCodexHome;
let uiServer;

function fakeSecret() {
  return ['sk', 'proj', '0123456789abcdef0123456789abcdef'].join('-');
}

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v09-test-'));
  geminiDir = path.join(tempRoot, 'gemini-exports');
  fs.mkdirSync(geminiDir, { recursive: true });

  prevPrefsPath = process.env.MACE_PREFS_PATH;
  prevGeminiDir = process.env.GEMINI_EXPORT_DIR;
  prevCodexHome = process.env.CODEX_HOME;

  process.env.MACE_PREFS_PATH = path.join(tempRoot, 'prefs.json');
  process.env.GEMINI_EXPORT_DIR = geminiDir;
  process.env.CODEX_HOME = path.join(tempRoot, 'empty-codex');

  uiServer = await startLocalUiServer({ port: 0, unref: false });
});

after(async () => {
  try {
    await uiServer?.close();
  } catch {
    // Ignore close errors.
  }
  if (prevPrefsPath === undefined) delete process.env.MACE_PREFS_PATH;
  else process.env.MACE_PREFS_PATH = prevPrefsPath;
  if (prevGeminiDir === undefined) delete process.env.GEMINI_EXPORT_DIR;
  else process.env.GEMINI_EXPORT_DIR = prevGeminiDir;
  if (prevCodexHome === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = prevCodexHome;
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('multi-agent-chat-exporter v0.9 Gemini Desktop', () => {
  it('parses Google Takeout JSON (EN/ZH + safeHtmlItem), Takeout HTML, saved Markdown, and single-block fallback', async () => {
    const takeoutJson = JSON.stringify([
      {
        header: 'Gemini Apps',
        title: 'Prompted How do I read a CSV in Node?',
        time: '2026-12-28T10:00:00.000Z',
        safeHtmlItem: [{ html: '<p>Use <code>fs.readFileSync</code> and split lines.</p>' }],
      },
      {
        header: 'Gemini 应用',
        title: '提示了 给我一个简短总结',
        time: '2026-12-28T10:05:00.000Z',
        safeHtmlItem: [{ html: '<p><b>结论</b>：直接按行解析即可。</p>' }],
      },
    ]);
    const jsonSessions = parseGeminiTakeoutJson(takeoutJson, 'MyActivity.json');
    assert.equal(jsonSessions.length, 1);
    assert.equal(jsonSessions[0].agent, 'gemini');
    assert.equal(jsonSessions[0].messages.length, 4);
    assert.equal(jsonSessions[0].messages[0].content, 'How do I read a CSV in Node?');
    assert.match(jsonSessions[0].messages[1].content, /fs\.readFileSync/);
    assert.equal(jsonSessions[0].messages[2].content, '给我一个简短总结');
    assert.match(jsonSessions[0].messages[3].content, /直接按行解析即可/);

    const takeoutHtml = `<!doctype html><html><body>
      <div class="outer-cell">
        <div class="content-cell">
          Prompted List two HTTP status codes<br>
          2026-12-29 12:00:00 UTC<br>
          <p>200 OK and 404 Not Found.</p>
        </div>
      </div>
    </body></html>`;
    const htmlSessions = parseGeminiTakeoutHtml(takeoutHtml, 'MyActivity.html');
    assert.equal(htmlSessions.length, 1);
    assert.equal(htmlSessions[0].messages.length, 2);
    assert.equal(htmlSessions[0].messages[0].content, 'List two HTTP status codes');
    assert.match(htmlSessions[0].messages[1].content, /404 Not Found/);

    const mdFile = path.join(geminiDir, 'sample-chat.md');
    fs.writeFileSync(
      mdFile,
      [
        'User: First question about TypeScript',
        '',
        'Gemini: Use strict mode in tsconfig.json.',
        '',
        'User: Second question about tests',
        '',
        'Gemini: Run node --test for quick checks.',
      ].join('\n'),
      'utf8',
    );
    const parser = new GeminiParser();
    const list = await parser.listSessions();
    assert.ok(list.length >= 1);
    const parsedMd = await parser.parseSession(list[0].sessionId);
    assert.equal(parsedMd.messages.length, 4);
    assert.equal(parsedMd.messages[0].role, 'user');
    assert.equal(parsedMd.messages[1].role, 'assistant');

    const fallback = parsePastedTranscript('Plain single block without role headers.', {
      agent: 'gemini',
      title: 'Fallback note',
    });
    assert.equal(fallback.messages.length, 1);
    assert.ok(fallback.warnings && fallback.warnings.length > 0);

    const probe = await parser.probe();
    assert.equal(probe.agent, 'gemini');
    assert.ok(probe.notes.some((n) => /cloud|Takeout|GEMINI_EXPORT_DIR/i.test(n)));
  });

  it('accepts mode=gemini/both and agent=gemini on /api/prefs', async () => {
    const base = `http://127.0.0.1:${uiServer.port}`;
    const headers = {
      'Content-Type': 'application/json',
      'X-Mace-Token': uiServer.token,
    };

    for (const mode of ['gemini', 'both']) {
      const res = await fetch(`${base}/api/prefs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode, agent: 'gemini' }),
      });
      assert.equal(res.status, 200);
      const saved = await res.json();
      assert.equal(saved.mode, mode);
      assert.equal(saved.agent, 'gemini');
    }

    const fromDisk = readLauncherPrefs();
    assert.equal(fromDisk.mode, 'both');
    assert.equal(fromDisk.agent, 'gemini');
  });

  it('protects /api/preview-pasted and /api/export-pasted, redacts secrets, and exports MD/HTML/PDF slices', async () => {
    const base = `http://127.0.0.1:${uiServer.port}`;
    const secret = fakeSecret();
    const transcript = [
      `User: My API key is ${secret}. Explain HTTP 429.`,
      'Gemini: HTTP 429 means Too Many Requests. Respect Retry-After.',
      'User: Second turn question?',
      'Gemini: Second turn answer.',
    ].join('\n\n');

    const unauthPreview = await fetch(`${base}/api/preview-pasted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: transcript }),
    });
    assert.equal(unauthPreview.status, 403);

    const unauthExport = await fetch(`${base}/api/export-pasted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: transcript }),
    });
    assert.equal(unauthExport.status, 403);

    const authHeaders = {
      'Content-Type': 'application/json',
      'X-Mace-Token': uiServer.token,
    };

    const previewRes = await fetch(`${base}/api/preview-pasted`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ content: transcript, agent: 'gemini', title: 'Rate limit note' }),
    });
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.equal(preview.turnCount, 2);
    assert.equal(preview.messageCount, 4);
    assert.ok(!JSON.stringify(preview).includes(secret), 'Preview must redact secrets');

    const outMd = path.join(tempRoot, 'pasted-turn1.md');
    const mdRes = await fetch(`${base}/api/export-pasted`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        content: transcript,
        agent: 'gemini',
        format: 'md',
        turn: '1',
        outputPath: outMd,
      }),
    });
    assert.equal(mdRes.status, 200);
    const mdReceipt = await mdRes.json();
    assert.ok(mdReceipt.redactions >= 1);
    const mdText = fs.readFileSync(outMd, 'utf8');
    assert.ok(!mdText.includes(secret));
    assert.match(mdText, /\[REDACTED:/);
    assert.match(mdText, /Too Many Requests/);
    assert.doesNotMatch(mdText, /Second turn answer/);

    const outHtml = path.join(tempRoot, 'pasted-turn2.html');
    const htmlRes = await fetch(`${base}/api/export-pasted`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        content: transcript,
        agent: 'gemini',
        format: 'html',
        turn: '2',
        outputPath: outHtml,
      }),
    });
    assert.equal(htmlRes.status, 200);
    const htmlText = fs.readFileSync(outHtml, 'utf8');
    assert.ok(!htmlText.includes(secret));
    assert.match(htmlText, /Second turn answer/);
    assert.doesNotMatch(htmlText, /Too Many Requests/);

    if (detectSystemBrowserPath()) {
      const outPdf = path.join(tempRoot, 'pasted-turn2.pdf');
      const pdfRes = await fetch(`${base}/api/export-pasted`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          content: transcript,
          agent: 'gemini',
          format: 'pdf',
          turn: '2',
          outputPath: outPdf,
        }),
      });
      assert.equal(pdfRes.status, 200);
      assert.equal(fs.readFileSync(outPdf).subarray(0, 5).toString('ascii'), '%PDF-');
    }
  });

  it('pastes, previews, and exports redacted HTML in the Web UI Import/Paste tab', async (t) => {
    const browserPath = detectSystemBrowserPath();
    if (!browserPath) {
      t.skip('No local Chrome/Edge/Chromium browser found.');
      return;
    }

    const secret = fakeSecret();
    const outHtml = path.join(tempRoot, 'ui-import-out.html');
    const transcript = [
      `User: Token ${secret} — summarize retries.`,
      'Gemini: Use exponential backoff with jitter.',
      'User: What about timeouts?',
      'Gemini: Set per-request and total deadlines.',
    ].join('\n\n');

    const browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const errors = [];
    try {
      const context = await browser.newContext({ viewport: { width: 1120, height: 860 } });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });

      const url = `http://127.0.0.1:${uiServer.port}/?agent=gemini&tab=import&theme=gemini&lang=zh&token=${encodeURIComponent(uiServer.token)}`;
      await page.goto(url, { waitUntil: 'networkidle' });

      const area = page.locator('textarea.import-textarea');
      await area.waitFor({ state: 'visible' });
      await area.fill(transcript);

      await page.locator('button', { hasText: '解析预览' }).click();
      await page.locator('.session-meta .pill', { hasText: '2 轮对话' }).waitFor({ state: 'visible' });

      await page.locator('button.seg-btn', { hasText: 'HTML (.html)' }).click();
      const outInput = page.locator('.field input[type="text"]');
      await outInput.fill(outHtml);

      await page.locator('button.btn-primary').click();
      await page.locator('.result-ok').waitFor({ state: 'visible', timeout: 15000 });

      const exported = fs.readFileSync(outHtml, 'utf8');
      assert.ok(!exported.includes(secret));
      assert.match(exported, /\[REDACTED:/);
      assert.match(exported, /exponential backoff/);
      assert.match(exported, /total deadlines/);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });

  it('keeps Windows WPF float script BOM/AST clean and macOS Swift Gemini hooks balanced', () => {
    const ps1Path = path.resolve('floating/windows/chat-exporter-float.ps1');
    const ps1Bytes = fs.readFileSync(ps1Path);
    assert.ok(
      ps1Bytes.length >= 3 && ps1Bytes[0] === 0xef && ps1Bytes[1] === 0xbb && ps1Bytes[2] === 0xbf,
      'chat-exporter-float.ps1 must have UTF-8 BOM',
    );
    const ps1Text = ps1Bytes.toString('utf8');
    assert.match(ps1Text, /function Find-GeminiWindowRect/);
    assert.match(ps1Text, /tab=import/);

    if (process.platform === 'win32') {
      const check = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `$t=$null;$e=$null;[System.Management.Automation.Language.Parser]::ParseFile($env:MACE_PS1,[ref]$t,[ref]$e)|Out-Null;if($e.Count -gt 0){$e|ForEach-Object{Write-Error $_};exit 1}`,
        ],
        { env: { ...process.env, MACE_PS1: ps1Path }, encoding: 'utf8' },
      );
      assert.equal(check.status, 0, `PowerShell AST check failed: ${check.stderr}`);
    }

    const swiftPath = path.resolve('floating/macos/ChatExporterFloat.swift');
    const swiftText = fs.readFileSync(swiftPath, 'utf8');
    assert.match(swiftText, /func isGeminiApp/);
    assert.match(swiftText, /"both"/);
    assert.match(swiftText, /URLQueryItem\(name:\s*"tab",\s*value:\s*"import"\)/);
    let depth = 0;
    for (const ch of swiftText) {
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      assert.ok(depth >= 0, 'Unbalanced closing brace in ChatExporterFloat.swift');
    }
    assert.equal(depth, 0, 'Unbalanced braces in ChatExporterFloat.swift');
  });
});
