import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { chromium } from 'playwright-core';
import { detectSystemBrowserPath } from '../dist/exporters/pdf.js';
import {
  THEME_IDS,
  readLauncherPrefs,
  startLocalUiServer,
} from '../dist/web-ui.js';

let tempRoot;
let prevPrefsPath;
let prevCodexHome;
let uiServer;

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v06-test-'));
  prevPrefsPath = process.env.MACE_PREFS_PATH;
  prevCodexHome = process.env.CODEX_HOME;
  process.env.MACE_PREFS_PATH = path.join(tempRoot, 'prefs.json');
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
  if (prevCodexHome === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = prevCodexHome;
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('multi-agent-chat-exporter v0.6 floating icons & themes', () => {
  it('protects /api/prefs, persists valid launcher prefs, and rejects invalid values', async () => {
    const base = `http://127.0.0.1:${uiServer.port}`;

    const unauth = await fetch(`${base}/api/prefs`);
    assert.equal(unauth.status, 403);

    const initGet = await fetch(`${base}/api/prefs`, {
      headers: { 'X-Mace-Token': uiServer.token },
    });
    assert.equal(initGet.status, 200);
    const defaults = await initGet.json();
    assert.equal(defaults.theme, 'midnight');
    assert.equal(defaults.shape, 'orb');
    assert.equal(defaults.mode, 'always');

    const badTheme = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Mace-Token': uiServer.token },
      body: JSON.stringify({ theme: 'invalid-theme' }),
    });
    assert.equal(badTheme.status, 400);

    const okPost = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Mace-Token': uiServer.token },
      body: JSON.stringify({ theme: 'aurora', shape: 'pill', mode: 'codex', x: 420.6, y: 180.2 }),
    });
    assert.equal(okPost.status, 200);
    const updated = await okPost.json();
    assert.equal(updated.theme, 'aurora');
    assert.equal(updated.shape, 'pill');
    assert.equal(updated.mode, 'codex');
    assert.equal(updated.x, 421);
    assert.equal(updated.y, 180);

    const fromDisk = readLauncherPrefs();
    assert.equal(fromDisk.theme, 'aurora');
    assert.equal(fromDisk.shape, 'pill');
    assert.equal(fromDisk.mode, 'codex');
  });

  it('emits MACE_UI_READY JSON line with requested theme in mace ui --ready-json', async () => {
    const child = spawn(
      process.execPath,
      [path.resolve('dist/cli.js'), 'ui', '--no-open', '--ready-json', '--theme', 'aurora'],
      {
        env: { ...process.env, MACE_PREFS_PATH: process.env.MACE_PREFS_PATH },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    try {
      const readyLine = await new Promise((resolve, reject) => {
        let buf = '';
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for MACE_UI_READY. Output: ${buf}`)), 8000);
        child.stdout.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          const lines = buf.split(/\r?\n/);
          const found = lines.find((l) => l.startsWith('MACE_UI_READY '));
          if (found) {
            clearTimeout(timer);
            resolve(found);
          }
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`CLI exited early with code ${code}. Output: ${buf}`));
        });
      });

      const payload = JSON.parse(readyLine.slice('MACE_UI_READY '.length));
      assert.match(payload.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
      assert.match(payload.url, /theme=aurora/);
      assert.match(payload.token, /^[0-9a-f]{48}$/);
    } finally {
      child.kill('SIGTERM');
    }
  });

  it('applies ?theme= in Playwright and syncs theme changes back to /api/prefs', async (t) => {
    const browserPath = detectSystemBrowserPath();
    if (!browserPath) {
      t.skip('No local Chrome/Edge/Chromium browser found.');
      return;
    }

    const url = uiServer.buildUrl({ agent: 'codex', theme: 'aurora' });
    const browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const errors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1080, height: 760 } });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });

      await page.goto(url, { waitUntil: 'load' });
      const select = page.getByLabel('主题风格');
      await select.waitFor({ timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'aurora');

      await select.selectOption('sakura');
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'sakura');
      // Wait briefly for the async POST /api/prefs sync.
      await page.waitForTimeout(300);
      assert.equal(readLauncherPrefs().theme, 'sakura');
      assert.deepEqual(errors, [], `unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await browser.close();
    }
  });

  it('ships valid Windows WPF script (UTF-8 BOM, zero AST errors) and macOS Swift launcher', () => {
    const ps1Path = path.resolve('floating/windows/chat-exporter-float.ps1');
    const ps1Buf = fs.readFileSync(ps1Path);
    assert.equal(ps1Buf[0], 0xef, 'chat-exporter-float.ps1 must have UTF-8 BOM for PowerShell 5.1');
    assert.equal(ps1Buf[1], 0xbb);
    assert.equal(ps1Buf[2], 0xbf);
    const ps1Text = ps1Buf.toString('utf8');
    for (const id of THEME_IDS) {
      assert.ok(ps1Text.includes(id), `Windows floating script missing theme "${id}"`);
    }

    if (process.platform === 'win32') {
      const res = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "$t=$null;$e=$null;[void][System.Management.Automation.Language.Parser]::ParseFile($env:MACE_PS1,[ref]$t,[ref]$e);if($e -and $e.Count -gt 0){$e|%{$_.Message};exit 1}",
        ],
        { env: { ...process.env, MACE_PS1: ps1Path }, encoding: 'utf8', windowsHide: true },
      );
      assert.equal(res.status, 0, `PS1 parse errors: ${res.stdout}\n${res.stderr}`);
    }

    const swiftPath = path.resolve('floating/macos/ChatExporterFloat.swift');
    const swiftText = fs.readFileSync(swiftPath, 'utf8');
    for (const id of THEME_IDS) {
      assert.ok(swiftText.includes(`"${id}"`), `macOS Swift launcher missing theme "${id}"`);
    }
    let depth = 0;
    for (const ch of swiftText) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      assert.ok(depth >= 0, 'Unbalanced closing brace in ChatExporterFloat.swift');
    }
    assert.equal(depth, 0, 'Unbalanced braces in ChatExporterFloat.swift');
  });
});
