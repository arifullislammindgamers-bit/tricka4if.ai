const MAX_GIF_BLOCKS = 100_000;

export function validateGifStructure(
  bytes: Uint8Array,
  maxPixels: number
): { valid: boolean; reason?: string } {
  // Header (6) + Logical Screen Descriptor (7) + Trailer (1) = 14 bytes minimum
  if (bytes.length < 14) {
    return { valid: false, reason: 'GIF file is truncated' };
  }

  const header = String.fromCharCode(
    bytes[0] ?? 0,
    bytes[1] ?? 0,
    bytes[2] ?? 0,
    bytes[3] ?? 0,
    bytes[4] ?? 0,
    bytes[5] ?? 0
  );

  if (header !== 'GIF87a' && header !== 'GIF89a') {
    return { valid: false, reason: 'Invalid GIF version header' };
  }

  const canvasWidth = (bytes[6] ?? 0) | ((bytes[7] ?? 0) << 8);
  const canvasHeight = (bytes[8] ?? 0) | ((bytes[9] ?? 0) << 8);

  if (canvasWidth === 0 || canvasHeight === 0) {
    return { valid: false, reason: 'Invalid GIF logical screen dimensions' };
  }

  if (canvasWidth * canvasHeight > maxPixels) {
    return { valid: false, reason: 'GIF pixel dimensions exceed limit' };
  }

  const packedFields = bytes[10] ?? 0;
  const hasGlobalColorTable = (packedFields & 0x80) !== 0;
  const gctSize = hasGlobalColorTable ? 3 * (1 << ((packedFields & 0x07) + 1)) : 0;

  let pos = 13 + gctSize;
  if (pos >= bytes.length) {
    return { valid: false, reason: 'GIF truncated after header/global color table' };
  }

  let blockCount = 0;
  let sawTrailer = false;

  const consumeSubBlocks = (): boolean => {
    while (pos < bytes.length) {
      blockCount += 1;
      if (blockCount > MAX_GIF_BLOCKS) return false;

      const subBlockSize = bytes[pos] ?? 0;
      pos += 1;
      if (subBlockSize === 0) {
        return true; // Block terminator
      }
      if (pos + subBlockSize > bytes.length) {
        return false;
      }
      pos += subBlockSize;
    }
    return false;
  };

  while (pos < bytes.length) {
    blockCount += 1;
    if (blockCount > MAX_GIF_BLOCKS) {
      return { valid: false, reason: 'GIF exceeds maximum block count' };
    }

    const introducer = bytes[pos] ?? 0;

    // Trailer (0x3B)
    if (introducer === 0x3b) {
      sawTrailer = true;
      pos += 1;
      break;
    }

    // Image Descriptor (0x2C)
    if (introducer === 0x2c) {
      if (pos + 10 > bytes.length) {
        return { valid: false, reason: 'Truncated GIF image descriptor' };
      }
      const imgWidth = (bytes[pos + 5] ?? 0) | ((bytes[pos + 6] ?? 0) << 8);
      const imgHeight = (bytes[pos + 7] ?? 0) | ((bytes[pos + 8] ?? 0) << 8);
      if (imgWidth === 0 || imgHeight === 0 || imgWidth * imgHeight > maxPixels) {
        return { valid: false, reason: 'Invalid GIF image frame dimensions' };
      }

      const localPacked = bytes[pos + 9] ?? 0;
      const hasLocalColorTable = (localPacked & 0x80) !== 0;
      const lctSize = hasLocalColorTable ? 3 * (1 << ((localPacked & 0x07) + 1)) : 0;

      pos += 10 + lctSize;
      if (pos >= bytes.length) {
        return { valid: false, reason: 'Truncated GIF local color table or LZW minimum code size' };
      }

      // LZW minimum code size byte
      pos += 1;
      if (!consumeSubBlocks()) {
        return { valid: false, reason: 'Malformed GIF image data sub-blocks' };
      }
      continue;
    }

    // Extension Introducer (0x21)
    if (introducer === 0x21) {
      if (pos + 2 >= bytes.length) {
        return { valid: false, reason: 'Truncated GIF extension header' };
      }
      pos += 2; // Skip 0x21 and extension label
      if (!consumeSubBlocks()) {
        return { valid: false, reason: 'Malformed GIF extension sub-blocks' };
      }
      continue;
    }

    return { valid: false, reason: `Unexpected GIF block introducer: 0x${introducer.toString(16)}` };
  }

  if (!sawTrailer) {
    return { valid: false, reason: 'Missing GIF trailer byte (0x3B)' };
  }

  if (pos !== bytes.length) {
    return { valid: false, reason: 'Unexpected trailing data after GIF trailer' };
  }

  return { valid: true };
}
