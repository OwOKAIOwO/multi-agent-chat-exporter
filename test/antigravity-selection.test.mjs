import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { exportToHtml } from '../dist/exporters/html.js';
import { exportToMarkdown } from '../dist/exporters/markdown.js';
import { detectSystemBrowserPath, exportToScreenshot } from '../dist/exporters/pdf.js';
import { getParser } from '../dist/parsers/index.js';
import { filterSessionMessages, parseModelList, parseTurnSpec, splitIntoTurns } from '../dist/utils/filter.js';

let tempRoot;
let origAgyDir;

before(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-agy-sel-'));
  origAgyDir = process.env.ANTIGRAVITY_DIR;
  process.env.ANTIGRAVITY_DIR = tempRoot;

  const logPath = path.join(tempRoot, 'brain/multi-model-1/.system_generated/logs/transcript_full.jsonl');
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(
    logPath,
    [
      JSON.stringify({
        step_index: 50,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-03-01T10:00:00.000Z',
        content: 'Plan and inspect repo',
        media: [{ mime_type: 'image/png', uri: 'file:///tmp/shot.png' }],
      }),
      JSON.stringify({
        step_index: 51,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: '2026-03-01T10:00:02.000Z',
        model: 'gemini-4-neon-high',
        thinking: 'Checking files first.',
        tool_calls: [
          { name: 'update_steps', args: { steps: [] } },
          { name: 'read_file', args: { Path: 'a.ts' } },
          { name: 'run_command', args: { CommandLine: 'npm test' } },
        ],
      }),
      JSON.stringify({
        step_index: 52,
        source: 'MODEL',
        type: 'GENERIC',
        created_at: '2026-03-01T10:00:03.000Z',
        content: 'OK',
      }),
      JSON.stringify({
        step_index: 53,
        source: 'MODEL',
        type: 'GENERIC',
        created_at: '2026-03-01T10:00:04.000Z',
        content: 'export const a = 1;',
      }),
      JSON.stringify({
        step_index: 54,
        source: 'MODEL',
        type: 'GENERIC',
        exit_code: 1,
        created_at: '2026-03-01T10:00:05.000Z',
        content: '1 test failed',
      }),
      JSON.stringify({
        step_index: 55,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: '2026-03-01T10:00:06.000Z',
        model: 'gemini-helium-xhigh',
        content: [
          'Summary with ~~old~~ text, $x^2 + y^2$, and [notes](file:///tmp/notes.md).',
          '',
          '---',
          '',
          '| Col A | Col B |',
          '| :--- | ---: |',
          '| 1 | 2 |',
          '',
          '> [!WARNING]',
          '> Check config before deploy.',
          '',
          '- [x] Parsed logs',
          '- [ ] Deploy',
        ].join('\n'),
      }),
      JSON.stringify({
        step_index: 56,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-03-01T10:01:00.000Z',
        content: 'Second turn question',
      }),
      JSON.stringify({
        step_index: 57,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        created_at: '2026-03-01T10:01:05.000Z',
        model: 'gemini-helium-xhigh',
        content: 'Second turn answer.',
      }),
    ].join('\n'),
    'utf8',
  );
});

after(() => {
  if (origAgyDir === undefined) delete process.env.ANTIGRAVITY_DIR;
  else process.env.ANTIGRAVITY_DIR = origAgyDir;
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('Antigravity pairing, turn/model selection, formatting, and slicing', () => {
  it('pairs GENERIC outputs positionally before hiding UI progress tools and warns on partial step_index', async () => {
    const parser = getParser('antigravity');
    const summary = (await parser.listSessions())[0];
    assert.equal(summary.turnCount, 2);
    assert.deepEqual(summary.models, ['gemini-4-neon-high', 'gemini-helium-xhigh']);

    const session = await parser.parseSession('multi-model-1');
    assert.ok(session.warnings?.some((w) => w.includes('step_index 50')));
    assert.equal(session.messages.length, 5);
    assert.equal(session.messages[0].meta?.media?.[0]?.mimeType, 'image/png');

    const neonCalls = session.messages[1].toolCalls ?? [];
    assert.equal(neonCalls.length, 2, 'update_steps should be filtered out by default');
    assert.equal(neonCalls[0].name, 'read_file');
    assert.equal(neonCalls[0].output, 'export const a = 1;');
    assert.equal(neonCalls[1].name, 'run_command');
    assert.equal(neonCalls[1].isError, true);
    assert.match(neonCalls[1].output ?? '', /1 test failed[\s\S]*exit_code=1/);

    const withInternal = await parser.parseSession('multi-model-1', { includeInternalEvents: true });
    assert.equal(withInternal.messages[1].toolCalls?.length, 3);
    assert.equal(withInternal.messages[1].toolCalls?.[0].name, 'update_steps');
  });

  it('supports turn splitting, turn specs, and surgical multi-model filtering', async () => {
    const session = await getParser('antigravity').parseSession('multi-model-1');
    const { turns } = splitIntoTurns(session.messages);
    assert.equal(turns.length, 2);
    assert.deepEqual(turns[0].models, ['gemini-4-neon-high', 'gemini-helium-xhigh']);
    assert.deepEqual([...parseTurnSpec('last', 2)], [2]);
    assert.deepEqual([...parseTurnSpec('1-2', 2)], [1, 2]);
    assert.throws(() => parseTurnSpec('5', 2), /out of range/);

    const turn2Only = filterSessionMessages(session, { turnSpec: '2' });
    assert.equal(turn2Only.messages.length, 2);
    assert.equal(turn2Only.messages[0].content, 'Second turn question');

    const neonOnly = filterSessionMessages(session, { models: parseModelList('neon') });
    assert.equal(neonOnly.messages.length, 2);
    assert.equal(neonOnly.messages[0].role, 'user');
    assert.equal(neonOnly.messages[1].meta?.model, 'gemini-4-neon-high');
    assert.deepEqual(neonOnly.models, ['gemini-4-neon-high']);
  });

  it('renders GFM tables, alerts, task lists, hr, strikethrough, file:/// links, math, and collapsed tools', async () => {
    const session = await getParser('antigravity').parseSession('multi-model-1');
    const md = exportToMarkdown(session);
    assert.match(md, /## Assistant · `gemini-4-neon-high`/);
    assert.match(md, /\*Attachments \(referenced only, not embedded\):\*/);
    assert.match(md, /<summary>Tool: <code>read_file<\/code>/);

    const html = exportToHtml(session, { expandTools: false });
    assert.match(html, /<table class="md-table">/);
    assert.match(html, /<hr class="md-hr">/);
    assert.match(html, /class="alert alert-warning"/);
    assert.match(html, /class="task-list"/);
    assert.match(html, /<del>old<\/del>/);
    assert.match(html, /href="file:\/\/\/tmp\/notes\.md"/);
    assert.match(html, /class="math-inline">\$x\^2 \+ y\^2\$<\/span>/);
    assert.match(html, /<details class="tool-card">/);
    assert.doesNotMatch(html, /<details class="tool-card" open>/);
    assert.match(html, /class="model-pill">gemini-4-neon-high<\/span>/);
  });

  it('auto-slices tall PNG screenshots along message card boundaries', async (t) => {
    const browserPath = detectSystemBrowserPath();
    if (!browserPath) {
      t.skip('No local Chrome/Edge/Chromium browser found.');
      return;
    }
    const tallSession = {
      sessionId: 'tall-1',
      agent: 'antigravity',
      title: 'Tall Session',
      sourcePath: '/mock',
      messages: Array.from({ length: 10 }, (_, idx) => ({
        role: idx % 2 === 0 ? 'user' : 'assistant',
        timestamp: `2026-03-01T10:00:0${idx}.000Z`,
        content: Array.from({ length: 6 }, () => 'Line of content for screenshot slicing check.').join('\n\n'),
      })),
    };
    const outPng = path.join(tempRoot, 'tall.png');
    const result = await exportToScreenshot(tallSession, outPng, {
      browserPath,
      width: 900,
      maxSliceHeight: 500,
    });
    assert.equal(result.sliced, true);
    assert.ok(result.files.length >= 2, `expected >=2 PNG slices, got ${result.files.length}`);
    for (const file of result.files) {
      const buf = fs.readFileSync(file);
      assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    }
  });
});
