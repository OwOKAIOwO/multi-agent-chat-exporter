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
type ThemeId = 'auto' | 'gemini' | 'midnight' | 'ivory' | 'aurora' | 'sakura' | 'amber' | 'terminal' | 'custom';
type FillStyleId = 'gradient' | 'solid';
type LangId = 'zh' | 'en';
type WorkspaceTab = 'sessions' | 'import';

interface ImportPreview {
  title: string;
  agent: string;
  formatVersion: string;
  messageCount: number;
  turnCount: number;
  turns: TurnItem[];
  warnings: string[];
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const THEME_IDS: ReadonlyArray<ThemeId> = [
  'auto',
  'gemini',
  'midnight',
  'ivory',
  'aurora',
  'sakura',
  'amber',
  'terminal',
  'custom',
];
const VALID_THEMES = new Set<string>(THEME_IDS);
const VALID_FILLS = new Set<string>(['gradient', 'solid']);
const VALID_LANGS = new Set<string>(['zh', 'en']);

const I18N = {
  zh: {
    subtitle: '纯本地离线 · 只读原始记录 · 默认脱敏',
    allAgents: '全部助手',
    agentFilter: 'Agent 筛选',
    searchPlaceholder: '搜索标题 / ID / 工作区',
    searchLabel: '搜索会话',
    themeLabel: '主题风格',
    fillStyleLabel: '填充样式',
    fillGradient: '渐变',
    fillSolid: '纯色',
    primaryColor: '主色调',
    secondaryColor: '次色调',
    switchLang: '切换语言',
    langToggleText: 'EN',
    refresh: '刷新',
    refreshing: '刷新中…',
    sessionsTitle: (n: number) => `会话列表 (${n})`,
    loadingSessions: '正在读取本地会话…',
    noSessions: '没有匹配的本地会话',
    turnsPill: (n: number) => `${n} 轮`,
    scopeHeading: '1. 导出范围',
    scopeFull: '整段对话',
    scopeTurn: '指定轮次',
    scopeModel: '按模型筛选',
    quickFirst: '首轮',
    quickLast: '最后一轮',
    quickAll: '全选',
    quickClear: '清空',
    turnPlaceholder: '或手动输入范围：如 1,3-5,last',
    loadingTurns: '正在加载轮次列表…',
    noTurns: '该会话没有可识别的用户轮次。',
    turnRow: (turn: number, count: number, models: string, preview: string) =>
      `第 ${turn} 轮 (${count} 条)${models} — ${preview || '(无文本)'}`,
    noModels: '当前会话日志未记录模型名。',
    modelHint: '会保留触发对应回答的用户提问，过滤掉其他模型的回复。',
    formatHeading: '2. 导出格式',
    formatPng: '长截图 (.png)',
    pdfEngineAria: 'PDF 引擎',
    pdfEngineLabel: 'PDF 引擎：',
    pdfPlaywright: 'Playwright 样式版（推荐）',
    pdfPandoc: 'Pandoc 轻量版',
    browserWarn: '未自动检测到 Chrome/Edge/Chromium，Playwright 模式需配置 MACE_BROWSER_PATH。',
    pngWidthLabel: '截图宽度 (px)：',
    pngHint: '超过 12000px 高的长对话会自动按消息边界切分为多张 PNG。',
    optionsHeading: '3. 选项与保存位置',
    optRedact: '脱敏敏感信息（默认开）',
    optReasoning: '包含思考链',
    optTools: '包含工具调用',
    optExpandReasoning: '默认展开思考链',
    optExpandTools: '默认展开工具输出',
    optEmbedMedia: '内嵌本地图片 (≤10MB)',
    outputLabel: '保存路径（本地文件）',
    outputPlaceholder: '导出文件路径',
    resetPath: '重置路径',
    exportBtn: '导出',
    exportingBtn: '正在导出…',
    selectSessionFirst: '请先在左侧选择一个会话。',
    exportFailedPrefix: '导出失败：',
    exportDone: (count: number, fmt: string, redacted: boolean, n: number) =>
      `导出完成：${count} 条消息 · 格式 ${fmt} · 脱敏 ${redacted ? `${n} 处` : '已关闭'}`,
    slicedNote: (parts: number, h: number) => `长截图已自动切分为 ${parts} 张（总高 ${h}px）`,
    previewSidebar: '在侧边栏预览',
    copyPath: '复制文件路径',
    copiedPath: (p: string) => `已复制路径：${p}`,
    copyFallback: (p: string) => `当前浏览器不允许自动复制，请手动复制：${p}`,
    previewUnsupported: '当前视图不支持侧边栏预览，请直接打开上面的本地文件路径。',
    warningsTitle: (n: number) => `注意（${n} 条提示）：`,
    footer: '纯本地运行，不上传聊天内容；导出后分享产生的隐私风险由用户自行承担。',
    errLoadSessions: '加载会话失败',
    errLoadTurns: '加载轮次失败',
    errExport: '导出失败',
    errOutputPath: '请先填写导出文件路径。',
    errNeedTurn: '请选择至少一轮对话，或输入轮次范围（例如 1,3-5）。',
    errNeedModel: '请选择至少一个模型。',
    errMissingToken: '缺少访问令牌，请通过悬浮图标、mace ui 或 open_exporter 给出的本地链接打开。',
    errInitUi: '初始化本地 UI 失败',
    tabSessions: '本地会话',
    tabImport: '粘贴 / 导入',
    importHint: 'Gemini 桌面端历史保存在云端。你可以直接粘贴复制的对话，或导入 Google Takeout（MyActivity.json / MyActivity.html）以及本地 .md / .txt / .html 文件。',
    importReadClipboard: '从剪贴板读取',
    importOpenFile: '选择本地文件',
    importParsePreview: '解析预览',
    importParsing: '解析中…',
    importClear: '清空',
    importSourceLabel: '来源助手',
    importTitleLabel: '会话标题（可选）',
    importTitlePlaceholder: '留空则自动取首条提问',
    importTextareaPlaceholder: '在这里粘贴对话内容（支持 User:/Gemini:、HTML 或 Google Takeout JSON）…',
    importPreviewSummary: (msgs: number, turns: number, fmt: string) =>
      `已识别 ${msgs} 条消息 · ${turns} 轮对话 · 格式 ${fmt}`,
    importNeedContent: '请先粘贴对话内容或选择一个本地文件。',
    importClipboardDenied: '浏览器未允许读取剪贴板，请直接在下方文本框按 Ctrl+V / Cmd+V 粘贴。',
    importIframeNotice: '粘贴 / 导入功能请在独立本地 Web UI 或悬浮图标窗口中使用（npm run ui）。',
    importFileLoaded: (name: string) => `已加载文件：${name}`,
    themes: {
      auto: '跟随宿主',
      gemini: 'Gemini 雾紫蓝',
      midnight: '静谧深空',
      ivory: '柔和白昼',
      aurora: '浅雾极光',
      sakura: '淡樱雾粉',
      amber: '暖沙琥珀',
      terminal: '柔雾终端',
      custom: '自定义颜色',
    } as Record<ThemeId, string>,
  },
  en: {
    subtitle: 'Local & offline · Read-only source logs · Redacted by default',
    allAgents: 'All agents',
    agentFilter: 'Filter agent',
    searchPlaceholder: 'Search title or ID',
    searchLabel: 'Search sessions',
    themeLabel: 'Theme',
    fillStyleLabel: 'Fill style',
    fillGradient: 'Gradient',
    fillSolid: 'Solid',
    primaryColor: 'Primary color',
    secondaryColor: 'Secondary color',
    switchLang: 'Switch language',
    langToggleText: '中文',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    sessionsTitle: (n: number) => `Sessions (${n})`,
    loadingSessions: 'Reading local sessions…',
    noSessions: 'No matching local sessions',
    turnsPill: (n: number) => `${n} turns`,
    scopeHeading: '1. Scope',
    scopeFull: 'Full chat',
    scopeTurn: 'Specific turns',
    scopeModel: 'Filter by model',
    quickFirst: 'First',
    quickLast: 'Last',
    quickAll: 'All',
    quickClear: 'Clear',
    turnPlaceholder: 'Or enter a range, e.g. 1,3-5,last',
    loadingTurns: 'Loading turns…',
    noTurns: 'No user turns found in this session.',
    turnRow: (turn: number, count: number, models: string, preview: string) =>
      `Turn ${turn} (${count} msgs)${models} — ${preview || '(no text)'}`,
    noModels: 'No model names recorded in this session log.',
    modelHint: 'Keeps the user prompt that triggered each matching reply.',
    formatHeading: '2. Format',
    formatPng: 'Screenshot (.png)',
    pdfEngineAria: 'PDF engine',
    pdfEngineLabel: 'PDF engine:',
    pdfPlaywright: 'Playwright styled (recommended)',
    pdfPandoc: 'Pandoc lightweight',
    browserWarn: 'Chrome/Edge/Chromium not detected. Set MACE_BROWSER_PATH for Playwright mode.',
    pngWidthLabel: 'Width (px):',
    pngHint: 'Screenshots taller than 12,000px split automatically at message boundaries.',
    optionsHeading: '3. Options & destination',
    optRedact: 'Redact secrets (on by default)',
    optReasoning: 'Include reasoning',
    optTools: 'Include tool calls',
    optExpandReasoning: 'Expand reasoning',
    optExpandTools: 'Expand tool output',
    optEmbedMedia: 'Embed local images (≤10MB)',
    outputLabel: 'Output file (local)',
    outputPlaceholder: 'Destination file path',
    resetPath: 'Reset path',
    exportBtn: 'Export',
    exportingBtn: 'Exporting…',
    selectSessionFirst: 'Select a session on the left first.',
    exportFailedPrefix: 'Export failed: ',
    exportDone: (count: number, fmt: string, redacted: boolean, n: number) =>
      `Done: ${count} messages · ${fmt} · Redaction ${redacted ? `${n} masked` : 'off'}`,
    slicedNote: (parts: number, h: number) => `Split into ${parts} PNG parts (total height ${h}px)`,
    previewSidebar: 'Preview in sidebar',
    copyPath: 'Copy path',
    copiedPath: (p: string) => `Copied: ${p}`,
    copyFallback: (p: string) => `Clipboard unavailable. Copy manually: ${p}`,
    previewUnsupported: 'Sidebar preview is not available here. Open the local file path above.',
    warningsTitle: (n: number) => `Warnings (${n}):`,
    footer: 'Runs offline on your machine. Sharing exported files carries your own privacy risk.',
    errLoadSessions: 'Failed to load sessions',
    errLoadTurns: 'Failed to load turns',
    errExport: 'Export failed',
    errOutputPath: 'Enter an output file path first.',
    errNeedTurn: 'Pick at least one turn or enter a range (for example 1,3-5).',
    errNeedModel: 'Select at least one model.',
    errMissingToken: 'Missing access token. Open via the floating icon, mace ui, or open_exporter link.',
    errInitUi: 'Failed to initialize local UI',
    tabSessions: 'Local sessions',
    tabImport: 'Import / Paste',
    importHint: 'Gemini Desktop stores chat history in Google cloud. Paste copied text directly, or open a Google Takeout file (MyActivity.json / MyActivity.html) or saved .md / .txt / .html export.',
    importReadClipboard: 'Read clipboard',
    importOpenFile: 'Open file',
    importParsePreview: 'Parse preview',
    importParsing: 'Parsing…',
    importClear: 'Clear',
    importSourceLabel: 'Source agent',
    importTitleLabel: 'Title (optional)',
    importTitlePlaceholder: 'Auto-detected from first prompt',
    importTextareaPlaceholder: 'Paste chat text (User:/Gemini:, HTML, or Google Takeout JSON)…',
    importPreviewSummary: (msgs: number, turns: number, fmt: string) =>
      `Parsed ${msgs} messages · ${turns} turns · ${fmt}`,
    importNeedContent: 'Paste chat text or pick a local file first.',
    importClipboardDenied: 'Clipboard access was denied. Press Ctrl+V / Cmd+V inside the box below.',
    importIframeNotice: 'Use the standalone Web UI or floating icon window (npm run ui) for Import / Paste.',
    importFileLoaded: (name: string) => `Loaded file: ${name}`,
    themes: {
      auto: 'Match host',
      gemini: 'Gemini Mist',
      midnight: 'Quiet Slate',
      ivory: 'Soft Ivory',
      aurora: 'Mist Aurora',
      sakura: 'Dusty Sakura',
      amber: 'Warm Sand',
      terminal: 'Soft Terminal',
      custom: 'Custom',
    } as Record<ThemeId, string>,
  },
} as const;

const isHttpMode =
  window.location.protocol === 'http:' || window.location.protocol === 'https:';
const urlParams = isHttpMode ? new URLSearchParams(window.location.search) : null;
const httpToken = urlParams?.get('token') ?? '';
const explicitUrlTheme = urlParams?.get('theme');
const explicitUrlFill = urlParams?.get('fill');
const explicitUrlLang = urlParams?.get('lang');
const explicitUrlTab = urlParams?.get('tab');

function safeGetStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage access errors inside sandboxed iframes.
  }
}

function initialTheme(): ThemeId {
  if (explicitUrlTheme && VALID_THEMES.has(explicitUrlTheme) && explicitUrlTheme !== 'auto') {
    return explicitUrlTheme as ThemeId;
  }
  const stored = safeGetStorage('mace-theme');
  if (stored && VALID_THEMES.has(stored) && (!isHttpMode || stored !== 'auto')) {
    return stored as ThemeId;
  }
  return isHttpMode ? 'gemini' : 'auto';
}

function initialFill(): FillStyleId {
  if (explicitUrlFill && VALID_FILLS.has(explicitUrlFill)) return explicitUrlFill as FillStyleId;
  const stored = safeGetStorage('mace-fill');
  return stored && VALID_FILLS.has(stored) ? (stored as FillStyleId) : 'gradient';
}

function initialLang(): LangId {
  if (explicitUrlLang && VALID_LANGS.has(explicitUrlLang)) return explicitUrlLang as LangId;
  const stored = safeGetStorage('mace-lang');
  return stored && VALID_LANGS.has(stored) ? (stored as LangId) : 'zh';
}

function initialColor(key: string, fallback: string): string {
  const stored = safeGetStorage(key);
  return stored && HEX_RE.test(stored) ? stored : fallback;
}

const state = {
  theme: initialTheme(),
  fillStyle: initialFill(),
  customColor: initialColor('mace-color1', '#6B9BF5'),
  customColor2: initialColor('mace-color2', '#9A7FF0'),
  lang: initialLang(),
  activeTab: (explicitUrlTab === 'import' ? 'import' : 'sessions') as WorkspaceTab,
  importText: '',
  importTitle: '',
  importAgent: (urlParams?.get('agent') && urlParams.get('agent') !== 'all' ? urlParams.get('agent')! : 'gemini'),
  importNote: '',
  importPreview: null as ImportPreview | null,
  importPreviewLoading: false,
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

function t(): (typeof I18N)[LangId] {
  return I18N[state.lang];
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = HEX_RE.test(hex) ? hex.slice(1) : '6B9BF5';
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(a: [number, number, number], b: [number, number, number], ratio: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * ratio);
  const g = Math.round(a[1] + (b[1] - a[1]) * ratio);
  const bl = Math.round(a[2] + (b[2] - a[2]) * ratio);
  return `rgb(${r}, ${g}, ${bl})`;
}

const CUSTOM_CSS_VARS = [
  '--bg',
  '--bg-grad',
  '--surface',
  '--surface-alt',
  '--fg',
  '--fg-muted',
  '--border',
  '--accent',
  '--accent-bg',
  '--rim-highlight',
];

const app = isHttpMode ? null : new App({ name: 'Chat Exporter', version: '0.9.0' }, {});

function applyAppearance(options: { persist?: boolean; syncRemote?: boolean } = {}): void {
  const rootStyle = document.documentElement.style;
  document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-CN';
  document.documentElement.dataset.fill = state.fillStyle;
  if (state.theme === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.dataset.theme = state.theme;
  }

  if (state.theme === 'custom') {
    const c1 = hexToRgb(state.customColor);
    const c2 = hexToRgb(state.fillStyle === 'gradient' ? state.customColor2 : state.customColor);
    const lum = (0.299 * c1[0] + 0.587 * c1[1] + 0.114 * c1[2]) / 255;
    const isDark = lum < 0.44;
    if (isDark) {
      rootStyle.setProperty('--bg', mixRgb(c1, [16, 20, 28], 0.72));
      rootStyle.setProperty(
        '--bg-grad',
        state.fillStyle === 'gradient'
          ? `radial-gradient(circle at 14% 12%, rgba(${c1[0]}, ${c1[1]}, ${c1[2]}, 0.34) 0%, transparent 52%), radial-gradient(circle at 86% 18%, rgba(${c2[0]}, ${c2[1]}, ${c2[2]}, 0.28) 0%, transparent 52%), linear-gradient(155deg, ${mixRgb(c1, [18, 22, 30], 0.72)} 0%, ${mixRgb(c2, [14, 18, 26], 0.78)} 100%)`
          : mixRgb(c1, [18, 22, 30], 0.74),
      );
      rootStyle.setProperty('--surface', 'rgba(26, 32, 44, 0.68)');
      rootStyle.setProperty('--surface-alt', 'rgba(40, 48, 64, 0.70)');
      rootStyle.setProperty('--fg', '#e5ebf5');
      rootStyle.setProperty('--fg-muted', '#9aa6bd');
      rootStyle.setProperty('--border', `rgba(${c1[0]}, ${c1[1]}, ${c1[2]}, 0.30)`);
      rootStyle.setProperty('--rim-highlight', 'rgba(255, 255, 255, 0.16)');
    } else {
      rootStyle.setProperty('--bg', mixRgb(c1, [246, 248, 252], 0.84));
      rootStyle.setProperty(
        '--bg-grad',
        state.fillStyle === 'gradient'
          ? `radial-gradient(circle at 14% 12%, rgba(${c1[0]}, ${c1[1]}, ${c1[2]}, 0.24) 0%, transparent 50%), radial-gradient(circle at 86% 18%, rgba(${c2[0]}, ${c2[1]}, ${c2[2]}, 0.22) 0%, transparent 50%), linear-gradient(145deg, ${mixRgb(c1, [252, 253, 255], 0.84)} 0%, ${mixRgb(c2, [248, 249, 252], 0.86)} 100%)`
          : mixRgb(c1, [248, 249, 252], 0.86),
      );
      rootStyle.setProperty('--surface', 'rgba(255, 255, 255, 0.70)');
      rootStyle.setProperty('--surface-alt', `rgba(${c1[0]}, ${c1[1]}, ${c1[2]}, 0.10)`);
      rootStyle.setProperty('--fg', '#252b36');
      rootStyle.setProperty('--fg-muted', '#5f687a');
      rootStyle.setProperty('--border', `rgba(${c1[0]}, ${c1[1]}, ${c1[2]}, 0.28)`);
      rootStyle.setProperty('--rim-highlight', 'rgba(255, 255, 255, 0.86)');
    }
    rootStyle.setProperty('--accent', state.customColor);
    rootStyle.setProperty('--accent-bg', `rgba(${c1[0]}, ${c1[1]}, ${c1[2]}, 0.14)`);
  } else {
    for (const v of CUSTOM_CSS_VARS) rootStyle.removeProperty(v);
  }

  if (options.persist !== false) {
    safeSetStorage('mace-theme', state.theme);
    safeSetStorage('mace-fill', state.fillStyle);
    safeSetStorage('mace-color1', state.customColor);
    safeSetStorage('mace-color2', state.customColor2);
    safeSetStorage('mace-lang', state.lang);
  }
  if (options.syncRemote && isHttpMode && httpToken) {
    const payload: Record<string, string> = {
      fillStyle: state.fillStyle,
      customColor: state.customColor,
      customColor2: state.customColor2,
      lang: state.lang,
    };
    if (state.theme !== 'auto') payload.theme = state.theme;
    void fetch('/api/prefs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mace-Token': httpToken,
      },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }
}

applyAppearance({ persist: false, syncRemote: false });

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
  if (state.activeTab === 'import') {
    let suffix = 'pasted';
    if (state.scope === 'turn') {
      const spec = getEffectiveTurnSpec();
      suffix = spec ? `pasted-t${spec.replace(/[^A-Za-z0-9_-]/g, '_')}` : 'pasted-turn';
    }
    return joinPath(state.defaultOutputDir, `${state.importAgent}-${suffix}.${state.format}`);
  }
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
    const list = await callBackendJson<SessionItem[]>('list_sessions', args, t().errLoadSessions);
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
      t().errLoadTurns,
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

async function runPreviewPasted(): Promise<void> {
  if (!isHttpMode) return;
  const content = state.importText.trim();
  if (!content) {
    state.importPreview = null;
    state.turns = [];
    state.selectedTurns.clear();
    render();
    return;
  }
  state.importPreviewLoading = true;
  state.error = '';
  render();
  try {
    const resp = await fetch('/api/preview-pasted', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mace-Token': httpToken,
      },
      body: JSON.stringify({
        content: state.importText,
        agent: state.importAgent,
        title: state.importTitle.trim() || undefined,
      }),
    });
    const text = await resp.text();
    const data = text ? JSON.parse(text) : {};
    if (!resp.ok) {
      throw new Error((data as { error?: string }).error || text || t().errLoadTurns);
    }
    const preview = data as ImportPreview;
    state.importPreview = preview;
    state.turns = Array.isArray(preview.turns) ? preview.turns : [];
    state.selectedTurns.clear();
    state.customTurnSpec = '';
    refreshAutoOutputPath();
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
    state.importPreview = null;
  } finally {
    state.importPreviewLoading = false;
    render();
  }
}

async function runExportPasted(): Promise<void> {
  if (!isHttpMode) {
    state.error = t().importIframeNotice;
    render();
    return;
  }
  state.error = '';
  state.previewNote = '';
  state.result = null;
  if (!state.importText.trim()) {
    state.error = t().importNeedContent;
    render();
    return;
  }

  const outPath = state.outputPath.trim() || computeDefaultOutputPath();
  if (!outPath) {
    state.error = t().errOutputPath;
    render();
    return;
  }

  const args: Record<string, unknown> = {
    content: state.importText,
    agent: state.importAgent,
    title: state.importTitle.trim() || undefined,
    format: state.format,
    outputPath: outPath,
    redact: state.redact,
    includeReasoning: state.includeReasoning,
    includeToolCalls: state.includeToolCalls,
    expandReasoning: state.expandReasoning,
    expandTools: state.expandTools,
    embedMedia: state.format !== 'md' && state.embedMedia,
  };

  if (state.scope === 'turn') {
    const spec = getEffectiveTurnSpec();
    if (!spec) {
      state.error = t().errNeedTurn;
      render();
      return;
    }
    args.turn = spec;
  }
  if (state.format === 'pdf') args.pdfEngine = state.pdfEngine;
  if (state.format === 'png' || state.format === 'pdf') {
    const parsedW = Number(state.width);
    if (Number.isInteger(parsedW) && parsedW >= 320 && parsedW <= 3840) args.width = parsedW;
  }

  state.exporting = true;
  render();
  try {
    const resp = await fetch('/api/export-pasted', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Mace-Token': httpToken,
      },
      body: JSON.stringify(args),
    });
    const text = await resp.text();
    const data = text ? JSON.parse(text) : {};
    if (!resp.ok) {
      throw new Error((data as { error?: string }).error || text || t().errExport);
    }
    state.result = data as ExportReceipt;
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.exporting = false;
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
    state.error = t().errOutputPath;
    render();
    return;
  }
  args.outputPath = outPath;

  if (state.scope === 'turn') {
    const spec = getEffectiveTurnSpec();
    if (!spec) {
      state.error = t().errNeedTurn;
      render();
      return;
    }
    args.turn = spec;
  } else if (state.scope === 'model') {
    if (state.selectedModels.size === 0) {
      state.error = t().errNeedModel;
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
    state.result = await callBackendJson<ExportReceipt>('export_session', args, t().errExport);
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
      state.previewNote = t().previewUnsupported;
      render();
    }
  } catch {
    state.previewNote = t().previewUnsupported;
    render();
  }
}

function renderTopBar(): HTMLElement {
  const tr = t();
  const agentSelect = el(
    'select',
    { 'aria-label': tr.agentFilter },
    el('option', { value: 'all', selected: state.agentFilter === 'all' }, tr.allAgents),
    el('option', { value: 'antigravity', selected: state.agentFilter === 'antigravity' }, 'Antigravity'),
    el('option', { value: 'codex', selected: state.agentFilter === 'codex' }, 'Codex'),
    el('option', { value: 'claude-code', selected: state.agentFilter === 'claude-code' }, 'Claude Code'),
    el('option', { value: 'dsh', selected: state.agentFilter === 'dsh' }, 'DSH'),
    el('option', { value: 'gemini', selected: state.agentFilter === 'gemini' }, 'Gemini Desktop'),
  );
  agentSelect.addEventListener('change', () => {
    state.agentFilter = agentSelect.value;
    void loadSessions();
  });

  const searchInput = el('input', {
    type: 'text',
    placeholder: tr.searchPlaceholder,
    value: state.query,
    'aria-label': tr.searchLabel,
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
    { 'aria-label': tr.themeLabel, title: tr.themeLabel },
    ...THEME_IDS.filter((id) => (isHttpMode ? id !== 'auto' : true)).map((id) =>
      el('option', { value: id, selected: state.theme === id }, tr.themes[id]),
    ),
  );
  themeSelect.addEventListener('change', () => {
    const next = themeSelect.value as ThemeId;
    if (VALID_THEMES.has(next)) {
      state.theme = next;
      applyAppearance({ persist: true, syncRemote: true });
      render();
    }
  });

  const fillBtn = el(
    'button',
    {
      type: 'button',
      className: 'pill-toggle',
      'aria-label': tr.fillStyleLabel,
      title: tr.fillStyleLabel,
    },
    state.fillStyle === 'gradient' ? tr.fillGradient : tr.fillSolid,
  );
  fillBtn.addEventListener('click', () => {
    state.fillStyle = state.fillStyle === 'gradient' ? 'solid' : 'gradient';
    applyAppearance({ persist: true, syncRemote: true });
    render();
  });

  let colorControls: HTMLElement | null = null;
  if (state.theme === 'custom') {
    const c1 = el('input', {
      type: 'color',
      value: state.customColor,
      'aria-label': tr.primaryColor,
      title: tr.primaryColor,
    });
    c1.addEventListener('input', () => {
      if (HEX_RE.test(c1.value)) {
        state.customColor = c1.value;
        applyAppearance({ persist: true, syncRemote: false });
      }
    });
    c1.addEventListener('change', () => {
      if (HEX_RE.test(c1.value)) {
        state.customColor = c1.value;
        applyAppearance({ persist: true, syncRemote: true });
      }
    });
    const wrap = el('div', { className: 'color-swatches' }, el('label', { className: 'color-swatch', title: tr.primaryColor }, c1));
    if (state.fillStyle === 'gradient') {
      const c2 = el('input', {
        type: 'color',
        value: state.customColor2,
        'aria-label': tr.secondaryColor,
        title: tr.secondaryColor,
      });
      c2.addEventListener('input', () => {
        if (HEX_RE.test(c2.value)) {
          state.customColor2 = c2.value;
          applyAppearance({ persist: true, syncRemote: false });
        }
      });
      c2.addEventListener('change', () => {
        if (HEX_RE.test(c2.value)) {
          state.customColor2 = c2.value;
          applyAppearance({ persist: true, syncRemote: true });
        }
      });
      wrap.append(el('label', { className: 'color-swatch', title: tr.secondaryColor }, c2));
    }
    colorControls = wrap;
  }

  const langBtn = el(
    'button',
    {
      type: 'button',
      className: 'lang-btn',
      'aria-label': tr.switchLang,
      title: tr.switchLang,
    },
    tr.langToggleText,
  );
  langBtn.addEventListener('click', () => {
    state.lang = state.lang === 'zh' ? 'en' : 'zh';
    applyAppearance({ persist: true, syncRemote: true });
    render();
  });

  const refreshBtn = el(
    'button',
    { type: 'button', disabled: state.loadingSessions },
    state.loadingSessions ? tr.refreshing : tr.refresh,
  );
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
      el('p', undefined, tr.subtitle),
    ),
    el(
      'div',
      { className: 'filters' },
      themeSelect,
      fillBtn,
      colorControls,
      agentSelect,
      searchInput,
      refreshBtn,
      langBtn,
    ),
  );
}

function renderSessionList(): HTMLElement {
  const tr = t();
  const listWrap = el('div', { className: 'session-list' });
  if (state.sessions.length === 0) {
    listWrap.append(
      el('div', { className: 'empty' }, state.loadingSessions ? tr.loadingSessions : tr.noSessions),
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
          s.turnCount !== undefined ? el('span', { className: 'pill' }, tr.turnsPill(s.turnCount)) : null,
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
    el('div', { className: 'panel-title' }, el('span', undefined, tr.sessionsTitle(state.sessions.length))),
    listWrap,
  );
}

function renderModeTabs(): HTMLElement {
  const tr = t();
  const mkTab = (id: WorkspaceTab, label: string) => {
    const btn = el(
      'button',
      { type: 'button', className: `mode-tab${state.activeTab === id ? ' active' : ''}` },
      label,
    );
    btn.addEventListener('click', () => {
      if (state.activeTab === id) return;
      state.activeTab = id;
      state.result = null;
      state.error = '';
      state.previewNote = '';
      state.outputPathDirty = false;
      if (id === 'import') {
        if (state.scope === 'model') state.scope = 'full';
        state.turns = state.importPreview?.turns ?? [];
      } else {
        state.turns = [];
        if (state.selectedKey) void loadTurns();
      }
      refreshAutoOutputPath();
      render();
    });
    return btn;
  };
  return el(
    'nav',
    { className: 'mode-tabs', 'aria-label': 'Workspace mode' },
    mkTab('sessions', tr.tabSessions),
    mkTab('import', tr.tabImport),
  );
}

function renderImportPanel(): HTMLElement {
  const tr = t();
  if (!isHttpMode) {
    return el(
      'main',
      { className: 'panel' },
      el('div', { className: 'empty' }, tr.importIframeNotice),
    );
  }

  const fileInput = el('input', {
    type: 'file',
    accept: '.json,.html,.htm,.md,.txt',
    style: 'display:none',
  }) as HTMLInputElement;
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      state.importText = text;
      state.importNote = tr.importFileLoaded(file.name);
      if (!state.importTitle.trim()) {
        state.importTitle = file.name.replace(/\.[^.]+$/, '');
      }
      void runPreviewPasted();
    } catch (err) {
      state.error = err instanceof Error ? err.message : String(err);
      render();
    } finally {
      fileInput.value = '';
    }
  });

  const clipBtn = el('button', { type: 'button' }, tr.importReadClipboard);
  clipBtn.addEventListener('click', async () => {
    state.error = '';
    try {
      const text = await navigator.clipboard.readText();
      state.importText = text;
      state.importNote = '';
      void runPreviewPasted();
    } catch {
      state.importNote = tr.importClipboardDenied;
      render();
    }
  });

  const openFileBtn = el('button', { type: 'button' }, tr.importOpenFile);
  openFileBtn.addEventListener('click', () => fileInput.click());

  const parseBtn = el(
    'button',
    { type: 'button', disabled: state.importPreviewLoading },
    state.importPreviewLoading ? tr.importParsing : tr.importParsePreview,
  );
  parseBtn.addEventListener('click', () => {
    void runPreviewPasted();
  });

  const clearBtn = el('button', { type: 'button' }, tr.importClear);
  clearBtn.addEventListener('click', () => {
    state.importText = '';
    state.importTitle = '';
    state.importNote = '';
    state.importPreview = null;
    state.turns = [];
    state.selectedTurns.clear();
    state.customTurnSpec = '';
    state.result = null;
    state.error = '';
    render();
  });

  const srcSelect = el(
    'select',
    { 'aria-label': tr.importSourceLabel },
    el('option', { value: 'gemini', selected: state.importAgent === 'gemini' }, 'Gemini Desktop'),
    el('option', { value: 'antigravity', selected: state.importAgent === 'antigravity' }, 'Antigravity'),
    el('option', { value: 'codex', selected: state.importAgent === 'codex' }, 'Codex'),
    el('option', { value: 'claude-code', selected: state.importAgent === 'claude-code' }, 'Claude Code'),
    el('option', { value: 'dsh', selected: state.importAgent === 'dsh' }, 'DSH'),
  );
  srcSelect.addEventListener('change', () => {
    state.importAgent = srcSelect.value;
    state.outputPathDirty = false;
    refreshAutoOutputPath();
    render();
  });

  const titleInput = el('input', {
    type: 'text',
    value: state.importTitle,
    placeholder: tr.importTitlePlaceholder,
    'aria-label': tr.importTitleLabel,
  });
  titleInput.addEventListener('input', () => {
    state.importTitle = titleInput.value;
  });

  const textarea = el('textarea', {
    className: 'import-textarea',
    placeholder: tr.importTextareaPlaceholder,
    'aria-label': tr.importTextareaPlaceholder,
  }) as HTMLTextAreaElement;
  textarea.value = state.importText;
  textarea.addEventListener('input', () => {
    state.importText = textarea.value;
  });
  textarea.addEventListener('paste', () => {
    setTimeout(() => {
      state.importText = textarea.value;
      void runPreviewPasted();
    }, 50);
  });

  const previewNodes: Array<Node | null> = [];
  if (state.importNote) {
    previewNodes.push(el('div', { className: 'hint' }, state.importNote));
  }
  if (state.importPreview) {
    previewNodes.push(
      el(
        'div',
        { className: 'session-meta' },
        el(
          'span',
          { className: 'pill' },
          tr.importPreviewSummary(
            state.importPreview.messageCount,
            state.importPreview.turnCount,
            state.importPreview.formatVersion,
          ),
        ),
      ),
    );
    if (state.importPreview.warnings.length > 0) {
      previewNodes.push(
        el(
          'div',
          { className: 'warn-box' },
          el('ul', { className: 'file-list' }, ...state.importPreview.warnings.map((w) => el('li', undefined, w))),
        ),
      );
    }
  }

  const fakeSession: SessionItem = {
    sessionId: `${state.importAgent}-pasted`,
    agent: state.importAgent,
    title: state.importTitle || state.importPreview?.title || 'Imported chat',
    turnCount: state.importPreview?.turnCount,
  };

  const exportBtn = el(
    'button',
    { type: 'button', className: 'btn-primary', disabled: state.exporting },
    state.exporting ? tr.exportingBtn : tr.exportBtn,
  );
  exportBtn.addEventListener('click', () => {
    void runExportPasted();
  });

  return el(
    'main',
    { className: 'panel' },
    el('div', { className: 'hint' }, tr.importHint),
    el('div', { className: 'import-toolbar' }, clipBtn, openFileBtn, parseBtn, clearBtn, fileInput),
    el('div', { className: 'row' }, el('span', { className: 'hint' }, tr.importSourceLabel), srcSelect, titleInput),
    textarea,
    ...previewNodes,
    renderScopeSection(fakeSession, false),
    renderFormatSection(),
    renderOptionsSection(),
    el('div', { className: 'row' }, exportBtn),
    renderResult(),
  );
}

function renderScopeSection(s: SessionItem, allowModel = true): HTMLElement {
  const tr = t();
  const rawScopes: Array<[ScopeMode, string]> = [
    ['full', tr.scopeFull],
    ['turn', tr.scopeTurn],
  ];
  if (allowModel) rawScopes.push(['model', tr.scopeModel]);
  const scopeButtons = rawScopes.map(([mode, label]) => {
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
    el('div', { className: 'section-label' }, tr.scopeHeading),
    el('div', { className: 'seg-group' }, ...scopeButtons),
  );

  if (state.scope === 'turn') {
    const box = el('div', { className: 'turn-box' });
    const quickFirst = el('button', { type: 'button', disabled: state.turns.length === 0 }, tr.quickFirst);
    quickFirst.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns = new Set(state.turns.length ? [1] : []);
      refreshAutoOutputPath();
      render();
    });
    const quickLast = el('button', { type: 'button', disabled: state.turns.length === 0 }, tr.quickLast);
    quickLast.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns = new Set(state.turns.length ? [state.turns[state.turns.length - 1].turn] : []);
      refreshAutoOutputPath();
      render();
    });
    const quickAll = el('button', { type: 'button', disabled: state.turns.length === 0 }, tr.quickAll);
    quickAll.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns = new Set(state.turns.map((tItem) => tItem.turn));
      refreshAutoOutputPath();
      render();
    });
    const quickClear = el('button', { type: 'button' }, tr.quickClear);
    quickClear.addEventListener('click', () => {
      state.customTurnSpec = '';
      state.selectedTurns.clear();
      refreshAutoOutputPath();
      render();
    });

    const rangeInput = el('input', {
      type: 'text',
      placeholder: tr.turnPlaceholder,
      value: state.customTurnSpec,
    });
    rangeInput.addEventListener('input', () => {
      state.customTurnSpec = rangeInput.value;
      refreshAutoOutputPath();
    });

    box.append(el('div', { className: 'turn-actions' }, quickFirst, quickLast, quickAll, quickClear));
    box.append(rangeInput);

    if (state.turnsLoading) {
      box.append(el('div', { className: 'hint' }, tr.loadingTurns));
    } else if (state.turnsError) {
      box.append(el('div', { className: 'warn-box' }, state.turnsError));
    } else if (state.turns.length === 0) {
      box.append(el('div', { className: 'hint' }, tr.noTurns));
    } else {
      const turnList = el('div', { className: 'turn-list' });
      for (const turnItem of state.turns) {
        const cb = el('input', {
          type: 'checkbox',
          checked: state.selectedTurns.has(turnItem.turn),
        });
        cb.addEventListener('change', () => {
          state.customTurnSpec = '';
          if (cb.checked) state.selectedTurns.add(turnItem.turn);
          else state.selectedTurns.delete(turnItem.turn);
          refreshAutoOutputPath();
          render();
        });
        const modelsText = turnItem.models.length ? ` [${turnItem.models.join(', ')}]` : '';
        turnList.append(
          el(
            'label',
            { className: 'check-row' },
            cb,
            el('span', undefined, tr.turnRow(turnItem.turn, turnItem.messageCount, modelsText, turnItem.preview)),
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
      box.append(el('div', { className: 'hint' }, tr.noModels));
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
      box.append(el('div', { className: 'hint' }, tr.modelHint));
    }
    sec.append(box);
  }

  return sec;
}

function renderFormatSection(): HTMLElement {
  const tr = t();
  const formatButtons = (
    [
      ['md', 'Markdown (.md)'],
      ['html', 'HTML (.html)'],
      ['pdf', 'PDF (.pdf)'],
      ['png', tr.formatPng],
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
    el('div', { className: 'section-label' }, tr.formatHeading),
    el('div', { className: 'seg-group' }, ...formatButtons),
  );

  if (state.format === 'pdf') {
    const engineSelect = el(
      'select',
      { 'aria-label': tr.pdfEngineAria },
      el('option', { value: 'playwright', selected: state.pdfEngine === 'playwright' }, tr.pdfPlaywright),
      el('option', { value: 'pandoc', selected: state.pdfEngine === 'pandoc' }, tr.pdfPandoc),
    );
    engineSelect.addEventListener('change', () => {
      state.pdfEngine = engineSelect.value as 'playwright' | 'pandoc';
    });
    sec.append(el('div', { className: 'row' }, el('span', { className: 'hint' }, tr.pdfEngineLabel), engineSelect));
    if (!state.detectedBrowser) {
      sec.append(el('div', { className: 'warn-box' }, tr.browserWarn));
    }
  }

  if (state.format === 'png') {
    const wInput = el('input', { type: 'number', min: '320', max: '3840', value: state.width });
    wInput.addEventListener('input', () => {
      state.width = wInput.value;
    });
    sec.append(
      el('div', { className: 'row' }, el('span', { className: 'hint' }, tr.pngWidthLabel), wInput),
      el('div', { className: 'hint' }, tr.pngHint),
    );
  }

  return sec;
}

function renderOptionsSection(): HTMLElement {
  const tr = t();
  const mkCheck = (label: string, checked: boolean, disabled: boolean, onToggle: (val: boolean) => void) => {
    const cb = el('input', { type: 'checkbox', checked, disabled });
    cb.addEventListener('change', () => onToggle(cb.checked));
    return el('label', { className: 'check-row' }, cb, el('span', undefined, label));
  };

  const outInput = el('input', {
    type: 'text',
    value: state.outputPath,
    placeholder: tr.outputPlaceholder,
    'aria-label': tr.outputPlaceholder,
  });
  outInput.addEventListener('input', () => {
    state.outputPathDirty = true;
    state.outputPath = outInput.value;
  });

  const resetPathBtn = el('button', { type: 'button' }, tr.resetPath);
  resetPathBtn.addEventListener('click', () => {
    state.outputPathDirty = false;
    refreshAutoOutputPath();
    render();
  });

  return el(
    'div',
    { className: 'section' },
    el('div', { className: 'section-label' }, tr.optionsHeading),
    el(
      'div',
      { className: 'check-grid' },
      mkCheck(tr.optRedact, state.redact, false, (v) => {
        state.redact = v;
      }),
      mkCheck(tr.optReasoning, state.includeReasoning, false, (v) => {
        state.includeReasoning = v;
      }),
      mkCheck(tr.optTools, state.includeToolCalls, false, (v) => {
        state.includeToolCalls = v;
      }),
      mkCheck(tr.optExpandReasoning, state.expandReasoning, false, (v) => {
        state.expandReasoning = v;
      }),
      mkCheck(tr.optExpandTools, state.expandTools, false, (v) => {
        state.expandTools = v;
      }),
      mkCheck(tr.optEmbedMedia, state.embedMedia, state.format === 'md', (v) => {
        state.embedMedia = v;
      }),
    ),
    el(
      'div',
      { className: 'field' },
      el('label', undefined, tr.outputLabel),
      el('div', { className: 'row' }, outInput, resetPathBtn),
    ),
  );
}

function renderResult(): Node | null {
  const tr = t();
  if (state.error) {
    return el('div', { className: 'result result-err' }, el('strong', undefined, tr.exportFailedPrefix), state.error);
  }
  const r = state.result;
  if (!r) return null;

  const list = el('ul', { className: 'file-list' }, ...r.outputFiles.map((f) => el('li', undefined, f)));
  const box = el(
    'div',
    { className: 'result result-ok' },
    el('strong', undefined, tr.exportDone(r.messageCount, r.format.toUpperCase(), r.redacted, r.redactions)),
    r.screenshot?.sliced
      ? el('div', undefined, tr.slicedNote(r.screenshot.partCount, r.screenshot.totalHeight))
      : null,
    list,
  );

  if (!isHttpMode && r.outputFileUris && r.outputFileUris.length > 0 && (r.format === 'md' || r.format === 'html' || r.format === 'png')) {
    const previewBtn = el('button', { type: 'button' }, tr.previewSidebar);
    previewBtn.addEventListener('click', () => {
      void openPreview(r.outputFileUris![0]);
    });
    box.append(el('div', { className: 'row' }, previewBtn));
  } else if (isHttpMode && r.outputFiles.length > 0) {
    const copyBtn = el('button', { type: 'button' }, tr.copyPath);
    copyBtn.addEventListener('click', async () => {
      const target = r.outputFiles[0];
      try {
        await navigator.clipboard.writeText(target);
        state.previewNote = tr.copiedPath(target);
      } catch {
        state.previewNote = tr.copyFallback(target);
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
        el('strong', undefined, tr.warningsTitle(r.warnings.length)),
        el('ul', { className: 'file-list' }, ...r.warnings.map((w) => el('li', undefined, w))),
      ),
    );
  }
  return box;
}

function renderExportPanel(): HTMLElement {
  const tr = t();
  const s = getSelectedSession();
  if (!s) {
    return el(
      'main',
      { className: 'panel' },
      state.error ? renderResult() : null,
      el('div', { className: 'empty' }, tr.selectSessionFirst),
    );
  }

  const exportBtn = el(
    'button',
    { type: 'button', className: 'btn-primary', disabled: state.exporting },
    state.exporting ? tr.exportingBtn : tr.exportBtn,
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
        s.turnCount !== undefined ? el('span', { className: 'pill' }, tr.turnsPill(s.turnCount)) : null,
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
  const body =
    state.activeTab === 'import'
      ? renderImportPanel()
      : el('div', { className: 'grid' }, renderSessionList(), renderExportPanel());
  root.replaceChildren(
    renderTopBar(),
    renderModeTabs(),
    body,
    el('footer', { className: 'footer' }, t().footer),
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
      if (state.activeTab === 'import') {
        refreshAutoOutputPath();
      } else {
        state.outputPathDirty = false;
        refreshAutoOutputPath();
        void loadTurns();
      }
    } else if (state.activeTab === 'import') {
      refreshAutoOutputPath();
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
      state.error = t().errMissingToken;
      render();
      return;
    }
    state.loadingSessions = true;
    render();
    try {
      try {
        const prefsResp = await fetch('/api/prefs', {
          headers: { 'X-Mace-Token': httpToken },
        });
        if (prefsResp.ok) {
          const prefs = (await prefsResp.json()) as {
            theme?: string;
            fillStyle?: string;
            customColor?: string;
            customColor2?: string;
            lang?: string;
          };
          if (!explicitUrlTheme && prefs.theme && VALID_THEMES.has(prefs.theme) && prefs.theme !== 'auto') {
            state.theme = prefs.theme as ThemeId;
          }
          if (!explicitUrlFill && prefs.fillStyle && VALID_FILLS.has(prefs.fillStyle)) {
            state.fillStyle = prefs.fillStyle as FillStyleId;
          }
          if (prefs.customColor && HEX_RE.test(prefs.customColor)) {
            state.customColor = prefs.customColor;
          }
          if (prefs.customColor2 && HEX_RE.test(prefs.customColor2)) {
            state.customColor2 = prefs.customColor2;
          }
          if (!explicitUrlLang && prefs.lang && VALID_LANGS.has(prefs.lang)) {
            state.lang = prefs.lang as LangId;
          }
          applyAppearance({ persist: true, syncRemote: false });
        }
      } catch {
        // Non-fatal: keep default/localStorage appearance.
      }
      const initParams = new URLSearchParams();
      const agent = urlParams?.get('agent');
      const session = urlParams?.get('session');
      if (agent) initParams.set('agent', agent);
      if (explicitUrlTab === 'import') {
        state.activeTab = 'import';
        refreshAutoOutputPath();
      }
      if (session) initParams.set('session', session);
      const qs = initParams.toString();
      const resp = await fetch(`/api/init${qs ? `?${qs}` : ''}`, {
        headers: { 'X-Mace-Token': httpToken },
      });
      const text = await resp.text();
      const payload = text ? (JSON.parse(text) as OpenExporterPayload & { error?: string }) : {};
      if (!resp.ok) {
        throw new Error(payload.error || text || t().errInitUi);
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
