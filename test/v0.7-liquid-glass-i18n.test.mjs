import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v07-test-'));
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

describe('multi-agent-chat-exporter v0.7 Liquid Glass, colors & i18n', () => {
  it('validates gemini/custom theme, fillStyle, hex colors, and lang on /api/prefs', async () => {
    const base = `http://127.0.0.1:${uiServer.port}`;
    const headers = {
      'Content-Type': 'application/json',
      'X-Mace-Token': uiServer.token,
    };

    const badFill = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ fillStyle: 'neon' }),
    });
    assert.equal(badFill.status, 400);

    const badHex = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ customColor: 'not-a-color' }),
    });
    assert.equal(badHex.status, 400);

    const badLang = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ lang: 'jp' }),
    });
    assert.equal(badLang.status, 400);

    const ok = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        theme: 'custom',
        fillStyle: 'solid',
        customColor: '#5b8def',
        customColor2: '#9a7ff0',
        lang: 'en',
      }),
    });
    assert.equal(ok.status, 200);
    const saved = readLauncherPrefs();
    assert.equal(saved.theme, 'custom');
    assert.equal(saved.fillStyle, 'solid');
    assert.equal(saved.customColor, '#5b8def');
    assert.equal(saved.customColor2, '#9a7ff0');
    assert.equal(saved.lang, 'en');
  });

  it('switches language, fill style, and custom color picker live in Playwright', async (t) => {
    const browserPath = detectSystemBrowserPath();
    if (!browserPath) {
      t.skip('No local Chrome/Edge/Chromium browser found.');
      return;
    }

    const url = uiServer.buildUrl({
      agent: 'codex',
      theme: 'gemini',
      fillStyle: 'gradient',
      lang: 'en',
    });
    const browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const errors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1120, height: 780 } });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });

      await page.goto(url, { waitUntil: 'load' });
      await page.getByText('No matching local sessions').waitFor({ timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'gemini');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.fill), 'gradient');
      assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');

      // Switch fill style to solid
      await page.getByRole('button', { name: 'Fill style' }).click();
      assert.equal(await page.evaluate(() => document.documentElement.dataset.fill), 'solid');

      // Switch to custom theme and pick a color
      await page.getByLabel('Theme').selectOption('custom');
      const picker = page.getByLabel('Primary color');
      await picker.waitFor({ timeout: 5000 });
      await picker.fill('#5b8def');
      await picker.dispatchEvent('change');

      // Switch language back to Chinese
      await page.getByRole('button', { name: 'Switch language' }).click();
      await page.getByText('没有匹配的本地会话').waitFor({ timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.lang), 'zh-CN');

      await page.waitForTimeout(300);
      const persisted = readLauncherPrefs();
      assert.equal(persisted.theme, 'custom');
      assert.equal(persisted.fillStyle, 'solid');
      assert.equal(persisted.customColor, '#5b8def');
      assert.equal(persisted.lang, 'zh');
      assert.deepEqual(errors, [], `unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await browser.close();
    }
  });

  it('ships Liquid Glass Windows WPF orb, macOS NSVisualEffectView orb, and linked bilingual READMEs', () => {
    const ps1Path = path.resolve('floating/windows/chat-exporter-float.ps1');
    const ps1Buf = fs.readFileSync(ps1Path);
    assert.equal(ps1Buf[0], 0xef, 'chat-exporter-float.ps1 must keep UTF-8 BOM');
    assert.equal(ps1Buf[1], 0xbb);
    assert.equal(ps1Buf[2], 0xbf);
    const ps1Text = ps1Buf.toString('utf8');
    for (const id of THEME_IDS) {
      assert.ok(ps1Text.includes(id), `Windows script missing theme "${id}"`);
    }
    assert.ok(ps1Text.includes('ColorDialog'));
    assert.ok(ps1Text.includes('fillStyle'));
    assert.ok(ps1Text.includes('lang'));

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

    const swiftText = fs.readFileSync(path.resolve('floating/macos/ChatExporterFloat.swift'), 'utf8');
    for (const id of THEME_IDS) {
      assert.ok(swiftText.includes(`"${id}"`), `macOS Swift launcher missing theme "${id}"`);
    }
    assert.ok(swiftText.includes('NSVisualEffectView'));
    assert.ok(swiftText.includes('NSColorPanel'));
    assert.ok(swiftText.includes('decodeIfPresent'));
    let depth = 0;
    for (const ch of swiftText) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      assert.ok(depth >= 0, 'Unbalanced closing brace in ChatExporterFloat.swift');
    }
    assert.equal(depth, 0, 'Unbalanced braces in ChatExporterFloat.swift');

    const zhReadme = fs.readFileSync(path.resolve('README.md'), 'utf8');
    const enReadme = fs.readFileSync(path.resolve('README.en.md'), 'utf8');
    assert.match(zhReadme, /README\.en\.md/);
    assert.match(enReadme, /README\.md/);
    assert.match(enReadme, /Gemini Mist/);
    assert.match(enReadme, /jiamu\.xihu@gmail\.com/);
  });
});
