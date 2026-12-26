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

const INTERNAL_TYPES = new Set([
  'file-history-snapshot',
  'permission-mode',
  'queue-operation',
  'last-prompt',
  'agent-name',
  'progress',
  'summary',
  'custom-title',
]);

function findTranscriptFiles(baseDir: string): string[] {
  const projectsDir = path.join(baseDir, 'projects');
  const subagentSegment = `${path.sep}subagents${path.sep}`;
  return walkFiles(projectsDir, 4).filter(
    (fp) => fp.endsWith('.jsonl') && !fp.includes(subagentSegment),
  );
}

export class ClaudeCodeParser implements AgentParser {
  readonly id = 'claude-code' as const;
  readonly displayName = 'Claude Code';
  readonly envVar = 'CLAUDE_CONFIG_DIR (or CLAUDE_CODE_DIR)';

  resolveBaseDirs(): string[] {
    return resolveAgentDirs(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_DIR'], ['~/.claude']);
  }

  async listSessions(): Promise<SessionSummary[]> {
    const summaries: SessionSummary[] = [];
    for (const baseDir of this.resolveBaseDirs()) {
      for (const filePath of findTranscriptFiles(baseDir)) {
        const sessionId = path.basename(filePath, '.jsonl');
        let title = '';
        let firstTime: string | undefined;
        let lastTime: string | undefined;
        let workspace: string | undefined;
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
            if (!workspace && typeof rec.cwd === 'string') workspace = rec.cwd;
            if (rec.type === 'custom-title') {
              const t = typeof rec.customTitle === 'string' ? rec.customTitle : rec.title;
              if (typeof t === 'string' && t.trim()) title = t.trim();
            } else if (rec.type === 'summary' && !title && typeof rec.summary === 'string') {
              title = truncateTitle(rec.summary);
            } else if (rec.type === 'user' || rec.type === 'assistant') {
              messageCount += 1;
              if (rec.type === 'user' && isRecord(rec.message)) {
                const text = extractTextContent(rec.message.content);
                if (text) {
                  turnCount += 1;
                  if (!title) title = truncateTitle(text);
                }
              } else if (rec.type === 'assistant' && isRecord(rec.message) && typeof rec.message.model === 'string' && rec.message.model.trim()) {
                modelSet.add(rec.message.model.trim());
              }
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
          formatVersion: 'projects-jsonl',
          workspace: workspace ?? path.basename(path.dirname(filePath)),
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
    const sessionId = sessionIdHint ?? path.basename(filePath, '.jsonl');
    const { records, skippedLines } = readJsonlFile(filePath);

    const warnings: string[] = [];
    const unknownTypes = new Set<string>();
    if (skippedLines > 0) {
      warnings.push(`Skipped ${skippedLines} unreadable or non-JSON line(s) in transcript.`);
    }

    const rawMessages: UnifiedMessage[] = [];
    const toolCallById = new Map<string, ToolCall>();
    const modelSet = new Set<string>();
    let customTitle = '';
    let firstUserTitle = '';
    let createdAt: string | undefined;
    let updatedAt: string | undefined;
    let cwd: string | undefined;

    for (const rec of records) {
      const type = typeof rec.type === 'string' ? rec.type : 'unknown';
      const timestamp = toIsoTimestamp(rec.timestamp);
      if (timestamp) {
        if (!createdAt) createdAt = timestamp;
        updatedAt = timestamp;
      }
      if (!cwd && typeof rec.cwd === 'string') cwd = rec.cwd;
      const meta: Record<string, unknown> = { eventType: type };
      if (typeof rec.uuid === 'string') meta.uuid = rec.uuid;

      if (type === 'custom-title') {
        const t = typeof rec.customTitle === 'string' ? rec.customTitle : rec.title;
        if (typeof t === 'string' && t.trim()) customTitle = t.trim();
        meta.internal = true;
        rawMessages.push({ role: 'system', content: String(t ?? ''), timestamp, meta });
      } else if (type === 'user') {
        const msgObj = isRecord(rec.message) ? rec.message : {};
        const contentRaw = msgObj.content ?? rec.content;
        if (Array.isArray(contentRaw)) {
          const textParts: string[] = [];
          for (const block of contentRaw) {
            if (!isRecord(block)) continue;
            if (block.type === 'text' && typeof block.text === 'string') {
              textParts.push(block.text);
            } else if (block.type === 'tool_result') {
              const id = typeof block.tool_use_id === 'string' ? block.tool_use_id : undefined;
              const output =
                extractTextContent(block.content) || formatUnknown(block.content);
              const isError = block.is_error === true;
              const existing = id ? toolCallById.get(id) : undefined;
              if (existing) {
                existing.output = output;
                if (isError) existing.isError = true;
              } else {
                rawMessages.push({
                  role: 'tool',
                  content: output,
                  timestamp,
                  meta: { ...meta, toolUseId: id, isError: isError || undefined },
                });
              }
            } else if (block.type === 'image') {
              textParts.push('[image omitted]');
            }
          }
          const joined = textParts.join('\n').trim();
          if (joined) {
            if (!firstUserTitle) firstUserTitle = truncateTitle(joined);
            rawMessages.push({ role: 'user', content: joined, timestamp, meta });
          }
        } else {
          const text = extractTextContent(contentRaw);
          if (text) {
            if (!firstUserTitle) firstUserTitle = truncateTitle(text);
            rawMessages.push({ role: 'user', content: text, timestamp, meta });
          }
        }
      } else if (type === 'assistant') {
        const msgObj = isRecord(rec.message) ? rec.message : {};
        const contentRaw = msgObj.content ?? rec.content;
        const textParts: string[] = [];
        const thinkingParts: string[] = [];
        const toolCalls: ToolCall[] = [];

        if (Array.isArray(contentRaw)) {
          for (const block of contentRaw) {
            if (!isRecord(block)) continue;
            if (block.type === 'text' && typeof block.text === 'string') {
              textParts.push(block.text);
            } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
              thinkingParts.push(block.thinking);
            } else if (block.type === 'tool_use') {
              const call: ToolCall = {
                id: typeof block.id === 'string' ? block.id : undefined,
                name: typeof block.name === 'string' ? block.name : 'unknown_tool',
                input: block.input,
              };
              if (call.id) toolCallById.set(call.id, call);
              toolCalls.push(call);
            }
          }
        } else {
          const text = extractTextContent(contentRaw);
          if (text) textParts.push(text);
        }

        if (typeof msgObj.model === 'string' && msgObj.model.trim()) {
          meta.model = msgObj.model.trim();
          modelSet.add(msgObj.model.trim());
        }
        if (isRecord(msgObj.usage)) meta.usage = msgObj.usage;

        rawMessages.push({
          role: 'assistant',
          content: textParts.join('\n').trim(),
          timestamp,
          reasoning: thinkingParts.length > 0 ? thinkingParts.join('\n\n') : undefined,
          toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
          meta,
        });
      } else if (type === 'system') {
        const subtype = typeof rec.subtype === 'string' ? rec.subtype : 'event';
        meta.subtype = subtype;
        const content =
          extractTextContent(rec.content ?? rec.message) || `[system:${subtype}]`;
        rawMessages.push({ role: 'system', content, timestamp, meta });
      } else if (INTERNAL_TYPES.has(type)) {
        if (type === 'summary' && !customTitle && typeof rec.summary === 'string') {
          customTitle = truncateTitle(rec.summary);
        }
        meta.internal = true;
        rawMessages.push({
          role: 'system',
          content: formatUnknown(rec),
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
      warnings.push(`Encountered unrecognized Claude Code event type: "${unknown}".`);
    }

    return {
      sessionId,
      agent: this.id,
      title: customTitle || firstUserTitle || sessionId,
      createdAt,
      updatedAt,
      sourcePath: filePath,
      formatVersion: 'projects-jsonl',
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
      const files = findTranscriptFiles(dir);
      allFiles.push(...files);
      notes.push(`Found ${files.length} project transcript(s) in ${path.join(dir, 'projects')}`);
    }
    if (existingDirs.length === 0) {
      notes.push(`No Claude Code directory found. Checked: ${baseDirs.join(', ')}`);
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
