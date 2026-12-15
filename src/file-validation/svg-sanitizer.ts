import DOMPurify from 'isomorphic-dompurify';
import { SvgSanitizerAdapter } from './types';

const ALLOWED_SVG_TAGS = [
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'polygon',
  'polyline',
  'line',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'clippath',
  'mask',
  'title',
  'desc',
  'text',
  'tspan',
];

const ALLOWED_SVG_ATTRS = [
  'viewbox',
  'width',
  'height',
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'd',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'points',
  'transform',
  'id',
  'offset',
  'stop-color',
  'stop-opacity',
  'xmlns',
];

export const defaultDomPurifySvgSanitizer: SvgSanitizerAdapter = {
  sanitizeSvg(rawSvg: string): string {
    const cleaned = DOMPurify.sanitize(rawSvg, {
      ALLOWED_TAGS: ALLOWED_SVG_TAGS,
      ALLOWED_ATTR: ALLOWED_SVG_ATTRS,
      FORBID_TAGS: ['script', 'foreignobject', 'iframe', 'object', 'embed', 'style', 'link', 'meta'],
      FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'href', 'xlink:href'],
      ALLOW_DATA_ATTR: false,
      RETURN_TRUSTED_TYPE: false,
    });

    const output = typeof cleaned === 'string' ? cleaned.trim() : '';
    if (!output || !output.toLowerCase().includes('<svg')) {
      throw new Error('Sanitized SVG output is empty or missing <svg> root');
    }

    return output;
  },
};

export function sanitizeAndValidateSvgBuffer(
  bytes: Uint8Array,
  sanitizer: SvgSanitizerAdapter
): { valid: boolean; sanitizedSvg?: string; reason?: string } {
  let rawText: string;
  try {
    rawText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { valid: false, reason: 'SVG is not valid UTF-8' };
  }

  if (rawText.includes('\0')) {
    return { valid: false, reason: 'SVG contains null bytes' };
  }

  try {
    const sanitized = sanitizer.sanitizeSvg(rawText);
    if (!sanitized || sanitized.trim().length === 0) {
      return { valid: false, reason: 'SVG sanitizer returned empty output' };
    }

    // Reject if dangerous constructs survive
    if (
      /<script[\s>]/i.test(sanitized) ||
      /<foreignobject[\s>]/i.test(sanitized) ||
      /\son[a-z]+\s*=/i.test(sanitized) ||
      /javascript:/i.test(sanitized)
    ) {
      return { valid: false, reason: 'Unsafe SVG content detected after sanitization' };
    }

    return { valid: true, sanitizedSvg: sanitized };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'SVG sanitization failed';
    return { valid: false, reason: msg };
  }
}
