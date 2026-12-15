import { randomUUID } from 'node:crypto';
import { SafeDetectedMime } from './types';

export const EXTENSION_TO_MIMES: Record<string, readonly SafeDetectedMime[]> = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.gif': ['image/gif'],
  '.webp': ['image/webp'],
  '.svg': ['image/svg+xml'],
  '.pdf': ['application/pdf'],
  '.mp4': ['video/mp4'],
  '.mov': ['video/quicktime'],
  '.webm': ['video/webm'],
  '.mkv': ['video/x-matroska'],
  '.txt': ['text/plain'],
  '.md': ['text/markdown', 'text/plain'],
  '.csv': ['text/csv', 'text/plain'],
  '.json': ['application/json', 'text/plain'],
  '.js': ['text/javascript', 'text/plain'],
  '.jsx': ['text/javascript', 'text/plain'],
  '.ts': ['text/typescript', 'text/plain'],
  '.tsx': ['text/typescript', 'text/plain'],
  '.py': ['text/x-python', 'text/plain'],
  '.html': ['text/html', 'text/plain'],
  '.css': ['text/css', 'text/plain'],
};

const MAX_FILENAME_LENGTH = 128;

export function extractNormalizedExtension(filename: string): string {
  const cleaned = filename.toLowerCase().trim();
  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === cleaned.length - 1) {
    return '';
  }
  const ext = cleaned.slice(lastDot);
  return Object.prototype.hasOwnProperty.call(EXTENSION_TO_MIMES, ext) ? ext : '';
}

export function isAllowedExtension(filename: string): boolean {
  return extractNormalizedExtension(filename).length > 0;
}

export function doesContentMatchExtension(
  detectedType: SafeDetectedMime,
  extension: string
): boolean {
  if (!extension || !Object.prototype.hasOwnProperty.call(EXTENSION_TO_MIMES, extension)) {
    return false;
  }
  return EXTENSION_TO_MIMES[extension].includes(detectedType);
}

/**
 * Normalizes a client-supplied filename for display/metadata only.
 * Never use this directly as an un-keyed storage path; pair with generateServerStorageId().
 */
export function normalizeSafeFilename(rawFilename: string): string {
  if (typeof rawFilename !== 'string' || rawFilename.length === 0) {
    return 'file.bin';
  }

  // Strip null bytes and split on both Windows (\) and POSIX (/) separators
  const withoutNulls = rawFilename.replace(/\0/g, '');
  const segments = withoutNulls.split(/[\\/]+/);
  let base = segments[segments.length - 1] ?? '';

  // Normalize Unicode to NFC to prevent homoglyph/combining anomalies
  base = base.normalize('NFC');

  // Remove ASCII control chars (0x00-0x1F, 0x7F) and Unicode C1 control chars (0x80-0x9F)
  base = base.replace(/[\u0000-\u001F\u007F-\u009F]/g, '');

  // Neutralize traversal tokens and leading dots
  base = base.replace(/\.\.+/g, '_').replace(/^\.+/, '');

  // Extract valid extension if present
  const lower = base.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  let ext = '';
  let stem = base;

  if (dotIdx > 0) {
    const candidateExt = lower.slice(dotIdx);
    if (Object.prototype.hasOwnProperty.call(EXTENSION_TO_MIMES, candidateExt)) {
      ext = candidateExt;
      stem = base.slice(0, dotIdx);
    }
  }

  // Keep safe characters in stem
  stem = stem
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (!stem) {
    stem = 'upload';
  }

  const maxStemLen = Math.max(1, MAX_FILENAME_LENGTH - ext.length);
  if (stem.length > maxStemLen) {
    stem = stem.slice(0, maxStemLen).replace(/[._-]+$/g, '') || 'upload';
  }

  return `${stem}${ext}`;
}

export function generateServerStorageId(extension: string): string {
  const safeExt =
    extension && Object.prototype.hasOwnProperty.call(EXTENSION_TO_MIMES, extension)
      ? extension
      : '.bin';
  return `${randomUUID()}${safeExt}`;
}
