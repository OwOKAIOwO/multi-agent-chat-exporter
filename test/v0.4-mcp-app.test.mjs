import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chromium } from 'playwright-core';
import { detectSystemBrowserPath } from '../dist/exporters/pdf.js';

let tempRoot;
let mcpClient;
let mcpTransport;

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v04-test-'));
  const agyDir = path.join(tempRoot, 'agy');
  const logPath = path.join(agyDir, 'brain/app-s1/.system_generated/logs/transcript_full.jsonl');
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(
    logPath,
    [
      JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-04-02T10:00:00.000Z',
        content: 'First prompt with sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234',
      }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: '2026-04-02T10:00:02.000Z',
        model: 'gemini-4-neon-high',
        content: 'First answer.',
      }),
      JSON.stringify({
        step_index: 2,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-04-02T10:01:00.000Z',
        content: 'Second prompt',
      }),
      JSON.stringify({
        step_index: 3,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: '2026-04-02T10:01:04.000Z',
        model: 'gemini-helium-xhigh',
        content: 'Second answer.',
      }),
    ].join('\n'),
    'utf8',
  );

  mcpTransport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve('dist/mcp-server.js')],
    env: {
      ...process.env,
      ANTIGRAVITY_DIR: agyDir,
      CODEX_HOME: path.join(tempRoot, 'empty-codex'),
      CLAUDE_CONFIG_DIR: path.join(tempRoot, 'empty-claude'),
      DSH_HOME: path.join(tempRoot, 'empty-dsh'),
      GEMINI_EXPORT_DIR: path.join(tempRoot, 'empty-gemini'),
    },
  });
  mcpClient = new Client({ name: 'mace-v04-client', version: '0.4.0' });
  await mcpClient.connect(mcpTransport);
});

after(async () => {
  try {
    await mcpClient?.close();
  } catch {
    // Ignore close errors.
  }
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('multi-agent-chat-exporter v0.4 MCP App', () => {
  it('exposes open_exporter entrypoints and serves single-file ui:// HTML resource', async () => {
    const { tools } = await mcpClient.listTools();
    const openTool = tools.find((t) => t.name === 'open_exporter');
    assert.ok(openTool, 'open_exporter tool should be registered');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://chat-exporter/app.html');
    const entryTypes = (openTool._meta?.['com.google.antigravity/ui']?.entrypoints ?? []).map((e) => e.type);
    assert.ok(entryTypes.includes('aux_pane'));
    assert.ok(entryTypes.includes('global'));

    const { resources } = await mcpClient.listResources();
    const uiRes = resources.find((r) => r.uri === 'ui://chat-exporter/app.html');
    assert.ok(uiRes, 'ui://chat-exporter/app.html resource should be listed');
    assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

    const readRes = await mcpClient.callTool({ name: 'open_exporter', arguments: {} });
    assert.equal(readRes.isError, undefined);
    assert.ok(Array.isArray(readRes.structuredContent?.sessions));
    assert.equal(readRes.structuredContent.sessions.length, 1);
    assert.doesNotMatch(readRes.structuredContent.sessions[0].title, /sk-proj-/);
    assert.ok(readRes.structuredContent.defaultOutputDir);

    const htmlRes = await mcpClient.readResource({ uri: 'ui://chat-exporter/app.html' });
    const html = htmlRes.contents[0].text;
    assert.match(html, /^<!doctype html>/i);
    assert.ok(Buffer.byteLength(html, 'utf8') < 10 * 1024 * 1024);
    assert.doesNotMatch(html, /<script[^>]+src=["']https?:/i);
  });

  it('renders interactive panel inside iframe, selects turn + PDF format, and calls export_session', async (t) => {
    const browserPath = detectSystemBrowserPath();
    if (!browserPath) {
      t.skip('No local Chrome/Edge/Chromium browser found.');
      return;
    }

    const appHtml = fs.readFileSync(path.resolve('dist/app.html'), 'utf8');
    const browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const errors = [];
    try {
      const context = await browser.newContext({ viewport: { width: 1100, height: 820 } });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });

      const hostPage = `<!doctype html><html><body style="margin:0"><iframe id="f" style="width:100vw;height:100vh;border:0"></iframe><script>
        window.__capturedExports = [];
        const frame = document.getElementById('f');
        const mockPayload = {
          sessions: [{
            sessionId: 's-demo-1',
            agent: 'antigravity',
            title: 'Demo Session',
            turnCount: 2,
            models: ['gemini-4-neon-high', 'gemini-helium-xhigh'],
            updatedAt: '2026-04-02T10:01:04.000Z'
          }],
          defaultOutputDir: '/tmp/chat-exports',
          detectedBrowser: true,
          agents: ['antigravity']
        };
        window.addEventListener('message', (ev) => {
          const msg = ev.data;
          if (!msg || msg.jsonrpc !== '2.0') return;
          const reply = (payload) => frame.contentWindow.postMessage(payload, '*');
          if (msg.method === 'ui/initialize') {
            reply({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                protocolVersion: (msg.params && msg.params.protocolVersion) || '2026-01-26',
                hostInfo: { name: 'test-host', version: '1.0.0' },
                hostCapabilities: { serverTools: {}, message: {}, openLinks: {} },
                hostContext: { theme: 'light', styles: { variables: {} }, platform: 'web', displayMode: 'inline' }
              }
            });
          } else if (msg.method === 'ui/notifications/initialized') {
            reply({
              jsonrpc: '2.0',
              method: 'ui/notifications/tool-result',
              params: {
                content: [{ type: 'text', text: 'ok' }],
                structuredContent: mockPayload
              }
            });
          } else if (msg.method === 'ping') {
            reply({ jsonrpc: '2.0', id: msg.id, result: {} });
          } else if (msg.method === 'tools/call') {
            if (msg.params.name === 'list_turns') {
              reply({
                jsonrpc: '2.0',
                id: msg.id,
                result: {
                  content: [{
                    type: 'text',
                    text: JSON.stringify([
                      { turn: 1, messageCount: 2, models: ['gemini-4-neon-high'], preview: 'Turn one preview' },
                      { turn: 2, messageCount: 2, models: ['gemini-helium-xhigh'], preview: 'Turn two preview' }
                    ])
                  }]
                }
              });
            } else if (msg.params.name === 'export_session') {
              window.__capturedExports.push(msg.params.arguments);
              reply({
                jsonrpc: '2.0',
                id: msg.id,
                result: {
                  content: [{
                    type: 'text',
                    text: JSON.stringify({
                      agent: 'antigravity',
                      sessionId: 's-demo-1',
                      format: msg.params.arguments.format,
                      messageCount: 2,
                      models: ['gemini-4-neon-high'],
                      redacted: true,
                      redactions: 1,
                      outputFiles: ['/tmp/chat-exports/antigravity-s-demo-1-t1.pdf'],
                      outputFileUris: ['file:///tmp/chat-exports/antigravity-s-demo-1-t1.pdf'],
                      warnings: ['Transcript starts at step_index 10; earlier steps unavailable.']
                    })
                  }]
                }
              });
            }
          }
        });
      </script></body></html>`;

      await page.setContent(hostPage, { waitUntil: 'load' });
      await page.evaluate((html) => {
        document.getElementById('f').srcdoc = html;
      }, appHtml);

      const frame = page.frameLocator('#f');
      await frame.getByText('Demo Session').first().waitFor({ timeout: 5000 });
      await frame.getByRole('button', { name: '指定轮次' }).click();
      await frame.getByText('Turn one preview').waitFor({ timeout: 5000 });
      await frame.getByRole('button', { name: '首轮' }).click();
      await frame.getByRole('button', { name: 'PDF (.pdf)' }).click();
      await frame.getByRole('button', { name: '导出', exact: true }).click();
      await frame.getByText(/导出完成：2 条消息/).waitFor({ timeout: 5000 });
      await frame.getByText(/step_index 10/).waitFor({ timeout: 5000 });

      const captured = await page.evaluate(() => window.__capturedExports);
      assert.equal(captured.length, 1);
      assert.equal(captured[0].agent, 'antigravity');
      assert.equal(captured[0].session, 's-demo-1');
      assert.equal(captured[0].turn, '1');
      assert.equal(captured[0].format, 'pdf');
      assert.equal(captured[0].redact, true);
      assert.deepEqual(errors, [], `unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await browser.close();
    }
  });
});
