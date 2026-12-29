import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detectSystemBrowserPath } from './exporters/pdf.js';
import { getAllParsers } from './parsers/index.js';
import {
  exportPastedChatWorkflow,
  exportSessionWorkflow,
  listSessionsWorkflow,
  listTurnsWorkflow,
  previewPastedChatWorkflow,
} from './service.js';
import type { AgentId } from './types.js';

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_IMPORT_BODY_BYTES = 10 * 1024 * 1024;
export const THEME_IDS = ['gemini', 'midnight', 'ivory', 'aurora', 'sakura', 'amber', 'terminal', 'custom'] as const;
export const FILL_STYLE_IDS = ['gradient', 'solid'] as const;
export const LANG_IDS = ['zh', 'en'] as const;
export const SHAPE_IDS = ['orb', 'pill'] as const;
export const MODE_IDS = ['always', 'codex', 'gemini', 'both'] as const;
const PREF_AGENTS = ['codex', 'antigravity', 'gemini', 'claude-code', 'dsh', 'all'] as const;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export type ThemeId = (typeof THEME_IDS)[number];
export type FillStyleId = (typeof FILL_STYLE_IDS)[number];
export type LangId = (typeof LANG_IDS)[number];
export type ShapeId = (typeof SHAPE_IDS)[number];
export type ModeId = (typeof MODE_IDS)[number];
export type PrefAgentId = (typeof PREF_AGENTS)[number];

export interface LauncherPrefs {
  theme: ThemeId;
  fillStyle: FillStyleId;
  customColor: string;
  customColor2: string;
  lang: LangId;
  shape: ShapeId;
  mode: ModeId;
  agent: PrefAgentId;
  bindCodex: boolean;
  x?: number;
  y?: number;
}

const DEFAULT_PREFS: LauncherPrefs = {
  theme: 'gemini',
  fillStyle: 'gradient',
  customColor: '#6B9BF5',
  customColor2: '#9A7FF0',
  lang: 'zh',
  shape: 'orb',
  mode: 'always',
  agent: 'codex',
  bindCodex: true,
};

const THEME_SET = new Set<string>(THEME_IDS);
const FILL_STYLE_SET = new Set<string>(FILL_STYLE_IDS);
const LANG_SET = new Set<string>(LANG_IDS);
const SHAPE_SET = new Set<string>(SHAPE_IDS);
const MODE_SET = new Set<string>(MODE_IDS);
const PREF_AGENT_SET = new Set<string>(PREF_AGENTS);

class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}

const CSP_HEADER = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  "connect-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

export interface LocalUiServer {
  readonly url: string;
  readonly port: number;
  readonly token: string;
  buildUrl(opts?: {
    agent?: string;
    session?: string;
    theme?: string;
    fillStyle?: string;
    lang?: string;
    tab?: 'sessions' | 'import';
  }): string;
  close(): Promise<void>;
}

export interface StartLocalUiServerOptions {
  port?: number;
  unref?: boolean;
}

export function getPrefsPath(): string {
  const envPath = process.env.MACE_PREFS_PATH?.trim();
  return envPath ? path.resolve(envPath) : path.join(os.homedir(), '.mace', 'launcher-prefs.json');
}

export function readLauncherPrefs(): LauncherPrefs {
  const prefsPath = getPrefsPath();
  if (!fs.existsSync(prefsPath)) return { ...DEFAULT_PREFS };
  try {
    const raw = JSON.parse(fs.readFileSync(prefsPath, 'utf8')) as Record<string, unknown>;
    const out: LauncherPrefs = { ...DEFAULT_PREFS };
    if (typeof raw.theme === 'string' && THEME_SET.has(raw.theme)) out.theme = raw.theme as ThemeId;
    if (typeof raw.fillStyle === 'string' && FILL_STYLE_SET.has(raw.fillStyle)) {
      out.fillStyle = raw.fillStyle as FillStyleId;
    }
    if (typeof raw.customColor === 'string' && HEX_COLOR_RE.test(raw.customColor)) {
      out.customColor = raw.customColor;
    }
    if (typeof raw.customColor2 === 'string' && HEX_COLOR_RE.test(raw.customColor2)) {
      out.customColor2 = raw.customColor2;
    }
    if (typeof raw.lang === 'string' && LANG_SET.has(raw.lang)) out.lang = raw.lang as LangId;
    if (typeof raw.shape === 'string' && SHAPE_SET.has(raw.shape)) out.shape = raw.shape as ShapeId;
    if (typeof raw.mode === 'string' && MODE_SET.has(raw.mode)) out.mode = raw.mode as ModeId;
    if (typeof raw.agent === 'string' && PREF_AGENT_SET.has(raw.agent)) {
      out.agent = raw.agent as PrefAgentId;
    }
    if (typeof raw.bindCodex === 'boolean') out.bindCodex = raw.bindCodex;
    if (typeof raw.x === 'number' && Number.isFinite(raw.x)) out.x = Math.round(raw.x);
    if (typeof raw.y === 'number' && Number.isFinite(raw.y)) out.y = Math.round(raw.y);
    return out;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function writeLauncherPrefs(patch: Record<string, unknown>): LauncherPrefs {
  const next: LauncherPrefs = readLauncherPrefs();
  if ('theme' in patch && patch.theme !== undefined) {
    if (typeof patch.theme !== 'string' || !THEME_SET.has(patch.theme)) {
      throw new BadRequestError(`Invalid theme. Expected one of: ${THEME_IDS.join(', ')}.`);
    }
    next.theme = patch.theme as ThemeId;
  }
  if ('fillStyle' in patch && patch.fillStyle !== undefined) {
    if (typeof patch.fillStyle !== 'string' || !FILL_STYLE_SET.has(patch.fillStyle)) {
      throw new BadRequestError(`Invalid fillStyle. Expected one of: ${FILL_STYLE_IDS.join(', ')}.`);
    }
    next.fillStyle = patch.fillStyle as FillStyleId;
  }
  if ('customColor' in patch && patch.customColor !== undefined) {
    if (typeof patch.customColor !== 'string' || !HEX_COLOR_RE.test(patch.customColor)) {
      throw new BadRequestError('Invalid customColor; expected #RRGGBB hex.');
    }
    next.customColor = patch.customColor;
  }
  if ('customColor2' in patch && patch.customColor2 !== undefined) {
    if (typeof patch.customColor2 !== 'string' || !HEX_COLOR_RE.test(patch.customColor2)) {
      throw new BadRequestError('Invalid customColor2; expected #RRGGBB hex.');
    }
    next.customColor2 = patch.customColor2;
  }
  if ('lang' in patch && patch.lang !== undefined) {
    if (typeof patch.lang !== 'string' || !LANG_SET.has(patch.lang)) {
      throw new BadRequestError(`Invalid lang. Expected one of: ${LANG_IDS.join(', ')}.`);
    }
    next.lang = patch.lang as LangId;
  }
  if ('shape' in patch && patch.shape !== undefined) {
    if (typeof patch.shape !== 'string' || !SHAPE_SET.has(patch.shape)) {
      throw new BadRequestError(`Invalid shape. Expected one of: ${SHAPE_IDS.join(', ')}.`);
    }
    next.shape = patch.shape as ShapeId;
  }
  if ('mode' in patch && patch.mode !== undefined) {
    if (typeof patch.mode !== 'string' || !MODE_SET.has(patch.mode)) {
      throw new BadRequestError(`Invalid mode. Expected one of: ${MODE_IDS.join(', ')}.`);
    }
    next.mode = patch.mode as ModeId;
  }
  if ('agent' in patch && patch.agent !== undefined) {
    if (typeof patch.agent !== 'string' || !PREF_AGENT_SET.has(patch.agent)) {
      throw new BadRequestError(`Invalid agent. Expected one of: ${PREF_AGENTS.join(', ')}.`);
    }
    next.agent = patch.agent as PrefAgentId;
  }
  if ('bindCodex' in patch && patch.bindCodex !== undefined) {
    if (typeof patch.bindCodex !== 'boolean') {
      throw new BadRequestError('Invalid bindCodex; expected a boolean.');
    }
    next.bindCodex = patch.bindCodex;
  }
  if ('x' in patch && patch.x !== undefined) {
    if (typeof patch.x !== 'number' || !Number.isFinite(patch.x)) {
      throw new BadRequestError('Invalid x coordinate; expected a finite number.');
    }
    next.x = Math.round(patch.x);
  }
  if ('y' in patch && patch.y !== undefined) {
    if (typeof patch.y !== 'number' || !Number.isFinite(patch.y)) {
      throw new BadRequestError('Invalid y coordinate; expected a finite number.');
    }
    next.y = Math.round(patch.y);
  }

  const prefsPath = getPrefsPath();
  fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
  const serialized = `${JSON.stringify(next, null, 2)}\n`;
  const tmpPath = `${prefsPath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, prefsPath);
  } catch {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore cleanup error.
    }
    fs.writeFileSync(prefsPath, serialized, 'utf8');
  }
  return next;
}

let cachedWindowsDesktop: string | null | undefined;

function resolveWindowsDesktopDir(): string | null {
  if (cachedWindowsDesktop !== undefined) return cachedWindowsDesktop;
  const oneDrive = process.env.OneDrive?.trim() || process.env.OneDriveCommercial?.trim();
  if (oneDrive) {
    for (const name of ['Desktop', '桌面']) {
      const candidate = path.join(oneDrive, name);
      if (fs.existsSync(candidate)) {
        cachedWindowsDesktop = candidate;
        return candidate;
      }
    }
  }
  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::GetFolderPath('Desktop')"],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000, windowsHide: true },
    ).trim();
    if (out && fs.existsSync(out)) {
      cachedWindowsDesktop = out;
      return out;
    }
  } catch {
    // Fall back below.
  }
  cachedWindowsDesktop = null;
  return null;
}

export function getDefaultOutputDir(): string {
  const desktop = path.join(os.homedir(), 'Desktop');
  if (fs.existsSync(desktop)) {
    return path.join(desktop, 'chat-exports');
  }
  if (process.platform === 'win32') {
    const winDesktop = resolveWindowsDesktopDir();
    if (winDesktop) {
      return path.join(winDesktop, 'chat-exports');
    }
  }
  return path.join(os.homedir(), 'chat-exports');
}

function loadAppHtml(): string {
  const envPath = process.env.MACE_APP_HTML?.trim();
  const htmlPath = envPath
    ? path.resolve(envPath)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'app.html');
  if (!fs.existsSync(htmlPath)) {
    throw new Error(`UI bundle "${htmlPath}" not found. Run "npm run build" first.`);
  }
  return fs.readFileSync(htmlPath, 'utf8');
}

function str(obj: Record<string, unknown>, key: string): string | undefined {
  const v = obj[key];
  return typeof v === 'string' && v.trim() ? v : undefined;
}

function bool(obj: Record<string, unknown>, key: string): boolean | undefined {
  const v = obj[key];
  return typeof v === 'boolean' ? v : undefined;
}

function int(obj: Record<string, unknown>, key: string): number | undefined {
  const v = obj[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function strArray(obj: Record<string, unknown>, key: string): string[] | undefined {
  const v = obj[key];
  if (!Array.isArray(v)) return undefined;
  return v.filter((item): item is string => typeof item === 'string');
}

function tokensEqual(expected: string, provided: string | undefined): boolean {
  if (!provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function setSecurityHeaders(res: http.ServerResponse, isHtml = false): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  if (isHtml) {
    res.setHeader('Content-Security-Policy', CSP_HEADER);
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  setSecurityHeaders(res, false);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = MAX_BODY_BYTES,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new BadRequestError(`Request body exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Request body must be a JSON object.'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON request body.'));
      }
    });
    req.on('error', reject);
  });
}

function buildLocalUrl(
  port: number,
  token: string,
  opts?: {
    agent?: string;
    session?: string;
    theme?: string;
    fillStyle?: string;
    lang?: string;
    tab?: 'sessions' | 'import';
  },
): string {
  const params = new URLSearchParams();
  if (opts?.agent) params.set('agent', opts.agent);
  if (opts?.session) params.set('session', opts.session);
  if (opts?.theme && THEME_SET.has(opts.theme)) params.set('theme', opts.theme);
  if (opts?.fillStyle && FILL_STYLE_SET.has(opts.fillStyle)) params.set('fill', opts.fillStyle);
  if (opts?.lang && LANG_SET.has(opts.lang)) params.set('lang', opts.lang);
  if (opts?.tab === 'import' || opts?.tab === 'sessions') params.set('tab', opts.tab);
  params.set('token', token);
  return `http://127.0.0.1:${port}/?${params.toString()}`;
}

export async function startLocalUiServer(
  options: StartLocalUiServerOptions = {},
): Promise<LocalUiServer> {
  const token = crypto.randomBytes(24).toString('hex');
  const requestedPort = options.port ?? 0;
  let boundPort = requestedPort;
  let allowedHosts = new Set<string>();
  let allowedOrigins = new Set<string>();

  const server = http.createServer(async (req, res) => {
    try {
      const host = (req.headers.host ?? '').toLowerCase();
      if (allowedHosts.size > 0 && !allowedHosts.has(host)) {
        sendJson(res, 403, { error: 'Forbidden host header.' });
        return;
      }

      const origin = req.headers.origin;
      if (origin && !allowedOrigins.has(origin.toLowerCase())) {
        sendJson(res, 403, { error: 'Cross-origin requests are not allowed.' });
        return;
      }

      const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${boundPort || 80}`);
      const pathname = reqUrl.pathname;

      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const html = loadAppHtml();
        setSecurityHeaders(res, true);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(html);
        return;
      }

      if (!pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'Not found.' });
        return;
      }

      const providedToken = Array.isArray(req.headers['x-mace-token'])
        ? req.headers['x-mace-token'][0]
        : req.headers['x-mace-token'];
      if (!tokensEqual(token, providedToken)) {
        sendJson(res, 403, { error: 'Invalid or missing X-Mace-Token.' });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/prefs') {
        sendJson(res, 200, readLauncherPrefs());
        return;
      }

      if (req.method === 'POST' && pathname === '/api/prefs') {
        const body = await readJsonBody(req);
        const updated = writeLauncherPrefs(body);
        sendJson(res, 200, updated);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/init') {
        const agentParam = reqUrl.searchParams.get('agent')?.trim();
        const agentArg = (agentParam || 'all') as AgentId | 'all';
        const preselectedSession = reqUrl.searchParams.get('session')?.trim() || undefined;
        const limitRaw = reqUrl.searchParams.get('limit');
        const limitNum = limitRaw ? Number(limitRaw) : 40;
        const limit = Number.isInteger(limitNum) && limitNum > 0 ? limitNum : 40;

        const sessions = await listSessionsWorkflow({
          agent: agentArg,
          limit,
          redactTitles: true,
        });
        sendJson(res, 200, {
          sessions,
          defaultOutputDir: getDefaultOutputDir(),
          detectedBrowser: Boolean(detectSystemBrowserPath()),
          preselectedAgent: agentArg,
          preselectedSession,
          agents: getAllParsers().map((p) => p.id),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/list-sessions') {
        const args = await readJsonBody(req);
        const sessions = await listSessionsWorkflow({
          agent: (str(args, 'agent') ?? 'all') as AgentId | 'all',
          since: str(args, 'since'),
          until: str(args, 'until'),
          query: str(args, 'query'),
          workspace: str(args, 'workspace'),
          model: str(args, 'model'),
          limit: int(args, 'limit') ?? 40,
          redactTitles: true,
        });
        sendJson(res, 200, sessions);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/list-turns') {
        const args = await readJsonBody(req);
        const agent = str(args, 'agent');
        const session = str(args, 'session');
        if (!agent || !session) {
          sendJson(res, 400, { error: 'Missing required fields "agent" and "session".' });
          return;
        }
        const turns = await listTurnsWorkflow({
          agent,
          session,
          filter: {
            includeReasoning: bool(args, 'includeReasoning') ?? true,
            includeToolCalls: bool(args, 'includeToolCalls') ?? true,
            includeSystem: bool(args, 'includeSystem') ?? false,
            includeInternalEvents: bool(args, 'includeInternalEvents') ?? false,
          },
          redactPreviews: true,
        });
        sendJson(res, 200, turns);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/preview-pasted') {
        const args = await readJsonBody(req, MAX_IMPORT_BODY_BYTES);
        const content = typeof args.content === 'string' ? args.content : '';
        if (!content.trim()) {
          sendJson(res, 400, { error: 'Missing required field "content".' });
          return;
        }
        const preview = previewPastedChatWorkflow({
          content,
          agent: (str(args, 'agent') as AgentId | undefined) ?? 'gemini',
          title: str(args, 'title'),
          formatHint: str(args, 'formatHint'),
        });
        sendJson(res, 200, preview);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/export-pasted') {
        const args = await readJsonBody(req, MAX_IMPORT_BODY_BYTES);
        const content = typeof args.content === 'string' ? args.content : '';
        if (!content.trim()) {
          sendJson(res, 400, { error: 'Missing required field "content".' });
          return;
        }
        const result = await exportPastedChatWorkflow({
          content,
          agent: (str(args, 'agent') as AgentId | undefined) ?? 'gemini',
          title: str(args, 'title'),
          formatHint: str(args, 'formatHint'),
          format: str(args, 'format') ?? 'md',
          outputPath: str(args, 'outputPath'),
          pdfEngine: str(args, 'pdfEngine') ?? 'playwright',
          turn: str(args, 'turn'),
          model: str(args, 'model'),
          since: str(args, 'since'),
          until: str(args, 'until'),
          role: str(args, 'roles'),
          redact: bool(args, 'redact') ?? true,
          redactPatterns: strArray(args, 'redactPatterns'),
          expandReasoning: bool(args, 'expandReasoning') ?? false,
          expandTools: bool(args, 'expandTools') ?? false,
          embedMedia: bool(args, 'embedMedia') ?? false,
          width: int(args, 'width'),
        });
        const receipt: Record<string, unknown> = {
          agent: result.session.agent,
          sessionId: result.session.sessionId,
          format: result.format,
          messageCount: result.session.messages.length,
          models: result.session.models ?? [],
          redacted: result.redactEnabled,
          redactions: result.redactionReport.totalRedactions,
          hitsByRule: result.redactionReport.hitsByRule,
          outputFiles: result.outputFiles,
          outputFileUris: result.outputFiles.map((fp) => pathToFileURL(fp).href),
          warnings: result.warnings,
        };
        if (result.screenshotResult) {
          receipt.screenshot = {
            width: result.screenshotResult.width,
            totalHeight: result.screenshotResult.totalHeight,
            sliced: result.screenshotResult.sliced,
            partCount: result.screenshotResult.files.length,
          };
        }
        sendJson(res, 200, receipt);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/export') {
        const args = await readJsonBody(req);
        const agent = str(args, 'agent');
        const session = str(args, 'session');
        if (!agent || !session) {
          sendJson(res, 400, { error: 'Missing required fields "agent" and "session".' });
          return;
        }
        const result = await exportSessionWorkflow({
          agent,
          session,
          format: str(args, 'format') ?? 'md',
          outputPath: str(args, 'outputPath'),
          pdfEngine: str(args, 'pdfEngine') ?? 'playwright',
          turn: str(args, 'turn'),
          model: str(args, 'model'),
          since: str(args, 'since'),
          until: str(args, 'until'),
          role: str(args, 'roles'),
          filter: {
            includeReasoning: bool(args, 'includeReasoning') ?? true,
            includeToolCalls: bool(args, 'includeToolCalls') ?? true,
            includeSystem: bool(args, 'includeSystem') ?? false,
            includeInternalEvents: bool(args, 'includeInternalEvents') ?? false,
          },
          redact: bool(args, 'redact') ?? true,
          redactPatterns: strArray(args, 'redactPatterns'),
          expandReasoning: bool(args, 'expandReasoning') ?? false,
          expandTools: bool(args, 'expandTools') ?? false,
          embedMedia: bool(args, 'embedMedia') ?? false,
          width: int(args, 'width'),
        });

        const receipt: Record<string, unknown> = {
          agent: result.session.agent,
          sessionId: result.session.sessionId,
          format: result.format,
          messageCount: result.session.messages.length,
          models: result.session.models ?? [],
          redacted: result.redactEnabled,
          redactions: result.redactionReport.totalRedactions,
          hitsByRule: result.redactionReport.hitsByRule,
          outputFiles: result.outputFiles,
          outputFileUris: result.outputFiles.map((fp) => pathToFileURL(fp).href),
          warnings: result.warnings,
        };
        if (result.screenshotResult) {
          receipt.screenshot = {
            width: result.screenshotResult.width,
            totalHeight: result.screenshotResult.totalHeight,
            sliced: result.screenshotResult.sliced,
            partCount: result.screenshotResult.files.length,
          };
        }
        sendJson(res, 200, receipt);
        return;
      }

      sendJson(res, 404, { error: 'Not found.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = err instanceof BadRequestError ? 400 : 500;
      sendJson(res, status, { error: message });
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(requestedPort, '127.0.0.1');
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind local UI server to 127.0.0.1.');
  }
  boundPort = addr.port;
  allowedHosts = new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
  allowedOrigins = new Set([`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]);

  if (options.unref) {
    // Allow MCP stdio processes to exit naturally when the host closes stdin.
    server.unref();
  }

  return {
    port: boundPort,
    token,
    url: buildLocalUrl(boundPort, token),
    buildUrl: (opts) => buildLocalUrl(boundPort, token, opts),
    close: () =>
      new Promise<void>((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

let singletonPromise: Promise<LocalUiServer> | undefined;

export function ensureLocalUiServer(): Promise<LocalUiServer> {
  if (!singletonPromise) {
    singletonPromise = startLocalUiServer({ unref: true }).catch((err) => {
      singletonPromise = undefined;
      throw err;
    });
  }
  return singletonPromise;
}

function findMacAppModeBrowser(): string | undefined {
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Arc.app/Contents/MacOS/Arc',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

export async function openUrlInBrowser(
  url: string,
  options?: { appWindow?: boolean },
): Promise<boolean> {
  try {
    if (options?.appWindow) {
      const browserPath =
        process.platform === 'darwin'
          ? findMacAppModeBrowser()
          : detectSystemBrowserPath();
      if (browserPath) {
        const child = spawn(
          browserPath,
          [`--app=${url}`, '--window-size=1080,760'],
          { detached: true, stdio: 'ignore', windowsHide: false },
        );
        child.unref();
        return true;
      }
    }
    if (process.platform === 'win32') {
      // Pass URL via env var so query-string '&' characters cannot break shell parsing.
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:MACE_OPEN_URL'],
        {
          env: { ...process.env, MACE_OPEN_URL: url },
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        },
      );
      child.unref();
      return true;
    }
    const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(opener, [url], { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export function maybeAutoLaunchFloatingOrb(): boolean {
  try {
    if (process.env.MACE_HOST !== 'codex') return false;
    if (process.env.CI === '1' || process.env.CI === 'true') return false;
    if (process.env.MACE_NO_AUTO_FLOAT === '1') return false;
    if (!readLauncherPrefs().bindCodex) return false;

    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    if (process.platform === 'win32') {
      const vbsPath = path.join(repoRoot, 'floating', 'windows', 'launch-hidden.vbs');
      const ps1Path = path.join(repoRoot, 'floating', 'windows', 'chat-exporter-float.ps1');
      if (!fs.existsSync(vbsPath) || !fs.existsSync(ps1Path)) return false;
      const wscriptPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
      const child = spawn(wscriptPath, [vbsPath, ps1Path, '--codex-bound'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      return true;
    }

    if (process.platform === 'darwin') {
      const appDir = path.join(os.homedir(), 'Applications', 'Chat Exporter.app');
      if (!fs.existsSync(appDir)) return false;
      const child = spawn('open', ['-g', '-a', appDir, '--args', '--codex-bound'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
