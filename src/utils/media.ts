import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './fs.js';

export const MAX_INLINE_IMAGE_BYTES = 10 * 1024 * 1024;

const EMBEDDABLE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export interface MediaItem {
  mimeType?: string;
  uri?: string;
}

export interface ResolvedMedia {
  mimeType?: string;
  displayName: string;
  embeddedDataUri?: string;
  status: 'reference' | 'embedded' | 'non-image' | 'missing' | 'too-large' | 'unreadable';
  reason?: string;
}

export function resolveMediaPath(uri?: string): string | undefined {
  if (!uri?.trim()) return undefined;
  const trimmed = uri.trim();
  if (trimmed.startsWith('file://')) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return undefined;
    }
  }
  if (/^[a-zA-Z]+:\/\//.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function getMediaDisplayName(uri?: string): string {
  if (!uri?.trim()) return 'attachment';
  const resolved = resolveMediaPath(uri);
  const raw = resolved ?? uri;
  const base = path.basename(raw);
  return base || 'attachment';
}

function normalizeMime(mimeType?: string, resolvedPath?: string): string | undefined {
  const lower = mimeType?.trim().toLowerCase();
  if (lower) return lower;
  if (resolvedPath) {
    return EXT_TO_MIME[path.extname(resolvedPath).toLowerCase()];
  }
  return undefined;
}

export function resolveMediaAttachments(
  rawMedia: unknown,
  embed: boolean,
): { items: ResolvedMedia[]; warnings: string[] } {
  if (!Array.isArray(rawMedia) || rawMedia.length === 0) {
    return { items: [], warnings: [] };
  }

  const items: ResolvedMedia[] = [];
  const warnings: string[] = [];

  for (const entry of rawMedia) {
    const rec: MediaItem = isRecord(entry)
      ? {
          mimeType: typeof entry.mimeType === 'string' ? entry.mimeType : undefined,
          uri: typeof entry.uri === 'string' ? entry.uri : undefined,
        }
      : { uri: String(entry) };

    const resolvedPath = resolveMediaPath(rec.uri);
    const displayName = getMediaDisplayName(rec.uri);
    const mime = normalizeMime(rec.mimeType, resolvedPath);

    if (!embed) {
      items.push({ mimeType: mime, displayName, status: 'reference' });
      continue;
    }

    if (!resolvedPath) {
      const reason = 'unsupported or missing local path URI';
      items.push({ mimeType: mime, displayName, status: 'missing', reason });
      warnings.push(`Attachment "${displayName}" was not embedded: ${reason}.`);
      continue;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolvedPath);
      if (!stat.isFile()) {
        const reason = 'path is not a regular file';
        items.push({ mimeType: mime, displayName, status: 'missing', reason });
        warnings.push(`Attachment "${displayName}" was not embedded: ${reason}.`);
        continue;
      }
    } catch {
      const reason = 'file not found or inaccessible';
      items.push({ mimeType: mime, displayName, status: 'missing', reason });
      warnings.push(`Attachment "${displayName}" was not embedded: ${reason}.`);
      continue;
    }

    if (!mime || !EMBEDDABLE_IMAGE_MIMES.has(mime)) {
      const kb = Math.max(1, Math.round(stat.size / 1024));
      const label = mime ?? 'unknown type';
      const reason = `non-image attachment (${label}, ${kb} KB) cannot be inlined`;
      items.push({ mimeType: mime, displayName, status: 'non-image', reason });
      warnings.push(`Attachment "${displayName}" was not embedded: ${reason}.`);
      continue;
    }

    if (stat.size > MAX_INLINE_IMAGE_BYTES) {
      const mb = (stat.size / (1024 * 1024)).toFixed(1);
      const reason = `image (${mb} MB) exceeds 10 MB inline limit`;
      items.push({ mimeType: mime, displayName, status: 'too-large', reason });
      warnings.push(`Attachment "${displayName}" was not embedded: ${reason}.`);
      continue;
    }

    try {
      const buf = fs.readFileSync(resolvedPath);
      items.push({
        mimeType: mime,
        displayName,
        embeddedDataUri: `data:${mime};base64,${buf.toString('base64')}`,
        status: 'embedded',
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      items.push({ mimeType: mime, displayName, status: 'unreadable', reason });
      warnings.push(`Attachment "${displayName}" could not be read: ${reason}.`);
    }
  }

  return { items, warnings };
}
