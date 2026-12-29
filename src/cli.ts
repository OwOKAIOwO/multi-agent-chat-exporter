#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { getAllParsers, getParser } from './parsers/index.js';
import {
  exportSessionWorkflow,
  listSessionsWorkflow,
  listTurnsWorkflow,
} from './service.js';
import type { AgentId } from './types.js';
import { openUrlInBrowser, readLauncherPrefs, startLocalUiServer } from './web-ui.js';

const USAGE = `multi-agent-chat-exporter (mace) v0.9.0 — Offline read-only coding agent chat exporter

Usage:
  mace ui [--port <n>] [--agent <id>] [--session <id>] [--theme <id>] [--fill <gradient|solid>] [--lang <zh|en>] [--app] [--ready-json] [--no-open]
  mace list-sessions [--agent <antigravity|codex|claude-code|dsh|gemini|all>] [--json]
                     [--since <date>] [--until <date>] [--query <text>]
                     [--workspace <text>] [--model <pattern>] [--limit <n>]
  mace list-turns --agent <id> --session <id-or-path> [--json]
                  [--no-reasoning] [--no-tools] [--include-system] [--include-internal]
  mace export --agent <id> --session <id-or-path> [--format <md|html|pdf|png>]
              [--pdf-engine <playwright|pandoc>] [--output <path>]
              [--turn <spec>] [--model <pattern>] [--since <date>] [--until <date>]
              [--role <roles>] [--no-reasoning] [--no-tools]
              [--include-system] [--include-internal] [--no-redact]
              [--redact-pattern <regex>] [--expand-reasoning] [--expand-tools]
              [--embed-media] [--width <px>]
  mace probe [--agent <id|all>]

Turn selector examples (--turn / -t):
  1 | last | -1 | 2-4 | 1,3,5-7 | 3-last

MCP Server (stdio):
  mace-mcp   (or: node dist/mcp-server.js)

Environment overrides:
  ANTIGRAVITY_DIR / AGY_DATA_DIR       (default: ~/.gemini/antigravity)
  CODEX_HOME                           (default: ~/.codex)
  CLAUDE_CONFIG_DIR / CLAUDE_CODE_DIR  (default: ~/.claude)
  DSH_HOME                             (default: ~/.dsh)
  GEMINI_EXPORT_DIR                    (default: ~/.mace/gemini-exports + ~/Downloads/Takeout/...)
  MACE_BROWSER_PATH                    (optional Chrome/Edge/Chromium path for PDF/PNG)
`;

function printSessionTable(
  sessions: Awaited<ReturnType<typeof listSessionsWorkflow>>,
): void {
  if (sessions.length === 0) {
    process.stdout.write('No sessions found.\n');
    return;
  }
  const rows = sessions.map((s) => ({
    agent: s.agent,
    id: s.sessionId,
    updated: s.updatedAt ? s.updatedAt.slice(0, 19).replace('T', ' ') : '-',
    turns: s.turnCount !== undefined ? String(s.turnCount) : '-',
    models: s.models && s.models.length > 0 ? s.models.join(',') : '-',
    title: s.title,
  }));
  const wAgent = Math.max(5, ...rows.map((r) => r.agent.length));
  const wId = Math.max(10, ...rows.map((r) => r.id.length));
  const wUpd = Math.max(19, ...rows.map((r) => r.updated.length));
  const wTurns = Math.max(5, ...rows.map((r) => r.turns.length));
  const wModels = Math.max(6, Math.min(36, ...rows.map((r) => r.models.length)));

  const header = `${'AGENT'.padEnd(wAgent)}  ${'SESSION ID'.padEnd(wId)}  ${'UPDATED (UTC)'.padEnd(wUpd)}  ${'TURNS'.padEnd(wTurns)}  ${'MODELS'.padEnd(wModels)}  TITLE`;
  process.stdout.write(`${header}\n`);
  for (const r of rows) {
    const modelsText = r.models.length > wModels ? `${r.models.slice(0, wModels - 1)}…` : r.models;
    process.stdout.write(
      `${r.agent.padEnd(wAgent)}  ${r.id.padEnd(wId)}  ${r.updated.padEnd(wUpd)}  ${r.turns.padEnd(wTurns)}  ${modelsText.padEnd(wModels)}  ${r.title}\n`,
    );
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      agent: { type: 'string', short: 'a' },
      session: { type: 'string', short: 's' },
      format: { type: 'string', short: 'f', default: 'md' },
      'pdf-engine': { type: 'string', default: 'playwright' },
      output: { type: 'string', short: 'o' },
      since: { type: 'string' },
      until: { type: 'string' },
      query: { type: 'string', short: 'q' },
      workspace: { type: 'string' },
      model: { type: 'string', short: 'm' },
      turn: { type: 'string', short: 't' },
      limit: { type: 'string' },
      role: { type: 'string' },
      json: { type: 'boolean', default: false },
      'no-reasoning': { type: 'boolean', default: false },
      'no-tools': { type: 'boolean', default: false },
      'include-system': { type: 'boolean', default: false },
      'include-internal': { type: 'boolean', default: false },
      'no-redact': { type: 'boolean', default: false },
      'redact-pattern': { type: 'string', multiple: true },
      'expand-reasoning': { type: 'boolean', default: false },
      'expand-tools': { type: 'boolean', default: false },
      'embed-media': { type: 'boolean', default: false },
      width: { type: 'string' },
      port: { type: 'string' },
      theme: { type: 'string' },
      fill: { type: 'string' },
      lang: { type: 'string' },
      app: { type: 'boolean', default: false },
      'ready-json': { type: 'boolean', default: false },
      'no-open': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  const command = positionals[0];
  if (values.help || !command) {
    process.stdout.write(USAGE);
    process.exitCode = values.help ? 0 : 1;
    return;
  }

  if (command === 'ui') {
    const portRaw = values.port;
    let port = 0;
    if (portRaw !== undefined) {
      port = Number(portRaw);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`Invalid --port "${portRaw}". Expected an integer between 0 and 65535.`);
      }
    }
    const uiServer = await startLocalUiServer({ port, unref: false });
    const savedPrefs = readLauncherPrefs();
    const resolvedTheme = values.theme?.trim() || savedPrefs.theme;
    const resolvedFill = values.fill?.trim() || savedPrefs.fillStyle;
    const resolvedLang = values.lang?.trim() || savedPrefs.lang;
    const launchUrl = uiServer.buildUrl({
      agent: values.agent && values.agent !== 'all' ? values.agent : undefined,
      session: values.session,
      theme: resolvedTheme,
      fillStyle: resolvedFill,
      lang: resolvedLang,
    });
    if (values['ready-json']) {
      process.stdout.write(
        `MACE_UI_READY ${JSON.stringify({
          url: launchUrl,
          baseUrl: `http://127.0.0.1:${uiServer.port}`,
          port: uiServer.port,
          token: uiServer.token,
        })}\n`,
      );
    }
    process.stdout.write(`Chat Exporter local UI running at:\n${launchUrl}\n`);
    process.stdout.write('Bound strictly to 127.0.0.1 (offline, read-only). Press Ctrl+C to stop.\n');
    if (!values['no-open']) {
      const opened = await openUrlInBrowser(launchUrl, { appWindow: Boolean(values.app) });
      if (!opened) {
        process.stderr.write('[warn] Could not auto-open browser; open the URL above manually.\n');
      }
    }
    await new Promise<void>((resolve) => {
      const shutdown = () => {
        void uiServer.close().finally(resolve);
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    });
    return;
  }

  if (command === 'list-sessions') {
    const limit = values.limit !== undefined ? Number(values.limit) : undefined;
    const sessions = await listSessionsWorkflow({
      agent: (values.agent ?? 'all') as AgentId | 'all',
      since: values.since,
      until: values.until,
      query: values.query,
      workspace: values.workspace,
      model: values.model,
      limit,
    });
    if (values.json) {
      process.stdout.write(`${JSON.stringify(sessions, null, 2)}\n`);
    } else {
      printSessionTable(sessions);
    }
    return;
  }

  if (command === 'list-turns') {
    if (!values.agent || values.agent === 'all') {
      throw new Error('Missing required --agent <antigravity|codex|claude-code|dsh|gemini>.');
    }
    if (!values.session) {
      throw new Error('Missing required --session <id-or-path>.');
    }
    const rows = await listTurnsWorkflow({
      agent: values.agent,
      session: values.session,
      filter: {
        includeReasoning: !values['no-reasoning'],
        includeToolCalls: !values['no-tools'],
        includeSystem: values['include-system'],
        includeInternalEvents: values['include-internal'],
      },
    });
    if (values.json) {
      process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
    } else if (rows.length === 0) {
      process.stdout.write('No user turns found.\n');
    } else {
      process.stdout.write('TURN  MSGS  STARTED (UTC)        MODELS                     PREVIEW\n');
      for (const r of rows) {
        const ts = r.startedAt ? r.startedAt.slice(0, 19).replace('T', ' ') : '-';
        const models = r.models.length > 0 ? r.models.join(',') : '-';
        process.stdout.write(
          `${String(r.turn).padEnd(4)}  ${String(r.messageCount).padEnd(4)}  ${ts.padEnd(19)}  ${models.padEnd(25)}  ${r.preview}\n`,
        );
      }
    }
    return;
  }

  if (command === 'export') {
    if (!values.agent || values.agent === 'all') {
      throw new Error('Missing required --agent <antigravity|codex|claude-code|dsh|gemini>.');
    }
    if (!values.session) {
      throw new Error('Missing required --session <id-or-path>.');
    }
    const width = values.width !== undefined ? Number(values.width) : undefined;
    const result = await exportSessionWorkflow({
      agent: values.agent,
      session: values.session,
      format: values.format,
      outputPath: values.output,
      pdfEngine: values['pdf-engine'],
      turn: values.turn,
      model: values.model,
      since: values.since,
      until: values.until,
      role: values.role,
      filter: {
        includeReasoning: !values['no-reasoning'],
        includeToolCalls: !values['no-tools'],
        includeSystem: values['include-system'],
        includeInternalEvents: values['include-internal'],
      },
      redact: !values['no-redact'],
      redactPatterns: values['redact-pattern'],
      expandReasoning: values['expand-reasoning'],
      expandTools: values['expand-tools'],
      embedMedia: values['embed-media'],
      width,
    });

    for (const w of result.warnings) {
      process.stderr.write(`[warn] ${w}\n`);
    }
    if (result.redactEnabled && result.redactionReport.totalRedactions > 0) {
      const breakdown = Object.entries(result.redactionReport.hitsByRule)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
      process.stderr.write(
        `[redact] Masked ${result.redactionReport.totalRedactions} secret(s) (${breakdown})\n`,
      );
    }

    if (result.format === 'pdf') {
      process.stderr.write(
        `Exported ${result.session.messages.length} message(s) as PDF to ${result.outputFiles[0]}\n`,
      );
      return;
    }
    if (result.format === 'png' && result.screenshotResult) {
      const shot = result.screenshotResult;
      if (shot.sliced) {
        process.stderr.write(
          `Exported ${result.session.messages.length} message(s) as ${shot.files.length} sliced PNG part(s) (${shot.width}x${shot.totalHeight}px):\n`,
        );
        for (const f of shot.files) process.stderr.write(`  - ${f}\n`);
      } else {
        process.stderr.write(
          `Exported ${result.session.messages.length} message(s) as PNG screenshot (${shot.width}x${shot.totalHeight}px) to ${shot.files[0]}\n`,
        );
      }
      return;
    }
    if (result.outputFiles.length > 0) {
      process.stderr.write(
        `Exported ${result.session.messages.length} message(s) to ${result.outputFiles[0]}\n`,
      );
    } else if (result.content !== undefined) {
      process.stdout.write(result.content);
    }
    return;
  }

  if (command === 'probe') {
    const targets =
      !values.agent || values.agent === 'all' ? getAllParsers() : [getParser(values.agent)];
    const reports = await Promise.all(targets.map((p) => p.probe()));
    process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`);
    return;
  }

  throw new Error(`Unknown command "${command}". Run with --help for usage.`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
});
