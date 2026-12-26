import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { exportToHtml } from '../dist/exporters/html.js';
import { exportToMarkdown } from '../dist/exporters/markdown.js';
import {
  detectSystemBrowserPath,
  exportToPdf,
  exportToPdfViaPandoc,
  exportToScreenshot,
} from '../dist/exporters/pdf.js';
import {
  filterSessionMessages,
  filterSessionSummaries,
  parseRoleList,
} from '../dist/utils/filter.js';
import { redactSession } from '../dist/utils/redact.js';

let tempRoot;

before(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mace-v02-test-'));
});

after(() => {
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

function makeSecretSession() {
  const pem = [
    '-----BEGIN RSA PRIVATE KEY-----',
    'MIIEowIBAAKCAQEAtestkeymaterial123456',
    '-----END RSA PRIVATE KEY-----',
  ].join('\n');
  const fakeJwt =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signatureValue123456';
  return {
    sessionId: 'sess-sec-1',
    agent: 'antigravity',
    title: 'Debug with sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234',
    createdAt: '2026-02-01T10:00:00.000Z',
    updatedAt: '2026-02-01T10:10:00.000Z',
    sourcePath: '/mock/session.jsonl',
    formatVersion: 'transcript_full.jsonl',
    warnings: ['Saw token ghp_1234567890abcdefghij1234567890'],
    meta: { cwd: '/repo', note: 'AKIAIOSFODNN7EXAMPLE' },
    messages: [
      {
        role: 'user',
        timestamp: '2026-02-01T10:00:00.000Z',
        content: [
          'Check <script>alert(1)</script> with key sk-ant-api03-1234567890abcdefghij',
          'Google: AIzaSyD-1234567890_abcdefghijklmnop1234',
          'Slack: xoxb-1234567890-abcdef',
          'HF: hf_1234567890abcdefghijklmnop',
          `JWT: ${fakeJwt}`,
          'Auth: Bearer abcdef1234567890ABCDEF',
          'URL: https://alice:superSecretPass@example.com/repo.git',
          'DATABASE_PASSWORD="myUltraSecretPassword!"',
          'Custom secret: CORP-99887766',
        ].join('\n'),
      },
      {
        role: 'assistant',
        timestamp: '2026-02-01T10:05:00.000Z',
        reasoning: `Avoid printing key:\n${pem}`,
        content: 'Here is a **summary** with `inline_code` and [link](https://example.com).',
        toolCalls: [
          {
            id: 'tc-1',
            name: 'shell',
            input: { env: 'API_KEY=plainTextApiKey12345' },
            output: 'token=ghp_abcdefghijklmnopqrstuvwxyz1234',
          },
        ],
      },
    ],
  };
}

describe('multi-agent-chat-exporter v0.2', () => {
  it('redacts secrets deeply without mutating input and stays idempotent', () => {
    const raw = makeSecretSession();
    const originalTitle = raw.title;
    const report = redactSession(raw, { customPatterns: ['CORP-\\d+'] });

    assert.equal(raw.title, originalTitle, 'input session must not be mutated');
    assert.ok(report.totalRedactions >= 12);
    assert.doesNotMatch(report.session.title, /sk-proj-/);
    assert.doesNotMatch(report.session.messages[0].content, /sk-ant-|AIzaSy|xoxb-|hf_|eyJhbG|superSecretPass|myUltraSecretPassword|CORP-99887766/);
    assert.match(report.session.messages[0].content, /Bearer \[REDACTED:TOKEN\]/);
    assert.match(report.session.messages[1].reasoning ?? '', /\[REDACTED:PRIVATE_KEY\]/);
    assert.doesNotMatch(JSON.stringify(report.session.messages[1].toolCalls), /plainTextApiKey12345|ghp_/);
    assert.doesNotMatch(report.session.warnings?.[0] ?? '', /ghp_/);
    assert.doesNotMatch(String(report.session.meta?.note ?? ''), /AKIAIOSFODNN7EXAMPLE/);

    const secondPass = redactSession(report.session, { customPatterns: ['CORP-\\d+'] });
    assert.equal(secondPass.totalRedactions, 0, 'redaction must be idempotent');
  });

  it('validates custom redaction regex and disables cleanly', () => {
    const raw = makeSecretSession();
    assert.throws(() => redactSession(raw, { customPatterns: ['[invalid'] }), /Invalid --redact-pattern/);
    assert.throws(() => redactSession(raw, { customPatterns: ['a*'] }), /empty strings/);
    const off = redactSession(raw, { enabled: false });
    assert.equal(off.totalRedactions, 0);
    assert.match(off.session.title, /sk-proj-/);
  });

  it('filters session summaries and messages by time, query, workspace, role, and limit', () => {
    const list = [
      { sessionId: 's1', agent: 'antigravity', title: 'Auth refactor', updatedAt: '2026-01-10T12:00:00.000Z', sourcePath: '/1', workspace: '/apps/web' },
      { sessionId: 's2', agent: 'dsh', title: 'Build fix', updatedAt: '2026-02-05T12:00:00.000Z', sourcePath: '/2', workspace: '/apps/api' },
      { sessionId: 's3', agent: 'codex', title: 'Auth tests', updatedAt: '2026-02-20T12:00:00.000Z', sourcePath: '/3', workspace: '/apps/web' },
    ];
    assert.deepEqual(
      filterSessionSummaries(list, { since: '2026-02-01', until: '2026-02-28', query: 'auth' }).map((s) => s.sessionId),
      ['s3'],
    );
    assert.deepEqual(
      filterSessionSummaries(list, { workspace: '/apps/web', limit: 1 }).map((s) => s.sessionId),
      ['s1'],
    );
    assert.throws(() => filterSessionSummaries(list, { since: 'not-a-date' }), /Invalid --since/);
    assert.throws(() => filterSessionSummaries(list, { since: '2026-03-01', until: '2026-02-01' }), /after --until/);

    const session = makeSecretSession();
    const filtered = filterSessionMessages(session, {
      since: '2026-02-01T10:02:00.000Z',
      roles: parseRoleList('assistant'),
    });
    assert.equal(filtered.messages.length, 1);
    assert.equal(filtered.messages[0].role, 'assistant');
    assert.throws(() => parseRoleList('invalid-role'), /Invalid --role/);
  });

  it('exports safe offline HTML and updated Markdown banners', () => {
    const redacted = redactSession(makeSecretSession());
    const html = exportToHtml(redacted.session, { redacted: true, redactionCount: redacted.totalRedactions });
    assert.match(html, /^<!doctype html>/i);
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(html, /<details class="reasoning">/);
    assert.match(html, /tool-card/);
    assert.match(html, /Secret redaction enabled/);
    assert.doesNotMatch(html, /https:\/\/fonts\.googleapis|cdn\.jsdelivr/);

    const mdSafe = exportToMarkdown(redacted.session, { redacted: true, redactionCount: redacted.totalRedactions });
    assert.match(mdSafe, /Built-in secret redaction enabled/);
    const mdRaw = exportToMarkdown(redacted.session, { redacted: false });
    assert.match(mdRaw, /--no-redact/);
  });

  it('reports clear actionable error when pandoc binary is missing', () => {
    const outPdf = path.join(tempRoot, 'missing-pandoc.pdf');
    assert.throws(
      () => exportToPdfViaPandoc('# hi', outPdf, { pandocPath: 'nonexistent-pandoc-binary-xyz' }),
      /--pdf-engine playwright/,
    );
  });

  it('renders PDF and full-page PNG screenshot via Playwright + local browser', async (t) => {
    const browserPath = detectSystemBrowserPath();
    if (!browserPath) {
      t.skip('No local Chrome/Edge/Chromium browser found on this machine.');
      return;
    }
    const { session, totalRedactions } = redactSession(makeSecretSession());
    const pdfPath = path.join(tempRoot, 'export.pdf');
    const pngPath = path.join(tempRoot, 'export.png');

    await exportToPdf(session, pdfPath, { engine: 'playwright', browserPath, redactionCount: totalRedactions });
    const pdfBuf = fs.readFileSync(pdfPath);
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(pdfBuf.length > 1024, `expected PDF > 1KB, got ${pdfBuf.length}`);

    await exportToScreenshot(session, pngPath, { browserPath, redactionCount: totalRedactions, width: 1000 });
    const pngBuf = fs.readFileSync(pngPath);
    assert.deepEqual([...pngBuf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.ok(pngBuf.length > 1024, `expected PNG > 1KB, got ${pngBuf.length}`);
  });

  it('supports CLI filtering and default redaction vs --no-redact', () => {
    const cliPath = path.resolve('dist/cli.js');
    const agyDir = path.join(tempRoot, 'cli-agy');
    const logPath = path.join(agyDir, 'brain/cli-s1/.system_generated/logs/transcript_full.jsonl');
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(
      logPath,
      [
        JSON.stringify({
          type: 'USER_INPUT',
          created_at: '2026-02-10T10:00:00.000Z',
          content: 'Token sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234',
        }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-02-10T10:01:00.000Z',
          content: 'Done.',
        }),
      ].join('\n'),
      'utf8',
    );

    const env = {
      ...process.env,
      ANTIGRAVITY_DIR: agyDir,
      CODEX_HOME: path.join(tempRoot, 'empty-codex'),
      CLAUDE_CONFIG_DIR: path.join(tempRoot, 'empty-claude'),
      DSH_HOME: path.join(tempRoot, 'empty-dsh'),
    };

    const listed = JSON.parse(
      execFileSync(process.execPath, [cliPath, 'list-sessions', '--query', 'Token', '--since', '2026-02-01', '--json'], {
        env,
        encoding: 'utf8',
      }),
    );
    assert.equal(listed.length, 1);
    assert.equal(listed[0].sessionId, 'cli-s1');

    const htmlRedacted = execFileSync(
      process.execPath,
      [cliPath, 'export', '--agent', 'antigravity', '--session', 'cli-s1', '--format', 'html'],
      { env, encoding: 'utf8' },
    );
    assert.doesNotMatch(htmlRedacted, /sk-proj-ABCDEFGHIJ/);
    assert.match(htmlRedacted, /\[REDACTED:API_KEY\]/);

    const htmlRaw = execFileSync(
      process.execPath,
      [cliPath, 'export', '--agent', 'antigravity', '--session', 'cli-s1', '--format', 'html', '--no-redact'],
      { env, encoding: 'utf8' },
    );
    assert.match(htmlRaw, /sk-proj-ABCDEFGHIJ/);
  });
});
