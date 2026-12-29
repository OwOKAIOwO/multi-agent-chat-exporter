import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { splitIntoTurns } from '../utils/filter.js';
import type {
  AgentId,
  AgentParser,
  FilterOptions,
  ProbeResult,
  ProbeSampleFile,
  SessionSummary,
  UnifiedMessage,
  UnifiedSession,
} from '../types.js';

const SUPPORTED_EXTS = new Set(['.json', '.html', '.htm', '.md', '.txt']);
const MAX_SCAN_DEPTH = 2;
const PROMPT_PREFIX_RE = /^(?:Prompted|Asked|Searched for|提示了|已提示)\s+/i;

const USER_LINE_RE =
  /^(?:#{1,6}\s+)?(?:\*\*)?(?:User|You|Human|Prompt|用户|我|提问|你)(?:\*\*)?\s*[:：]\s*(.*)$/i;
const USER_HEADING_RE =
  /^#{1,6}\s+(?:User|You|Human|Prompt|用户|我|提问)\s*$/i;
const ASSISTANT_LINE_RE =
  /^(?:#{1,6}\s+)?(?:\*\*)?(?:Gemini|Assistant|Model|AI|Codex|Claude|DSH|助手|回复|回答)(?:\*\*)?\s*[:：]\s*(.*)$/i;
const ASSISTANT_HEADING_RE =
  /^#{1,6}\s+(?:Gemini|Assistant|Model|AI|Codex|Claude|DSH|助手|回复|回答)\s*$/i;

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num: string) => {
      const code = Number(num);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&amp;/gi, '&');
}

function makeFence(code: string): string {
  const matches = code.match(/`+/g);
  const maxLen = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  return '`'.repeat(Math.max(3, maxLen + 1));
}

function htmlToMarkdown(rawHtml: string): string {
  if (!rawHtml) return '';
  let text = rawHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  const codeBlocks: string[] = [];
  text = text.replace(
    /<pre\b[^>]*>\s*(?:<code\b([^>]*)>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi,
    (_, codeAttrs = '', body = '') => {
      const langMatch = String(codeAttrs).match(/class=["'][^"']*language-([A-Za-z0-9_+-]+)/i);
      const lang = langMatch ? langMatch[1] : '';
      const decoded = decodeEntities(String(body).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
        .replace(/\r\n/g, '\n')
        .replace(/\n+$/, '');
      const fence = makeFence(decoded);
      const token = `\u0000MACE_CODE_${codeBlocks.length}\u0000`;
      codeBlocks.push(`\n\n${fence}${lang}\n${decoded}\n${fence}\n\n`);
      return token;
    },
  );

  text = text
    .replace(/<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const cleanLabel = decodeEntities(String(label).replace(/<[^>]+>/g, '')).trim();
      return cleanLabel ? `[${cleanLabel}](${href})` : href;
    })
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, body) => {
      return `\n\n${'#'.repeat(Number(level))} ${String(body).replace(/<[^>]+>/g, '').trim()}\n\n`;
    })
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    .replace(/<(?:br)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|tr|ul|ol|blockquote)>/gi, '\n\n')
    .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => `\`${decodeEntities(String(inner))}\``)
    .replace(/<th\b[^>]*>([\s\S]*?)<\/th>/gi, ' | $1')
    .replace(/<td\b[^>]*>([\s\S]*?)<\/td>/gi, ' | $1')
    .replace(/<[^>]+>/g, '');

  text = decodeEntities(text)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  text = text.replace(/\u0000MACE_CODE_(\d+)\u0000/g, (_, idx: string) => codeBlocks[Number(idx)] ?? '');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function summarizeTitle(text: string, fallback: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  if (!oneLine) return fallback;
  return oneLine.length > 72 ? `${oneLine.slice(0, 71)}…` : oneLine;
}

function normalizeIsoTimestamp(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

function dateBucket(iso?: string): string {
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) return iso.slice(0, 10);
  return 'undated';
}

function stripPromptPrefix(title: string): string {
  return title.replace(PROMPT_PREFIX_RE, '').trim();
}

function buildGroupedSessions(
  entries: Array<{ prompt: string; reply: string; timestamp?: string }>,
  idPrefix: string,
  sourcePath: string,
  formatVersion: string,
): UnifiedSession[] {
  if (entries.length === 0) return [];
  const sorted = [...entries].sort((a, b) => (a.timestamp ?? '').localeCompare(b.timestamp ?? ''));
  const groups = new Map<string, Array<{ prompt: string; reply: string; timestamp?: string }>>();

  for (const item of sorted) {
    const key = dateBucket(item.timestamp);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  const sessions: UnifiedSession[] = [];
  for (const [day, list] of groups.entries()) {
    const messages: UnifiedMessage[] = [];
    for (const item of list) {
      if (item.prompt) {
        messages.push({ role: 'user', content: item.prompt, timestamp: item.timestamp });
      }
      if (item.reply) {
        messages.push({
          role: 'assistant',
          content: item.reply,
          timestamp: item.timestamp,
          meta: { model: 'gemini' },
        });
      }
    }
    if (messages.length === 0) continue;
    const firstUser = messages.find((m) => m.role === 'user')?.content ?? '';
    const title = summarizeTitle(firstUser, `Gemini ${day}`);
    sessions.push({
      sessionId: `${idPrefix}-${day}`,
      agent: 'gemini',
      title,
      createdAt: messages[0].timestamp,
      updatedAt: messages[messages.length - 1].timestamp,
      sourcePath,
      formatVersion,
      models: ['gemini'],
      messages,
    });
  }

  return sessions.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

export function parseGeminiTakeoutJson(rawText: string, sourcePath: string): UnifiedSession[] {
  const parsed = JSON.parse(rawText) as unknown;

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.messages)) {
      const messages: UnifiedMessage[] = [];
      for (const item of obj.messages) {
        if (!item || typeof item !== 'object') continue;
        const m = item as Record<string, unknown>;
        const roleRaw = typeof m.role === 'string' ? m.role.toLowerCase() : 'assistant';
        const role =
          roleRaw === 'user' || roleRaw === 'assistant' || roleRaw === 'system' || roleRaw === 'tool'
            ? roleRaw
            : 'assistant';
        const content = typeof m.content === 'string' ? m.content : String(m.text ?? '');
        if (!content.trim()) continue;
        messages.push({
          role,
          content,
          timestamp: normalizeIsoTimestamp(m.timestamp),
          reasoning: typeof m.reasoning === 'string' ? m.reasoning : undefined,
        });
      }
      if (messages.length === 0) return [];
      const fallbackId = `gemini-json-${path.basename(sourcePath, path.extname(sourcePath))}`;
      return [
        {
          sessionId: typeof obj.sessionId === 'string' && obj.sessionId.trim() ? obj.sessionId.trim() : fallbackId,
          agent: 'gemini',
          title:
            typeof obj.title === 'string' && obj.title.trim()
              ? obj.title.trim()
              : summarizeTitle(messages.find((m) => m.role === 'user')?.content ?? messages[0].content, fallbackId),
          createdAt: normalizeIsoTimestamp(obj.createdAt) ?? messages[0].timestamp,
          updatedAt: normalizeIsoTimestamp(obj.updatedAt) ?? messages[messages.length - 1].timestamp,
          sourcePath,
          formatVersion: 'gemini-json',
          messages,
        },
      ];
    }
    return [];
  }

  if (!Array.isArray(parsed)) return [];
  const allObjects = parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  const geminiOnly = allObjects.filter((item) =>
    typeof item.header === 'string' && /gemini|bard/i.test(item.header),
  );
  const rows = geminiOnly.length > 0 ? geminiOnly : allObjects;

  const entries: Array<{ prompt: string; reply: string; timestamp?: string }> = [];
  for (const row of rows) {
    const rawTitle = typeof row.title === 'string' ? row.title.trim() : '';
    const prompt = stripPromptPrefix(rawTitle);
    const safeHtmlItems = Array.isArray(row.safeHtmlItem) ? row.safeHtmlItem : [];
    const htmlParts = safeHtmlItems
      .map((s) => (s && typeof s === 'object' && typeof (s as Record<string, unknown>).html === 'string' ? (s as Record<string, unknown>).html as string : ''))
      .filter(Boolean);
    const reply =
      htmlParts.length > 0
        ? htmlParts.map((h) => htmlToMarkdown(h)).join('\n\n')
        : typeof row.description === 'string'
          ? row.description.trim()
          : '';
    if (!prompt && !reply) continue;
    entries.push({
      prompt,
      reply,
      timestamp: normalizeIsoTimestamp(row.time),
    });
  }

  return buildGroupedSessions(entries, 'gemini-takeout', sourcePath, 'google-takeout-json');
}

export function parseGeminiTakeoutHtml(rawText: string, sourcePath: string): UnifiedSession[] {
  if (!rawText.includes('outer-cell') && !rawText.includes('content-cell')) return [];
  const blocks = rawText.split(/<div\b[^>]*class=["'][^"']*outer-cell[^"']*["'][^>]*>/i).slice(1);
  const entries: Array<{ prompt: string; reply: string; timestamp?: string }> = [];

  for (const block of blocks) {
    const cellMatch = block.match(
      /<div\b[^>]*class=["'][^"']*content-cell[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    );
    const cellHtml = cellMatch ? cellMatch[1] : block;
    const rawTextCell = htmlToMarkdown(cellHtml);
    if (!rawTextCell) continue;

    const lines = rawTextCell.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    let prompt = stripPromptPrefix(lines[0]);
    let timestamp: string | undefined;
    let bodyStart = 1;

    if (lines.length >= 2) {
      const maybeDate = normalizeIsoTimestamp(lines[1]);
      if (maybeDate) {
        timestamp = maybeDate;
        bodyStart = 2;
      }
    }

    // If timestamp appeared at the end of the block, capture and strip it.
    let bodyLines = lines.slice(bodyStart);
    if (!timestamp && bodyLines.length > 0) {
      const lastDate = normalizeIsoTimestamp(bodyLines[bodyLines.length - 1]);
      if (lastDate) {
        timestamp = lastDate;
        bodyLines = bodyLines.slice(0, -1);
      }
    }

    const reply = bodyLines.join('\n').trim();
    if (!prompt && !reply) continue;
    if (!rawTextCell.match(PROMPT_PREFIX_RE) && !reply) {
      prompt = lines[0];
    }
    entries.push({ prompt, reply, timestamp });
  }

  return buildGroupedSessions(entries, 'gemini-takeout-html', sourcePath, 'google-takeout-html');
}

function parsePlainTranscriptMessages(rawText: string): {
  messages: UnifiedMessage[];
  matchedSpeakers: boolean;
} {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const messages: UnifiedMessage[] = [];
  let currentRole: 'user' | 'assistant' | null = null;
  let currentLines: string[] = [];
  let inFence = false;
  let matchedSpeakers = false;

  const flush = () => {
    if (!currentRole) return;
    const content = currentLines.join('\n').trim();
    if (content) messages.push({ role: currentRole, content });
    currentLines = [];
  };

  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      if (currentRole) currentLines.push(line);
      continue;
    }

    if (!inFence) {
      if (USER_HEADING_RE.test(line.trim())) {
        matchedSpeakers = true;
        flush();
        currentRole = 'user';
        continue;
      }
      if (ASSISTANT_HEADING_RE.test(line.trim())) {
        matchedSpeakers = true;
        flush();
        currentRole = 'assistant';
        continue;
      }
      const userMatch = line.match(USER_LINE_RE);
      if (userMatch) {
        matchedSpeakers = true;
        flush();
        currentRole = 'user';
        if (userMatch[1].trim()) currentLines.push(userMatch[1]);
        continue;
      }
      const assistantMatch = line.match(ASSISTANT_LINE_RE);
      if (assistantMatch) {
        matchedSpeakers = true;
        flush();
        currentRole = 'assistant';
        if (assistantMatch[1].trim()) currentLines.push(assistantMatch[1]);
        continue;
      }
    }

    if (currentRole) {
      currentLines.push(line);
    } else if (line.trim()) {
      currentRole = 'user';
      currentLines.push(line);
    }
  }
  flush();

  if (!matchedSpeakers) {
    return {
      matchedSpeakers: false,
      messages: [{ role: 'assistant', content: rawText.replace(/\r\n/g, '\n').trim() }],
    };
  }
  return { matchedSpeakers: true, messages };
}

function mergeSessionsIntoOne(
  sessions: UnifiedSession[],
  opts: { title?: string; agent: AgentId; sourcePath: string; formatVersion: string },
): UnifiedSession {
  const ordered = [...sessions].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const messages = ordered.flatMap((s) => s.messages);
  const warnings = ordered.flatMap((s) => s.warnings ?? []);
  if (ordered.length > 1) {
    warnings.push(`Merged ${ordered.length} date-grouped entries from pasted Takeout data.`);
  }
  const firstUser = messages.find((m) => m.role === 'user')?.content ?? messages[0]?.content ?? '';
  return {
    sessionId: `${opts.agent}-pasted`,
    agent: opts.agent,
    title: opts.title?.trim() || summarizeTitle(firstUser, 'Imported chat'),
    createdAt: messages[0]?.timestamp,
    updatedAt: messages[messages.length - 1]?.timestamp,
    sourcePath: opts.sourcePath,
    formatVersion: opts.formatVersion,
    models: opts.agent === 'gemini' ? ['gemini'] : undefined,
    warnings: warnings.length > 0 ? warnings : undefined,
    messages,
  };
}

export interface ParsePastedOptions {
  title?: string;
  agent?: AgentId;
  formatHint?: string;
  sourcePath?: string;
}

export function parsePastedTranscript(rawText: string, options: ParsePastedOptions = {}): UnifiedSession {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Pasted content is empty. Paste chat text or upload a .json / .html / .md / .txt file.');
  }

  const agent: AgentId = options.agent ?? 'gemini';
  const sourcePath = options.sourcePath ?? 'clipboard://pasted';
  const hint = (options.formatHint ?? '').toLowerCase();

  if (hint === 'takeout-json' || (!hint && (trimmed.startsWith('[') || trimmed.startsWith('{')))) {
    try {
      const sessions = parseGeminiTakeoutJson(trimmed, sourcePath);
      if (sessions.length > 0) {
        return mergeSessionsIntoOne(sessions, {
          title: options.title,
          agent,
          sourcePath,
          formatVersion: sessions[0].formatVersion ?? 'google-takeout-json',
        });
      }
    } catch {
      // Fall through to plain text parsing if it wasn't valid JSON.
    }
  }

  if (
    hint === 'takeout-html' ||
    (!hint && trimmed.includes('outer-cell') && trimmed.includes('content-cell'))
  ) {
    const sessions = parseGeminiTakeoutHtml(trimmed, sourcePath);
    if (sessions.length > 0) {
      return mergeSessionsIntoOne(sessions, {
        title: options.title,
        agent,
        sourcePath,
        formatVersion: 'google-takeout-html',
      });
    }
  }

  let textToParse = trimmed;
  let formatVersion = 'pasted-text';
  if (hint === 'html' || (!hint && /<(?:html|body|main|article|div|p)\b[^>]*>/i.test(trimmed))) {
    const mainMatch = trimmed.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i);
    const bodyMatch = trimmed.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    const scope = mainMatch ? mainMatch[1] : bodyMatch ? bodyMatch[1] : trimmed;
    const converted = htmlToMarkdown(scope);
    if (converted) {
      textToParse = converted;
      formatVersion = 'pasted-html';
    }
  }

  const { messages, matchedSpeakers } = parsePlainTranscriptMessages(textToParse);
  const warnings: string[] = [];
  if (!matchedSpeakers) {
    warnings.push(
      'No explicit speaker markers detected (e.g. "User:" / "Gemini:"); kept the full text as one block.',
    );
  }
  const firstUser = messages.find((m) => m.role === 'user')?.content ?? messages[0]?.content ?? '';
  return {
    sessionId: `${agent}-pasted`,
    agent,
    title: options.title?.trim() || summarizeTitle(firstUser, 'Imported chat'),
    sourcePath,
    formatVersion,
    models: agent === 'gemini' ? ['gemini'] : undefined,
    warnings: warnings.length > 0 ? warnings : undefined,
    messages,
  };
}

function walkFiles(dir: string, maxDepth: number, depth = 0, out: string[] = []): string[] {
  if (depth > maxDepth || !fs.existsSync(dir)) return out;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, maxDepth, depth + 1, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_EXTS.has(ext)) out.push(full);
    }
  }
  return out;
}

function parseLocalGeminiFile(filePath: string): UnifiedSession[] {
  const raw = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') {
    try {
      const parsed = parseGeminiTakeoutJson(raw, filePath);
      if (parsed.length > 0) return parsed;
    } catch {
      return [];
    }
    return [];
  }
  if (ext === '.html' || ext === '.htm') {
    const takeout = parseGeminiTakeoutHtml(raw, filePath);
    if (takeout.length > 0) return takeout;
    return [parsePastedTranscript(raw, { agent: 'gemini', formatHint: 'html', sourcePath: filePath })].map(
      (s) => ({ ...s, sessionId: `gemini-file-${path.basename(filePath, ext)}` }),
    );
  }
  const stem = path.basename(filePath, ext).replace(/[^A-Za-z0-9_-]/g, '-');
  const single = parsePastedTranscript(raw, {
    agent: 'gemini',
    sourcePath: filePath,
    title: path.basename(filePath, ext),
  });
  return [{ ...single, sessionId: `gemini-file-${stem}`, formatVersion: `local-${ext.slice(1)}` }];
}

function applyBasicFilter(session: UnifiedSession, options?: Partial<FilterOptions>): UnifiedSession {
  const includeSystem = options?.includeSystem ?? false;
  const includeReasoning = options?.includeReasoning ?? true;
  const includeToolCalls = options?.includeToolCalls ?? true;
  const filtered = session.messages
    .filter((m) => (includeSystem ? true : m.role !== 'system'))
    .map((m) => ({
      ...m,
      reasoning: includeReasoning ? m.reasoning : undefined,
      toolCalls: includeToolCalls ? m.toolCalls : undefined,
    }));
  return { ...session, messages: filtered };
}

function isGeminiDesktopInstalled(): boolean {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return (
      fs.existsSync(path.join(localAppData, 'Google', 'Gemini', 'Gemini.exe')) ||
      fs.existsSync(path.join(localAppData, 'Google', 'Gemini'))
    );
  }
  if (process.platform === 'darwin') {
    return fs.existsSync('/Applications/Gemini.app') || fs.existsSync(path.join(os.homedir(), 'Applications', 'Gemini.app'));
  }
  return false;
}

export class GeminiParser implements AgentParser {
  readonly id = 'gemini' as const;
  readonly displayName = 'Gemini Desktop';
  readonly envVar = 'GEMINI_EXPORT_DIR';

  resolveBaseDirs(): string[] {
    const envDir = process.env.GEMINI_EXPORT_DIR?.trim();
    if (envDir) return [path.resolve(envDir)];
    const home = os.homedir();
    return [
      path.join(home, '.mace', 'gemini-exports'),
      path.join(home, 'Downloads', 'Takeout', 'My Activity', 'Gemini Apps'),
      path.join(home, 'Downloads', 'Takeout', '我的活动记录', 'Gemini 应用'),
      path.join(home, 'Downloads', 'Takeout', 'My Activity', 'Bard'),
    ];
  }

  private collectAllSessions(): UnifiedSession[] {
    const seen = new Set<string>();
    const sessions: UnifiedSession[] = [];
    for (const dir of this.resolveBaseDirs()) {
      for (const file of walkFiles(dir, MAX_SCAN_DEPTH)) {
        let parsed: UnifiedSession[] = [];
        try {
          parsed = parseLocalGeminiFile(file);
        } catch {
          continue;
        }
        for (const s of parsed) {
          if (seen.has(s.sessionId)) continue;
          seen.add(s.sessionId);
          sessions.push(s);
        }
      }
    }
    return sessions.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  async listSessions(): Promise<SessionSummary[]> {
    return this.collectAllSessions().map((s) => {
      const { turns } = splitIntoTurns(s.messages);
      return {
        sessionId: s.sessionId,
        agent: this.id,
        title: s.title,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        sourcePath: s.sourcePath,
        formatVersion: s.formatVersion,
        messageCount: s.messages.length,
        turnCount: turns.length,
        models: s.models,
      };
    });
  }

  async parseSession(sessionIdOrPath: string, options?: Partial<FilterOptions>): Promise<UnifiedSession> {
    if (fs.existsSync(sessionIdOrPath) && fs.statSync(sessionIdOrPath).isFile()) {
      const parsed = parseLocalGeminiFile(path.resolve(sessionIdOrPath));
      if (parsed.length === 0) {
        throw new Error(`No readable Gemini messages found in "${sessionIdOrPath}".`);
      }
      const combined =
        parsed.length === 1
          ? parsed[0]
          : mergeSessionsIntoOne(parsed, {
              agent: 'gemini',
              sourcePath: path.resolve(sessionIdOrPath),
              formatVersion: parsed[0].formatVersion ?? 'gemini-file',
            });
      return applyBasicFilter(combined, options);
    }

    const all = this.collectAllSessions();
    const exact = all.find((s) => s.sessionId === sessionIdOrPath);
    if (exact) return applyBasicFilter(exact, options);

    const prefixMatches = all.filter((s) => s.sessionId.startsWith(sessionIdOrPath));
    if (prefixMatches.length === 1) return applyBasicFilter(prefixMatches[0], options);
    if (prefixMatches.length > 1) {
      throw new Error(
        `Ambiguous Gemini session prefix "${sessionIdOrPath}" matched ${prefixMatches.length} sessions.`,
      );
    }
    throw new Error(
      `Gemini session "${sessionIdOrPath}" not found. Place Google Takeout exports in GEMINI_EXPORT_DIR or ~/.mace/gemini-exports, or use the Import / Paste tab.`,
    );
  }

  async probe(): Promise<ProbeResult> {
    const baseDirs = this.resolveBaseDirs();
    const existingDirs = baseDirs.filter((d) => fs.existsSync(d));
    const sampleFiles: ProbeSampleFile[] = [];

    for (const dir of existingDirs) {
      for (const file of walkFiles(dir, MAX_SCAN_DEPTH).slice(0, 5)) {
        try {
          const text = fs.readFileSync(file, 'utf8');
          const ext = path.extname(file).toLowerCase();
          const lineCount = text.split(/\r?\n/).length;
          const eventTypes = [ext === '.json' ? 'takeout-json' : ext.startsWith('.htm') ? 'takeout-html' : 'text'];
          sampleFiles.push({
            path: file,
            compressed: false,
            lineCount,
            eventTypes,
            sampleKeysByType: {},
          });
        } catch {
          // Skip unreadable files during structural probe.
        }
      }
    }

    const installed = isGeminiDesktopInstalled();
    const notes: string[] = [
      installed
        ? 'Gemini Desktop installation detected on this machine.'
        : 'Gemini Desktop binary not found in default install location.',
      'Gemini Desktop stores chat history in Google cloud (gemini.google.com) with no local conversation database or JSONL transcripts. Encrypted Cookies/auth files are never read.',
      'To export offline, place Google Takeout exports (MyActivity.json / MyActivity.html) or saved .md/.html/.txt files in GEMINI_EXPORT_DIR or ~/.mace/gemini-exports, or use the Import / Paste tab in the Web UI / floating icon.',
    ];

    return {
      agent: this.id,
      baseDirs,
      existingDirs,
      sampleFiles,
      notes,
    };
  }
}
