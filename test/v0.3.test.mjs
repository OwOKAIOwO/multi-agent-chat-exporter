import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { exportToHtml } from '../dist/exporters/html.js';
import { detectSystemBrowserPath } from '../dist/exporters/pdf.js';

// 1x1 transparent PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let tempRoot;
let imgPath;
let pdfAttachPath;
let missingPath;
let mcpClient;
let mcpTransport;

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v03-test-'));
  imgPath = path.join(tempRoot, 'sample.png');
  pdfAttachPath = path.join(tempRoot, 'doc.pdf');
  missingPath = path.join(tempRoot, 'gone.png');
  fs.writeFileSync(imgPath, TINY_PNG);
  fs.writeFileSync(pdfAttachPath, '%PDF-1.4\n%fake\n', 'utf8');

  const agyDir = path.join(tempRoot, 'agy');
  const logPath = path.join(agyDir, 'brain/mcp-s1/.system_generated/logs/transcript_full.jsonl');
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(
    logPath,
    [
      JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-04-01T10:00:00.000Z',
        content: 'Inspect sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234 and attachments',
        media: [
          { mime_type: 'image/png', uri: imgPath },
          { mime_type: 'application/pdf', uri: pdfAttachPath },
          { mime_type: 'image/png', uri: missingPath },
        ],
      }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: '2026-04-01T10:00:02.000Z',
        model: 'gemini-4-neon-high',
        content: 'Checked attachment.',
      }),
      JSON.stringify({
        step_index: 2,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-04-01T10:01:00.000Z',
        content: 'Follow-up turn',
      }),
      JSON.stringify({
        step_index: 3,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: '2026-04-01T10:01:05.000Z',
        model: 'gemini-helium-xhigh',
        content: 'Follow-up reply.',
      }),
    ].join('\n'),
    'utf8',
  );
  // Brain dir with missing transcript to verify probe disclosure
  fs.mkdirSync(path.join(agyDir, 'brain/orphan-no-log'), { recursive: true });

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
  mcpClient = new Client({ name: 'mace-test-client', version: '0.3.0' });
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

describe('multi-agent-chat-exporter v0.3', () => {
  it('embeds readable images on opt-in and clearly reports non-image/missing attachments', () => {
    const session = {
      sessionId: 'media-1',
      agent: 'antigravity',
      title: 'Media Test',
      sourcePath: '/mock',
      messages: [
        {
          role: 'user',
          content: 'Check files',
          meta: {
            media: [
              { mimeType: 'image/png', uri: imgPath },
              { mimeType: 'application/pdf', uri: pdfAttachPath },
              { mimeType: 'image/png', uri: missingPath },
            ],
          },
        },
      ],
    };

    const refHtml = exportToHtml(session, { embedMedia: false });
    assert.doesNotMatch(refHtml, /data:image\/png;base64,/);
    assert.match(refHtml, /sample\.png/);
    assert.doesNotMatch(refHtml, /mace-v03-test-/, 'should show basename, not full local path');

    const embeddedHtml = exportToHtml(session, { embedMedia: true });
    assert.match(embeddedHtml, /src="data:image\/png;base64,/);
    assert.match(embeddedHtml, /non-image attachment \(application\/pdf/);
    assert.match(embeddedHtml, /file not found or inaccessible/);
    assert.match(embeddedHtml, /class="warnings"/);
  });

  it('exposes 6 tools over MCP stdio and runs end-to-end workflows safely', async () => {
    const { tools } = await mcpClient.listTools();
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      ['chat_exporter_statusline', 'export_session', 'list_sessions', 'list_turns', 'open_exporter', 'probe_agents'],
    );

    const probeRes = await mcpClient.callTool({ name: 'probe_agents', arguments: { agent: 'antigravity' } });
    const probeJson = JSON.parse(probeRes.content[0].text);
    assert.ok(probeJson[0].notes.some((n) => n.includes('orphan-no-log')));

    const listRes = await mcpClient.callTool({ name: 'list_sessions', arguments: { model: 'neon' } });
    const listJson = JSON.parse(listRes.content[0].text);
    assert.equal(listJson.length, 1);
    assert.doesNotMatch(listJson[0].title, /sk-proj-/);
    assert.match(listJson[0].title, /\[REDACTED:API_KEY\]/);

    const turnsRes = await mcpClient.callTool({
      name: 'list_turns',
      arguments: { agent: 'antigravity', session: 'mcp-s1' },
    });
    const turnsJson = JSON.parse(turnsRes.content[0].text);
    assert.equal(turnsJson.length, 2);
    assert.deepEqual(turnsJson[0].models, ['gemini-4-neon-high']);
    assert.doesNotMatch(turnsJson[0].preview, /sk-proj-/);

    // Inline Markdown export (turn 1)
    const mdRes = await mcpClient.callTool({
      name: 'export_session',
      arguments: { agent: 'antigravity', session: 'mcp-s1', format: 'md', turn: '1' },
    });
    const mdReceipt = JSON.parse(mdRes.content[0].text);
    assert.equal(mdReceipt.redacted, true);
    assert.ok(mdReceipt.redactions >= 1);
    assert.doesNotMatch(mdReceipt.content, /sk-proj-/);
    assert.match(mdReceipt.content, /Checked attachment\./);

    // File HTML export with embedMedia=true
    const outHtml = path.join(tempRoot, 'mcp-out.html');
    const htmlRes = await mcpClient.callTool({
      name: 'export_session',
      arguments: {
        agent: 'antigravity',
        session: 'mcp-s1',
        format: 'html',
        embedMedia: true,
        outputPath: outHtml,
      },
    });
    const htmlReceipt = JSON.parse(htmlRes.content[0].text);
    assert.equal(htmlReceipt.outputFiles[0], outHtml);
    assert.ok(htmlReceipt.warnings.some((w) => w.includes('doc.pdf')));
    assert.ok(htmlReceipt.warnings.some((w) => w.includes('gone.png')));
    const htmlContent = fs.readFileSync(outHtml, 'utf8');
    assert.match(htmlContent, /src="data:image\/png;base64,/);

    // Optional PDF export if browser exists
    if (detectSystemBrowserPath()) {
      const outPdf = path.join(tempRoot, 'mcp-out.pdf');
      const pdfRes = await mcpClient.callTool({
        name: 'export_session',
        arguments: { agent: 'antigravity', session: 'mcp-s1', format: 'pdf', turn: '2', outputPath: outPdf },
      });
      const pdfReceipt = JSON.parse(pdfRes.content[0].text);
      assert.equal(pdfReceipt.outputFiles[0], outPdf);
      assert.equal(fs.readFileSync(outPdf).subarray(0, 5).toString('ascii'), '%PDF-');
    }

    // Invalid argument returns isError without crashing server
    const errRes = await mcpClient.callTool({
      name: 'export_session',
      arguments: { agent: 'antigravity', session: 'mcp-s1', format: 'pdf' },
    });
    assert.equal(errRes.isError, true);
    assert.match(errRes.content[0].text, /outputPath is required/);
  });
});
