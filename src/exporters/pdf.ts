import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { UnifiedSession } from '../types.js';
import { exportToHtml, type HtmlExportOptions } from './html.js';
import { exportToMarkdown } from './markdown.js';

export type PdfEngine = 'playwright' | 'pandoc';

export interface PdfExportOptions extends HtmlExportOptions {
  engine?: PdfEngine;
  browserPath?: string;
  pandocPath?: string;
  width?: number;
}

export interface ScreenshotExportOptions extends HtmlExportOptions {
  browserPath?: string;
  width?: number;
  maxSliceHeight?: number;
}

export interface ScreenshotResult {
  files: string[];
  width: number;
  totalHeight: number;
  sliced: boolean;
}

interface ElementBound {
  top: number;
  bottom: number;
}

interface PlaywrightBrowserLike {
  newContext(options?: { viewport?: { width: number; height: number } }): Promise<{
    newPage(): Promise<{
      route(url: string, handler: (route: { abort(): Promise<void> }) => Promise<void>): Promise<void>;
      setViewportSize(size: { width: number; height: number }): Promise<void>;
      setContent(html: string, options?: { waitUntil?: 'load' }): Promise<void>;
      evaluate<R, A = undefined>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
      pdf(options: {
        path: string;
        format: string;
        printBackground: boolean;
        margin: { top: string; right: string; bottom: string; left: string };
      }): Promise<Buffer>;
      screenshot(options: {
        path: string;
        fullPage?: boolean;
        clip?: { x: number; y: number; width: number; height: number };
        type: 'png';
        animations?: 'disabled';
        timeout?: number;
      }): Promise<Buffer>;
    }>;
  }>;
  close(): Promise<void>;
}

interface PlaywrightModuleLike {
  chromium?: {
    launch(options?: { executablePath?: string; headless?: boolean }): Promise<PlaywrightBrowserLike>;
  };
}

export function detectSystemBrowserPath(): string | undefined {
  for (const envName of ['MACE_BROWSER_PATH', 'PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH']) {
    const val = process.env[envName]?.trim();
    if (val && fs.existsSync(val)) return val;
  }

  const candidates =
    process.platform === 'win32'
      ? [
          path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/microsoft-edge',
          ];

  return candidates.find((p) => fs.existsSync(p));
}

export function exportToPdfViaPandoc(
  markdown: string,
  outputPath: string,
  options?: { pandocPath?: string },
): void {
  const resolvedOut = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  const pandocCmd = options?.pandocPath || 'pandoc';

  const result = spawnSync(pandocCmd, ['-f', 'markdown', '-o', resolvedOut], {
    input: markdown,
    encoding: 'utf8',
  });

  if (result.error) {
    const errCode = (result.error as NodeJS.ErrnoException).code;
    if (errCode === 'ENOENT') {
      throw new Error(
        `pandoc executable "${pandocCmd}" was not found. Install pandoc (plus a PDF engine like wkhtmltopdf/weasyprint/xelatex), or use --pdf-engine playwright.`,
      );
    }
    throw new Error(`Failed to execute pandoc: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const stderr = (result.stderr ?? '').trim();
    throw new Error(
      `pandoc exited with status ${result.status}${stderr ? `: ${stderr}` : ''}. Try --pdf-engine playwright if your pandoc lacks a PDF engine.`,
    );
  }
}

async function loadPlaywright(): Promise<PlaywrightModuleLike> {
  try {
    return (await import('playwright-core' as string)) as PlaywrightModuleLike;
  } catch {
    try {
      return (await import('playwright' as string)) as PlaywrightModuleLike;
    } catch {
      throw new Error(
        'Neither "playwright-core" nor "playwright" is installed. Run `npm install playwright-core` first.',
      );
    }
  }
}

function computeSlices(
  totalHeight: number,
  bounds: ElementBound[],
  maxSliceHeight: number,
): Array<{ y: number; height: number }> {
  const slices: Array<{ y: number; height: number }> = [];
  let y = 0;
  while (y < totalHeight) {
    const limit = y + maxSliceHeight;
    if (limit >= totalHeight) {
      slices.push({ y, height: totalHeight - y });
      break;
    }
    // Snap cut point to a card bottom when one fits nicely inside the slice window.
    let best = -1;
    const minCut = y + Math.min(200, Math.floor(maxSliceHeight * 0.25));
    for (const b of bounds) {
      if (b.bottom > minCut && b.bottom <= limit && b.bottom > best) {
        best = b.bottom;
      }
    }
    const cut = best > y ? best : limit;
    slices.push({ y, height: cut - y });
    y = cut;
  }
  return slices;
}

export async function renderWithPlaywright(
  html: string,
  mode: 'pdf' | 'png',
  outputPath: string,
  options?: { browserPath?: string; width?: number; maxSliceHeight?: number },
): Promise<ScreenshotResult> {
  const resolvedOut = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

  const pw = await loadPlaywright();
  if (!pw.chromium) {
    throw new Error('Playwright module did not expose chromium launcher.');
  }

  const executablePath = options?.browserPath ?? detectSystemBrowserPath();
  const launchOpts = executablePath
    ? { executablePath, headless: true }
    : { headless: true };

  let browser: PlaywrightBrowserLike | undefined;
  try {
    browser = await pw.chromium.launch(launchOpts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to launch Chromium browser${executablePath ? ` at "${executablePath}"` : ''}: ${msg}. Set MACE_BROWSER_PATH to Chrome/Edge/Chromium or install a Playwright browser.`,
    );
  }

  try {
    const viewportWidth = options?.width ?? 1080;
    const context = await browser.newContext({
      viewport: { width: viewportWidth, height: 800 },
    });
    const page = await context.newPage();
    // Enforce zero outbound network access during local rendering.
    await page.route('**/*', (route) => route.abort());
    await page.setContent(html, { waitUntil: 'load' });

    if (mode === 'pdf') {
      await page.pdf({
        path: resolvedOut,
        format: 'A4',
        printBackground: true,
        margin: { top: '16mm', right: '14mm', bottom: '16mm', left: '14mm' },
      });
      return { files: [resolvedOut], width: viewportWidth, totalHeight: 0, sliced: false };
    }

    const metrics = await page.evaluate(() => {
      const height = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      const width = document.documentElement.clientWidth || window.innerWidth;
      const bounds = Array.from(document.querySelectorAll('.msg, .doc-header, .warnings')).map((el) => {
        const r = el.getBoundingClientRect();
        return {
          top: Math.floor(r.top + window.scrollY),
          bottom: Math.ceil(r.bottom + window.scrollY),
        };
      });
      return { width, height, bounds };
    });

    const maxSliceHeight = options?.maxSliceHeight ?? 12000;
    if (metrics.height <= maxSliceHeight) {
      await page.screenshot({
        path: resolvedOut,
        fullPage: true,
        type: 'png',
        animations: 'disabled',
        timeout: 60000,
      });
      return { files: [resolvedOut], width: metrics.width, totalHeight: metrics.height, sliced: false };
    }

    const slices = computeSlices(metrics.height, metrics.bounds, maxSliceHeight);
    const vpHeight = Math.max(...slices.map((s) => s.height));
    await page.setViewportSize({ width: metrics.width, height: vpHeight });

    const parsed = path.parse(resolvedOut);
    const files: string[] = [];
    for (let i = 0; i < slices.length; i += 1) {
      const slice = slices[i];
      const partPath = path.join(parsed.dir, `${parsed.name}-part${i + 1}${parsed.ext || '.png'}`);
      const actualY = await page.evaluate(
        (targetY) =>
          new Promise<number>((resolve) => {
            window.scrollTo(0, targetY);
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(Math.round(window.scrollY))));
          }),
        slice.y,
      );
      const clipY = Math.max(0, Math.min(vpHeight - 1, slice.y - actualY));
      const clipHeight = Math.max(1, Math.min(slice.height, vpHeight - clipY));
      await page.screenshot({
        path: partPath,
        clip: { x: 0, y: clipY, width: metrics.width, height: clipHeight },
        type: 'png',
        animations: 'disabled',
        timeout: 60000,
      });
      files.push(partPath);
    }
    return { files, width: metrics.width, totalHeight: metrics.height, sliced: true };
  } finally {
    await browser.close();
  }
}

export async function exportToPdf(
  session: UnifiedSession,
  outputPath: string,
  options?: PdfExportOptions,
): Promise<void> {
  const engine = options?.engine ?? 'playwright';
  if (engine === 'pandoc') {
    const markdown = exportToMarkdown(session, {
      redacted: options?.redacted,
      redactionCount: options?.redactionCount,
    });
    exportToPdfViaPandoc(markdown, outputPath, { pandocPath: options?.pandocPath });
    return;
  }
  const html = exportToHtml(session, {
    redacted: options?.redacted,
    redactionCount: options?.redactionCount,
    expandReasoning: options?.expandReasoning ?? false,
    expandTools: options?.expandTools ?? false,
    embedMedia: options?.embedMedia ?? false,
  });
  await renderWithPlaywright(html, 'pdf', outputPath, {
    browserPath: options?.browserPath,
    width: options?.width,
  });
}

export async function exportToScreenshot(
  session: UnifiedSession,
  outputPath: string,
  options?: ScreenshotExportOptions,
): Promise<ScreenshotResult> {
  const html = exportToHtml(session, {
    redacted: options?.redacted,
    redactionCount: options?.redactionCount,
    expandReasoning: options?.expandReasoning ?? false,
    expandTools: options?.expandTools ?? false,
    embedMedia: options?.embedMedia ?? false,
  });
  return renderWithPlaywright(html, 'png', outputPath, {
    browserPath: options?.browserPath,
    width: options?.width,
    maxSliceHeight: options?.maxSliceHeight,
  });
}
