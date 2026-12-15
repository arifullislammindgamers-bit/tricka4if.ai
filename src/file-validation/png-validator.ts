import { readUint32BE } from './mime-detection';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const MAX_PNG_CHUNKS = 50_000;

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n >>> 0;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : (c >>> 1) >>> 0;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function calculatePngCrc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    const byteVal = bytes[i] ?? 0;
    const tblIdx = (crc ^ byteVal) & 0xff;
    crc = ((CRC32_TABLE[tblIdx] ?? 0) ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function validatePngStructure(
  bytes: Uint8Array,
  maxPixels: number
): { valid: boolean; reason?: string } {
  // Minimum valid PNG is 8-byte signature + IHDR (25 bytes) + IEND (12 bytes) = 45 bytes
  if (bytes.length < 45) {
    return { valid: false, reason: 'PNG file is truncated or too small' };
  }

  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return { valid: false, reason: 'Invalid PNG signature' };
    }
  }

  let offset = 8;
  let chunkCount = 0;
  let sawIhdr = false;
  let sawIend = false;

  while (offset < bytes.length) {
    chunkCount += 1;
    if (chunkCount > MAX_PNG_CHUNKS) {
      return { valid: false, reason: 'PNG exceeds maximum allowed chunk count' };
    }

    // Need at least 4 bytes length + 4 bytes type + 4 bytes CRC = 12 bytes
    if (bytes.length - offset < 12) {
      return { valid: false, reason: 'Truncated PNG chunk header' };
    }

    const chunkLength = readUint32BE(bytes, offset);
    const typeStart = offset + 4;
    const dataStart = offset + 8;

    // Prevent integer overflow when adding chunkLength and 12 bytes overhead
    const remainingAfterHeader = bytes.length - dataStart;
    if (chunkLength > remainingAfterHeader - 4) {
      return { valid: false, reason: 'PNG chunk length exceeds file bounds' };
    }

    const dataEnd = dataStart + chunkLength;
    const crcOffset = dataEnd;
    const nextOffset = crcOffset + 4;

    if (nextOffset > bytes.length || nextOffset <= offset) {
      return { valid: false, reason: 'Invalid PNG chunk boundary offset' };
    }

    const chunkType = String.fromCharCode(
      bytes[typeStart] ?? 0,
      bytes[typeStart + 1] ?? 0,
      bytes[typeStart + 2] ?? 0,
      bytes[typeStart + 3] ?? 0
    );

    if (!/^[A-Za-z]{4}$/.test(chunkType)) {
      return { valid: false, reason: 'Invalid PNG chunk type characters' };
    }

    // CRC32 covers chunk type (4 bytes) + chunk data (chunkLength bytes)
    const computedCrc = calculatePngCrc32(bytes, typeStart, dataEnd);
    const declaredCrc = readUint32BE(bytes, crcOffset);

    if (computedCrc !== declaredCrc) {
      return { valid: false, reason: `PNG CRC32 mismatch in chunk "${chunkType}"` };
    }

    if (offset === 8) {
      if (chunkType !== 'IHDR' || chunkLength !== 13) {
        return { valid: false, reason: 'First PNG chunk must be a 13-byte IHDR' };
      }

      const width = readUint32BE(bytes, dataStart);
      const height = readUint32BE(bytes, dataStart + 4);
      const bitDepth = bytes[dataStart + 8] ?? 0;
      const colorType = bytes[dataStart + 9] ?? 255;

      if (width === 0 || height === 0 || width > 65535 || height > 65535) {
        return { valid: false, reason: 'Invalid PNG dimensions' };
      }

      if (width * height > maxPixels) {
        return { valid: false, reason: 'PNG pixel count exceeds limit' };
      }

      const validBitDepths = new Set([1, 2, 4, 8, 16]);
      const validColorTypes = new Set([0, 2, 3, 4, 6]);
      if (!validBitDepths.has(bitDepth) || !validColorTypes.has(colorType)) {
        return { valid: false, reason: 'Invalid PNG bit depth or color type' };
      }

      sawIhdr = true;
    } else if (chunkType === 'IHDR') {
      return { valid: false, reason: 'Duplicate IHDR chunk in PNG' };
    }

    if (chunkType === 'IEND') {
      if (chunkLength !== 0) {
        return { valid: false, reason: 'PNG IEND chunk must have zero length' };
      }
      if (nextOffset !== bytes.length) {
        return { valid: false, reason: 'Unexpected trailing data after PNG IEND' };
      }
      sawIend = true;
      break;
    }

    offset = nextOffset;
  }

  if (!sawIhdr) {
    return { valid: false, reason: 'Missing PNG IHDR chunk' };
  }

  if (!sawIend) {
    return { valid: false, reason: 'Missing PNG IEND chunk' };
  }

  return { valid: true };
}
