import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  maybeAutoLaunchFloatingOrb,
  readLauncherPrefs,
  startLocalUiServer,
} from '../dist/web-ui.js';

let tempRoot;
let prevPrefsPath;
let prevHost;
let uiServer;

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v08-test-'));
  prevPrefsPath = process.env.MACE_PREFS_PATH;
  prevHost = process.env.MACE_HOST;
  process.env.MACE_PREFS_PATH = path.join(tempRoot, 'prefs.json');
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
  if (prevHost === undefined) delete process.env.MACE_HOST;
  else process.env.MACE_HOST = prevHost;
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('multi-agent-chat-exporter v0.8 Codex bind & standby hardening', () => {
  it('defaults bindCodex to true, persists toggles, and rejects non-boolean values', async () => {
    const base = `http://127.0.0.1:${uiServer.port}`;
    const headers = {
      'Content-Type': 'application/json',
      'X-Mace-Token': uiServer.token,
    };

    const getRes = await fetch(`${base}/api/prefs`, { headers: { 'X-Mace-Token': uiServer.token } });
    assert.equal(getRes.status, 200);
    const defaults = await getRes.json();
    assert.equal(defaults.bindCodex, true);

    const bad = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ bindCodex: 'yes' }),
    });
    assert.equal(bad.status, 400);

    const off = await fetch(`${base}/api/prefs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ bindCodex: false }),
    });
    assert.equal(off.status, 200);
    assert.equal(readLauncherPrefs().bindCodex, false);

    // Must not auto-launch when MACE_HOST is not codex or when bindCodex is false.
    delete process.env.MACE_HOST;
    assert.equal(maybeAutoLaunchFloatingOrb(), false);
    process.env.MACE_HOST = 'codex';
    assert.equal(maybeAutoLaunchFloatingOrb(), false);
  });

  it('sets MACE_HOST=codex in codex-plugin/.mcp.json and forwards extra args in launch-hidden.vbs', () => {
    const mcpJson = JSON.parse(fs.readFileSync(path.resolve('codex-plugin/.mcp.json'), 'utf8'));
    assert.equal(mcpJson.mcpServers?.chat_exporter?.env?.MACE_HOST, 'codex');

    const vbsText = fs.readFileSync(path.resolve('floating/windows/launch-hidden.vbs'), 'utf8');
    assert.match(vbsText, /WScript\.Arguments\.Count/);
    assert.match(vbsText, /extraArgs/);
  });

  it('ships standby-hardened Windows WPF and macOS Swift floating launchers', () => {
    const ps1Path = path.resolve('floating/windows/chat-exporter-float.ps1');
    const ps1Buf = fs.readFileSync(ps1Path);
    assert.equal(ps1Buf[0], 0xef, 'chat-exporter-float.ps1 must keep UTF-8 BOM');
    assert.equal(ps1Buf[1], 0xbb);
    assert.equal(ps1Buf[2], 0xbf);
    const ps1Text = ps1Buf.toString('utf8');
    for (const token of [
      'SoftwareOnly',
      'SetWindowPos',
      'PowerModeChanged',
      'SessionSwitch',
      'DisplaySettingsChanged',
      'bindCodex',
      '--codex-bound',
      'Write-FloatLog',
    ]) {
      assert.ok(ps1Text.includes(token), `Windows script missing "${token}"`);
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

    const swiftText = fs.readFileSync(path.resolve('floating/macos/ChatExporterFloat.swift'), 'utf8');
    for (const token of [
      'didWakeNotification',
      'screensDidWakeNotification',
      'sessionDidBecomeActiveNotification',
      'bindCodex',
      '--codex-bound',
      'recoverVisibility',
    ]) {
      assert.ok(swiftText.includes(token), `macOS Swift launcher missing "${token}"`);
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
