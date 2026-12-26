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

function findRolloutFiles(baseDir: string): string[] {
  const sessionsDir = path.join(baseDir, 'sessions');
  return walkFiles(sessionsDir, 6).filter((fp) => {
    const base = path.basename(fp);
    return base.startsWith('rollout-') && base.endsWith('.jsonl');
  });
}

function inferIdFromFilename(filePath: string): string {
  const base = path.basename(filePath, '.jsonl');
  const uuidMatch = base.match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  );
  if (uuidMatch) return uuidMatch[1];
  const tailMatch = base.match(/rollout-\d{4}-\d{2}-\d{2}T[\d-]+-(.+)$/);
  return tailMatch ? tailMatch[1] : base;
}

function parseJsonMaybe(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function extractReasoningText(payload: Record<string, unknown>): string {
  if (typeof payload.text === 'string' && payload.text.trim()) return payload.text;
  if (Array.isArray(payload.summary)) {
    const parts = payload.summary
      .map((item) => (isRecord(item) && typeof item.text === 'string' ? item.text : ''))
      .filter(Boolean);
    if (parts.length > 0) return parts.join('\n');
  }
  return extractTextContent(payload.content);
}

export class CodexParser implements AgentParser {
  readonly id = 'codex' as const;
  readonly displayName = 'Codex';
  readonly envVar = 'CODEX_HOME';

  resolveBaseDirs(): string[] {
    return resolveAgentDirs(['CODEX_HOME'], ['~/.codex']);
  }

  async listSessions(): Promise<SessionSummary[]> {
    const summaries: SessionSummary[] = [];
    for (const baseDir of this.resolveBaseDirs()) {
      for (const filePath of findRolloutFiles(baseDir)) {
        let sessionId = inferIdFromFilename(filePath);
        let workspace: string | undefined;
        let cliVersion: string | undefined;
        let firstTime: string | undefined;
        let lastTime: string | undefined;
        let title = '';
        let messageCount = 0;
        let turnCount = 0;
        const modelSet = new Set<string>();

        try {
          const { records } = readJsonlFile(filePath);
          for (const rec of records) {
            const ts = toIsoTimestamp(rec.timestamp);
            if (ts) {
              if (!firstTime) firstTime = ts;
              lastTime = ts;
            }
            const payload = isRecord(rec.payload) ? rec.payload : undefined;
            if (rec.type === 'session_meta' && payload) {
              if (typeof payload.id === 'string') sessionId = payload.id;
              if (typeof payload.cwd === 'string') workspace = payload.cwd;
              if (typeof payload.cli_version === 'string') cliVersion = payload.cli_version;
            } else if (rec.type === 'turn_context' && payload && typeof payload.model === 'string' && payload.model.trim()) {
              modelSet.add(payload.model.trim());
            } else if (rec.type === 'response_item' && payload?.type === 'message') {
              messageCount += 1;
              if (payload.role === 'user') {
                turnCount += 1;
                if (!title) title = truncateTitle(extractTextContent(payload.content));
              }
            } else if (rec.type === 'event_msg' && payload?.type === 'user_message' && !title) {
              title = truncateTitle(extractTextContent(payload.message ?? payload.text));
            }
          }
        } catch {
          // Keep filename-based entry if file cannot be read.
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
          createdAt: firstTime ?? mtimeIso,
          updatedAt: lastTime ?? mtimeIso,
          sourcePath: filePath,
          formatVersion: cliVersion ? `rollout (${cliVersion})` : 'rollout-jsonl',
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
    const { records, skippedLines } = readJsonlFile(filePath);

    const warnings: string[] = [];
    const unknownTypes = new Set<string>();
    if (skippedLines > 0) {
      warnings.push(`Skipped ${skippedLines} unreadable or non-JSON line(s) in rollout.`);
    }

    const hasResponseMessages = records.some(
      (r) => r.type === 'response_item' && isRecord(r.payload) && r.payload.type === 'message',
    );
    const hasResponseReasoning = records.some(
      (r) => r.type === 'response_item' && isRecord(r.payload) && r.payload.type === 'reasoning',
    );

    let sessionId = sessionIdHint ?? inferIdFromFilename(filePath);
    let cwd: string | undefined;
    let cliVersion: string | undefined;
    let createdAt: string | undefined;
    let updatedAt: string | undefined;
    let firstUserTitle = '';

    const rawMessages: UnifiedMessage[] = [];
    const toolCallById = new Map<string, ToolCall>();
    const modelSet = new Set<string>();
    let currentModel: string | undefined;
    let pendingReasoning: string[] = [];
    let lastAssistantMsg: UnifiedMessage | undefined;

    const flushReasoningToStandalone = (timestamp?: string): void => {
      if (pendingReasoning.length === 0) return;
      const msg: UnifiedMessage = {
        role: 'assistant',
        content: '',
        reasoning: pendingReasoning.join('\n\n'),
        timestamp,
        meta: { eventType: 'reasoning' },
      };
      rawMessages.push(msg);
      lastAssistantMsg = msg;
      pendingReasoning = [];
    };

    for (const rec of records) {
      const type = typeof rec.type === 'string' ? rec.type : 'unknown';
      const payload = isRecord(rec.payload) ? rec.payload : {};
      const timestamp = toIsoTimestamp(rec.timestamp);
      if (timestamp) {
        if (!createdAt) createdAt = timestamp;
        updatedAt = timestamp;
      }

      if (type === 'session_meta') {
        if (typeof payload.id === 'string') sessionId = payload.id;
        if (typeof payload.cwd === 'string') cwd = payload.cwd;
        if (typeof payload.cli_version === 'string') cliVersion = payload.cli_version;
        rawMessages.push({
          role: 'system',
          content: formatUnknown(payload),
          timestamp,
          meta: { internal: true, eventType: type },
        });
      } else if (type === 'response_item') {
        const subType = typeof payload.type === 'string' ? payload.type : '';
        if (subType === 'reasoning') {
          const text = extractReasoningText(payload);
          if (text) pendingReasoning.push(text);
        } else if (subType === 'message') {
          const rawRole = typeof payload.role === 'string' ? payload.role : 'assistant';
          const role =
            rawRole === 'user'
              ? 'user'
              : rawRole === 'assistant'
                ? 'assistant'
                : 'system';
          const content = extractTextContent(payload.content);
          if (role === 'user') {
            flushReasoningToStandalone(timestamp);
            if (!firstUserTitle && content.trim()) firstUserTitle = truncateTitle(content);
            lastAssistantMsg = undefined;
            rawMessages.push({ role, content, timestamp, meta: { eventType: type, subtype: subType } });
          } else if (role === 'assistant') {
            const msg: UnifiedMessage = {
              role,
              content,
              timestamp,
              reasoning: pendingReasoning.length > 0 ? pendingReasoning.join('\n\n') : undefined,
              meta: { eventType: type, subtype: subType, ...(currentModel ? { model: currentModel } : {}) },
            };
            pendingReasoning = [];
            rawMessages.push(msg);
            lastAssistantMsg = msg;
          } else {
            rawMessages.push({ role, content, timestamp, meta: { eventType: type, rawRole } });
          }
        } else if (subType === 'function_call' || subType === 'custom_tool_call') {
          const callId =
            typeof payload.call_id === 'string'
              ? payload.call_id
              : typeof payload.id === 'string'
                ? payload.id
                : undefined;
          const call: ToolCall = {
            id: callId,
            name: typeof payload.name === 'string' ? payload.name : subType,
            input: parseJsonMaybe(payload.arguments ?? payload.input),
          };
          if (callId) toolCallById.set(callId, call);
          if (!lastAssistantMsg) {
            const msg: UnifiedMessage = {
              role: 'assistant',
              content: '',
              timestamp,
              reasoning: pendingReasoning.length > 0 ? pendingReasoning.join('\n\n') : undefined,
              toolCalls: [call],
              meta: { eventType: type, subtype: subType },
            };
            pendingReasoning = [];
            rawMessages.push(msg);
            lastAssistantMsg = msg;
          } else {
            if (!lastAssistantMsg.toolCalls) lastAssistantMsg.toolCalls = [];
            lastAssistantMsg.toolCalls.push(call);
          }
        } else if (subType === 'function_call_output' || subType === 'custom_tool_call_output') {
          const callId =
            typeof payload.call_id === 'string'
              ? payload.call_id
              : typeof payload.id === 'string'
                ? payload.id
                : undefined;
          const output = formatUnknown(payload.output);
          const existing = callId ? toolCallById.get(callId) : undefined;
          if (existing) {
            existing.output = output;
          } else {
            rawMessages.push({
              role: 'tool',
              content: output,
              timestamp,
              meta: { eventType: type, subtype: subType, callId },
            });
          }
        } else {
          rawMessages.push({
            role: 'system',
            content: formatUnknown(payload),
            timestamp,
            meta: { internal: true, eventType: type, subtype: subType },
          });
        }
      } else if (type === 'event_msg') {
        const subType = typeof payload.type === 'string' ? payload.type : '';
        if (subType === 'user_message' && !hasResponseMessages) {
          const content = extractTextContent(payload.message ?? payload.text);
          if (!firstUserTitle && content.trim()) firstUserTitle = truncateTitle(content);
          rawMessages.push({ role: 'user', content, timestamp, meta: { eventType: type, subtype: subType } });
          lastAssistantMsg = undefined;
        } else if (subType === 'agent_message' && !hasResponseMessages) {
          const content = extractTextContent(payload.message ?? payload.text);
          const msg: UnifiedMessage = {
            role: 'assistant',
            content,
            timestamp,
            reasoning: pendingReasoning.length > 0 ? pendingReasoning.join('\n\n') : undefined,
            meta: { eventType: type, subtype: subType },
          };
          pendingReasoning = [];
          rawMessages.push(msg);
          lastAssistantMsg = msg;
        } else if (subType === 'agent_reasoning' && !hasResponseReasoning) {
          const text = extractTextContent(payload.text ?? payload.message);
          if (text) pendingReasoning.push(text);
        } else {
          rawMessages.push({
            role: 'system',
            content: formatUnknown(payload),
            timestamp,
            meta: { internal: true, eventType: type, subtype: subType },
          });
        }
      } else if (type === 'turn_context' || type === 'compacted') {
        if (type === 'turn_context' && typeof payload.model === 'string' && payload.model.trim()) {
          currentModel = payload.model.trim();
          modelSet.add(currentModel);
        }
        rawMessages.push({
          role: 'system',
          content: formatUnknown(payload),
          timestamp,
          meta: { internal: true, eventType: type },
        });
      } else {
        unknownTypes.add(type);
        rawMessages.push({
          role: 'system',
          content: formatUnknown(rec),
          timestamp,
          meta: { internal: true, eventType: type },
        });
      }
    }

    flushReasoningToStandalone(updatedAt);

    for (const unknown of unknownTypes) {
      warnings.push(`Encountered unrecognized Codex event type: "${unknown}".`);
    }

    return {
      sessionId,
      agent: this.id,
      title: firstUserTitle || sessionId,
      createdAt,
      updatedAt,
      sourcePath: filePath,
      formatVersion: cliVersion ? `rollout (${cliVersion})` : 'rollout-jsonl',
      models: modelSet.size > 0 ? [...modelSet] : undefined,
      warnings: warnings.length > 0 ? warnings : undefined,
      messages: applyMessageFilters(rawMessages, filterOpts),
      meta: cwd ? { cwd } : undefined,
    };
  }

  async probe(): Promise<ProbeResult> {
    const baseDirs = this.resolveBaseDirs();
    const existingDirs = baseDirs.filter((d) => fs.existsSync(d));
    const allFiles: string[] = [];
    const notes: string[] = [];
    for (const dir of existingDirs) {
      const files = findRolloutFiles(dir);
      allFiles.push(...files);
      notes.push(`Found ${files.length} rollout JSONL file(s) in ${path.join(dir, 'sessions')}`);
    }
    if (existingDirs.length === 0) {
      notes.push(`No Codex directory found. Checked: ${baseDirs.join(', ')}`);
    }
    return {
      agent: this.id,
      baseDirs,
      existingDirs,
      sampleFiles: probeJsonlFiles(allFiles, (rec) => {
        const type = typeof rec.type === 'string' ? rec.type : 'unknown';
        const sub = isRecord(rec.payload) && typeof rec.payload.type === 'string' ? rec.payload.type : '';
        return sub ? `${type}:${sub}` : type;
      }),
      notes,
    };
  }
}
