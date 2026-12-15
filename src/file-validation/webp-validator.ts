import { hasBytesAt, readUint32LE } from './mime-detection';

const MAX_WEBP_CHUNKS = 10_000;

export function validateWebpStructure(
  bytes: Uint8Array,
  maxPixels: number
): { valid: boolean; reason?: string } {
  // Minimum RIFF (4) + size (4) + WEBP (4) + chunk header (8) = 20 bytes
  if (bytes.length < 20) {
    return { valid: false, reason: 'WebP file is truncated' };
  }

  if (!hasBytesAt(bytes, [0x52, 0x49, 0x46, 0x46], 0)) {
    return { valid: false, reason: 'Missing RIFF signature in WebP' };
  }

  const declaredRiffSize = readUint32LE(bytes, 4);
  if (declaredRiffSize + 8 !== bytes.length) {
    return { valid: false, reason: 'RIFF size does not match actual WebP payload size' };
  }

  if (!hasBytesAt(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { valid: false, reason: 'Missing WEBP signature' };
  }

  let offset = 12;
  let chunkCount = 0;
  let sawValidImageChunk = false;

  while (offset < bytes.length) {
    chunkCount += 1;
    if (chunkCount > MAX_WEBP_CHUNKS) {
      return { valid: false, reason: 'WebP exceeds maximum chunk count' };
    }

    if (bytes.length - offset < 8) {
      return { valid: false, reason: 'Truncated WebP chunk header' };
    }

    const fourCC = String.fromCharCode(
      bytes[offset] ?? 0,
      bytes[offset + 1] ?? 0,
      bytes[offset + 2] ?? 0,
      bytes[offset + 3] ?? 0
    );

    const chunkDataSize = readUint32LE(bytes, offset + 4);
    const dataStart = offset + 8;

    if (chunkDataSize > bytes.length - dataStart) {
      return { valid: false, reason: `WebP chunk "${fourCC}" exceeds file boundaries` };
    }

    if (fourCC === 'VP8X') {
      if (chunkDataSize !== 10) {
        return { valid: false, reason: 'Invalid VP8X chunk size' };
      }
      const canvasWidthMinusOne =
        (bytes[dataStart + 4] ?? 0) |
        ((bytes[dataStart + 5] ?? 0) << 8) |
        ((bytes[dataStart + 6] ?? 0) << 16);
      const canvasHeightMinusOne =
        (bytes[dataStart + 7] ?? 0) |
        ((bytes[dataStart + 8] ?? 0) << 8) |
        ((bytes[dataStart + 9] ?? 0) << 16);

      const width = canvasWidthMinusOne + 1;
      const height = canvasHeightMinusOne + 1;
      if (width <= 0 || height <= 0 || width * height > maxPixels) {
        return { valid: false, reason: 'Invalid or oversized VP8X dimensions' };
      }
    }

    if (fourCC === 'VP8 ' || fourCC === 'VP8L' || fourCC === 'VP8X') {
      sawValidImageChunk = true;
    }

    // RIFF chunks are padded to an even byte boundary
    const paddedSize = chunkDataSize + (chunkDataSize % 2);
    const nextOffset = dataStart + paddedSize;

    if (nextOffset > bytes.length || nextOffset <= offset) {
      return { valid: false, reason: 'Invalid WebP chunk alignment or overflow' };
    }

    offset = nextOffset;
  }

  if (offset !== bytes.length || !sawValidImageChunk) {
    return { valid: false, reason: 'Malformed or incomplete WebP chunks' };
  }

  return { valid: true };
}
