import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type {
  AgentParser,
  FilterOptions,
  ProbeSampleFile,
  UnifiedMessage,
} from '../types.js';
import { DEFAULT_FILTER_OPTIONS } from '../types.js';

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function expandHome(inputPath: string): string {
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function resolveAgentDirs(envVars: string[], defaults: string[]): string[] {
  const dirs: string[] = [];
  for (const name of envVars) {
    const raw = process.env[name]?.trim();
    if (!raw) continue;
    for (const part of raw.split(path.delimiter)) {
      const trimmed = part.trim();
      if (trimmed) dirs.push(path.resolve(expandHome(trimmed)));
    }
  }
  if (dirs.length > 0) return [...new Set(dirs)];
  return [...new Set(defaults.map((d) => path.resolve(expandHome(d))))];
}

export function walkFiles(dir: string, maxDepth = 6): string[] {
  const results: string[] = [];
  function visit(current: string, depth: number): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isFile()) {
        results.push(fullPath);
      } else if (entry.isDirectory() && depth < maxDepth) {
        visit(fullPath, depth + 1);
      }
    }
  }
  visit(dir, 0);
  return results;
}

export function isZstdBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === ZSTD_MAGIC[0] &&
    buf[1] === ZSTD_MAGIC[1] &&
    buf[2] === ZSTD_MAGIC[2] &&
    buf[3] === ZSTD_MAGIC[3]
  );
}

export function readTextMaybeZstd(filePath: string): { text: string; compressed: boolean } {
  const buf = fs.readFileSync(filePath);
  const looksZstd = /\.(zstd|zst)$/i.test(filePath) || isZstdBuffer(buf);
  if (!looksZstd) {
    return { text: buf.toString('utf8'), compressed: false };
  }
  const decompress = (zlib as unknown as { zstdDecompressSync?: (input: Buffer) => Buffer })
    .zstdDecompressSync;
  if (typeof decompress !== 'function') {
    throw new Error(
      `Cannot read Zstandard-compressed file "${filePath}": Node.js >=22.15 is required for built-in zlib.zstdDecompressSync.`,
    );
  }
  return { text: decompress(buf).toString('utf8'), compressed: true };
}

export function readJsonlFile(filePath: string): {
  records: Record<string, unknown>[];
  skippedLines: number;
  compressed: boolean;
} {
  const { text, compressed } = readTextMaybeZstd(filePath);
  const records: Record<string, unknown>[] = [];
  let skippedLines = 0;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isRecord(parsed)) {
        records.push(parsed);
      } else {
        skippedLines += 1;
      }
    } catch {
      skippedLines += 1;
    }
  }
  return { records, skippedLines, compressed };
}

export function toIsoTimestamp(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const ms = Date.parse(trimmed);
    return Number.isNaN(ms) ? trimmed : new Date(ms).toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Treat numbers smaller than 1e12 as Unix seconds, otherwise milliseconds.
    const ms = value > 0 && value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  return undefined;
}

export function truncateTitle(text: string, maxLen = 80): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return '';
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1).trimEnd()}…`;
}

export function formatUnknown(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const item of content) {
      if (typeof item === 'string') {
        if (item) parts.push(item);
      } else if (isRecord(item)) {
        const type = typeof item.type === 'string' ? item.type : '';
        if (
          (type === 'text' || type === 'input_text' || type === 'output_text' || !type) &&
          typeof item.text === 'string'
        ) {
          parts.push(item.text);
        } else if (type === 'image' || type === 'input_image') {
          parts.push('[image omitted]');
        }
      }
    }
    return parts.join('\n').trim();
  }
  if (isRecord(content) && typeof content.text === 'string') {
    return content.text;
  }
  return '';
}

export function resolveFilterOptions(options?: Partial<FilterOptions>): FilterOptions {
  return { ...DEFAULT_FILTER_OPTIONS, ...options };
}

export function applyMessageFilters(
  messages: UnifiedMessage[],
  options: FilterOptions,
): UnifiedMessage[] {
  const filtered: UnifiedMessage[] = [];
  for (const msg of messages) {
    const isInternal = msg.meta?.internal === true;
    if (isInternal && !options.includeInternalEvents) continue;
    if (msg.role === 'system' && !isInternal && !options.includeSystem) continue;
    if (msg.role === 'tool' && !options.includeToolCalls) continue;

    const next: UnifiedMessage = { ...msg };
    if (!options.includeReasoning) {
      delete next.reasoning;
    }
    if (!options.includeToolCalls) {
      delete next.toolCalls;
    }
    if (
      next.role === 'assistant' &&
      !next.content.trim() &&
      !next.reasoning?.trim() &&
      (!next.toolCalls || next.toolCalls.length === 0)
    ) {
      continue;
    }
    filtered.push(next);
  }
  return filtered;
}

export async function resolveSessionFile(
  parser: AgentParser,
  sessionIdOrPath: string,
): Promise<{ filePath: string; sessionIdHint?: string }> {
  const candidate = path.resolve(expandHome(sessionIdOrPath));
  try {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return { filePath: candidate };
    }
  } catch {
    // Fall through to ID matching.
  }

  const sessions = await parser.listSessions();
  const exact = sessions.find((s) => s.sessionId === sessionIdOrPath);
  if (exact) {
    return { filePath: exact.sourcePath, sessionIdHint: exact.sessionId };
  }
  const prefixMatches = sessions.filter((s) => s.sessionId.startsWith(sessionIdOrPath));
  if (prefixMatches.length === 1) {
    return { filePath: prefixMatches[0].sourcePath, sessionIdHint: prefixMatches[0].sessionId };
  }
  if (prefixMatches.length > 1) {
    throw new Error(
      `Ambiguous session ID prefix "${sessionIdOrPath}" for agent "${parser.id}" (${prefixMatches.length} matches).`,
    );
  }
  throw new Error(`Session "${sessionIdOrPath}" not found for agent "${parser.id}".`);
}

export function summarizeRecordKeys(
  records: Record<string, unknown>[],
  typeExtractor: (record: Record<string, unknown>) => string,
): { eventTypes: string[]; sampleKeysByType: Record<string, string[]> } {
  const keySets = new Map<string, Set<string>>();
  for (const rec of records) {
    const type = typeExtractor(rec) || 'unknown';
    let keys = keySets.get(type);
    if (!keys) {
      keys = new Set<string>();
      keySets.set(type, keys);
    }
    for (const k of Object.keys(rec)) {
      keys.add(k);
    }
  }
  const eventTypes = [...keySets.keys()].sort();
  const sampleKeysByType: Record<string, string[]> = {};
  for (const type of eventTypes) {
    sampleKeysByType[type] = [...(keySets.get(type) ?? [])].sort();
  }
  return { eventTypes, sampleKeysByType };
}

export function probeJsonlFiles(
  files: string[],
  typeExtractor: (record: Record<string, unknown>) => string,
  limit = 3,
): ProbeSampleFile[] {
  const samples: ProbeSampleFile[] = [];
  for (const filePath of files.slice(0, limit)) {
    try {
      const { records, compressed } = readJsonlFile(filePath);
      const { eventTypes, sampleKeysByType } = summarizeRecordKeys(records, typeExtractor);
      samples.push({
        path: filePath,
        compressed,
        lineCount: records.length,
        eventTypes,
        sampleKeysByType,
      });
    } catch {
      // Skip unreadable files during structural probe.
    }
  }
  return samples;
}
