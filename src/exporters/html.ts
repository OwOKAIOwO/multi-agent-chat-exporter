import type { MessageRole, ToolCall, UnifiedMessage, UnifiedSession } from '../types.js';
import { formatUnknown } from '../utils/fs.js';
import { resolveMediaAttachments } from '../utils/media.js';

export interface HtmlExportOptions {
  redacted?: boolean;
  redactionCount?: number;
  expandReasoning?: boolean;
  expandTools?: boolean;
  embedMedia?: boolean;
}

const ROLE_LABELS: Record<MessageRole, string> = {
  system: 'System',
  user: 'User',
  assistant: 'Assistant',
  tool: 'Tool',
};

const ALERT_KINDS = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(escaped: string): string {
  const tokens: string[] = [];
  const stash = (html: string): string => {
    const idx = tokens.push(html) - 1;
    return `\u0000TOK_${idx}\u0000`;
  };

  // Protect inline code first so math/markdown inside backticks stays untouched.
  let text = escaped.replace(/`([^`\n]+)`/g, (_m, code: string) =>
    stash(`<code class="inline-code">${code}</code>`),
  );

  // Protect LaTeX inline math: \(...\) and $...$ (single-line, non-empty, not spaced currency).
  text = text.replace(/\\\((.+?)\\\)/g, (_m, math: string) =>
    stash(`<span class="math-inline">\\(${math}\\)</span>`),
  );
  text = text.replace(/(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/g, (_m, math: string) =>
    stash(`<span class="math-inline">$${math}$</span>`),
  );

  // Allow only http(s):// and file:/// URLs; input is already HTML-escaped.
  text = text.replace(
    /\[([^\]]+)\]\(((?:https?:\/\/|file:\/\/\/)[^\s)]+)\)/g,
    '<a href="$2" rel="noopener noreferrer">$1</a>',
  );
  text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

  return text.replace(/\u0000TOK_(\d+)\u0000/g, (_m, idx: string) => tokens[Number(idx)] ?? '');
}

function splitTableCells(row: string): string[] {
  const trimmed = row.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  const cells = splitTableCells(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseAlignments(sepLine: string): Array<'left' | 'center' | 'right' | ''> {
  return splitTableCells(sepLine).map((c) => {
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return '';
  });
}

function isHorizontalRule(line: string): boolean {
  return /^\s*(?:[-*_]\s*){3,}$/.test(line);
}

function renderBlockText(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Block math: $$...$$ or \[...\]
    if (line.trim() === '$$' || line.trim() === '\\[') {
      const endMarker = line.trim() === '$$' ? '$$' : '\\]';
      const mathLines: string[] = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== endMarker) {
        mathLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      html.push(`<div class="math-block">${escapeHtml(mathLines.join('\n'))}</div>`);
      continue;
    }
    const singleMath = line.trim().match(/^\$\$(.+)\$\$$/);
    if (singleMath) {
      html.push(`<div class="math-block">${escapeHtml(singleMath[1].trim())}</div>`);
      i += 1;
      continue;
    }

    if (isHorizontalRule(line)) {
      html.push('<hr class="md-hr">');
      i += 1;
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = Math.min(headingMatch[1].length + 2, 6);
      html.push(`<h${level}>${renderInline(escapeHtml(headingMatch[2]))}</h${level}>`);
      i += 1;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableCells(line);
      const aligns = parseAlignments(lines[i + 1]);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        bodyRows.push(splitTableCells(lines[i]));
        i += 1;
      }
      const thHtml = headers
        .map((cell, idx) => {
          const align = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
          return `<th${align}>${renderInline(escapeHtml(cell))}</th>`;
        })
        .join('');
      const tbHtml = bodyRows
        .map((row) => {
          const tds = headers
            .map((_h, idx) => {
              const align = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
              return `<td${align}>${renderInline(escapeHtml(row[idx] ?? ''))}</td>`;
            })
            .join('');
          return `<tr>${tds}</tr>`;
        })
        .join('');
      html.push(
        `<div class="table-wrap"><table class="md-table"><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`,
      );
      continue;
    }

    // Blockquote / GitHub Alert
    if (/^>\s?/.test(line)) {
      const rawQuoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        rawQuoteLines.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      const alertMatch = rawQuoteLines[0]?.match(/^\[!([A-Z]+)\]\s*(.*)$/);
      if (alertMatch && ALERT_KINDS.has(alertMatch[1])) {
        const kind = alertMatch[1].toLowerCase();
        const body = [alertMatch[2], ...rawQuoteLines.slice(1)]
          .filter(Boolean)
          .map((l) => renderInline(escapeHtml(l)))
          .join('<br>');
        html.push(
          `<div class="alert alert-${kind}"><div class="alert-title">${escapeHtml(alertMatch[1])}</div>${body ? `<div class="alert-body">${body}</div>` : ''}</div>`,
        );
      } else {
        const body = rawQuoteLines.map((l) => renderInline(escapeHtml(l))).join('<br>');
        html.push(`<blockquote>${body}</blockquote>`);
      }
      continue;
    }

    // Unordered list (including task list items)
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      let hasTask = false;
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*[-*]\s+/, '');
        const taskMatch = content.match(/^\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          hasTask = true;
          const checked = taskMatch[1].toLowerCase() === 'x' ? ' checked' : '';
          items.push(
            `<li class="task-item"><input type="checkbox" disabled${checked}> ${renderInline(escapeHtml(taskMatch[2]))}</li>`,
          );
        } else {
          items.push(`<li>${renderInline(escapeHtml(content))}</li>`);
        }
        i += 1;
      }
      html.push(`<ul${hasTask ? ' class="task-list"' : ''}>${items.join('')}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(escapeHtml(lines[i].replace(/^\s*\d+\.\s+/, '')))}</li>`);
        i += 1;
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      lines[i].trim() !== '$$' &&
      lines[i].trim() !== '\\[' &&
      !isHorizontalRule(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(renderInline(escapeHtml(lines[i])));
      i += 1;
    }
    html.push(`<p>${paraLines.join('<br>')}</p>`);
  }

  return html.join('\n');
}

function renderMarkdownSafe(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const parts: string[] = [];
  let textBuffer: string[] = [];
  let fenceLen = 0;
  let fenceLang = '';
  let codeBuffer: string[] = [];

  const flushText = (): void => {
    if (textBuffer.length === 0) return;
    const block = renderBlockText(textBuffer.join('\n'));
    if (block) parts.push(block);
    textBuffer = [];
  };

  for (const line of lines) {
    if (fenceLen === 0) {
      const openMatch = line.match(/^(`{3,})([\w-]*)\s*$/);
      if (openMatch) {
        flushText();
        fenceLen = openMatch[1].length;
        fenceLang = openMatch[2];
        codeBuffer = [];
        continue;
      }
      textBuffer.push(line);
    } else {
      const closeMatch = line.match(/^(`{3,})\s*$/);
      if (closeMatch && closeMatch[1].length >= fenceLen) {
        const langAttr = fenceLang ? ` class="language-${escapeHtml(fenceLang)}"` : '';
        parts.push(`<pre class="code-block"><code${langAttr}>${escapeHtml(codeBuffer.join('\n'))}</code></pre>`);
        fenceLen = 0;
        fenceLang = '';
        codeBuffer = [];
        continue;
      }
      codeBuffer.push(line);
    }
  }

  if (fenceLen > 0) {
    const langAttr = fenceLang ? ` class="language-${escapeHtml(fenceLang)}"` : '';
    parts.push(`<pre class="code-block"><code${langAttr}>${escapeHtml(codeBuffer.join('\n'))}</code></pre>`);
  } else {
    flushText();
  }

  return parts.join('\n');
}

function renderToolCall(call: ToolCall, expandTools: boolean): string {
  const tags: string[] = [];
  if (call.id) tags.push(`<span class="tool-tag">${escapeHtml(call.id)}</span>`);
  if (call.isError) tags.push('<span class="tool-tag tool-error">error</span>');
  const sizeHint = call.output ? `<span class="tool-size">${call.output.length} chars</span>` : '';

  const sections: string[] = [];
  if (call.input !== undefined) {
    const lang = typeof call.input === 'string' ? 'text' : 'json';
    sections.push(
      `<div class="tool-section"><div class="tool-label">Input (${lang})</div><pre class="code-block"><code>${escapeHtml(formatUnknown(call.input))}</code></pre></div>`,
    );
  }
  if (call.output !== undefined) {
    sections.push(
      `<div class="tool-section"><div class="tool-label">Output</div><pre class="code-block"><code>${escapeHtml(call.output)}</code></pre></div>`,
    );
  }

  const openAttr = expandTools ? ' open' : '';
  return `<details class="tool-card"${openAttr}>
  <summary class="tool-header">
    <span class="tool-name">${escapeHtml(call.name)}</span>
    ${tags.join(' ')}
    ${sizeHint}
  </summary>
  <div class="tool-body">
    ${sections.join('\n    ')}
  </div>
</details>`;
}

function renderMessage(
  msg: UnifiedMessage,
  expandReasoning: boolean,
  expandTools: boolean,
  embedMedia: boolean,
  mediaWarnings: string[],
): string {
  const label = ROLE_LABELS[msg.role] ?? msg.role;
  const modelHtml =
    msg.role === 'assistant' && typeof msg.meta?.model === 'string' && msg.meta.model
      ? `<span class="model-pill">${escapeHtml(msg.meta.model)}</span>`
      : '';
  const timeHtml = msg.timestamp ? `<time class="msg-time">${escapeHtml(msg.timestamp)}</time>` : '';
  const internalHtml =
    msg.meta?.internal === true && typeof msg.meta.eventType === 'string'
      ? `<div class="internal-badge">Internal event: <code>${escapeHtml(msg.meta.eventType)}</code></div>`
      : '';

  const resolvedMedia = resolveMediaAttachments(msg.meta?.media, embedMedia);
  if (resolvedMedia.warnings.length > 0) {
    mediaWarnings.push(...resolvedMedia.warnings);
  }
  const mediaHtml =
    resolvedMedia.items.length > 0
      ? `<div class="media-list">${resolvedMedia.items
          .map((item) => {
            const labelText = item.mimeType ? `${item.mimeType} · ${item.displayName}` : item.displayName;
            if (item.status === 'embedded' && item.embeddedDataUri) {
              return `<figure class="media-figure"><img src="${item.embeddedDataUri}" alt="${escapeHtml(item.displayName)}"><figcaption>${escapeHtml(labelText)}</figcaption></figure>`;
            }
            if (item.status === 'reference') {
              return `<span class="media-badge">${escapeHtml(labelText)}</span>`;
            }
            const reasonText = item.reason ? ` — ${item.reason}` : '';
            return `<span class="media-badge media-unavailable">${escapeHtml(labelText + reasonText)}</span>`;
          })
          .join(' ')}</div>`
      : '';

  const openAttr = expandReasoning ? ' open' : '';
  const reasoningHtml = msg.reasoning?.trim()
    ? `<details class="reasoning"${openAttr}>
      <summary>Reasoning</summary>
      <div class="reasoning-body">${renderMarkdownSafe(msg.reasoning.trim())}</div>
    </details>`
    : '';
  const contentHtml = msg.content.trim()
    ? `<div class="msg-content">${renderMarkdownSafe(msg.content.trim())}</div>`
    : '';
  const toolsHtml =
    msg.toolCalls && msg.toolCalls.length > 0
      ? `<div class="tool-list">${msg.toolCalls.map((c) => renderToolCall(c, expandTools)).join('\n')}</div>`
      : '';

  return `<article class="msg msg-${escapeHtml(msg.role)}">
  <header class="msg-header">
    <div class="msg-header-left">
      <span class="role-badge">${escapeHtml(label)}</span>
      ${modelHtml}
    </div>
    ${timeHtml}
  </header>
  ${internalHtml}
  ${mediaHtml}
  ${reasoningHtml}
  ${contentHtml}
  ${toolsHtml}
</article>`;
}

const STYLES = `
:root {
  color-scheme: light;
  --bg: #f6f7f9;
  --surface: #ffffff;
  --border: #dfe3e8;
  --text: #1c2430;
  --muted: #5d6a7a;
  --user-accent: #2563eb;
  --assistant-accent: #0f766e;
  --tool-accent: #b45309;
  --system-accent: #64748b;
  --code-bg: #1e2430;
  --code-fg: #e6edf3;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 28px 18px 48px;
  background: var(--bg);
  color: var(--text);
  font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans SC", "Microsoft YaHei", sans-serif;
}
.container { max-width: 940px; margin: 0 auto; }
.doc-header {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 20px 24px;
  margin-bottom: 16px;
}
.doc-header h1 { margin: 0 0 12px; font-size: 20px; line-height: 1.35; }
.meta-grid { display: flex; flex-wrap: wrap; gap: 8px 18px; color: var(--muted); font-size: 12.5px; }
.meta-grid code { background: #eef1f5; padding: 1px 6px; border-radius: 4px; color: var(--text); }
.banner {
  margin-top: 14px;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  background: #ecfdf5;
  color: #065f46;
  border: 1px solid #a7f3d0;
}
.banner-warn { background: #fffbeb; color: #92400e; border-color: #fde68a; }
.warnings {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #78350f;
  border-radius: 10px;
  padding: 12px 16px;
  margin-bottom: 16px;
  font-size: 13px;
}
.warnings h2 { margin: 0 0 6px; font-size: 13px; }
.warnings ul { margin: 0; padding-left: 18px; }
.msg {
  background: var(--surface);
  border: 1px solid var(--border);
  border-left: 4px solid var(--system-accent);
  border-radius: 10px;
  padding: 14px 18px;
  margin-bottom: 12px;
  overflow-wrap: anywhere;
}
.msg-user { border-left-color: var(--user-accent); }
.msg-assistant { border-left-color: var(--assistant-accent); }
.msg-tool { border-left-color: var(--tool-accent); background: #fffdf9; }
.msg-system { border-left-color: var(--system-accent); background: #f8fafc; }
.msg-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
  break-after: avoid;
}
.msg-header-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.role-badge { font-weight: 700; font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.04em; }
.msg-user .role-badge { color: var(--user-accent); }
.msg-assistant .role-badge { color: var(--assistant-accent); }
.msg-tool .role-badge { color: var(--tool-accent); }
.msg-system .role-badge { color: var(--system-accent); }
.model-pill {
  font: 600 11px/1.3 ui-monospace, SFMono-Regular, Consolas, monospace;
  padding: 2px 7px;
  border-radius: 999px;
  background: #e6f4f1;
  color: #0f766e;
  border: 1px solid #b8e3da;
}
.msg-time { color: var(--muted); font-size: 12px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.internal-badge { font-size: 12px; color: var(--muted); margin-bottom: 6px; }
.media-list { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.media-badge {
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 6px;
  background: #eff6ff;
  color: #1d4ed8;
  border: 1px solid #bfdbfe;
}
.media-unavailable {
  background: #fef2f2;
  color: #991b1b;
  border-color: #fecaca;
}
.media-figure {
  margin: 4px 0;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #f8fafc;
  max-width: 100%;
}
.media-figure img {
  display: block;
  max-width: 100%;
  max-height: 600px;
  border-radius: 4px;
}
.media-figure figcaption {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--muted);
}
.reasoning {
  margin: 8px 0 10px;
  background: #f8fafc;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 12px;
}
.reasoning summary { cursor: pointer; font-weight: 600; font-size: 12.5px; color: var(--muted); }
.reasoning-body { margin-top: 8px; font-size: 13px; color: #334155; }
.msg-content p { margin: 0 0 8px; }
.msg-content p:last-child { margin-bottom: 0; }
.msg-content ul, .msg-content ol { margin: 6px 0 8px; padding-left: 22px; }
.task-list { list-style: none; padding-left: 4px !important; }
.task-item input { margin-right: 4px; vertical-align: middle; }
.msg-content blockquote {
  margin: 8px 0;
  padding: 4px 12px;
  border-left: 3px solid var(--border);
  color: var(--muted);
}
.md-hr { border: 0; border-top: 1px solid var(--border); margin: 14px 0; }
.table-wrap { overflow-x: auto; margin: 10px 0; }
.md-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.md-table th, .md-table td { border: 1px solid var(--border); padding: 6px 10px; text-align: left; vertical-align: top; }
.md-table th { background: #f1f5f9; font-weight: 600; }
.alert { margin: 10px 0; padding: 10px 14px; border-radius: 8px; border-left: 4px solid #64748b; background: #f8fafc; font-size: 13px; }
.alert-title { font-weight: 700; font-size: 12px; margin-bottom: 4px; letter-spacing: 0.03em; }
.alert-note { border-left-color: #2563eb; background: #eff6ff; }
.alert-tip { border-left-color: #059669; background: #ecfdf5; }
.alert-important { border-left-color: #7c3aed; background: #f5f3ff; }
.alert-warning { border-left-color: #d97706; background: #fffbeb; }
.alert-caution { border-left-color: #dc2626; background: #fef2f2; }
.math-inline { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; background: #f1f5f9; padding: 0 4px; border-radius: 3px; font-size: 12.5px; }
.math-block { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 6px; padding: 10px 14px; margin: 10px 0; white-space: pre-wrap; }
.inline-code {
  background: #eef1f5;
  padding: 1px 5px;
  border-radius: 4px;
  font: 12.5px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace;
}
.code-block {
  margin: 8px 0;
  padding: 12px 14px;
  background: var(--code-bg);
  color: var(--code-fg);
  border-radius: 8px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font: 12px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace;
}
.tool-list { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
.tool-card { border: 1px solid var(--border); border-radius: 8px; padding: 7px 12px; background: #fafbfc; }
.tool-header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; cursor: pointer; list-style: none; }
.tool-header::-webkit-details-marker { display: none; }
.tool-header::before { content: "▸"; color: var(--muted); font-size: 11px; }
.tool-card[open] > .tool-header::before { content: "▾"; }
.tool-name { font: 700 12.5px/1.3 ui-monospace, SFMono-Regular, Consolas, monospace; color: var(--tool-accent); }
.tool-tag { font-size: 11px; padding: 1px 6px; border-radius: 999px; background: #e2e8f0; color: #334155; }
.tool-error { background: #fee2e2; color: #991b1b; }
.tool-size { margin-left: auto; font-size: 11px; color: var(--muted); }
.tool-body { margin-top: 8px; }
.tool-label { margin-top: 6px; font-size: 11.5px; color: var(--muted); font-weight: 600; }
.empty { text-align: center; color: var(--muted); padding: 36px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; }
@media print {
  body { background: #fff; padding: 0; font-size: 11.5px; }
  .container { max-width: none; }
  .msg, .doc-header, .tool-card { break-inside: avoid-page; }
  .code-block { background: #f3f4f6; color: #111827; border: 1px solid #d1d5db; }
}
`;

export function exportToHtml(session: UnifiedSession, options?: HtmlExportOptions): string {
  const title = session.title || session.sessionId;
  const redacted = options?.redacted !== false;
  const bannerClass = redacted ? 'banner' : 'banner banner-warn';
  const bannerText = redacted
    ? options?.redactionCount !== undefined
      ? `Offline read-only export · Secret redaction enabled (${options.redactionCount} item(s) masked).`
      : 'Offline read-only export · Built-in secret redaction enabled.'
    : 'Offline read-only export · Warning: secret redaction was disabled (--no-redact). Review before sharing.';

  const metaItems: string[] = [
    `<span><strong>Agent:</strong> <code>${escapeHtml(session.agent)}</code></span>`,
    `<span><strong>Session:</strong> <code>${escapeHtml(session.sessionId)}</code></span>`,
  ];
  if (session.createdAt) metaItems.push(`<span><strong>Created:</strong> ${escapeHtml(session.createdAt)}</span>`);
  if (session.updatedAt) metaItems.push(`<span><strong>Updated:</strong> ${escapeHtml(session.updatedAt)}</span>`);
  if (session.formatVersion) metaItems.push(`<span><strong>Format:</strong> <code>${escapeHtml(session.formatVersion)}</code></span>`);
  if (session.models && session.models.length > 0) {
    metaItems.push(
      `<span><strong>Models:</strong> ${session.models.map((m) => `<code>${escapeHtml(m)}</code>`).join(', ')}</span>`,
    );
  }
  if (typeof session.meta?.cwd === 'string') {
    metaItems.push(`<span><strong>Workspace:</strong> <code>${escapeHtml(session.meta.cwd)}</code></span>`);
  }
  metaItems.push(`<span><strong>Messages:</strong> ${session.messages.length}</span>`);

  const expandReasoning = Boolean(options?.expandReasoning);
  const expandTools = Boolean(options?.expandTools);
  const embedMedia = Boolean(options?.embedMedia);
  const mediaWarnings: string[] = [];

  const messagesHtml =
    session.messages.length === 0
      ? '<div class="empty">No visible messages matched the current filter options.</div>'
      : session.messages
          .map((m) => renderMessage(m, expandReasoning, expandTools, embedMedia, mediaWarnings))
          .join('\n');

  const allWarnings = [...(session.warnings ?? []), ...mediaWarnings];
  const warningsHtml =
    allWarnings.length > 0
      ? `<section class="warnings"><h2>Warnings</h2><ul>${allWarnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></section>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<main class="container">
  <header class="doc-header">
    <h1>${escapeHtml(title)}</h1>
    <div class="meta-grid">${metaItems.join(' ')}</div>
    <div class="${bannerClass}">${escapeHtml(bannerText)}</div>
  </header>
  ${warningsHtml}
  ${messagesHtml}
</main>
</body>
</html>
`;
}
