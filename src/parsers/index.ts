import type { AgentId, AgentParser, SessionSummary } from '../types.js';
import { AntigravityParser } from './antigravity.js';
import { ClaudeCodeParser } from './claude-code.js';
import { CodexParser } from './codex.js';
import { DshParser } from './dsh.js';
import { GeminiParser } from './gemini.js';

export const ALL_PARSERS: readonly AgentParser[] = [
  new AntigravityParser(),
  new CodexParser(),
  new ClaudeCodeParser(),
  new DshParser(),
  new GeminiParser(),
];

export function getAllParsers(): readonly AgentParser[] {
  return ALL_PARSERS;
}

export function getParser(id: string): AgentParser {
  const parser = ALL_PARSERS.find((p) => p.id === id);
  if (!parser) {
    const valid = ALL_PARSERS.map((p) => p.id).join(', ');
    throw new Error(`Unknown agent "${id}". Supported agents: ${valid}`);
  }
  return parser;
}

export async function listAllSessions(agent?: AgentId | 'all'): Promise<SessionSummary[]> {
  const targets = !agent || agent === 'all' ? ALL_PARSERS : [getParser(agent)];
  const results = await Promise.all(targets.map((parser) => parser.listSessions()));
  return results
    .flat()
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}
