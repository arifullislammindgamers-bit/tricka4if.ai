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
  const allowed = EXTENSION_TO_MIMES[extension];
  return allowed ? allowed.includes(detectedType) : false;
}

export function normalizeSafeFilename(rawFilename: string): string {
  if (typeof rawFilename !== 'string' || rawFilename.length === 0) {
    return 'file.bin';
  }

  const withoutNulls = rawFilename.replace(/\0/g, '');
  const segments = withoutNulls.split(/[\\/]+/);
  const rawLastSegment = segments.length > 0 ? segments[segments.length - 1] : '';
  let base = typeof rawLastSegment === 'string' ? rawLastSegment : '';

  base = base.normalize('NFC');
  base = base.replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
  base = base.replace(/\.\.+/g, '_').replace(/^\.+/, '');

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
