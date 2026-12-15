export type SafeDetectedMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/gif'
  | 'image/webp'
  | 'image/svg+xml'
  | 'application/pdf'
  | 'video/mp4'
  | 'video/quicktime'
  | 'video/webm'
  | 'video/x-matroska'
  | 'text/plain'
  | 'text/markdown'
  | 'text/csv'
  | 'application/json'
  | 'text/javascript'
  | 'text/typescript'
  | 'text/html'
  | 'text/css'
  | 'text/x-python';

export interface SvgSanitizerAdapter {
  sanitizeSvg(rawSvg: string): string;
}

export interface FileValidationOptions {
  filename: string;
  claimedMimeType?: string;
  svgSanitizer?: SvgSanitizerAdapter;
  maxBytesLimit?: number;
  maxProcessingMs?: number;
  maxImagePixels?: number;
}

export interface FileValidationResult {
  valid: boolean;
  detectedType: SafeDetectedMime | 'unknown';
  extensionValid: boolean;
  contentMatchesExtension: boolean;
  normalizedFilename: string;
  sanitizedSvg?: string;
  reason?: string;
}

export const SIZE_LIMITS = {
  DOCUMENT_BYTES: 15 * 1024 * 1024, // 15 MB
  VIDEO_BYTES: 50 * 1024 * 1024, // 50 MB
  SVG_BYTES: 2 * 1024 * 1024, // 2 MB
  TEXT_SCAN_BYTES: 1024 * 1024, // 1 MB
  DEFAULT_MAX_PIXELS: 40_000_000, // 40 MP
  DEFAULT_MAX_PROCESSING_MS: 5_000, // 5 seconds
} as const;
