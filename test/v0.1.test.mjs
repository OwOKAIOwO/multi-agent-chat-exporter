import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import zlib from 'node:zlib';
import { exportToMarkdown } from '../dist/exporters/markdown.js';
import { getParser, listAllSessions } from '../dist/parsers/index.js';

let tempRoot;
let sourceFiles = [];
const originalEnv = {
  ANTIGRAVITY_DIR: process.env.ANTIGRAVITY_DIR,
  CODEX_HOME: process.env.CODEX_HOME,
  CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
  DSH_HOME: process.env.DSH_HOME,
  GEMINI_EXPORT_DIR: process.env.GEMINI_EXPORT_DIR,
};
const originalBytes = new Map();

function writeFixture(relPath, content) {
  const fullPath = path.join(tempRoot, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  fs.writeFileSync(fullPath, buf);
  sourceFiles.push(fullPath);
  originalBytes.set(fullPath, Buffer.from(buf));
  return fullPath;
}

before(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v01-test-'));

  process.env.ANTIGRAVITY_DIR = path.join(tempRoot, 'antigravity');
  process.env.CODEX_HOME = path.join(tempRoot, 'codex');
  process.env.CLAUDE_CONFIG_DIR = path.join(tempRoot, 'claude');
  process.env.DSH_HOME = path.join(tempRoot, 'dsh');
  process.env.GEMINI_EXPORT_DIR = path.join(tempRoot, 'gemini');

  // 1. Antigravity fixture (includes a malformed JSON line to test tolerance)
  writeFixture(
    'antigravity/brain/agy-sess-1/.system_generated/logs/transcript_full.jsonl',
    [
      JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: '2026-01-10T10:00:00.000Z',
        content: 'Check git status please',
      }),
      '{bad json line',
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-01-10T10:00:02.000Z',
        model: 'test-model',
        thinking: 'I should run git status.',
        tool_calls: [{ name: 'run_command', args: { cmd: 'git status' } }],
      }),
      JSON.stringify({
        step_index: 2,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        exit_code: 0,
        created_at: '2026-01-10T10:00:03.000Z',
        content: 'nothing to commit',
      }),
      JSON.stringify({
        step_index: 3,
        source: 'SYSTEM',
        type: 'SYSTEM_MESSAGE',
        status: 'DONE',
        created_at: '2026-01-10T10:00:04.000Z',
        content: 'System notice',
      }),
      JSON.stringify({
        step_index: 4,
        source: 'SYSTEM',
        type: 'ERROR_MESSAGE',
        status: 'DONE',
        created_at: '2026-01-10T10:00:05.000Z',
        error: 'transient warning',
      }),
      JSON.stringify({
        step_index: 5,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-01-10T10:00:06.000Z',
        content: 'The working tree is clean.',
      }),
    ].join('\n'),
  );

  // 2. Codex fixture
  writeFixture(
    'codex/sessions/2026/01/15/rollout-2026-01-15T10-00-00-11111111-2222-3333-4444-555555555555.jsonl',
    [
      JSON.stringify({
        timestamp: '2026-01-15T10:00:00.000Z',
        type: 'session_meta',
        payload: { id: '11111111-2222-3333-4444-555555555555', cwd: '/repo', cli_version: '0.42.0' },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:01.000Z',
        type: 'turn_context',
        payload: { model: 'gpt-codex' },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:01.200Z',
        type: 'world_state',
        payload: { full: true, state: {} },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:01.500Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: '# AGENTS.md instructions\n\n<INSTRUCTIONS>ignore</INSTRUCTIONS>' }],
        },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:01.800Z',
        type: 'token_usage_record',
        payload: { model: 'gpt-codex' },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:02.000Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Summarize README' }],
        },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:02.100Z',
        type: 'event_msg',
        payload: { type: 'user_message', message: 'Summarize README' },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:03.000Z',
        type: 'response_item',
        payload: { type: 'reasoning', summary: [{ text: 'Need to read README.md' }] },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:04.000Z',
        type: 'response_item',
        payload: {
          type: 'function_call',
          call_id: 'call-1',
          name: 'read_file',
          arguments: JSON.stringify({ path: 'README.md' }),
        },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:05.000Z',
        type: 'response_item',
        payload: {
          type: 'function_call_output',
          call_id: 'call-1',
          output: '# Demo Project',
        },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:06.000Z',
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'It is a demo project.' }],
        },
      }),
      JSON.stringify({
        timestamp: '2026-01-15T10:00:07.000Z',
        type: 'event_msg',
        payload: { type: 'token_count', total: 120 },
      }),
    ].join('\n'),
  );

  // 3. Claude Code fixture
  writeFixture(
    'claude/projects/-tmp-demo/claude-sess-1.jsonl',
    [
      JSON.stringify({
        type: 'custom-title',
        timestamp: '2026-01-20T08:00:00.000Z',
        customTitle: 'Fix login bug',
      }),
      JSON.stringify({
        type: 'file-history-snapshot',
        timestamp: '2026-01-20T08:00:01.000Z',
        snapshot: {},
      }),
      JSON.stringify({
        type: 'user',
        uuid: 'u-1',
        timestamp: '2026-01-20T08:00:02.000Z',
        cwd: '/tmp/demo',
        message: { role: 'user', content: 'Look at auth.ts' },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'a-1',
        timestamp: '2026-01-20T08:00:03.000Z',
        message: {
          role: 'assistant',
          model: 'claude-test',
          content: [
            { type: 'thinking', thinking: 'Inspecting auth.ts first.' },
            { type: 'text', text: 'Let me check auth.ts.' },
            { type: 'tool_use', id: 'toolu_1', name: 'View', input: { file_path: 'auth.ts' } },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        uuid: 'u-2',
        timestamp: '2026-01-20T08:00:04.000Z',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'export const ok = true;' }],
        },
      }),
      JSON.stringify({
        type: 'system',
        subtype: 'turn_duration',
        timestamp: '2026-01-20T08:00:05.000Z',
        durationMs: 3000,
      }),
    ].join('\n'),
  );
  // Subagent transcript should be excluded by listSessions
  writeFixture(
    'claude/projects/-tmp-demo/claude-sess-1/subagents/sub-1.jsonl',
    JSON.stringify({ type: 'user', timestamp: '2026-01-20T08:00:03.500Z', message: { content: 'sub' } }),
  );

  // 4. DSH fixture (real Zstandard compression)
  const dshLines = [
    JSON.stringify({
      type: 'session',
      version: 4,
      id: 'dsh-sess-1',
      createdAt: 1768000000000,
      cwd: '/workspace/demo',
      isSeeded: false,
      delegationDepth: 0,
      agentPreset: 'default',
    }),
    JSON.stringify({ type: 'permission/preset', seq: 1, time: 1768000001000, data: { preset: 'auto' } }),
    JSON.stringify({ type: 'session/end-seed', seq: 2, time: 1768000002000, data: {} }),
    JSON.stringify({
      type: 'user/message',
      seq: 3,
      time: 1768000003000,
      data: { role: 'user', content: [{ type: 'text', text: 'Ping DSH' }] },
    }),
    JSON.stringify({
      type: 'assistant/message',
      seq: 4,
      time: 1768000004000,
      data: {
        role: 'assistant',
        reasoning: 'Just reply pong.',
        content: [{ type: 'text', text: 'Pong!' }],
      },
    }),
    JSON.stringify({
      type: 'tool/result',
      seq: 5,
      time: 1768000005000,
      data: { callId: 'c1', result: 'ok' },
    }),
  ].join('\n');
  writeFixture(
    'dsh/sessions/--demo--/session-dsh-sess-1/session.v4.jsonl.zstd',
    zlib.zstdCompressSync(Buffer.from(dshLines, 'utf8')),
  );
});

after(() => {
  for (const [k, v] of Object.entries(originalEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('multi-agent-chat-exporter v0.1', () => {
  it('lists sessions from all 4 Tier 1 agents and ignores Claude subagents', async () => {
    const sessions = await listAllSessions('all');
    const byAgent = new Map(sessions.map((s) => [s.agent, s]));
    assert.equal(sessions.length, 4);
    assert.equal(byAgent.get('antigravity')?.sessionId, 'agy-sess-1');
    assert.equal(byAgent.get('codex')?.sessionId, '11111111-2222-3333-4444-555555555555');
    assert.equal(byAgent.get('claude-code')?.title, 'Fix login bug');
    assert.equal(byAgent.get('dsh')?.formatVersion, 'v4');
  });

  it('parses Antigravity transcript with warnings and filter toggles', async () => {
    const parser = getParser('antigravity');
    const def = await parser.parseSession('agy-sess-1');
    assert.equal(def.messages.length, 3);
    assert.equal(def.messages[0].role, 'user');
    assert.equal(def.messages[1].reasoning, 'I should run git status.');
    assert.equal(def.messages[1].toolCalls?.[0].name, 'run_command');
    assert.equal(def.messages[1].toolCalls?.[0].output, 'nothing to commit');
    assert.equal(def.messages[2].content, 'The working tree is clean.');
    assert.ok(def.warnings?.some((w) => w.includes('unreadable')));

    const noThinkNoTools = await parser.parseSession('agy-sess-1', {
      includeReasoning: false,
      includeToolCalls: false,
    });
    assert.equal(noThinkNoTools.messages.length, 2);

    const withAll = await parser.parseSession('agy-sess-1', {
      includeSystem: true,
      includeInternalEvents: true,
    });
    assert.equal(withAll.messages.length, 5);
  });

  it('parses Codex rollout deduplicating event_msg and attaching tool output', async () => {
    const session = await getParser('codex').parseSession('11111111');
    assert.equal(session.formatVersion, 'rollout (0.42.0)');
    assert.equal(session.meta?.cwd, '/repo');
    assert.equal(session.warnings, undefined);
    assert.equal(session.title, 'Summarize README');
    assert.equal(session.messages.length, 3);
    assert.equal(session.messages[0].content, 'Summarize README');
    assert.equal(session.messages[1].reasoning, 'Need to read README.md');
    assert.equal(session.messages[1].toolCalls?.[0].output, '# Demo Project');
    assert.equal(session.messages[2].content, 'It is a demo project.');
  });

  it('parses Claude Code transcript and attaches tool_result', async () => {
    const session = await getParser('claude-code').parseSession('claude-sess-1');
    assert.equal(session.title, 'Fix login bug');
    assert.equal(session.messages.length, 2);
    assert.equal(session.messages[1].reasoning, 'Inspecting auth.ts first.');
    assert.equal(session.messages[1].toolCalls?.[0].output, 'export const ok = true;');
  });

  it('decompresses and parses DSH v4 Zstandard session', async () => {
    const session = await getParser('dsh').parseSession('dsh-sess-1');
    assert.equal(session.formatVersion, 'v4');
    assert.equal(session.meta?.compressed, true);
    assert.equal(session.messages.length, 3);
    assert.equal(session.messages[0].content, 'Ping DSH');
    assert.equal(session.messages[1].reasoning, 'Just reply pong.');
    assert.equal(session.messages[1].content, 'Pong!');
    assert.equal(session.messages[2].role, 'tool');
  });

  it('exports valid Markdown and keeps source files byte-for-byte untouched', async () => {
    const session = await getParser('antigravity').parseSession('agy-sess-1');
    const md = exportToMarkdown(session);
    assert.match(md, /^# Check git status please/m);
    assert.match(md, /<details>\s*<summary>Reasoning<\/summary>/);
    assert.match(md, /<summary>Tool: <code>run_command<\/code>/);
    assert.match(md, /### Warnings/);

    for (const fp of sourceFiles) {
      assert.deepEqual(fs.readFileSync(fp), originalBytes.get(fp), `Source modified: ${fp}`);
    }
  });
});
