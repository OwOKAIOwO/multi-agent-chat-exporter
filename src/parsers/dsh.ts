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
  extractTextContent,
  formatUnknown,
  isRecord,
  probeJsonlFiles,
  readJsonlFile,
  resolveAgentDirs,
  resolveFilterOptions,
  resolveSessionFile,
  toIsoTimestamp,
  truncateTitle,
  walkFiles,
} from '../utils/fs.js';

const SESSION_FILE_RE = /^session(?:\.v\d+)?\.jsonl(?:\.(?:zstd|zst))?$/i;

const INTERNAL_PREFIXES = [
  'permission/',
  'sandbox/',
  'approval/',
  'session/',
  'turn/',
  'step/',
  'tools/',
];

const INTERNAL_TYPES = new Set(['session', 'assistant/chunk']);

function findSessionFiles(baseDir: string): string[] {
  const sessionsDir = path.join(baseDir, 'sessions');
  return walkFiles(sessionsDir, 6).filter((fp) => SESSION_FILE_RE.test(path.basename(fp)));
}

function isInternalType(type: string): boolean {
  return INTERNAL_TYPES.has(type) || INTERNAL_PREFIXES.some((prefix) => type.startsWith(prefix));
}

function inferIdFromPath(filePath: string): string {
  const parentName = path.basename(path.dirname(filePath));
  return parentName.startsWith('session-') ? parentName.slice('session-'.length) : parentName;
}

function extractFormatVersionFromName(filePath: string): string | undefined {
  const match = path.basename(filePath).match(/\.v(\d+)\./i);
  return match ? `v${match[1]}` : undefined;
}

function parseAssistantData(
  data: Record<string, unknown>,
  toolCallById: Map<string, ToolCall>,
): { content: string; reasoning?: string; toolCalls?: ToolCall[] } {
  const rawContent = data.content ?? data.message ?? data.text;
  const textParts: string[] = [];
  const reasoningParts: string[] = [];
  const toolCalls: ToolCall[] = [];

  if (typeof data.reasoning === 'string' && data.reasoning) {
    reasoningParts.push(data.reasoning);
  }
  if (typeof data.thinking === 'string' && data.thinking) {
    reasoningParts.push(data.thinking);
  }

  if (Array.isArray(rawContent)) {
    for (const block of rawContent) {
      if (typeof block === 'string') {
        textParts.push(block);
      } else if (isRecord(block)) {
        const bType = typeof block.type === 'string' ? block.type : '';
        if (bType === 'thinking' || bType === 'reasoning') {
          const r = typeof block.thinking === 'string' ? block.thinking : block.text;
          if (typeof r === 'string' && r) reasoningParts.push(r);
        } else if (bType === 'tool_use' || bType === 'tool_call') {
          const call: ToolCall = {
            id: typeof block.id === 'string' ? block.id : undefined,
            name: typeof block.name === 'string' ? block.name : 'unknown_tool',
            input: block.input ?? block.args,
          };
          if (call.id) toolCallById.set(call.id, call);
          toolCalls.push(call);
        } else if (typeof block.text === 'string') {
          textParts.push(block.text);
        }
      }
    }
  } else {
    const text = extractTextContent(rawContent);
    if (text) textParts.push(text);
  }

  const rawCalls = data.toolCalls ?? data.tool_calls;
  if (Array.isArray(rawCalls)) {
    for (const item of rawCalls) {
      if (!isRecord(item)) continue;
      const call: ToolCall = {
        id: typeof item.id === 'string' ? item.id : undefined,
        name: typeof item.name === 'string' ? item.name : 'unknown_tool',
        input: item.input ?? item.args,
      };
      if (call.id) toolCallById.set(call.id, call);
      toolCalls.push(call);
    }
  }

  return {
    content: textParts.join('\n').trim(),
    reasoning: reasoningParts.length > 0 ? reasoningParts.join('\n\n') : undefined,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
  };
}

export class DshParser implements AgentParser {
  readonly id = 'dsh' as const;
  readonly displayName = 'DeepSeek Harness (DSH)';
  readonly envVar = 'DSH_HOME';

  resolveBaseDirs(): string[] {
    return resolveAgentDirs(['DSH_HOME'], ['~/.dsh']);
  }

  async listSessions(): Promise<SessionSummary[]> {
    const summaries: SessionSummary[] = [];
    for (const baseDir of this.resolveBaseDirs()) {
      for (const filePath of findSessionFiles(baseDir)) {
        let sessionId = inferIdFromPath(filePath);
        let formatVersion = extractFormatVersionFromName(filePath);
        let workspace: string | undefined;
        let createdAt: string | undefined;
        let updatedAt: string | undefined;
        let title = '';
        let messageCount = 0;
        let turnCount = 0;
        const modelSet = new Set<string>();

        try {
          const { records } = readJsonlFile(filePath);
          for (const rec of records) {
            const type = typeof rec.type === 'string' ? rec.type : '';
            if (type === 'session') {
              if (typeof rec.id === 'string') sessionId = rec.id;
              if (typeof rec.version === 'number') formatVersion = `v${rec.version}`;
              if (typeof rec.cwd === 'string') workspace = rec.cwd;
              if (typeof rec.agentPreset === 'string' && rec.agentPreset.trim()) {
                modelSet.add(`preset:${rec.agentPreset.trim()}`);
              }
              const ts = toIsoTimestamp(rec.createdAt);
              if (ts) createdAt = ts;
            }
            const eventTime = toIsoTimestamp(rec.time ?? rec.createdAt);
            if (eventTime) {
              if (!createdAt) createdAt = eventTime;
              updatedAt = eventTime;
            }
            if (type === 'user/message' || type === 'assistant/message') {
              messageCount += 1;
              if (type === 'user/message') {
                turnCount += 1;
                if (!title && isRecord(rec.data)) {
                  title = truncateTitle(
                    extractTextContent(rec.data.content ?? rec.data.message ?? rec.data.text),
                  );
                }
              } else if (isRecord(rec.data) && typeof rec.data.model === 'string' && rec.data.model.trim()) {
                modelSet.add(rec.data.model.trim());
              }
            }
          }
        } catch {
          // Keep path-based metadata if decompression/read fails.
        }

        let mtimeIso: string | undefined;
        try {
          mtimeIso = fs.statSync(filePath).mtime.toISOString();
        } catch {
          // Ignore stat failures.
        }

        summaries.push({
          sessionId,
          agent: this.id,
          title: title || sessionId,
          createdAt: createdAt ?? mtimeIso,
          updatedAt: updatedAt ?? createdAt ?? mtimeIso,
          sourcePath: filePath,
          formatVersion,
          workspace,
          messageCount: messageCount || undefined,
          turnCount: turnCount || undefined,
          models: modelSet.size > 0 ? [...modelSet] : undefined,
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
    const { records, skippedLines, compressed } = readJsonlFile(filePath);

    const warnings: string[] = [];
    const unknownTypes = new Set<string>();
    if (skippedLines > 0) {
      warnings.push(`Skipped ${skippedLines} unreadable or non-JSON line(s) in DSH log.`);
    }

    let sessionId = sessionIdHint ?? inferIdFromPath(filePath);
    let formatVersion = extractFormatVersionFromName(filePath);
    let createdAt: string | undefined;
    let updatedAt: string | undefined;
    let firstUserTitle = '';
    const sessionMeta: Record<string, unknown> = { compressed };

    const rawMessages: UnifiedMessage[] = [];
    const toolCallById = new Map<string, ToolCall>();
    const modelSet = new Set<string>();
    let lastAssistantMsg: UnifiedMessage | undefined;

    for (const rec of records) {
      const type = typeof rec.type === 'string' ? rec.type : 'unknown';
      const data = isRecord(rec.data) ? rec.data : {};
      const timestamp = toIsoTimestamp(rec.time ?? rec.createdAt);
      if (timestamp) {
        if (!createdAt) createdAt = timestamp;
        updatedAt = timestamp;
      }
      const meta: Record<string, unknown> = { eventType: type };
      if (typeof rec.seq === 'number') meta.seq = rec.seq;

      if (type === 'session') {
        if (typeof rec.id === 'string') sessionId = rec.id;
        if (typeof rec.version === 'number') formatVersion = `v${rec.version}`;
        if (typeof rec.cwd === 'string') sessionMeta.cwd = rec.cwd;
        if (typeof rec.agentPreset === 'string') sessionMeta.agentPreset = rec.agentPreset;
        meta.internal = true;
        rawMessages.push({ role: 'system', content: formatUnknown(rec), timestamp, meta });
      } else if (type === 'user/message') {
        const content = extractTextContent(data.content ?? data.message ?? data.text);
        if (!firstUserTitle && content.trim()) firstUserTitle = truncateTitle(content);
        rawMessages.push({ role: 'user', content, timestamp, meta });
        lastAssistantMsg = undefined;
      } else if (type === 'assistant/message') {
        const parsed = parseAssistantData(data, toolCallById);
        if (typeof data.model === 'string' && data.model.trim()) {
          meta.model = data.model.trim();
          modelSet.add(data.model.trim());
        }
        const msg: UnifiedMessage = {
          role: 'assistant',
          content: parsed.content,
          timestamp,
          reasoning: parsed.reasoning,
          toolCalls: parsed.toolCalls,
          meta,
        };
        rawMessages.push(msg);
        lastAssistantMsg = msg;
      } else if (type === 'system/message') {
        const content = extractTextContent(data.content ?? data.message ?? data.text);
        rawMessages.push({ role: 'system', content, timestamp, meta });
      } else if (type === 'tool/call') {
        const callId =
          typeof data.id === 'string'
            ? data.id
            : typeof data.callId === 'string'
              ? data.callId
              : typeof data.toolCallId === 'string'
                ? data.toolCallId
                : undefined;
        const call: ToolCall = {
          id: callId,
          name:
            typeof data.name === 'string'
              ? data.name
              : typeof data.toolName === 'string'
                ? data.toolName
                : 'unknown_tool',
          input: data.input ?? data.args ?? data.arguments,
        };
        if (callId) toolCallById.set(callId, call);
        if (!lastAssistantMsg) {
          const msg: UnifiedMessage = {
            role: 'assistant',
            content: '',
            timestamp,
            toolCalls: [call],
            meta,
          };
          rawMessages.push(msg);
          lastAssistantMsg = msg;
        } else {
          if (!lastAssistantMsg.toolCalls) lastAssistantMsg.toolCalls = [];
          lastAssistantMsg.toolCalls.push(call);
        }
      } else if (type === 'tool/result') {
        const callId =
          typeof data.callId === 'string'
            ? data.callId
            : typeof data.toolCallId === 'string'
              ? data.toolCallId
              : typeof data.id === 'string'
                ? data.id
                : undefined;
        const output =
          extractTextContent(data.result ?? data.output ?? data.content) ||
          formatUnknown(data.result ?? data.output ?? data.content);
        const isError = data.isError === true || data.error !== undefined;
        const existing = callId ? toolCallById.get(callId) : undefined;
        if (existing) {
          existing.output = output;
          if (isError) existing.isError = true;
        } else {
          rawMessages.push({
            role: 'tool',
            content: output,
            timestamp,
            meta: { ...meta, callId, isError: isError || undefined },
          });
        }
      } else if (isInternalType(type)) {
        meta.internal = true;
        rawMessages.push({
          role: 'system',
          content: formatUnknown(data),
          timestamp,
          meta,
        });
      } else {
        unknownTypes.add(type);
        meta.internal = true;
        rawMessages.push({
          role: 'system',
          content: formatUnknown(rec),
          timestamp,
          meta,
        });
      }
    }

    for (const unknown of unknownTypes) {
      warnings.push(`Encountered unrecognized DSH event type: "${unknown}".`);
    }

    return {
      sessionId,
      agent: this.id,
      title: firstUserTitle || sessionId,
      createdAt,
      updatedAt,
      sourcePath: filePath,
      formatVersion,
      models: modelSet.size > 0 ? [...modelSet] : undefined,
      warnings: warnings.length > 0 ? warnings : undefined,
      messages: applyMessageFilters(rawMessages, filterOpts),
      meta: sessionMeta,
    };
  }

  async probe(): Promise<ProbeResult> {
    const baseDirs = this.resolveBaseDirs();
    const existingDirs = baseDirs.filter((d) => fs.existsSync(d));
    const allFiles: string[] = [];
    const notes: string[] = [];
    for (const dir of existingDirs) {
      const files = findSessionFiles(dir);
      allFiles.push(...files);
      notes.push(`Found ${files.length} DSH session log(s) in ${path.join(dir, 'sessions')}`);
    }
    if (existingDirs.length === 0) {
      notes.push(`No DSH directory found. Checked: ${baseDirs.join(', ')}`);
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
