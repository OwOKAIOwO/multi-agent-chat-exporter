import type { MessageRole, ToolCall, UnifiedMessage, UnifiedSession } from '../types.js';
import { formatUnknown } from '../utils/fs.js';
import { getMediaDisplayName } from '../utils/media.js';

const ROLE_LABELS: Record<MessageRole, string> = {
  system: 'System',
  user: 'User',
  assistant: 'Assistant',
  tool: 'Tool',
};

function makeFence(text: string, lang = ''): string {
  const matches = text.match(/`{3,}/g);
  const maxLen = matches ? Math.max(...matches.map((m) => m.length)) : 2;
  const fence = '`'.repeat(maxLen + 1);
  return `${fence}${lang}\n${text}\n${fence}`;
}

function renderToolCall(call: ToolCall): string {
  const tags: string[] = [];
  if (call.id) tags.push(`id: \`${call.id}\``);
  tags.push(call.isError ? 'error' : 'ok');
  const outputLen = call.output ? `, ${call.output.length} chars` : '';
  const summary = `Tool: <code>${call.name}</code> (${tags.join(', ')}${outputLen})`;

  const inner: string[] = [];
  if (call.input !== undefined) {
    const inputText = formatUnknown(call.input);
    const lang = typeof call.input === 'string' ? 'text' : 'json';
    inner.push('Input:', makeFence(inputText, lang));
  }
  if (call.output !== undefined) {
    inner.push('Output:', makeFence(call.output, 'text'));
  }

  return ['<details>', `<summary>${summary}</summary>`, '', inner.join('\n\n'), '', '</details>'].join(
    '\n',
  );
}

function renderMessage(msg: UnifiedMessage): string {
  const label = ROLE_LABELS[msg.role] ?? msg.role;
  const headerParts = [label];
  if (msg.role === 'assistant' && typeof msg.meta?.model === 'string' && msg.meta.model) {
    headerParts.push(`\`${msg.meta.model}\``);
  }
  if (msg.timestamp) headerParts.push(msg.timestamp);
  const blocks: string[] = [`## ${headerParts.join(' · ')}`];

  if (msg.meta?.internal === true && typeof msg.meta.eventType === 'string') {
    blocks.push(`*Internal event: \`${msg.meta.eventType}\`*`);
  }

  if (Array.isArray(msg.meta?.media) && msg.meta.media.length > 0) {
    const labels = msg.meta.media.map((m) => {
      if (m && typeof m === 'object') {
        const rec = m as { mimeType?: string; uri?: string };
        const name = getMediaDisplayName(rec.uri);
        return rec.mimeType ? `${rec.mimeType}: ${name}` : name;
      }
      return getMediaDisplayName(String(m));
    });
    blocks.push(`*Attachments (referenced only, not embedded):* ${labels.map((x) => `\`${x}\``).join(', ')}`);
  }

  if (msg.reasoning?.trim()) {
    blocks.push(
      ['<details>', '<summary>Reasoning</summary>', '', msg.reasoning.trim(), '', '</details>'].join(
        '\n',
      ),
    );
  }

  if (msg.content.trim()) {
    blocks.push(msg.content.trim());
  }

  if (msg.toolCalls && msg.toolCalls.length > 0) {
    for (const call of msg.toolCalls) {
      blocks.push(renderToolCall(call));
    }
  }

  return blocks.join('\n\n');
}

export interface MarkdownExportOptions {
  redacted?: boolean;
  redactionCount?: number;
}

export function exportToMarkdown(
  session: UnifiedSession,
  options?: MarkdownExportOptions,
): string {
  const lines: string[] = [];
  lines.push(`# ${session.title || session.sessionId}`);
  lines.push('');
  lines.push(`- **Agent:** \`${session.agent}\``);
  lines.push(`- **Session ID:** \`${session.sessionId}\``);
  if (session.createdAt) lines.push(`- **Created:** ${session.createdAt}`);
  if (session.updatedAt) lines.push(`- **Updated:** ${session.updatedAt}`);
  if (session.formatVersion) lines.push(`- **Format Version:** \`${session.formatVersion}\``);
  if (session.models && session.models.length > 0) {
    lines.push(`- **Models:** ${session.models.map((m) => `\`${m}\``).join(', ')}`);
  }
  if (typeof session.meta?.cwd === 'string') lines.push(`- **Workspace:** \`${session.meta.cwd}\``);
  lines.push(`- **Messages:** ${session.messages.length}`);
  lines.push('');
  if (options?.redacted === false) {
    lines.push(
      '> Exported locally and offline (read-only). **Warning:** secret redaction was disabled (`--no-redact`) — review before sharing.',
    );
  } else if (options?.redactionCount !== undefined) {
    lines.push(
      `> Exported locally and offline (read-only). Built-in secret redaction enabled (${options.redactionCount} item(s) masked).`,
    );
  } else {
    lines.push(
      '> Exported locally and offline (read-only). Built-in secret redaction enabled.',
    );
  }

  if (session.warnings && session.warnings.length > 0) {
    lines.push('');
    lines.push('### Warnings');
    lines.push('');
    for (const warning of session.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  if (session.messages.length === 0) {
    lines.push('');
    lines.push('---');
    lines.push('');
    lines.push('*No visible messages matched the current filter options.*');
  } else {
    for (const msg of session.messages) {
      lines.push('');
      lines.push('---');
      lines.push('');
      lines.push(renderMessage(msg));
    }
  }

  lines.push('');
  return lines.join('\n');
}
