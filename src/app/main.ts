import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

interface SessionItem {
  sessionId: string;
  agent: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  turnCount?: number;
  models?: string[];
  workspace?: string;
}

interface TurnItem {
  turn: number;
  startedAt?: string;
  messageCount: number;
  models: string[];
  preview: string;
}

interface OpenExporterPayload {
  sessions?: SessionItem[];
  defaultOutputDir?: string;
  detectedBrowser?: boolean;
  preselectedAgent?: string;
  preselectedSession?: string;
}

interface ExportReceipt {
  agent: string;
  sessionId: string;
  format: string;
  messageCount: number;
  models: string[];
  redacted: boolean;
  redactions: number;
  outputFiles: string[];
  outputFileUris?: string[];
  warnings: string[];
  screenshot?: { width: number; totalHeight: number; sliced: boolean; partCount: number };
}

type ScopeMode = 'full' | 'turn' | 'model';
type ExportFormat = 'md' | 'html' | 'pdf' | 'png';
type ThemeId = 'auto' | 'midnight' | 'ivory' | 'aurora' | 'sakura' | 'amber' | 'terminal';

const THEME_OPTIONS: ReadonlyArray<{ id: ThemeId; label: string }> = [
  { id: 'auto', label: '跟随宿主' },
  { id: 'midnight', label: '深空靛蓝' },
  { id: 'ivory', label: '纯净白昼' },
  { id: 'aurora', label: '极光青' },
  { id: 'sakura', label: '樱花粉' },
  { id: 'amber', label: '琥珀金' },
  { id: 'terminal', label: '黑客终端' },
];
const VALID_THEMES = new Set<string>(THEME_OPTIONS.map((t) => t.id));

const isHttpMode =
  window.location.protocol === 'http:' || window.location.protocol === 'https:';
const urlParams = isHttpMode ? new URLSearchParams(window.location.search) : null;
const httpToken = urlParams?.get('token') ?? '';
const explicitUrlTheme = urlParams?.get('theme');

function readStoredTheme(): ThemeId | undefined {
  try {
    const v = window.localStorage.getItem('mace-theme');
    return v && VALID_THEMES.has(v) ? (v as ThemeId) : undefined;
  } catch {
    return undefined;
  }
}

function initialTheme(): ThemeId {
  if (explicitUrlTheme && VALID_THEMES.has(explicitUrlTheme) && explicitUrlTheme !== 'auto') {
    return explicitUrlTheme as ThemeId;
  }
  const stored = readStoredTheme();
  if (stored && (!isHttpMode || stored !== 'auto')) return stored;
  return isHttpMode ? 'midnight' : 'auto';
}

const state = {
  theme: initialTheme(),
  sessions: [] as SessionItem[],
  agentFilter: 'all',
  query: '',
  selectedKey: '' as string,
  turns: [] as TurnItem[],
  turnsLoading: false,
  turnsError: '',
  scope: 'full' as ScopeMode,
  selectedTurns: new Set<number>(),
  customTurnSpec: '',
  selectedModels: new Set<string>(),
  format: 'md' as ExportFormat,
  pdfEngine: 'playwright' as 'playwright' | 'pandoc',
  width: '1080',
  redact: true,
  includeReasoning: true,
  includeToolCalls: true,
  expandReasoning: false,
  expandTools: false,
  embedMedia: false,
  defaultOutputDir: 'chat-exports',
  outputPath: '',
  outputPathDirty: false,
  detectedBrowser: true,
  loadingSessions: false,
  exporting: false,
  result: null as ExportReceipt | null,
  error: '',
  previewNote: '',
};

const app = isHttpMode ? null : new App({ name: 'Chat Exporter', version: '0.6.0' }, {});

function applyTheme(
  theme: ThemeId,
  options: { persist?: boolean; syncRemote?: boolean } = {},
): void {
  state.theme = theme;
  if (theme === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.dataset.theme = theme;
  }
  if (options.persist !== false) {
    try {
      window.localStorage.setItem('mace-theme', theme);
    } catch {
      // Ignore storage access errors inside sandboxed iframes.
    }
  }
  if (options.syncRemote && isHttpMode && httpToken && theme !== 'auto') {
    void fetch('/api/prefs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mace-Token': httpToken,
      },
      body: JSON.stringify({ theme }),
    }).catch(() => {});
  }
}

applyTheme(state.theme, { persist: false, syncRemote: false });

function sessionKey(s: SessionItem): string {
  return `${s.agent}::${s.sessionId}`;
}

function getSelectedSession(): SessionItem | undefined {
  return state.sessions.find((s) => sessionKey(s) === state.selectedKey);
}

function joinPath(dir: string, file: string): string {
  const sep = dir.includes('\\') ? '\\' : '/';
  return `${dir.replace(/[\\/]+$/, '')}${sep}${file}`;
}

function computeDefaultOutputPath(): string {
  const s = getSelectedSession();
  if (!s) return '';
  const shortId = s.sessionId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 8) || 'session';
  let suffix = 'full';
  if (state.scope === 'turn') {
    const spec = getEffectiveTurnSpec();
    suffix = spec ? `t${spec.replace(/[^A-Za-z0-9_-]/g, '_')}` : 'turn';
  } else if (state.scope === 'model' && state.selectedModels.size > 0) {
    suffix = [...state.selectedModels].join('-').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'model';
  }
  return joinPath(state.defaultOutputDir, `${s.agent}-${shortId}-${suffix}.${state.format}`);
}

function refreshAutoOutputPath(): void {
  if (!state.outputPathDirty) {
    state.outputPath = computeDefaultOutputPath();
  }
}

function getEffectiveTurnSpec(): string {
  const custom = state.customTurnSpec.trim();
  if (custom) return custom;
  const sorted = [...state.selectedTurns].sort((a, b) => a - b);
  return sorted.join(',');
}

function getAvailableModels(s?: SessionItem): string[] {
  const set = new Set<string>();
  for (const m of s?.models ?? []) set.add(m);
  for (const t of state.turns) {
    for (const m of t.models) set.add(m);
  }
  return [...set];
}

function formatDate(iso?: string): string {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | boolean | undefined>,
  ...children: Array<Node | string | null | undefined>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === false) continue;
      if (k === 'className') node.className = String(v);
      else if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function extractToolText(res: unknown): string {
  const rec = res as { content?: Array<{ type?: string; text?: string }> };
  const first = rec?.content?.find((c) => c.type === 'text' && typeof c.text === 'string');
  return first?.text ?? '';
}

async function callBackendJson<T>(
  toolName: 'list_sessions' | 'list_turns' | 'export_session',
  args: Record<string, unknown>,
  fallbackErr: string,
): Promise<T> {
  if (isHttpMode) {
    const route =
      toolName === 'list_sessions'
        ? '/api/list-sessions'
        : toolName === 'list_turns'
          ? '/api/list-turns'
          : '/api/export';
    const resp = await fetch(route, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mace-Token': httpToken,
      },
      body: JSON.stringify(args),
    });
    const text = await resp.text();
    let data: unknown = undefined;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      // Leave undefined so the fallback error is surfaced.
    }
    if (!resp.ok) {
      const msg = (data as { error?: string } | undefined)?.error || text || fallbackErr;
      throw new Error(msg);
    }
    return data as T;
  }

  const res = await app!.callServerTool({ name: toolName, arguments: args });
  const text = extractToolText(res);
  if (res.isError) {
    throw new Error(text || fallbackErr);
  }
  return JSON.parse(text) as T;
}

async function loadSessions(): Promise<void> {
  state.loadingSessions = true;
  state.error = '';
  render();
  try {
    const args: Record<string, unknown> = { limit: 40 };
    if (state.agentFilter !== 'all') args.agent = state.agentFilter;
    if (state.query.trim()) args.query = state.query.trim();
    const list = await callBackendJson<SessionItem[]>('list_sessions', args, '加载会话失败');
    state.sessions = Array.isArray(list) ? list : [];
    if (!state.sessions.some((s) => sessionKey(s) === state.selectedKey)) {
      state.selectedKey = state.sessions[0] ? sessionKey(state.sessions[0]) : '';
      state.outputPathDirty = false;
      refreshAutoOutputPath();
      if (state.selectedKey) {
        void loadTurns();
      } else {
        state.turns = [];
      }
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.loadingSessions = false;
    render();
  }
}

async function loadTurns(): Promise<void> {
  const s = getSelectedSession();
  if (!s) return;
  state.turnsLoading = true;
  state.turnsError = '';
  state.turns = [];
  state.selectedTurns.clear();
  state.customTurnSpec = '';
  render();
  try {
    const list = await callBackendJson<TurnItem[]>(
      'list_turns',
      {
        agent: s.agent,
        session: s.sessionId,
        includeReasoning: state.includeReasoning,
        includeToolCalls: state.includeToolCalls,
      },
      '加载轮次失败',
    );
    state.turns = Array.isArray(list) ? list : [];
  } catch (err) {
    state.turnsError = err instanceof Error ? err.message : String(err);
  } finally {
    state.turnsLoading = false;
    refreshAutoOutputPath();
    render();
  }
}

async function runExport(): Promise<void> {
  const s = getSelectedSession();
  if (!s) return;
  state.error = '';
  state.previewNote = '';
  state.result = null;

  const args: Record<string, unknown> = {
    agent: s.agent,
    session: s.sessionId,
    format: state.format,
    redact: state.redact,
    includeReasoning: state.includeReasoning,
    includeToolCalls: state.includeToolCalls,
    expandReasoning: state.expandReasoning,
    expandTools: state.expandTools,
    embedMedia: state.format !== 'md' && state.embedMedia,
  };

  const outPath = state.outputPath.trim() || computeDefaultOutputPath();
  if (!outPath) {
    state.error = '请先填写导出文件路径。';
    render();
    return;
  }
  args.outputPath = outPath;

  if (state.scope === 'turn') {
    const spec = getEffectiveTurnSpec();
    if (!spec) {
      state.error = '请选择至少一轮对话，或输入轮次范围（例如 1,3-5）。';
      render();
      return;
    }
    args.turn = spec;
  } else if (state.scope === 'model') {
    if (state.selectedModels.size === 0) {
      state.error = '请选择至少一个模型。';
      render();
      return;
    }
    args.model = [...state.selectedModels].join(',');
  }

  if (state.format === 'pdf') {
    args.pdfEngine = state.pdfEngine;
  }
  if (state.format === 'png' || state.format === 'pdf') {
    const parsedW = Number(state.width);
    if (Number.isInteger(parsedW) && parsedW >= 320 && parsedW <= 3840) {
      args.width = parsedW;
    }
  }

  state.exporting = true;
  render();
  try {
    state.result = await callBackendJson<ExportReceipt>('export_session', args, '导出失败');
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.exporting = false;
    render();
  }
}

async function openPreview(fileUri: string): Promise<void> {
  if (!app) return;
  state.previewNote = '';
  try {
    const res = (await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri: fileUri },
      } as never,
      { parse: (v: unknown) => v } as never,
    )) as { isError?: boolean } | undefined;
    if (res?.isError) {
      state.previewNote = '当前视图不支持侧边栏预览，请直接打开上面的本地文件路径。';
      render();
    }
  } catch {
    state.previewNote = '当前视图不支持侧边栏预览，请直接打开上面的本地文件路径。';
    render();
  }
}

function renderTopBar(): HTMLElement {
  const agentSelect = el(
    'select',
    { 'aria-label': 'Agent 筛选' },
    el('option', { value: 'all', selected: state.agentFilter === 'all' }, '全部助手'),
    el('option', { value: 'antigravity', selected: state.agentFilter === 'antigravity' }, 'Antigravity'),
    el('option', { value: 'codex', selected: state.agentFilter === 'codex' }, 'Codex'),
    el('option', { value: 'claude-code', selected: state.agentFilter === 'claude-code' }, 'Claude Code'),
    el('option', { value: 'dsh', selected: state.agentFilter === 'dsh' }, 'DSH'),
  );
  agentSelect.addEventListener('change', () => {
    state.agentFilter = agentSelect.value;
    void loadSessions();
  });

  const searchInput = el('input', {
    type: 'text',
    placeholder: '搜索标题 / ID / 工作区',
    value: state.query,
    'aria-label': '搜索会话',
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      state.query = searchInput.value;
      void loadSessions();
    }
  });
  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
  });

  const themeSelect = el(
    'select',
    { 'aria-label': '主题风格', title: '切换主题风格' },
    ...THEME_OPTIONS.filter((opt) => (isHttpMode ? opt.id !== 'auto' : true)).map((opt) =>
      el('option', { value: opt.id, selected: state.theme === opt.id }, opt.label),
    ),
  );
  themeSelect.addEventListener('change', () => {
    const next = themeSelect.value as ThemeId;
    if (VALID_THEMES.has(next)) {
      applyTheme(next, { persist: true, syncRemote: true });
    }
  });

  const refreshBtn = el('button', { type: 'button', disabled: state.loadingSessions }, state.loadingSessions ? '刷新中…' : '刷新');
  refreshBtn.addEventListener('click', () => {
    state.query = searchInput.value;
    void loadSessions();
  });

  return el(
    'header',
    { className: 'topbar' },
    el(
      'div',
      { className: 'brand' },
      el('h1', undefined, 'Chat Exporter'),
      el('p', undefined, '纯本地离线 · 只读原始记录 · 默认脱敏'),
    ),
    el('div', { className: 'filters' }, themeSelect, agentSelect, searchInput, refreshBtn),
  );
}

function renderSessionList(): HTMLElement {
  const listWrap = el('div', { className: 'session-list' });
  if (state.sessions.length === 0) {
    listWrap.append(
      el('div', { className: 'empty' }, state.loadingSessions ? '正在读取本地会话…' : '没有匹配的本地会话'),
    );
  } else {
    for (const s of state.sessions) {
      const key = sessionKey(s);
      const card = el(
        'button',
        { type: 'button', className: `session-card${key === state.selectedKey ? ' active' : ''}` },
        el('div', { className: 'session-title', title: s.title }, s.title || s.sessionId),
        el(
          'div',
          { className: 'session-meta' },
          el('span', { className: 'pill' }, s.agent),
          s.turnCount !== undefined ? el('span', { className: 'pill' }, `${s.turnCount} 轮`) : null,
          el('span', undefined, formatDate(s.updatedAt ?? s.createdAt)),
        ),
        s.models && s.models.length > 0
          ? el(
              'div',
              { className: 'session-meta' },
              ...s.models.map((m) => el('span', { className: 'pill' }, m)),
            )
          : null,
      );
      card.addEventListener('click', () => {
        if (state.selectedKey === key) return;
        state.selectedKey = key;
        state.result = null;
        state.error = '';
        state.previewNote = '';
        state.selectedModels.clear();
        state.outputPathDirty = false;
        refreshAutoOutputPath();
        void loadTurns();
      });
      listWrap.append(card);
    }
  }

  return el(
    'aside',
    { className: 'panel' },
    el('div', { className: 'panel-title' }, el('span', undefined, `会话列表 (${state.sessions.length})`)),
    listWrap,
  );
}

function renderScopeSection(s: SessionItem): HTMLElement {
  const scopeButtons = (
    [
      ['full', '整段对话'],
      ['turn', '指定轮次'],
      ['model', '按模型筛选'],
    ] as const
  ).map(([mode, label]) => {
    const btn = el(
      'button',
      { type: 'button', className: `seg-btn${state.scope === mode ? ' active' : ''}` },
      label,
    );
    btn.addEventListener('click', () => {
      state.scope = mode;
      refreshAutoOutputPath();
      render();
    });
    return btn;
  });

  const sec = el(
    'div',
    { className: 'section' },
    el('div', { className: 'section-label' }, '1. 导出范围'),
    el('div', { className: 'seg-group' }, ...scopeButtons),
  );

  if (state.scope === 'turn') {
    const box = el('div', { className: 'turn-box' });
    const quickFirst = el('button', { type: 'button', disabled: state.turns.length === 0 }, '首轮');
    quickFirst.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns = new Set(state.turns.length ? [1] : []);
      refreshAutoOutputPath();
      render();
    });
    const quickLast = el('button', { type: 'button', disabled: state.turns.length === 0 }, '最后一轮');
    quickLast.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns = new Set(state.turns.length ? [state.turns[state.turns.length - 1].turn] : []);
      refreshAutoOutputPath();
      render();
    });
    const quickAll = el('button', { type: 'button', disabled: state.turns.length === 0 }, '全选');
    quickAll.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns = new Set(state.turns.map((t) => t.turn));
      refreshAutoOutputPath();
      render();
    });
    const quickClear = el('button', { type: 'button' }, '清空');
    quickClear.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns.clear();
      refreshAutoOutputPath();
      render();
    });

    const rangeInput = el('input', {
      type: 'text',
      placeholder: '或手动输入范围：如 1,3-5,last',
      value: state.customTurnSpec,
    });
    rangeInput.addEventListener('input', () => {
      state.customTurnSpec = rangeInput.value;
      refreshAutoOutputPath();
    });

    box.append(el('div', { className: 'turn-actions' }, quickFirst, quickLast, quickAll, quickClear));
    box.append(rangeInput);

    if (state.turnsLoading) {
      box.append(el('div', { className: 'hint' }, '正在加载轮次列表…'));
    } else if (state.turnsError) {
      box.append(el('div', { className: 'warn-box' }, state.turnsError));
    } else if (state.turns.length === 0) {
      box.append(el('div', { className: 'hint' }, '该会话没有可识别的用户轮次。'));
    } else {
      const turnList = el('div', { className: 'turn-list' });
      for (const t of state.turns) {
        const cb = el('input', {
          type: 'checkbox',
          checked: state.selectedTurns.has(t.turn),
        });
        cb.addEventListener('change', () => {
          state.customTurnSpec = '';
          if (cb.checked) state.selectedTurns.add(t.turn);
          else state.selectedTurns.delete(t.turn);
          refreshAutoOutputPath();
          render();
        });
        const modelsText = t.models.length ? ` [${t.models.join(', ')}]` : '';
        turnList.append(
          el(
            'label',
            { className: 'check-row' },
            cb,
            el('span', undefined, `第 ${t.turn} 轮 (${t.messageCount} 条)${modelsText} — ${t.preview || '(无文本)'}`),
          ),
        );
      }
      box.append(turnList);
    }
    sec.append(box);
  }

  if (state.scope === 'model') {
    const models = getAvailableModels(s);
    const box = el('div', { className: 'model-box' });
    if (models.length === 0) {
      box.append(el('div', { className: 'hint' }, '当前会话日志未记录模型名。'));
    } else {
      const grid = el('div', { className: 'check-grid' });
      for (const m of models) {
        const cb = el('input', { type: 'checkbox', checked: state.selectedModels.has(m) });
        cb.addEventListener('change', () => {
          if (cb.checked) state.selectedModels.add(m);
          else state.selectedModels.delete(m);
          refreshAutoOutputPath();
          render();
        });
        grid.append(el('label', { className: 'check-row' }, cb, el('span', undefined, m)));
      }
      box.append(grid);
      box.append(el('div', { className: 'hint' }, '会保留触发对应回答的用户提问，过滤掉其他模型的回复。'));
    }
    sec.append(box);
  }

  return sec;
}

function renderFormatSection(): HTMLElement {
  const formatButtons = (
    [
      ['md', 'Markdown (.md)'],
      ['html', 'HTML (.html)'],
      ['pdf', 'PDF (.pdf)'],
      ['png', '长截图 (.png)'],
    ] as const
  ).map(([fmt, label]) => {
    const btn = el(
      'button',
      { type: 'button', className: `seg-btn${state.format === fmt ? ' active' : ''}` },
      label,
    );
    btn.addEventListener('click', () => {
      state.format = fmt;
      refreshAutoOutputPath();
      render();
    });
    return btn;
  });

  const sec = el(
    'div',
    { className: 'section' },
    el('div', { className: 'section-label' }, '2. 导出格式'),
    el('div', { className: 'seg-group' }, ...formatButtons),
  );

  if (state.format === 'pdf') {
    const engineSelect = el(
      'select',
      { 'aria-label': 'PDF 引擎' },
      el('option', { value: 'playwright', selected: state.pdfEngine === 'playwright' }, 'Playwright 样式版（推荐）'),
      el('option', { value: 'pandoc', selected: state.pdfEngine === 'pandoc' }, 'Pandoc 轻量版'),
    );
    engineSelect.addEventListener('change', () => {
      state.pdfEngine = engineSelect.value as 'playwright' | 'pandoc';
    });
    sec.append(el('div', { className: 'row' }, el('span', { className: 'hint' }, 'PDF 引擎：'), engineSelect));
    if (!state.detectedBrowser) {
      sec.append(
        el('div', { className: 'warn-box' }, '未自动检测到 Chrome/Edge/Chromium，Playwright 模式需配置 MACE_BROWSER_PATH。'),
      );
    }
  }

  if (state.format === 'png') {
    const wInput = el('input', { type: 'number', min: '320', max: '3840', value: state.width });
    wInput.addEventListener('input', () => {
      state.width = wInput.value;
    });
    sec.append(
      el('div', { className: 'row' }, el('span', { className: 'hint' }, '截图宽度 (px)：'), wInput),
      el('div', { className: 'hint' }, '超过 12000px 高的长对话会自动按消息边界切分为多张 PNG。'),
    );
  }

  return sec;
}

function renderOptionsSection(): HTMLElement {
  const mkCheck = (label: string, checked: boolean, disabled: boolean, onToggle: (val: boolean) => void) => {
    const cb = el('input', { type: 'checkbox', checked, disabled });
    cb.addEventListener('change', () => onToggle(cb.checked));
    return el('label', { className: 'check-row' }, cb, el('span', undefined, label));
  };

  const outInput = el('input', {
    type: 'text',
    value: state.outputPath,
    placeholder: '导出文件路径',
    'aria-label': '导出文件路径',
  });
  outInput.addEventListener('input', () => {
    state.outputPathDirty = true;
    state.outputPath = outInput.value;
  });

  const resetPathBtn = el('button', { type: 'button' }, '重置路径');
  resetPathBtn.addEventListener('click', () => {
    state.outputPathDirty = false;
    refreshAutoOutputPath();
    render();
  });

  return el(
    'div',
    { className: 'section' },
    el('div', { className: 'section-label' }, '3. 选项与保存位置'),
    el(
      'div',
      { className: 'check-grid' },
      mkCheck('脱敏敏感信息（默认开）', state.redact, false, (v) => {
        state.redact = v;
      }),
      mkCheck('包含思考链', state.includeReasoning, false, (v) => {
        state.includeReasoning = v;
      }),
      mkCheck('包含工具调用', state.includeToolCalls, false, (v) => {
        state.includeToolCalls = v;
      }),
      mkCheck('默认展开思考链', state.expandReasoning, false, (v) => {
        state.expandReasoning = v;
      }),
      mkCheck('默认展开工具输出', state.expandTools, false, (v) => {
        state.expandTools = v;
      }),
      mkCheck('内嵌本地图片 (≤10MB)', state.embedMedia, state.format === 'md', (v) => {
        state.embedMedia = v;
      }),
    ),
    el(
      'div',
      { className: 'field' },
      el('label', undefined, '保存路径（本地文件）'),
      el('div', { className: 'row' }, outInput, resetPathBtn),
    ),
  );
}

function renderResult(): Node | null {
  if (state.error) {
    return el('div', { className: 'result result-err' }, el('strong', undefined, '导出失败：'), state.error);
  }
  const r = state.result;
  if (!r) return null;

  const list = el('ul', { className: 'file-list' }, ...r.outputFiles.map((f) => el('li', undefined, f)));
  const box = el(
    'div',
    { className: 'result result-ok' },
    el(
      'strong',
      undefined,
      `导出完成：${r.messageCount} 条消息 · 格式 ${r.format.toUpperCase()} · 脱敏 ${r.redacted ? `${r.redactions} 处` : '已关闭'}`,
    ),
    r.screenshot?.sliced
      ? el('div', undefined, `长截图已自动切分为 ${r.screenshot.partCount} 张（总高 ${r.screenshot.totalHeight}px）`)
      : null,
    list,
  );

  if (!isHttpMode && r.outputFileUris && r.outputFileUris.length > 0 && (r.format === 'md' || r.format === 'html' || r.format === 'png')) {
    const previewBtn = el('button', { type: 'button' }, '在侧边栏预览');
    previewBtn.addEventListener('click', () => {
      void openPreview(r.outputFileUris![0]);
    });
    box.append(el('div', { className: 'row' }, previewBtn));
  } else if (isHttpMode && r.outputFiles.length > 0) {
    const copyBtn = el('button', { type: 'button' }, '复制文件路径');
    copyBtn.addEventListener('click', async () => {
      const target = r.outputFiles[0];
      try {
        await navigator.clipboard.writeText(target);
        state.previewNote = `已复制路径：${target}`;
      } catch {
        state.previewNote = `当前浏览器不允许自动复制，请手动复制：${target}`;
      }
      render();
    });
    box.append(el('div', { className: 'row' }, copyBtn));
  }
  if (state.previewNote) {
    box.append(el('div', { className: 'hint' }, state.previewNote));
  }

  if (r.warnings && r.warnings.length > 0) {
    box.append(
      el(
        'div',
        { className: 'warn-box' },
        el('strong', undefined, `注意（${r.warnings.length} 条提示）：`),
        el('ul', { className: 'file-list' }, ...r.warnings.map((w) => el('li', undefined, w))),
      ),
    );
  }
  return box;
}

function renderExportPanel(): HTMLElement {
  const s = getSelectedSession();
  if (!s) {
    return el(
      'main',
      { className: 'panel' },
      state.error ? renderResult() : null,
      el('div', { className: 'empty' }, '请先在左侧选择一个会话。'),
    );
  }

  const exportBtn = el(
    'button',
    { type: 'button', className: 'btn-primary', disabled: state.exporting },
    state.exporting ? '正在导出…' : '导出',
  );
  exportBtn.addEventListener('click', () => {
    void runExport();
  });

  return el(
    'main',
    { className: 'panel' },
    el(
      'div',
      { className: 'section' },
      el('div', { className: 'panel-title' }, el('span', undefined, s.title || s.sessionId)),
      el(
        'div',
        { className: 'session-meta' },
        el('span', { className: 'pill' }, s.agent),
        el('span', { className: 'pill' }, s.sessionId),
        s.turnCount !== undefined ? el('span', { className: 'pill' }, `${s.turnCount} 轮`) : null,
      ),
    ),
    renderScopeSection(s),
    renderFormatSection(),
    renderOptionsSection(),
    el('div', { className: 'row' }, exportBtn),
    renderResult(),
  );
}

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  root.replaceChildren(
    renderTopBar(),
    el('div', { className: 'grid' }, renderSessionList(), renderExportPanel()),
    el('footer', { className: 'footer' }, '纯本地运行，不上传聊天内容；导出后分享产生的隐私风险由用户自行承担。'),
  );
}

function applyInitialPayload(payload?: OpenExporterPayload): void {
  if (!payload) return;
  if (payload.defaultOutputDir) state.defaultOutputDir = payload.defaultOutputDir;
  if (typeof payload.detectedBrowser === 'boolean') state.detectedBrowser = payload.detectedBrowser;
  if (payload.preselectedAgent) state.agentFilter = payload.preselectedAgent;
  if (Array.isArray(payload.sessions)) {
    state.sessions = payload.sessions;
    const pre = payload.preselectedSession
      ? state.sessions.find((s) => s.sessionId === payload.preselectedSession || s.sessionId.startsWith(payload.preselectedSession!))
      : state.sessions[0];
    if (pre) {
      state.selectedKey = sessionKey(pre);
      state.outputPathDirty = false;
      refreshAutoOutputPath();
      void loadTurns();
    }
  }
  render();
}

if (app) {
  // Register handlers BEFORE connect() so no host notification is missed.
  app.ontoolinput = ({ arguments: args }) => {
    const a = (args ?? {}) as { agent?: string; session?: string };
    if (a.agent) state.agentFilter = a.agent;
    render();
  };

  app.ontoolresult = (result) => {
    const payload = result?.structuredContent as OpenExporterPayload | undefined;
    if (payload && Array.isArray(payload.sessions)) {
      applyInitialPayload(payload);
    } else {
      void loadSessions();
    }
  };

  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };
}

async function boot(): Promise<void> {
  if (isHttpMode) {
    if (!httpToken) {
      state.error = '缺少访问令牌，请通过 mace ui 或 open_exporter 给出的本地链接打开。';
      render();
      return;
    }
    state.loadingSessions = true;
    render();
    try {
      if (!explicitUrlTheme) {
        try {
          const prefsResp = await fetch('/api/prefs', {
            headers: { 'X-Mace-Token': httpToken },
          });
          if (prefsResp.ok) {
            const prefs = (await prefsResp.json()) as { theme?: string };
            if (prefs.theme && VALID_THEMES.has(prefs.theme) && prefs.theme !== 'auto') {
              applyTheme(prefs.theme as ThemeId, { persist: true, syncRemote: false });
            }
          }
        } catch {
          // Non-fatal: keep default/localStorage theme.
        }
      }
      const initParams = new URLSearchParams();
      const agent = urlParams?.get('agent');
      const session = urlParams?.get('session');
      if (agent) initParams.set('agent', agent);
      if (session) initParams.set('session', session);
      const qs = initParams.toString();
      const resp = await fetch(`/api/init${qs ? `?${qs}` : ''}`, {
        headers: { 'X-Mace-Token': httpToken },
      });
      const text = await resp.text();
      const payload = text ? (JSON.parse(text) as OpenExporterPayload & { error?: string }) : {};
      if (!resp.ok) {
        throw new Error(payload.error || text || '初始化本地 UI 失败');
      }
      applyInitialPayload(payload);
    } catch (err) {
      state.error = err instanceof Error ? err.message : String(err);
    } finally {
      state.loadingSessions = false;
      render();
    }
    return;
  }

  try {
    await app!.connect();
    const ctx = app!.getHostContext();
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    render();
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
    render();
  }
}

void boot();
