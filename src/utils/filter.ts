import type { ConversationTurn, MessageRole, SessionSummary, UnifiedMessage, UnifiedSession } from '../types.js';
import { truncateTitle } from './fs.js';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_ROLES = new Set<MessageRole>(['system', 'user', 'assistant', 'tool']);

export interface SessionListFilter {
  since?: string;
  until?: string;
  query?: string;
  workspace?: string;
  models?: string[];
  limit?: number;
}

export interface MessageFilter {
  since?: string;
  until?: string;
  roles?: MessageRole[];
  turnSpec?: string;
  models?: string[];
}

export function parseTimeBound(input: string, bound: 'since' | 'until'): number {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error(`Invalid --${bound} value: timestamp cannot be empty.`);
  }
  const normalized = DATE_ONLY_RE.test(trimmed)
    ? bound === 'since'
      ? `${trimmed}T00:00:00.000Z`
      : `${trimmed}T23:59:59.999Z`
    : trimmed;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) {
    throw new Error(
      `Invalid --${bound} value "${input}". Use YYYY-MM-DD or an ISO-8601 timestamp.`,
    );
  }
  return ms;
}

function validateBounds(since?: string, until?: string): { sinceMs?: number; untilMs?: number } {
  const sinceMs = since ? parseTimeBound(since, 'since') : undefined;
  const untilMs = until ? parseTimeBound(until, 'until') : undefined;
  if (sinceMs !== undefined && untilMs !== undefined && sinceMs > untilMs) {
    throw new Error(`Invalid time range: --since (${since}) is after --until (${until}).`);
  }
  return { sinceMs, untilMs };
}

export function parseRoleList(raw?: string): MessageRole[] | undefined {
  if (!raw?.trim()) return undefined;
  const roles: MessageRole[] = [];
  for (const part of raw.split(',')) {
    const role = part.trim().toLowerCase() as MessageRole;
    if (!role) continue;
    if (!VALID_ROLES.has(role)) {
      throw new Error(
        `Invalid --role value "${part.trim()}". Allowed: system, user, assistant, tool.`,
      );
    }
    roles.push(role);
  }
  return roles.length > 0 ? [...new Set(roles)] : undefined;
}

export function parseModelList(raw?: string): string[] | undefined {
  if (!raw?.trim()) return undefined;
  const models = raw
    .split(',')
    .map((m) => m.trim().toLowerCase())
    .filter(Boolean);
  return models.length > 0 ? [...new Set(models)] : undefined;
}

function modelMatches(model: unknown, patterns: readonly string[]): boolean {
  if (typeof model !== 'string') return false;
  const lower = model.toLowerCase();
  return patterns.some((p) => lower.includes(p));
}

export function splitIntoTurns(messages: UnifiedMessage[]): {
  leading: UnifiedMessage[];
  turns: ConversationTurn[];
} {
  const leading: UnifiedMessage[] = [];
  const turns: ConversationTurn[] = [];
  let current: { messages: UnifiedMessage[]; modelSet: Set<string>; preview: string } | undefined;

  const commit = (): void => {
    if (!current) return;
    const timestamps = current.messages
      .map((m) => m.timestamp)
      .filter((t): t is string => Boolean(t));
    turns.push({
      index: turns.length + 1,
      startedAt: timestamps[0],
      endedAt: timestamps[timestamps.length - 1],
      models: [...current.modelSet],
      preview: current.preview,
      messages: current.messages,
    });
  };

  for (const msg of messages) {
    if (msg.role === 'user') {
      commit();
      current = {
        messages: [msg],
        modelSet: new Set(),
        preview: truncateTitle(msg.content, 80),
      };
      continue;
    }
    if (!current) {
      leading.push(msg);
      continue;
    }
    current.messages.push(msg);
    if (typeof msg.meta?.model === 'string' && msg.meta.model.trim()) {
      current.modelSet.add(msg.meta.model.trim());
    }
  }
  commit();
  return { leading, turns };
}

export function parseTurnSpec(spec: string, totalTurns: number): Set<number> {
  if (totalTurns <= 0) {
    throw new Error('Cannot select --turn because this session contains 0 user turns.');
  }
  const parseToken = (token: string): number => {
    const t = token.trim().toLowerCase();
    if (t === 'last' || t === '-1') return totalTurns;
    if (!/^\d+$/.test(t)) {
      throw new Error(`Invalid --turn token "${token}". Use numbers, ranges (2-5), comma lists (1,3), or "last".`);
    }
    const n = Number(t);
    if (n < 1 || n > totalTurns) {
      throw new Error(`Turn ${n} is out of range. Valid turns for this session: 1..${totalTurns}.`);
    }
    return n;
  };

  const selected = new Set<number>();
  for (const part of spec.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const rangeMatch = trimmed.match(/^([a-z0-9-]+)\s*-\s*([a-z0-9]+)$/i);
    if (rangeMatch && trimmed !== '-1') {
      const start = parseToken(rangeMatch[1]);
      const end = parseToken(rangeMatch[2]);
      if (start > end) {
        throw new Error(`Invalid --turn range "${trimmed}": start turn (${start}) > end turn (${end}).`);
      }
      for (let i = start; i <= end; i += 1) selected.add(i);
    } else {
      selected.add(parseToken(trimmed));
    }
  }
  if (selected.size === 0) {
    throw new Error(`Invalid --turn value "${spec}".`);
  }
  return selected;
}

export function filterSessionSummaries(
  sessions: SessionSummary[],
  filter: SessionListFilter,
): SessionSummary[] {
  const { sinceMs, untilMs } = validateBounds(filter.since, filter.until);
  const query = filter.query?.trim().toLowerCase();
  const workspace = filter.workspace?.trim().toLowerCase();
  const modelPatterns = filter.models?.map((m) => m.toLowerCase()).filter(Boolean);

  let result = sessions.filter((s) => {
    if (sinceMs !== undefined || untilMs !== undefined) {
      const refTime = s.updatedAt ?? s.createdAt;
      if (!refTime) return false;
      const ts = Date.parse(refTime);
      if (Number.isNaN(ts)) return false;
      if (sinceMs !== undefined && ts < sinceMs) return false;
      if (untilMs !== undefined && ts > untilMs) return false;
    }
    if (query) {
      const haystack = `${s.title}\n${s.sessionId}\n${s.workspace ?? ''}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (workspace) {
      if (!(s.workspace ?? '').toLowerCase().includes(workspace)) return false;
    }
    if (modelPatterns && modelPatterns.length > 0) {
      if (!s.models || !s.models.some((m) => modelMatches(m, modelPatterns))) return false;
    }
    return true;
  });

  if (filter.limit !== undefined) {
    if (!Number.isInteger(filter.limit) || filter.limit <= 0) {
      throw new Error(`Invalid --limit value "${filter.limit}". Must be a positive integer.`);
    }
    result = result.slice(0, filter.limit);
  }

  return result;
}

export function filterSessionMessages(
  session: UnifiedSession,
  filter: MessageFilter,
): UnifiedSession {
  const { sinceMs, untilMs } = validateBounds(filter.since, filter.until);
  const roleSet = filter.roles && filter.roles.length > 0 ? new Set(filter.roles) : undefined;
  const modelPatterns = filter.models?.map((m) => m.toLowerCase()).filter(Boolean);

  let messages = session.messages;

  if (filter.turnSpec?.trim() || (modelPatterns && modelPatterns.length > 0)) {
    const { leading, turns } = splitIntoTurns(messages);
    const chosenIndices = filter.turnSpec?.trim()
      ? parseTurnSpec(filter.turnSpec, turns.length)
      : undefined;

    const nextMessages: UnifiedMessage[] = [];
    if (!chosenIndices && (!modelPatterns || modelPatterns.length === 0)) {
      nextMessages.push(...leading);
    } else if (!chosenIndices && modelPatterns && modelPatterns.length > 0) {
      let keepTool = false;
      for (const msg of leading) {
        if (msg.role === 'assistant') {
          keepTool = modelMatches(msg.meta?.model, modelPatterns);
          if (keepTool) nextMessages.push(msg);
        } else if (msg.role === 'tool' && keepTool) {
          nextMessages.push(msg);
        }
      }
    }

    for (const turn of turns) {
      if (chosenIndices && !chosenIndices.has(turn.index)) continue;
      if (!modelPatterns || modelPatterns.length === 0) {
        nextMessages.push(...turn.messages);
        continue;
      }
      const hasMatch = turn.messages.some(
        (m) => m.role === 'assistant' && modelMatches(m.meta?.model, modelPatterns),
      );
      if (!hasMatch) continue;
      let keepTrailingTool = false;
      for (const msg of turn.messages) {
        if (msg.role === 'user') {
          keepTrailingTool = false;
          nextMessages.push(msg);
        } else if (msg.role === 'assistant') {
          keepTrailingTool = modelMatches(msg.meta?.model, modelPatterns);
          if (keepTrailingTool) nextMessages.push(msg);
        } else if (msg.role === 'tool') {
          if (keepTrailingTool) nextMessages.push(msg);
        } else {
          nextMessages.push(msg);
        }
      }
    }
    messages = nextMessages;
  }

  messages = messages.filter((msg) => {
    if (roleSet && !roleSet.has(msg.role)) return false;
    if ((sinceMs !== undefined || untilMs !== undefined) && msg.timestamp) {
      const ts = Date.parse(msg.timestamp);
      if (!Number.isNaN(ts)) {
        if (sinceMs !== undefined && ts < sinceMs) return false;
        if (untilMs !== undefined && ts > untilMs) return false;
      }
    }
    return true;
  });

  const activeModels = [
    ...new Set(
      messages
        .map((m) => (typeof m.meta?.model === 'string' ? m.meta.model : ''))
        .filter(Boolean),
    ),
  ];

  return {
    ...session,
    models: activeModels.length > 0 ? activeModels : undefined,
    messages,
  };
}
