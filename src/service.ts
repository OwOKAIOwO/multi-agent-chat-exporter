import fs from 'node:fs';
import path from 'node:path';
import { exportToHtml } from './exporters/html.js';
import { exportToMarkdown } from './exporters/markdown.js';
import { exportToPdf, exportToScreenshot, type PdfEngine, type ScreenshotResult } from './exporters/pdf.js';
import { parsePastedTranscript } from './parsers/gemini.js';
import { getParser, listAllSessions } from './parsers/index.js';
import type { AgentId, FilterOptions, SessionSummary, UnifiedSession } from './types.js';
import {
  filterSessionMessages,
  filterSessionSummaries,
  parseModelList,
  parseRoleList,
  splitIntoTurns,
} from './utils/filter.js';
import { resolveMediaAttachments } from './utils/media.js';
import { redactSession, redactString, type RedactionReport } from './utils/redact.js';

export type ExportFormat = 'md' | 'html' | 'pdf' | 'png';

export interface ListSessionsParams {
  agent?: AgentId | 'all';
  since?: string;
  until?: string;
  query?: string;
  workspace?: string;
  model?: string;
  limit?: number;
  redactTitles?: boolean;
}

export interface ListTurnsParams {
  agent: string;
  session: string;
  filter?: Partial<FilterOptions>;
  redactPreviews?: boolean;
}

export interface TurnSummary {
  turn: number;
  startedAt?: string;
  endedAt?: string;
  messageCount: number;
  models: string[];
  preview: string;
}

export interface ExportSessionParams {
  agent: string;
  session: string;
  format?: string;
  outputPath?: string;
  pdfEngine?: string;
  turn?: string;
  model?: string;
  since?: string;
  until?: string;
  role?: string;
  filter?: Partial<FilterOptions>;
  redact?: boolean;
  redactPatterns?: string[];
  expandReasoning?: boolean;
  expandTools?: boolean;
  embedMedia?: boolean;
  width?: number;
}

export interface ExportSessionResult {
  format: ExportFormat;
  session: UnifiedSession;
  redactionReport: RedactionReport;
  redactEnabled: boolean;
  warnings: string[];
  outputFiles: string[];
  content?: string;
  screenshotResult?: ScreenshotResult;
}

export function normalizeExportFormat(raw?: string): ExportFormat {
  const fmt = (raw ?? 'md').toLowerCase();
  if (fmt === 'md' || fmt === 'markdown') return 'md';
  if (fmt === 'html') return 'html';
  if (fmt === 'pdf') return 'pdf';
  if (fmt === 'png' || fmt === 'image') return 'png';
  throw new Error(`Unsupported format "${raw}". Use md, html, pdf, or png.`);
}

export async function listSessionsWorkflow(params: ListSessionsParams): Promise<SessionSummary[]> {
  if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit <= 0)) {
    throw new Error(`Invalid limit value "${params.limit}". Must be a positive integer.`);
  }
  const all = await listAllSessions(params.agent ?? 'all');
  const filtered = filterSessionSummaries(all, {
    since: params.since,
    until: params.until,
    query: params.query,
    workspace: params.workspace,
    models: parseModelList(params.model),
    limit: params.limit,
  });
  if (!params.redactTitles) return filtered;
  return filtered.map((s) => ({
    ...s,
    title: redactString(s.title).text,
  }));
}

export async function listTurnsWorkflow(params: ListTurnsParams): Promise<TurnSummary[]> {
  const parser = getParser(params.agent);
  const session = await parser.parseSession(params.session, params.filter);
  const { turns } = splitIntoTurns(session.messages);
  return turns.map((t) => ({
    turn: t.index,
    startedAt: t.startedAt,
    endedAt: t.endedAt,
    messageCount: t.messages.length,
    models: t.models,
    preview: params.redactPreviews ? redactString(t.preview).text : t.preview,
  }));
}

export interface ExportPastedChatParams {
  content: string;
  agent?: AgentId;
  title?: string;
  formatHint?: string;
  format?: string;
  outputPath?: string;
  pdfEngine?: string;
  turn?: string;
  model?: string;
  since?: string;
  until?: string;
  role?: string;
  filter?: Partial<FilterOptions>;
  redact?: boolean;
  redactPatterns?: string[];
  expandReasoning?: boolean;
  expandTools?: boolean;
  embedMedia?: boolean;
  width?: number;
}

export interface PreviewPastedResult {
  title: string;
  agent: AgentId;
  formatVersion: string;
  messageCount: number;
  turnCount: number;
  turns: TurnSummary[];
  warnings: string[];
}

export function previewPastedChatWorkflow(params: {
  content: string;
  agent?: AgentId;
  title?: string;
  formatHint?: string;
}): PreviewPastedResult {
  const parsed = parsePastedTranscript(params.content, {
    agent: params.agent ?? 'gemini',
    title: params.title,
    formatHint: params.formatHint,
  });
  const { turns } = splitIntoTurns(parsed.messages);
  return {
    title: redactString(parsed.title).text,
    agent: parsed.agent,
    formatVersion: parsed.formatVersion ?? 'pasted-text',
    messageCount: parsed.messages.length,
    turnCount: turns.length,
    turns: turns.map((t) => ({
      turn: t.index,
      startedAt: t.startedAt,
      endedAt: t.endedAt,
      messageCount: t.messages.length,
      models: t.models,
      preview: redactString(t.preview).text,
    })),
    warnings: parsed.warnings ?? [],
  };
}

async function exportNormalizedSession(
  parsedSession: UnifiedSession,
  params: {
    format?: string;
    outputPath?: string;
    pdfEngine?: string;
    turn?: string;
    model?: string;
    since?: string;
    until?: string;
    role?: string;
    redact?: boolean;
    redactPatterns?: string[];
    expandReasoning?: boolean;
    expandTools?: boolean;
    embedMedia?: boolean;
    width?: number;
  },
): Promise<ExportSessionResult> {
  const format = normalizeExportFormat(params.format);
  const pdfEngine = (params.pdfEngine ?? 'playwright').toLowerCase() as PdfEngine;
  if (format === 'pdf' && pdfEngine !== 'playwright' && pdfEngine !== 'pandoc') {
    throw new Error(`Invalid pdfEngine "${params.pdfEngine}". Use playwright or pandoc.`);
  }

  if (params.width !== undefined) {
    if (!Number.isInteger(params.width) || params.width < 320 || params.width > 3840) {
      throw new Error(
        `Invalid width value "${params.width}". Must be an integer between 320 and 3840.`,
      );
    }
  }

  if ((format === 'pdf' || format === 'png') && !params.outputPath) {
    throw new Error(`outputPath is required when exporting format "${format}".`);
  }

  const filteredSession = filterSessionMessages(parsedSession, {
    since: params.since,
    until: params.until,
    roles: parseRoleList(params.role),
    turnSpec: params.turn,
    models: parseModelList(params.model),
  });

  const redactEnabled = params.redact !== false;
  const redactionReport = redactSession(filteredSession, {
    enabled: redactEnabled,
    customPatterns: params.redactPatterns,
  });
  const session = redactionReport.session;

  const embedMedia = Boolean(params.embedMedia);
  const mediaWarnings: string[] = [];
  if (embedMedia && (format === 'html' || format === 'pdf' || format === 'png')) {
    for (const msg of session.messages) {
      if (!msg.meta?.media) continue;
      const resolved = resolveMediaAttachments(msg.meta.media, true);
      if (resolved.warnings.length > 0) mediaWarnings.push(...resolved.warnings);
    }
  }
  const warnings = [...(session.warnings ?? []), ...mediaWarnings];

  if (format === 'pdf') {
    const outPath = path.resolve(params.outputPath!);
    await exportToPdf(session, outPath, {
      engine: pdfEngine,
      redacted: redactEnabled,
      redactionCount: redactionReport.totalRedactions,
      expandReasoning: params.expandReasoning,
      expandTools: params.expandTools,
      embedMedia,
      width: params.width,
    });
    return {
      format,
      session,
      redactionReport,
      redactEnabled,
      warnings,
      outputFiles: [outPath],
    };
  }

  if (format === 'png') {
    const outPath = path.resolve(params.outputPath!);
    const shot = await exportToScreenshot(session, outPath, {
      redacted: redactEnabled,
      redactionCount: redactionReport.totalRedactions,
      expandReasoning: params.expandReasoning,
      expandTools: params.expandTools,
      embedMedia,
      width: params.width,
    });
    return {
      format,
      session,
      redactionReport,
      redactEnabled,
      warnings,
      outputFiles: shot.files,
      screenshotResult: shot,
    };
  }

  const content =
    format === 'html'
      ? exportToHtml(session, {
          redacted: redactEnabled,
          redactionCount: redactionReport.totalRedactions,
          expandReasoning: params.expandReasoning,
          expandTools: params.expandTools,
          embedMedia,
        })
      : exportToMarkdown(session, {
          redacted: redactEnabled,
          redactionCount: redactionReport.totalRedactions,
        });

  const outputFiles: string[] = [];
  if (params.outputPath) {
    const outPath = path.resolve(params.outputPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, content, 'utf8');
    outputFiles.push(outPath);
  }

  return {
    format,
    session,
    redactionReport,
    redactEnabled,
    warnings,
    outputFiles,
    content,
  };
}

export async function exportSessionWorkflow(
  params: ExportSessionParams,
): Promise<ExportSessionResult> {
  const parser = getParser(params.agent);
  const parsedSession = await parser.parseSession(params.session, params.filter);
  return exportNormalizedSession(parsedSession, params);
}

export async function exportPastedChatWorkflow(
  params: ExportPastedChatParams,
): Promise<ExportSessionResult> {
  const parsedSession = parsePastedTranscript(params.content, {
    agent: params.agent ?? 'gemini',
    title: params.title,
    formatHint: params.formatHint,
  });
  return exportNormalizedSession(parsedSession, params);
}
