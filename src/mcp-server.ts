#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { detectSystemBrowserPath } from './exporters/pdf.js';
import { getAllParsers, getParser } from './parsers/index.js';
import {
  exportSessionWorkflow,
  listSessionsWorkflow,
  listTurnsWorkflow,
} from './service.js';
import type { AgentId } from './types.js';

const MAX_INLINE_CHARS = 80_000;
const APP_URI = 'ui://chat-exporter/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

function loadAppHtml(): string {
  const envPath = process.env.MACE_APP_HTML?.trim();
  const htmlPath = envPath
    ? path.resolve(envPath)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'app.html');
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`UI bundle "${htmlPath}" not found. Run "npm run build" first.`);
  }
  return fs.readFileSync(htmlPath, 'utf8');
}

function getDefaultOutputDir(): string {
  const desktop = path.join(os.homedir(), 'Desktop');
  if (fs.existsSync(desktop)) {
    return path.join(desktop, 'chat-exports');
  }
  return path.join(os.homedir(), 'chat-exports');
}

const TOOLS = [
  {
    name: 'open_exporter',
    title: 'Chat Exporter',
    description:
      'Open the interactive offline Chat Exporter UI panel where the user can pick a session, choose export scope (full chat, turns, or models), choose format (md, html, pdf, png), and click Export.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          enum: ['all', 'antigravity', 'codex', 'claude-code', 'dsh'],
          description: 'Optional initial agent filter.',
        },
        session: {
          type: 'string',
          description: 'Optional preselected session ID or unique prefix.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          description: 'Initial number of sessions to load (default: 40).',
        },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Chat Exporter', hideFloatingComposer: true },
          { type: 'global', title: 'Chat Exporter' },
        ],
      },
    },
  },
  {
    name: 'list_sessions',
    description:
      'List local coding agent sessions offline (read-only) with optional agent, time, query, workspace, model, and limit filters. Titles are redacted by default.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          enum: ['all', 'antigravity', 'codex', 'claude-code', 'dsh'],
          description: 'Filter by agent id (default: all).',
        },
        since: { type: 'string', description: 'Lower time bound (YYYY-MM-DD or ISO-8601).' },
        until: { type: 'string', description: 'Upper time bound (YYYY-MM-DD or ISO-8601).' },
        query: { type: 'string', description: 'Case-insensitive substring match on title, id, or workspace.' },
        workspace: { type: 'string', description: 'Case-insensitive substring match on workspace.' },
        model: { type: 'string', description: 'Comma-separated model name filter (substring match).' },
        limit: { type: 'integer', minimum: 1, description: 'Maximum sessions to return (default: 20).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_turns',
    description:
      'List user turns (1..N) inside a session with timestamp, message count, active model(s), and redacted preview so the caller can pick a turn spec before exporting.',
    inputSchema: {
      type: 'object',
      required: ['agent', 'session'],
      properties: {
        agent: { type: 'string', enum: ['antigravity', 'codex', 'claude-code', 'dsh'] },
        session: { type: 'string', description: 'Session ID, unique ID prefix, or file path.' },
        includeReasoning: { type: 'boolean', default: true },
        includeToolCalls: { type: 'boolean', default: true },
        includeSystem: { type: 'boolean', default: false },
        includeInternalEvents: { type: 'boolean', default: false },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'export_session',
    description:
      'Export a local coding agent session (whole chat, selected turns, or selected model) offline and read-only to md, html, pdf, or png. Secret redaction is enabled by default. Returns warnings for partial transcripts or unreadable/non-image attachments.',
    inputSchema: {
      type: 'object',
      required: ['agent', 'session'],
      properties: {
        agent: { type: 'string', enum: ['antigravity', 'codex', 'claude-code', 'dsh'] },
        session: { type: 'string', description: 'Session ID, unique ID prefix, or file path.' },
        format: { type: 'string', enum: ['md', 'html', 'pdf', 'png'], default: 'md' },
        outputPath: {
          type: 'string',
          description: 'Destination file path. Required for pdf/png; recommended for large md/html exports.',
        },
        pdfEngine: { type: 'string', enum: ['playwright', 'pandoc'], default: 'playwright' },
        turn: { type: 'string', description: 'Turn spec, e.g. "1", "last", "-1", "2-4", "1,3,5-7".' },
        model: { type: 'string', description: 'Comma-separated model substring filter (keeps triggering user prompts).' },
        since: { type: 'string', description: 'Lower timestamp bound (YYYY-MM-DD or ISO-8601).' },
        until: { type: 'string', description: 'Upper timestamp bound (YYYY-MM-DD or ISO-8601).' },
        roles: { type: 'string', description: 'Comma-separated roles: system,user,assistant,tool.' },
        includeReasoning: { type: 'boolean', default: true },
        includeToolCalls: { type: 'boolean', default: true },
        includeSystem: { type: 'boolean', default: false },
        includeInternalEvents: { type: 'boolean', default: false },
        redact: { type: 'boolean', default: true, description: 'Mask secrets/API keys/tokens (default: true).' },
        redactPatterns: { type: 'array', items: { type: 'string' }, description: 'Extra regex patterns to mask.' },
        expandReasoning: { type: 'boolean', default: false },
        expandTools: { type: 'boolean', default: false },
        embedMedia: {
          type: 'boolean',
          default: false,
          description: 'Inline readable local image attachments (<=10MB) into html/pdf/png; reports non-image or missing files.',
        },
        width: { type: 'integer', minimum: 320, maximum: 3840 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'probe_agents',
    description:
      'Inspect local agent storage paths, file formats, event type keys, and unreadable/binary-only conversation notices without returning any message content.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          enum: ['all', 'antigravity', 'codex', 'claude-code', 'dsh'],
          description: 'Optional agent id (default: all).',
        },
      },
      additionalProperties: false,
    },
  },
] as const;

function str(args: Record<string, unknown>, key: string): string | undefined {
  const v = args[key];
  return typeof v === 'string' && v.trim() ? v : undefined;
}

function bool(args: Record<string, unknown>, key: string): boolean | undefined {
  const v = args[key];
  return typeof v === 'boolean' ? v : undefined;
}

function int(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  return typeof v === 'number' ? v : undefined;
}

function strArray(args: Record<string, unknown>, key: string): string[] | undefined {
  const v = args[key];
  if (!Array.isArray(v)) return undefined;
  return v.filter((item): item is string => typeof item === 'string');
}

const server = new Server(
  { name: 'multi-agent-chat-exporter', version: '0.4.0' },
  { capabilities: { tools: {}, resources: {} } },
);

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: APP_URI,
      name: 'Chat Exporter UI',
      description: 'Interactive local offline panel for picking export scope and format.',
      mimeType: APP_MIME,
      _meta: { ui: { prefersBorder: false } },
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  if (request.params.uri !== APP_URI) {
    throw new Error(`Unknown resource URI "${request.params.uri}".`);
  }
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: loadAppHtml(),
        _meta: { ui: { prefersBorder: false } },
      },
    ],
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [...TOOLS],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: rawArgs } = request.params;
  const args = (rawArgs ?? {}) as Record<string, unknown>;

  try {
    if (name === 'open_exporter') {
      const agentArg = (str(args, 'agent') ?? 'all') as AgentId | 'all';
      const sessions = await listSessionsWorkflow({
        agent: agentArg,
        limit: int(args, 'limit') ?? 40,
        redactTitles: true,
      });
      const defaultOutputDir = getDefaultOutputDir();
      const detectedBrowser = Boolean(detectSystemBrowserPath());
      const preselectedSession = str(args, 'session');

      return {
        content: [
          {
            type: 'text',
            text: `Opened Chat Exporter panel with ${sessions.length} local session(s). Default output folder: ${defaultOutputDir}`,
          },
        ],
        structuredContent: {
          sessions,
          defaultOutputDir,
          detectedBrowser,
          preselectedAgent: agentArg,
          preselectedSession,
          agents: getAllParsers().map((p) => p.id),
        },
      };
    }

    if (name === 'list_sessions') {
      const sessions = await listSessionsWorkflow({
        agent: (str(args, 'agent') ?? 'all') as AgentId | 'all',
        since: str(args, 'since'),
        until: str(args, 'until'),
        query: str(args, 'query'),
        workspace: str(args, 'workspace'),
        model: str(args, 'model'),
        limit: int(args, 'limit') ?? 20,
        redactTitles: true,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(sessions, null, 2) }],
      };
    }

    if (name === 'list_turns') {
      const agent = str(args, 'agent');
      const session = str(args, 'session');
      if (!agent || !session) {
        throw new Error('Missing required arguments "agent" and "session".');
      }
      const turns = await listTurnsWorkflow({
        agent,
        session,
        filter: {
          includeReasoning: bool(args, 'includeReasoning') ?? true,
          includeToolCalls: bool(args, 'includeToolCalls') ?? true,
          includeSystem: bool(args, 'includeSystem') ?? false,
          includeInternalEvents: bool(args, 'includeInternalEvents') ?? false,
        },
        redactPreviews: true,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(turns, null, 2) }],
      };
    }

    if (name === 'export_session') {
      const agent = str(args, 'agent');
      const session = str(args, 'session');
      if (!agent || !session) {
        throw new Error('Missing required arguments "agent" and "session".');
      }

      const result = await exportSessionWorkflow({
        agent,
        session,
        format: str(args, 'format') ?? 'md',
        outputPath: str(args, 'outputPath'),
        pdfEngine: str(args, 'pdfEngine') ?? 'playwright',
        turn: str(args, 'turn'),
        model: str(args, 'model'),
        since: str(args, 'since'),
        until: str(args, 'until'),
        role: str(args, 'roles'),
        filter: {
          includeReasoning: bool(args, 'includeReasoning') ?? true,
          includeToolCalls: bool(args, 'includeToolCalls') ?? true,
          includeSystem: bool(args, 'includeSystem') ?? false,
          includeInternalEvents: bool(args, 'includeInternalEvents') ?? false,
        },
        redact: bool(args, 'redact') ?? true,
        redactPatterns: strArray(args, 'redactPatterns'),
        expandReasoning: bool(args, 'expandReasoning') ?? false,
        expandTools: bool(args, 'expandTools') ?? false,
        embedMedia: bool(args, 'embedMedia') ?? false,
        width: int(args, 'width'),
      });

      const receipt: Record<string, unknown> = {
        agent: result.session.agent,
        sessionId: result.session.sessionId,
        format: result.format,
        messageCount: result.session.messages.length,
        models: result.session.models ?? [],
        redacted: result.redactEnabled,
        redactions: result.redactionReport.totalRedactions,
        hitsByRule: result.redactionReport.hitsByRule,
        outputFiles: result.outputFiles,
        outputFileUris: result.outputFiles.map((fp) => pathToFileURL(fp).href),
        warnings: result.warnings,
      };
      if (result.screenshotResult) {
        receipt.screenshot = {
          width: result.screenshotResult.width,
          totalHeight: result.screenshotResult.totalHeight,
          sliced: result.screenshotResult.sliced,
          partCount: result.screenshotResult.files.length,
        };
      }

      if (result.outputFiles.length === 0 && result.content !== undefined) {
        if (result.content.length > MAX_INLINE_CHARS) {
          receipt.truncated = true;
          receipt.originalChars = result.content.length;
          receipt.note = `Inline content truncated at ${MAX_INLINE_CHARS} chars. Pass outputPath to save the full export.`;
          receipt.content = result.content.slice(0, MAX_INLINE_CHARS);
        } else {
          receipt.content = result.content;
        }
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(receipt, null, 2) }],
      };
    }

    if (name === 'probe_agents') {
      const agentArg = str(args, 'agent');
      const targets =
        !agentArg || agentArg === 'all' ? getAllParsers() : [getParser(agentArg)];
      const reports = await Promise.all(targets.map((p) => p.probe()));
      return {
        content: [{ type: 'text', text: JSON.stringify(reports, null, 2) }],
      };
    }

    throw new Error(`Unknown tool "${name}".`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      content: [{ type: 'text', text: `Error: ${message}` }],
    };
  }
});

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Fatal MCP server error: ${message}\n`);
  process.exit(1);
});
