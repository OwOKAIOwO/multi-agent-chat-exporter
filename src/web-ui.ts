import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detectSystemBrowserPath } from './exporters/pdf.js';
import { getAllParsers } from './parsers/index.js';
import {
  exportSessionWorkflow,
  listSessionsWorkflow,
  listTurnsWorkflow,
} from './service.js';
import type { AgentId } from './types.js';

const MAX_BODY_BYTES = 1024 * 1024;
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
  buildUrl(opts?: { agent?: string; session?: string }): string;
  close(): Promise<void>;
}

export interface StartLocalUiServerOptions {
  port?: number;
  unref?: boolean;
}

export function getDefaultOutputDir(): string {
  const desktop = path.join(os.homedir(), 'Desktop');
  if (fs.existsSync(desktop)) {
    return path.join(desktop, 'chat-exports');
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

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error('Request body exceeds 1 MB limit.'));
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
  opts?: { agent?: string; session?: string },
): string {
  const params = new URLSearchParams();
  if (opts?.agent) params.set('agent', opts.agent);
  if (opts?.session) params.set('session', opts.session);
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
      sendJson(res, 500, { error: message });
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

export async function openUrlInBrowser(url: string): Promise<boolean> {
  try {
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
