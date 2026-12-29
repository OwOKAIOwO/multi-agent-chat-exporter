import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ReadResourceResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { chromium } from 'playwright-core';
import { detectSystemBrowserPath } from '../dist/exporters/pdf.js';
import { startLocalUiServer } from '../dist/web-ui.js';

let tempRoot;
let codexHome;
let prevCodexHome;
let uiServer;
let mcpClient;
let mcpTransport;

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v05-test-'));
  codexHome = path.join(tempRoot, 'codex');
  const rolloutPath = path.join(codexHome, 'sessions/2026/12/27/rollout-codex-ui-1.jsonl');
  fs.mkdirSync(path.dirname(rolloutPath), { recursive: true });
  fs.writeFileSync(
    rolloutPath,
    [
      JSON.stringify({
        timestamp: '2026-12-27T01:00:00.000Z',
        type: 'session_meta',
        payload: { id: 'codex-ui-1', cwd: '/repo/demo', cli_version: '0.180.0' },
      }),
      JSON.stringify({
        timestamp: '2026-12-27T01:00:01.000Z',
        type: 'turn_context',
        payload: { model: 'gpt-test-1' },
      }),
      JSON.stringify({
        timestamp: '2026-12-27T01:00:02.000Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'First Codex question with sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234' }],
        },
      }),
      JSON.stringify({
        timestamp: '2026-12-27T01:00:03.000Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'First Codex answer.' }],
        },
      }),
      JSON.stringify({
        timestamp: '2026-12-27T01:01:00.000Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Second Codex question' }],
        },
      }),
      JSON.stringify({
        timestamp: '2026-12-27T01:01:02.000Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'Second Codex answer.' }],
        },
      }),
    ].join('\n'),
    'utf8',
  );

  prevCodexHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexHome;

  uiServer = await startLocalUiServer({ port: 0, unref: false });

  mcpTransport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve('dist/mcp-server.js')],
    env: {
      ...process.env,
      ANTIGRAVITY_DIR: path.join(tempRoot, 'empty-agy'),
      CODEX_HOME: codexHome,
      CLAUDE_CONFIG_DIR: path.join(tempRoot, 'empty-claude'),
      DSH_HOME: path.join(tempRoot, 'empty-dsh'),
      GEMINI_EXPORT_DIR: path.join(tempRoot, 'empty-gemini'),
    },
  });
  mcpClient = new Client({ name: 'mace-v05-client', version: '0.5.0' });
  await mcpClient.connect(mcpTransport);
});

after(async () => {
  try {
    await mcpClient?.close();
  } catch {
    // Ignore close errors.
  }
  try {
    await uiServer?.close();
  } catch {
    // Ignore close errors.
  }
  if (prevCodexHome === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = prevCodexHome;
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('multi-agent-chat-exporter v0.5 Codex UI & statusline', () => {
  it('enforces CSRF token, Origin check, and strict CSP on the loopback Web UI', async () => {
    const base = `http://127.0.0.1:${uiServer.port}`;

    const pageRes = await fetch(`${base}/`);
    assert.equal(pageRes.status, 200);
    const csp = pageRes.headers.get('content-security-policy') ?? '';
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /connect-src 'self'/);
    assert.equal(pageRes.headers.get('x-content-type-options'), 'nosniff');

    const unauthInit = await fetch(`${base}/api/init`);
    assert.equal(unauthInit.status, 403);

    const wrongToken = await fetch(`${base}/api/list-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Mace-Token': 'deadbeef' },
      body: JSON.stringify({ agent: 'codex' }),
    });
    assert.equal(wrongToken.status, 403);

    const badOrigin = await fetch(`${base}/api/init`, {
      headers: {
        'X-Mace-Token': uiServer.token,
        Origin: 'https://evil.example',
      },
    });
    assert.equal(badOrigin.status, 403);

    const okInit = await fetch(`${base}/api/init?agent=codex&session=codex-ui-1`, {
      headers: { 'X-Mace-Token': uiServer.token },
    });
    assert.equal(okInit.status, 200);
    const payload = await okInit.json();
    assert.equal(payload.sessions.length, 1);
    assert.doesNotMatch(payload.sessions[0].title, /sk-proj-/);
    assert.equal(payload.preselectedSession, 'codex-ui-1');
  });

  it('serves standalone HTTP Web UI in Playwright and exports a real PDF for turn 1', async (t) => {
    const browserPath = detectSystemBrowserPath();
    if (!browserPath) {
      t.skip('No local Chrome/Edge/Chromium browser found.');
      return;
    }

    const outPdf = path.join(tempRoot, 'codex-ui-t1.pdf');
    const url = uiServer.buildUrl({ agent: 'codex', session: 'codex-ui-1' });
    const browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const errors = [];
    try {
      const page = await browser.newPage({ viewport: { width: 1120, height: 840 } });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });

      await page.goto(url, { waitUntil: 'load' });
      await page.getByText('codex-ui-1').first().waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: '指定轮次' }).click();
      await page.getByText(/第 1 轮 \(2 条\).*First Codex question/).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: '首轮' }).click();
      await page.getByRole('button', { name: 'PDF (.pdf)' }).click();
      await page.getByLabel('导出文件路径').fill(outPdf);
      await page.getByRole('button', { name: '导出', exact: true }).click();
      await page.getByText(/导出完成：2 条消息/).waitFor({ timeout: 45000 });

      assert.ok(fs.existsSync(outPdf), 'PDF file should be created');
      assert.equal(fs.readFileSync(outPdf).subarray(0, 5).toString('ascii'), '%PDF-');
      assert.equal(await page.getByRole('button', { name: '在侧边栏预览' }).count(), 0);
      assert.equal(await page.getByRole('button', { name: '复制文件路径' }).count(), 1);
      assert.deepEqual(errors, [], `unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await browser.close();
    }
  });

  it('exposes tool annotations, open_exporter webUiUrl, and Codex statusline UI tree', async () => {
    const { tools } = await mcpClient.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    assert.equal(byName.get('open_exporter')?.annotations?.readOnlyHint, true);
    assert.equal(byName.get('list_sessions')?.annotations?.readOnlyHint, true);
    assert.equal(byName.get('list_turns')?.annotations?.readOnlyHint, true);
    assert.equal(byName.get('probe_agents')?.annotations?.readOnlyHint, true);
    assert.equal(byName.get('export_session')?.annotations?.readOnlyHint, false);

    const statusTool = byName.get('chat_exporter_statusline');
    assert.ok(statusTool, 'chat_exporter_statusline tool should be registered');
    assert.equal(statusTool.title, 'Chat Exporter');
    assert.equal(statusTool.annotations?.readOnlyHint, true);
    assert.deepEqual(statusTool._meta?.['openai/ui']?.entrypoints, [
      { type: 'statusline', resourceUri: 'ui://chat-exporter/statusline' },
    ]);

    const openRes = await mcpClient.callTool({
      name: 'open_exporter',
      arguments: { agent: 'codex', session: 'codex-ui-1', openBrowser: false },
    });
    assert.equal(openRes.isError, undefined);
    const webUiUrl = openRes.structuredContent?.webUiUrl;
    assert.equal(typeof webUiUrl, 'string');
    assert.match(webUiUrl, /^http:\/\/127\.0\.0\.1:\d+\/\?/);
    assert.match(webUiUrl, /agent=codex/);
    assert.match(webUiUrl, /session=codex-ui-1/);
    assert.match(webUiUrl, /token=[0-9a-f]{48}/);
    assert.match(openRes.content[0].text, /http:\/\/127\.0\.0\.1:/);

    const { resources } = await mcpClient.listResources();
    const statusResInfo = resources.find((r) => r.uri === 'ui://chat-exporter/statusline');
    assert.ok(statusResInfo);
    assert.equal(statusResInfo.mimeType, 'application/json');

    const statusRes = await mcpClient.request(
      {
        method: 'resources/read',
        params: {
          uri: 'ui://chat-exporter/statusline',
          _meta: {
            'com.openai/codex-statusline-state': {
              thread: {
                id: 'sess-123',
                model: { display_name: 'GPT-Test' },
              },
            },
          },
        },
      },
      ReadResourceResultSchema,
    );
    const content = statusRes.contents[0];
    assert.equal(content.mimeType, 'application/json');
    const tree = JSON.parse(content.text);
    assert.equal(tree.type, 'row');
    assert.equal(tree.props.gap, 1);
    const link = tree.children.find((c) => c.type === 'link');
    assert.ok(link, 'statusline tree should include a link node');
    assert.match(link.props.href, /^http:\/\/127\.0\.0\.1:\d+\/\?/);
    assert.match(link.props.href, /agent=codex/);
    assert.match(link.props.href, /session=sess-123/);
    assert.equal(link.children[0].type, 'badge');
    assert.ok(link.children[0].children.includes('Export Chat'));
  });
});
