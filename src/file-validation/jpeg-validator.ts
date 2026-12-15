import * as jpegJs from 'jpeg-js';

/**
 * Validates JPEG structure using jpeg-js frame/entropy decoding plus SOI and EOI checks.
 * Handles restart markers and byte stuffing properly via a maintained parser rather than regex.
 */
export function validateJpegStructure(
  bytes: Uint8Array,
  maxPixels: number
): { valid: boolean; reason?: string } {
  if (bytes.length < 4) {
    return { valid: false, reason: 'JPEG buffer is too short' };
  }

  // Start of Image (SOI): FF D8
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { valid: false, reason: 'Missing JPEG SOI marker' };
  }

  // End of Image (EOI): FF D9 near end of stream
  let foundEoi = false;
  for (let i = bytes.length - 2; i >= 2; i--) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
      foundEoi = true;
      break;
    }
  }
  if (!foundEoi) {
    return { valid: false, reason: 'Missing JPEG EOI marker' };
  }

  try {
    const decoded = jpegJs.decode(bytes, {
      useTArray: true,
      maxMemoryUsageInMB: 256,
      maxResolutionInMP: Math.max(1, Math.ceil(maxPixels / 1_000_000)),
    });

    if (!decoded || decoded.width <= 0 || decoded.height <= 0 || !decoded.data) {
      return { valid: false, reason: 'Failed to decode JPEG image structure' };
    }

    if (decoded.width * decoded.height > maxPixels) {
      return { valid: false, reason: 'JPEG pixel count exceeds limit' };
    }

    return { valid: true };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : 'Malformed JPEG stream';
    return { valid: false, reason: `Invalid JPEG structure: ${detail}` };
  }
}
