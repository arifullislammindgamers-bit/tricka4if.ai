import {
  FileValidationOptions,
  FileValidationResult,
  SIZE_LIMITS,
} from './types';
import {
  doesContentMatchExtension,
  extractNormalizedExtension,
  isAllowedExtension,
  normalizeSafeFilename,
} from './filename-validator';
import { detectBinaryMagicType } from './mime-detection';
import { validatePngStructure } from './png-validator';
import { validateJpegStructure } from './jpeg-validator';
import { validateGifStructure } from './gif-validator';
import { validateWebpStructure } from './webp-validator';
import { validatePdfStructure } from './pdf-validator';
import { validateEbmlContainer, validateIsoBmffContainer } from './video-validator';
import { sanitizeAndValidateSvgBuffer } from './svg-sanitizer';
import { validateTextOrStructuredFile } from './text-validator';

function resolveEffectiveLimit(defaultLimit: number, overrideLimit?: number): number {
  if (overrideLimit === undefined) {
    return defaultLimit;
  }
  if (typeof overrideLimit !== 'number' || !Number.isFinite(overrideLimit) || overrideLimit <= 0) {
    return -1; // Signal invalid override
  }
  return Math.min(defaultLimit, Math.floor(overrideLimit));
}

export async function validateBackendFileBuffer(
  buffer: ArrayBuffer,
  options: FileValidationOptions
): Promise<FileValidationResult> {
  const normalizedFilename = normalizeSafeFilename(options.filename);
  const ext = extractNormalizedExtension(normalizedFilename);
  const extensionValid = isAllowedExtension(options.filename);
  const maxPixels =
    typeof options.maxImagePixels === 'number' &&
    Number.isFinite(options.maxImagePixels) &&
    options.maxImagePixels > 0
      ? Math.min(SIZE_LIMITS.DEFAULT_MAX_PIXELS, Math.floor(options.maxImagePixels))
      : SIZE_LIMITS.DEFAULT_MAX_PIXELS;

  const maxProcessingMs =
    typeof options.maxProcessingMs === 'number' &&
    Number.isFinite(options.maxProcessingMs) &&
    options.maxProcessingMs > 0
      ? Math.min(SIZE_LIMITS.DEFAULT_MAX_PROCESSING_MS, Math.floor(options.maxProcessingMs))
      : SIZE_LIMITS.DEFAULT_MAX_PROCESSING_MS;

  if (
    options.maxBytesLimit !== undefined &&
    (typeof options.maxBytesLimit !== 'number' ||
      !Number.isFinite(options.maxBytesLimit) ||
      options.maxBytesLimit <= 0)
  ) {
    return {
      valid: false,
      detectedType: 'unknown',
      extensionValid,
      contentMatchesExtension: false,
      normalizedFilename,
      reason: 'Invalid maxBytesLimit override',
    };
  }

  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) {
    return {
      valid: false,
      detectedType: 'unknown',
      extensionValid,
      contentMatchesExtension: false,
      normalizedFilename,
      reason: 'Empty file buffer',
    };
  }

  const bytes = new Uint8Array(buffer);
  const magicType = detectBinaryMagicType(bytes);

  // 1. SVG handling (must always use trusted sanitizer adapter, never raw)
  if (ext === '.svg') {
    const svgLimit = resolveEffectiveLimit(SIZE_LIMITS.SVG_BYTES, options.maxBytesLimit);
    if (svgLimit < 0 || bytes.byteLength > svgLimit) {
      return {
        valid: false,
        detectedType: 'image/svg+xml',
        extensionValid: true,
        contentMatchesExtension: true,
        normalizedFilename,
        reason: 'SVG exceeds allowed size limit',
      };
    }

    if (!options.svgSanitizer) {
      return {
        valid: false,
        detectedType: 'image/svg+xml',
        extensionValid: true,
        contentMatchesExtension: true,
        normalizedFilename,
        reason: 'SVG requires a trusted sanitizer adapter',
      };
    }

    const svgResult = sanitizeAndValidateSvgBuffer(bytes, options.svgSanitizer);
    if (!svgResult.valid || !svgResult.sanitizedSvg) {
      return {
        valid: false,
        detectedType: 'image/svg+xml',
        extensionValid: true,
        contentMatchesExtension: true,
        normalizedFilename,
        reason: svgResult.reason ?? 'SVG sanitization failed',
      };
    }

    return {
      valid: true,
      detectedType: 'image/svg+xml',
      extensionValid: true,
      contentMatchesExtension: true,
      normalizedFilename,
      sanitizedSvg: svgResult.sanitizedSvg,
    };
  }

  // 2. Binary media/document formats detected by actual content signature
  if (magicType === 'image/png') {
    const limit = resolveEffectiveLimit(SIZE_LIMITS.DOCUMENT_BYTES, options.maxBytesLimit);
    const matchesExt = doesContentMatchExtension('image/png', ext);
    if (limit < 0 || bytes.byteLength > limit) {
      return {
        valid: false,
        detectedType: 'image/png',
        extensionValid,
        contentMatchesExtension: matchesExt,
        normalizedFilename,
        reason: 'PNG exceeds size limit',
      };
    }
    const pngCheck = validatePngStructure(bytes, maxPixels);
    const ok = pngCheck.ok && matchesExt;
    return {
      valid: ok,
      detectedType: 'image/png',
      extensionValid,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : pngCheck.reason ?? 'PNG extension mismatch',
    };
  }

  if (magicType === 'image/jpeg') {
    const limit = resolveEffectiveLimit(SIZE_LIMITS.DOCUMENT_BYTES, options.maxBytesLimit);
    const matchesExt = doesContentMatchExtension('image/jpeg', ext);
    if (limit < 0 || bytes.byteLength > limit) {
      return {
        valid: false,
        detectedType: 'image/jpeg',
        extensionValid,
        contentMatchesExtension: matchesExt,
        normalizedFilename,
        reason: 'JPEG exceeds size limit',
      };
    }
    const jpegCheck = validateJpegStructure(bytes, maxPixels);
    const ok = jpegCheck.ok && matchesExt;
    return {
      valid: ok,
      detectedType: 'image/jpeg',
      extensionValid,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : jpegCheck.reason ?? 'JPEG extension mismatch',
    };
  }

  if (magicType === 'image/gif') {
    const limit = resolveEffectiveLimit(SIZE_LIMITS.DOCUMENT_BYTES, options.maxBytesLimit);
    const matchesExt = doesContentMatchExtension('image/gif', ext);
    if (limit < 0 || bytes.byteLength > limit) {
      return {
        valid: false,
        detectedType: 'image/gif',
        extensionValid,
        contentMatchesExtension: matchesExt,
        normalizedFilename,
        reason: 'GIF exceeds size limit',
      };
    }
    const gifCheck = validateGifStructure(bytes, maxPixels);
    const ok = gifCheck.ok && matchesExt;
    return {
      valid: ok,
      detectedType: 'image/gif',
      extensionValid,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : gifCheck.reason ?? 'GIF extension mismatch',
    };
  }

  if (magicType === 'image/webp') {
    const limit = resolveEffectiveLimit(SIZE_LIMITS.DOCUMENT_BYTES, options.maxBytesLimit);
    const matchesExt = doesContentMatchExtension('image/webp', ext);
    if (limit < 0 || bytes.byteLength > limit) {
      return {
        valid: false,
        detectedType: 'image/webp',
        extensionValid,
        contentMatchesExtension: matchesExt,
        normalizedFilename,
        reason: 'WebP exceeds size limit',
      };
    }
    const webpCheck = validateWebpStructure(bytes, maxPixels);
    const ok = webpCheck.ok && matchesExt;
    return {
      valid: ok,
      detectedType: 'image/webp',
      extensionValid,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : webpCheck.reason ?? 'WebP extension mismatch',
    };
  }

  if (magicType === 'application/pdf') {
    const limit = resolveEffectiveLimit(SIZE_LIMITS.DOCUMENT_BYTES, options.maxBytesLimit);
    const matchesExt = doesContentMatchExtension('application/pdf', ext);
    if (limit < 0 || bytes.byteLength > limit) {
      return {
        valid: false,
        detectedType: 'application/pdf',
        extensionValid,
        contentMatchesExtension: matchesExt,
        normalizedFilename,
        reason: 'PDF exceeds size limit',
      };
    }
    const pdfCheck = await validatePdfStructure(bytes, maxProcessingMs);
    const ok = pdfCheck.ok && matchesExt;
    return {
      valid: ok,
      detectedType: 'application/pdf',
      extensionValid,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : pdfCheck.reason ?? 'PDF extension mismatch',
    };
  }

  if (magicType === 'video/mp4' || magicType === 'video/quicktime') {
    const limit = resolveEffectiveLimit(SIZE_LIMITS.VIDEO_BYTES, options.maxBytesLimit);
    if (limit < 0 || bytes.byteLength > limit) {
      return {
        valid: false,
        detectedType: magicType,
        extensionValid,
        contentMatchesExtension: doesContentMatchExtension(magicType, ext),
        normalizedFilename,
        reason: 'Video exceeds size limit',
      };
    }
    const bmffCheck = validateIsoBmffContainer(bytes);
    const actualType = bmffCheck.valid ? bmffCheck.detectedType : magicType;
    const matchesExt =
      bmffCheck.valid && actualType !== 'unknown'
        ? doesContentMatchExtension(actualType, ext)
        : false;
    const ok = bmffCheck.valid && matchesExt;

    return {
      valid: ok,
      detectedType: actualType,
      extensionValid,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : bmffCheck.reason ?? 'Video extension mismatch',
    };
  }

  if (magicType === 'video/webm' || magicType === 'video/x-matroska') {
    const limit = resolveEffectiveLimit(SIZE_LIMITS.VIDEO_BYTES, options.maxBytesLimit);
    if (limit < 0 || bytes.byteLength > limit) {
      return {
        valid: false,
        detectedType: magicType,
        extensionValid,
        contentMatchesExtension: doesContentMatchExtension(magicType, ext),
        normalizedFilename,
        reason: 'Video exceeds size limit',
      };
    }
    const ebmlCheck = validateEbmlContainer(bytes);
    const actualType = ebmlCheck.valid ? ebmlCheck.detectedType : magicType;
    const matchesExt =
      ebmlCheck.valid && actualType !== 'unknown'
        ? doesContentMatchExtension(actualType, ext)
        : false;
    const ok = ebmlCheck.valid && matchesExt;

    return {
      valid: ok,
      detectedType: actualType,
      extensionValid,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : ebmlCheck.reason ?? 'EBML video extension mismatch',
    };
  }

  // 3. Text, JSON, CSV, and source code files
  if (extensionValid) {
    const docLimit = resolveEffectiveLimit(SIZE_LIMITS.DOCUMENT_BYTES, options.maxBytesLimit);
    if (docLimit < 0 || bytes.byteLength > docLimit) {
      return {
        valid: false,
        detectedType: 'unknown',
        extensionValid: true,
        contentMatchesExtension: false,
        normalizedFilename,
        reason: 'Text/document file exceeds size limit',
      };
    }

    const textCheck = validateTextOrStructuredFile(bytes, ext, SIZE_LIMITS.TEXT_SCAN_BYTES);
    const matchesExt =
      textCheck.valid && textCheck.detectedType !== 'unknown'
        ? doesContentMatchExtension(textCheck.detectedType, ext)
        : false;
    const ok = textCheck.valid && matchesExt;

    return {
      valid: ok,
      detectedType: textCheck.detectedType,
      extensionValid: true,
      contentMatchesExtension: matchesExt,
      normalizedFilename,
      reason: ok ? undefined : textCheck.reason ?? 'Text content extension mismatch',
    };
  }

  return {
    valid: false,
    detectedType: 'unknown',
    extensionValid: false,
    contentMatchesExtension: false,
    normalizedFilename,
    reason: 'Unsupported file type or unverified binary signature',
  };
}
