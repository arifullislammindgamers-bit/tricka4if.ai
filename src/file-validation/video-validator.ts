import { SafeDetectedMime } from './types';
import { hasBytesAt, readBigUint64BE, readUint32BE } from './mime-detection';

const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'dash',
  'msdh',
  'msix',
]);

const MOV_BRANDS = new Set(['qt  ', 'mqt ']);
const MAX_CONTAINER_BOXES = 10_000;

export function validateIsoBmffContainer(
  bytes: Uint8Array
): { valid: boolean; detectedType: SafeDetectedMime | 'unknown'; reason?: string } {
  if (bytes.length < 16) {
    return { valid: false, detectedType: 'unknown', reason: 'ISO BMFF container too small' };
  }

  let offset = 0;
  let boxCount = 0;
  let detectedType: SafeDetectedMime | 'unknown' = 'unknown';
  let sawFtyp = false;

  while (offset < bytes.length) {
    boxCount += 1;
    if (boxCount > MAX_CONTAINER_BOXES) {
      return { valid: false, detectedType: 'unknown', reason: 'Too many boxes in container' };
    }

    if (bytes.length - offset < 8) {
      return { valid: false, detectedType: 'unknown', reason: 'Truncated box header' };
    }

    const size32 = readUint32BE(bytes, offset);
    const boxType = String.fromCharCode(
      bytes[offset + 4] ?? 0,
      bytes[offset + 5] ?? 0,
      bytes[offset + 6] ?? 0,
      bytes[offset + 7] ?? 0
    );

    if (!/^[A-Za-z0-9 _-]{4}$/.test(boxType)) {
      return { valid: false, detectedType: 'unknown', reason: 'Invalid box type identifier' };
    }

    let boxSize: bigint;
    let headerSize: number;

    if (size32 === 1) {
      // Extended 64-bit size
      if (bytes.length - offset < 16) {
        return { valid: false, detectedType: 'unknown', reason: 'Truncated 64-bit box size' };
      }
      boxSize = readBigUint64BE(bytes, offset + 8);
      headerSize = 16;
    } else if (size32 === 0) {
      // Box extends to end of file
      boxSize = BigInt(bytes.length - offset);
      headerSize = 8;
    } else {
      boxSize = BigInt(size32);
      headerSize = 8;
    }

    if (boxSize < BigInt(headerSize)) {
      return { valid: false, detectedType: 'unknown', reason: 'Box size smaller than header' };
    }

    const endOffset = BigInt(offset) + boxSize;
    if (endOffset > BigInt(bytes.length)) {
      return { valid: false, detectedType: 'unknown', reason: 'Box exceeds file length' };
    }

    if (offset === 0) {
      if (boxType !== 'ftyp') {
        return { valid: false, detectedType: 'unknown', reason: 'First box must be ftyp' };
      }
      if (boxSize < 16n || boxSize > 4096n) {
        return { valid: false, detectedType: 'unknown', reason: 'Invalid ftyp box size' };
      }

      const ftypEnd = Number(endOffset);
      const majorBrand = String.fromCharCode(
        bytes[8] ?? 0,
        bytes[9] ?? 0,
        bytes[10] ?? 0,
        bytes[11] ?? 0
      );

      if (MOV_BRANDS.has(majorBrand)) {
        detectedType = 'video/quicktime';
      } else if (MP4_BRANDS.has(majorBrand)) {
        detectedType = 'video/mp4';
      }

      // Check compatible brands starting at offset 16 in 4-byte steps
      for (let bPos = 16; bPos + 4 <= ftypEnd; bPos += 4) {
        const compat = String.fromCharCode(
          bytes[bPos] ?? 0,
          bytes[bPos + 1] ?? 0,
          bytes[bPos + 2] ?? 0,
          bytes[bPos + 3] ?? 0
        );
        if (detectedType === 'unknown') {
          if (MOV_BRANDS.has(compat)) detectedType = 'video/quicktime';
          else if (MP4_BRANDS.has(compat)) detectedType = 'video/mp4';
        }
      }

      if (detectedType === 'unknown') {
        return { valid: false, detectedType: 'unknown', reason: `Unsupported ftyp brand: ${majorBrand}` };
      }

      sawFtyp = true;
    }

    if (size32 === 0) {
      break;
    }

    offset = Number(endOffset);
  }

  if (!sawFtyp || detectedType === 'unknown') {
    return { valid: false, detectedType: 'unknown', reason: 'Invalid MP4/MOV ftyp structure' };
  }

  return { valid: true, detectedType };
}

function readEbmlVint(
  bytes: Uint8Array,
  offset: number
): { value: number; length: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset] ?? 0;
  if (first === 0) return null;

  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }

  if (length > 8 || offset + length > bytes.length) {
    return null;
  }

  let value = first & (mask - 1);
  for (let i = 1; i < length; i++) {
    value = value * 256 + (bytes[offset + i] ?? 0);
  }

  return { value, length };
}

/**
 * Validates EBML header, DocType element, and element boundaries for WebM and Matroska (MKV).
 */
export function validateEbmlContainer(
  bytes: Uint8Array
): { valid: boolean; detectedType: SafeDetectedMime | 'unknown'; reason?: string } {
  // EBML ID: 1A 45 DF A3
  if (!hasBytesAt(bytes, [0x1a, 0x45, 0xdf, 0xa3], 0) || bytes.length < 16) {
    return { valid: false, detectedType: 'unknown', reason: 'Missing EBML header signature' };
  }

  const ebmlSizeParsed = readEbmlVint(bytes, 4);
  if (!ebmlSizeParsed) {
    return { valid: false, detectedType: 'unknown', reason: 'Invalid EBML header size VINT' };
  }

  const ebmlBodyStart = 4 + ebmlSizeParsed.length;
  const ebmlBodyEnd = ebmlBodyStart + ebmlSizeParsed.value;

  if (ebmlBodyEnd > bytes.length) {
    return { valid: false, detectedType: 'unknown', reason: 'EBML header exceeds buffer length' };
  }

  // Parse sub-elements inside EBML header to find DocType (element ID 0x42 0x82)
  let docType: string | null = null;
  let cursor = ebmlBodyStart;

  while (cursor + 2 <= ebmlBodyEnd) {
    const idByte1 = bytes[cursor] ?? 0;
    const idByte2 = bytes[cursor + 1] ?? 0;
    const elemSize = readEbmlVint(bytes, cursor + 2);
    if (!elemSize) break;

    const valStart = cursor + 2 + elemSize.length;
    const valEnd = valStart + elemSize.value;
    if (valEnd > ebmlBodyEnd) {
      return { valid: false, detectedType: 'unknown', reason: 'EBML sub-element out of bounds' };
    }

    if (idByte1 === 0x42 && idByte2 === 0x82) {
      docType = String.fromCharCode(...bytes.subarray(valStart, valEnd)).replace(/\0+$/, '');
      break;
    }

    cursor = valEnd;
  }

  if (docType === 'webm') {
    return { valid: true, detectedType: 'video/webm' };
  }

  if (docType === 'matroska') {
    return { valid: true, detectedType: 'video/x-matroska' };
  }

  return {
    valid: false,
    detectedType: 'unknown',
    reason: `Unsupported or missing EBML DocType: ${docType ?? 'unknown'}`,
  };
}
