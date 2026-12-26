import type { UnifiedMessage, UnifiedSession } from '../types.js';
import { isRecord } from './fs.js';

export interface RedactOptions {
  enabled?: boolean;
  customPatterns?: string[];
}

export interface RedactionReport {
  session: UnifiedSession;
  totalRedactions: number;
  hitsByRule: Record<string, number>;
}

interface RedactRule {
  name: string;
  regex: RegExp;
  replace: (...args: string[]) => string;
}

const ALREADY_REDACTED_RE = /^\[REDACTED:[A-Z0-9_]+\]/;

const BUILTIN_RULES: readonly RedactRule[] = [
  {
    name: 'pem-private-key',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED:PRIVATE_KEY]',
  },
  {
    name: 'api-key-sk',
    regex: /\bsk-(?:proj-|ant-[a-z0-9-]+-)?[A-Za-z0-9_-]{20,}\b/g,
    replace: () => '[REDACTED:API_KEY]',
  },
  {
    name: 'google-api-key',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    replace: () => '[REDACTED:GOOGLE_API_KEY]',
  },
  {
    name: 'github-token',
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    replace: () => '[REDACTED:GITHUB_TOKEN]',
  },
  {
    name: 'aws-access-key',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replace: () => '[REDACTED:AWS_ACCESS_KEY]',
  },
  {
    name: 'slack-token',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
    replace: () => '[REDACTED:SLACK_TOKEN]',
  },
  {
    name: 'huggingface-token',
    regex: /\bhf_[A-Za-z0-9]{20,}\b/g,
    replace: () => '[REDACTED:HF_TOKEN]',
  },
  {
    name: 'jwt',
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replace: () => '[REDACTED:JWT]',
  },
  {
    name: 'auth-header',
    regex: /(\b(?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]{16,}/g,
    replace: (_match, prefix) => `${prefix}[REDACTED:TOKEN]`,
  },
  {
    name: 'url-credentials',
    regex: /(\bhttps?:\/\/[^/\s:@]+:)([^/\s@]+)(@)/g,
    replace: (match, prefix, secret, suffix) =>
      ALREADY_REDACTED_RE.test(secret) ? match : `${prefix}[REDACTED:PASSWORD]${suffix}`,
  },
  {
    name: 'env-secret-kv',
    regex:
      /(\b[A-Z0-9_]*(?:API_KEY|SECRET_KEY|ACCESS_KEY|AUTH_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN|PRIVATE_KEY|CLIENT_SECRET|PASSWORD|PASSWD)\s*[:=]\s*["']?)([^\s"'`,;]{8,})(["']?)/gi,
    replace: (match, prefix, secret, suffix) =>
      ALREADY_REDACTED_RE.test(secret) ? match : `${prefix}[REDACTED:SECRET]${suffix}`,
  },
];

function compileCustomRules(patterns?: string[]): RedactRule[] {
  if (!patterns || patterns.length === 0) return [];
  return patterns.map((pattern, idx) => {
    if (!pattern) {
      throw new Error(`Invalid --redact-pattern #${idx + 1}: pattern cannot be empty.`);
    }
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, 'g');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid --redact-pattern "${pattern}": ${msg}`);
    }
    if (regex.test('')) {
      throw new Error(
        `Invalid --redact-pattern "${pattern}": pattern must not match empty strings.`,
      );
    }
    regex.lastIndex = 0;
    return {
      name: `custom-${idx + 1}`,
      regex,
      replace: () => '[REDACTED:CUSTOM]',
    };
  });
}

function addHit(hitsByRule: Record<string, number>, rule: string): void {
  hitsByRule[rule] = (hitsByRule[rule] ?? 0) + 1;
}

function applyRulesToString(
  input: string,
  rules: readonly RedactRule[],
  hitsByRule: Record<string, number>,
): { text: string; count: number } {
  if (!input) return { text: input, count: 0 };
  let text = input;
  let count = 0;
  for (const rule of rules) {
    rule.regex.lastIndex = 0;
    text = text.replace(rule.regex, (...args) => {
      const fullMatch = String(args[0]);
      const replaced = rule.replace(...args.map((a) => (typeof a === 'string' ? a : '')));
      if (replaced !== fullMatch) {
        count += 1;
        addHit(hitsByRule, rule.name);
      }
      return replaced;
    });
  }
  return { text, count };
}

function applyRulesToUnknown(
  value: unknown,
  rules: readonly RedactRule[],
  hitsByRule: Record<string, number>,
  seen: WeakSet<object>,
): { value: unknown; count: number } {
  if (typeof value === 'string') {
    const res = applyRulesToString(value, rules, hitsByRule);
    return { value: res.text, count: res.count };
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return { value, count: 0 };
    seen.add(value);
    let count = 0;
    const out = value.map((item) => {
      const res = applyRulesToUnknown(item, rules, hitsByRule, seen);
      count += res.count;
      return res.value;
    });
    return { value: out, count };
  }
  if (isRecord(value)) {
    if (seen.has(value)) return { value, count: 0 };
    seen.add(value);
    let count = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const res = applyRulesToUnknown(v, rules, hitsByRule, seen);
      count += res.count;
      out[k] = res.value;
    }
    return { value: out, count };
  }
  return { value, count: 0 };
}

export function redactString(
  text: string,
  customPatterns?: string[],
): { text: string; totalRedactions: number; hitsByRule: Record<string, number> } {
  const hitsByRule: Record<string, number> = {};
  const rules = [...BUILTIN_RULES, ...compileCustomRules(customPatterns)];
  const res = applyRulesToString(text, rules, hitsByRule);
  return { text: res.text, totalRedactions: res.count, hitsByRule };
}

export function redactUnknown(
  value: unknown,
  customPatterns?: string[],
): { value: unknown; totalRedactions: number; hitsByRule: Record<string, number> } {
  const hitsByRule: Record<string, number> = {};
  const rules = [...BUILTIN_RULES, ...compileCustomRules(customPatterns)];
  const res = applyRulesToUnknown(value, rules, hitsByRule, new WeakSet());
  return { value: res.value, totalRedactions: res.count, hitsByRule };
}

export function redactSession(
  session: UnifiedSession,
  options?: RedactOptions,
): RedactionReport {
  if (options?.enabled === false) {
    return {
      session: {
        ...session,
        warnings: session.warnings ? [...session.warnings] : undefined,
        meta: session.meta ? { ...session.meta } : undefined,
        messages: session.messages.map((m) => ({
          ...m,
          toolCalls: m.toolCalls ? m.toolCalls.map((tc) => ({ ...tc })) : undefined,
          meta: m.meta ? { ...m.meta } : undefined,
        })),
      },
      totalRedactions: 0,
      hitsByRule: {},
    };
  }

  const hitsByRule: Record<string, number> = {};
  const rules = [...BUILTIN_RULES, ...compileCustomRules(options?.customPatterns)];
  const seen = new WeakSet<object>();
  let totalRedactions = 0;

  const rStr = (s: string): string => {
    const res = applyRulesToString(s, rules, hitsByRule);
    totalRedactions += res.count;
    return res.text;
  };
  const rAny = (v: unknown): unknown => {
    const res = applyRulesToUnknown(v, rules, hitsByRule, seen);
    totalRedactions += res.count;
    return res.value;
  };

  const messages: UnifiedMessage[] = session.messages.map((msg) => {
    const next: UnifiedMessage = {
      ...msg,
      content: rStr(msg.content),
    };
    if (msg.reasoning !== undefined) {
      next.reasoning = rStr(msg.reasoning);
    }
    if (msg.toolCalls) {
      next.toolCalls = msg.toolCalls.map((tc) => ({
        ...tc,
        name: rStr(tc.name),
        input: tc.input !== undefined ? rAny(tc.input) : undefined,
        output: tc.output !== undefined ? rStr(tc.output) : undefined,
      }));
    }
    if (msg.meta) {
      next.meta = rAny(msg.meta) as Record<string, unknown>;
    }
    return next;
  });

  const nextSession: UnifiedSession = {
    ...session,
    title: rStr(session.title),
    warnings: session.warnings ? session.warnings.map((w) => rStr(w)) : undefined,
    meta: session.meta ? (rAny(session.meta) as Record<string, unknown>) : undefined,
    messages,
  };

  return { session: nextSession, totalRedactions, hitsByRule };
}
