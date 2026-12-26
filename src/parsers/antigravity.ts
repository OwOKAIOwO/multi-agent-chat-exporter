import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentParser,
  FilterOptions,
  ProbeResult,
  SessionSummary,
  ToolCall,
  UnifiedMessage,
  UnifiedSession,
} from '../types.js';
import {
  applyMessageFilters,
  formatUnknown,
  isRecord,
  probeJsonlFiles,
  readJsonlFile,
  resolveAgentDirs,
  resolveFilterOptions,
  resolveSessionFile,
  toIsoTimestamp,
  truncateTitle,
} from '../utils/fs.js';

interface SummaryRow {
  title: string;
  preview: string;
  stepCount: number;
  lastModifiedTime?: string;
  workspaceUris?: string;
  lastUserInputTime?: string;
}

interface SqliteDbLike {
  prepare(sql: string): { all(): Array<Record<string, unknown>> };
  close(): void;
}

async function readSummaryMap(baseDir: string): Promise<Map<string, SummaryRow>> {
  const map = new Map<string, SummaryRow>();
  const dbPath = path.join(baseDir, 'conversation_summaries.db');
  if (!fs.existsSync(dbPath)) return map;

  let db: SqliteDbLike | undefined;
  try {
    const sqliteMod = (await import('node:sqlite' as string)) as {
      DatabaseSync?: new (file: string, options: { readOnly: boolean }) => SqliteDbLike;
    };
    if (typeof sqliteMod.DatabaseSync !== 'function') return map;
    db = new sqliteMod.DatabaseSync(dbPath, { readOnly: true });
    const rows = db
      .prepare(
        'SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris, last_user_input_time FROM conversation_summaries',
      )
      .all();
    for (const row of rows) {
      const id = typeof row.conversation_id === 'string' ? row.conversation_id : '';
      if (!id) continue;
      map.set(id, {
        title: typeof row.title === 'string' ? row.title : '',
        preview: typeof row.preview === 'string' ? row.preview : '',
        stepCount: typeof row.step_count === 'number' ? row.step_count : 0,
        lastModifiedTime: toIsoTimestamp(row.last_modified_time),
        workspaceUris: typeof row.workspace_uris === 'string' ? row.workspace_uris : undefined,
        lastUserInputTime: toIsoTimestamp(row.last_user_input_time),
      });
    }
  } catch {
    // Gracefully degrade if node:sqlite is unavailable or the DB is locked.
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close errors.
    }
  }
  return map;
}

function findTranscriptFiles(baseDir: string): Array<{ id: string; filePath: string; baseDir: string }> {
  const brainDir = path.join(baseDir, 'brain');
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(brainDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: Array<{ id: string; filePath: string; baseDir: string }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const logsDir = path.join(brainDir, entry.name, '.system_generated', 'logs');
    const fullPath = path.join(logsDir, 'transcript_full.jsonl');
    const compactPath = path.join(logsDir, 'transcript.jsonl');
    if (fs.existsSync(fullPath)) {
      found.push({ id: entry.name, filePath: fullPath, baseDir });
    } else if (fs.existsSync(compactPath)) {
      found.push({ id: entry.name, filePath: compactPath, baseDir });
    }
  }
  return found;
}

function inferIdFromPath(filePath: string): string {
  const parts = filePath.split(path.sep);
  const brainIdx = parts.lastIndexOf('brain');
  if (brainIdx >= 0 && brainIdx + 1 < parts.length) {
    return parts[brainIdx + 1];
  }
  return path.basename(filePath, path.extname(filePath));
}

function parseToolCalls(raw: unknown): ToolCall[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const calls: ToolCall[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const name = typeof item.name === 'string' ? item.name : 'unknown_tool';
    const call: ToolCall = { name };
    if (typeof item.id === 'string') call.id = item.id;
    if ('args' in item) call.input = item.args;
    else if ('input' in item) call.input = item.input;
    calls.push(call);
  }
  return calls.length > 0 ? calls : undefined;
}

const UI_PROGRESS_TOOLS = new Set(['update_steps', 'update_focus']);

function parseWorkspaceUris(raw?: string): string | undefined {
  if (!raw?.trim()) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const items = parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        return items.length > 0 ? items.join(', ') : undefined;
      }
    } catch {
      // Fall back to raw string.
    }
  }
  return trimmed;
}

function parseMediaAttachments(raw: unknown): Array<{ mimeType?: string; uri?: string }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items: Array<{ mimeType?: string; uri?: string }> = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const mimeType = typeof entry.mime_type === 'string' ? entry.mime_type : undefined;
    const uri = typeof entry.uri === 'string' ? entry.uri : undefined;
    if (mimeType || uri) items.push({ mimeType, uri });
  }
  return items.length > 0 ? items : undefined;
}

function parseTranscriptSummaryInfo(filePath: string): {
  firstTime?: string;
  lastTime?: string;
  snippet?: string;
  models: string[];
  turnCount: number;
} {
  try {
    const { records } = readJsonlFile(filePath);
    let firstTime: string | undefined;
    let lastTime: string | undefined;
    let snippet: string | undefined;
    let turnCount = 0;
    const modelSet = new Set<string>();
    for (const rec of records) {
      const ts = toIsoTimestamp(rec.created_at);
      if (ts) {
        if (!firstTime) firstTime = ts;
        lastTime = ts;
      }
      if (rec.type === 'USER_INPUT') {
        turnCount += 1;
        if (!snippet && typeof rec.content === 'string') {
          snippet = truncateTitle(rec.content);
        }
      }
      if (rec.type === 'PLANNER_RESPONSE' && typeof rec.model === 'string' && rec.model.trim()) {
        modelSet.add(rec.model.trim());
      }
    }
    return { firstTime, lastTime, snippet, models: [...modelSet], turnCount };
  } catch {
    return { models: [], turnCount: 0 };
  }
}

export class AntigravityParser implements AgentParser {
  readonly id = 'antigravity' as const;
  readonly displayName = 'Antigravity';
  readonly envVar = 'ANTIGRAVITY_DIR (or AGY_DATA_DIR)';

  resolveBaseDirs(): string[] {
    return resolveAgentDirs(['ANTIGRAVITY_DIR', 'AGY_DATA_DIR'], ['~/.gemini/antigravity']);
  }

  async listSessions(): Promise<SessionSummary[]> {
    const summaries: SessionSummary[] = [];
    for (const baseDir of this.resolveBaseDirs()) {
      const files = findTranscriptFiles(baseDir);
      if (files.length === 0) continue;
      const summaryMap = await readSummaryMap(baseDir);
      for (const item of files) {
        const dbRow = summaryMap.get(item.id);
        const info = parseTranscriptSummaryInfo(item.filePath);
        let mtimeIso: string | undefined;
        try {
          mtimeIso = fs.statSync(item.filePath).mtime.toISOString();
        } catch {
          // Ignore stat failures.
        }
        const title =
          dbRow?.title?.trim() ||
          truncateTitle(dbRow?.preview ?? '') ||
          info.snippet ||
          item.id;
        summaries.push({
          sessionId: item.id,
          agent: this.id,
          title,
          createdAt: info.firstTime ?? mtimeIso,
          updatedAt: dbRow?.lastModifiedTime ?? info.lastTime ?? mtimeIso,
          sourcePath: item.filePath,
          formatVersion: path.basename(item.filePath),
          workspace: parseWorkspaceUris(dbRow?.workspaceUris),
          messageCount: dbRow?.stepCount || undefined,
          turnCount: info.turnCount || undefined,
          models: info.models.length > 0 ? info.models : undefined,
        });
      }
    }
    return summaries.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  async parseSession(
    sessionIdOrPath: string,
    options?: Partial<FilterOptions>,
  ): Promise<UnifiedSession> {
    const filterOpts = resolveFilterOptions(options);
    const { filePath, sessionIdHint } = await resolveSessionFile(this, sessionIdOrPath);
    const sessionId = sessionIdHint ?? inferIdFromPath(filePath);
    const { records, skippedLines } = readJsonlFile(filePath);

    const warnings: string[] = [];
    const unknownTypes = new Set<string>();
    if (skippedLines > 0) {
      warnings.push(`Skipped ${skippedLines} unreadable or non-JSON line(s) in transcript.`);
    }

    const rawMessages: UnifiedMessage[] = [];
    const pendingToolCalls: ToolCall[] = [];
    const modelSet = new Set<string>();
    let firstStepIndex: number | undefined;
    let createdAt: string | undefined;
    let updatedAt: string | undefined;
    let firstUserTitle = '';

    for (const rec of records) {
      const type = typeof rec.type === 'string' ? rec.type : 'UNKNOWN';
      const timestamp = toIsoTimestamp(rec.created_at);
      if (timestamp) {
        if (!createdAt) createdAt = timestamp;
        updatedAt = timestamp;
      }
      if (firstStepIndex === undefined && typeof rec.step_index === 'number') {
        firstStepIndex = rec.step_index;
      }
      const meta: Record<string, unknown> = { eventType: type };
      if (typeof rec.step_index === 'number') meta.stepIndex = rec.step_index;
      if (typeof rec.source === 'string') meta.source = rec.source;

      if (type === 'USER_INPUT') {
        pendingToolCalls.length = 0;
        const content = typeof rec.content === 'string' ? rec.content : formatUnknown(rec.content);
        if (!firstUserTitle && content.trim()) firstUserTitle = truncateTitle(content);
        const media = parseMediaAttachments(rec.media);
        if (media) {
          meta.hasMedia = true;
          meta.media = media;
        }
        rawMessages.push({ role: 'user', content, timestamp, meta });
      } else if (type === 'PLANNER_RESPONSE') {
        const content = typeof rec.content === 'string' ? rec.content : '';
        const reasoning = typeof rec.thinking === 'string' && rec.thinking ? rec.thinking : undefined;
        const toolCalls = parseToolCalls(rec.tool_calls);
        if (toolCalls) {
          pendingToolCalls.push(...toolCalls);
        }
        if (typeof rec.model === 'string' && rec.model.trim()) {
          const model = rec.model.trim();
          meta.model = model;
          modelSet.add(model);
        }
        if (typeof rec.input_tokens === 'number') meta.inputTokens = rec.input_tokens;
        if (typeof rec.cache_read_tokens === 'number') meta.cacheReadTokens = rec.cache_read_tokens;
        if (typeof rec.output_tokens === 'number') meta.outputTokens = rec.output_tokens;
        if (rec.error !== undefined) meta.error = rec.error;
        rawMessages.push({ role: 'assistant', content, timestamp, reasoning, toolCalls, meta });
      } else if (type === 'GENERIC') {
        const content = typeof rec.content === 'string' ? rec.content : formatUnknown(rec.content);
        const exitCode = typeof rec.exit_code === 'number' ? rec.exit_code : undefined;
        const hasErr = (exitCode !== undefined && exitCode !== 0) || rec.error !== undefined;
        const combinedOutput =
          exitCode !== undefined && exitCode !== 0
            ? `${content}${content ? '\n' : ''}[exit_code=${exitCode}]`
            : rec.error !== undefined && !content
              ? formatUnknown(rec.error)
              : content;

        // Pair positionally BEFORE filtering UI_PROGRESS_TOOLS so queue alignment never drifts.
        const pending = pendingToolCalls.shift();
        if (pending) {
          pending.output = combinedOutput;
          if (hasErr) pending.isError = true;
        } else {
          if (exitCode !== undefined) meta.exitCode = exitCode;
          if (rec.error !== undefined) meta.error = rec.error;
          rawMessages.push({ role: 'tool', content: combinedOutput, timestamp, meta });
        }
      } else if (type === 'SYSTEM_MESSAGE') {
        const content = typeof rec.content === 'string' ? rec.content : formatUnknown(rec.content);
        rawMessages.push({ role: 'system', content, timestamp, meta });
      } else if (type === 'ERROR_MESSAGE') {
        meta.internal = true;
        rawMessages.push({
          role: 'system',
          content: formatUnknown(rec.error ?? rec.content),
          timestamp,
          meta,
        });
      } else {
        unknownTypes.add(type);
        meta.internal = true;
        rawMessages.push({ role: 'system', content: formatUnknown(rec), timestamp, meta });
      }
    }

    if (!filterOpts.includeInternalEvents) {
      for (const msg of rawMessages) {
        if (!msg.toolCalls) continue;
        const kept = msg.toolCalls.filter((tc) => !UI_PROGRESS_TOOLS.has(tc.name));
        if (kept.length > 0) msg.toolCalls = kept;
        else delete msg.toolCalls;
      }
    }

    if (firstStepIndex !== undefined && firstStepIndex > 0) {
      warnings.push(
        `Transcript starts at step_index ${firstStepIndex}; earlier steps may only exist in Antigravity's binary conversations/*.db.`,
      );
    }

    for (const unknown of unknownTypes) {
      warnings.push(`Encountered unrecognized Antigravity event type: "${unknown}".`);
    }

    let dbTitle = '';
    for (const baseDir of this.resolveBaseDirs()) {
      const map = await readSummaryMap(baseDir);
      const row = map.get(sessionId);
      if (row) {
        dbTitle = row.title?.trim() || truncateTitle(row.preview);
        if (!updatedAt && row.lastModifiedTime) updatedAt = row.lastModifiedTime;
        break;
      }
    }

    return {
      sessionId,
      agent: this.id,
      title: dbTitle || firstUserTitle || sessionId,
      createdAt,
      updatedAt,
      sourcePath: filePath,
      formatVersion: path.basename(filePath),
      models: modelSet.size > 0 ? [...modelSet] : undefined,
      warnings: warnings.length > 0 ? warnings : undefined,
      messages: applyMessageFilters(rawMessages, filterOpts),
    };
  }

  async probe(): Promise<ProbeResult> {
    const baseDirs = this.resolveBaseDirs();
    const existingDirs = baseDirs.filter((d) => fs.existsSync(d));
    const allFiles: string[] = [];
    const notes: string[] = [];
    for (const dir of existingDirs) {
      const files = findTranscriptFiles(dir);
      allFiles.push(...files.map((f) => f.filePath));
      const hasDb = fs.existsSync(path.join(dir, 'conversation_summaries.db'));
      notes.push(`Found ${files.length} brain transcript(s) in ${dir}; conversation_summaries.db=${hasDb}`);

      // Disclose brain folders missing readable JSONL transcripts and binary *.db count.
      const brainDir = path.join(dir, 'brain');
      try {
        const readableIds = new Set(files.map((f) => f.id));
        const missing = fs
          .readdirSync(brainDir, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !e.name.startsWith('tempmedia') && !readableIds.has(e.name))
          .map((e) => e.name);
        if (missing.length > 0) {
          notes.push(
            `Found ${missing.length} brain folder(s) without readable transcript JSONL (skipped): ${missing.join(', ')}`,
          );
        }
      } catch {
        // Ignore unreadable brain directory.
      }
      const convDir = path.join(dir, 'conversations');
      try {
        const dbCount = fs.readdirSync(convDir).filter((name) => name.endsWith('.db')).length;
        if (dbCount > 0) {
          notes.push(
            `Detected ${dbCount} binary protobuf SQLite file(s) in conversations/*.db (not decoded; JSONL transcripts are used instead).`,
          );
        }
      } catch {
        // Ignore missing/unreadable conversations dir.
      }
    }
    if (existingDirs.length === 0) {
      notes.push(`No Antigravity directory found. Checked: ${baseDirs.join(', ')}`);
    }
    return {
      agent: this.id,
      baseDirs,
      existingDirs,
      sampleFiles: probeJsonlFiles(allFiles, (rec) =>
        typeof rec.type === 'string' ? rec.type : 'unknown',
      ),
      notes,
    };
  }
}
