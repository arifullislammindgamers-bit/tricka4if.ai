import { SafeDetectedMime } from './types';

export function hasBytesAt(
  bytes: Uint8Array,
  signature: readonly number[],
  offset = 0
): boolean {
  if (offset < 0 || signature.length === 0) return false;
  if (offset > bytes.length || signature.length > bytes.length - offset) {
    return false;
  }
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

export function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) * 0x1000000) +
      (((bytes[offset + 1] ?? 0) << 16) >>> 0) +
      (((bytes[offset + 2] ?? 0) << 8) >>> 0) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

export function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset + 3] ?? 0) * 0x1000000) +
      (((bytes[offset + 2] ?? 0) << 16) >>> 0) +
      (((bytes[offset + 1] ?? 0) << 8) >>> 0) +
      (bytes[offset] ?? 0)) >>>
    0
  );
}

export function readBigUint64BE(bytes: Uint8Array, offset: number): bigint {
  const high = BigInt(readUint32BE(bytes, offset));
  const low = BigInt(readUint32BE(bytes, offset + 4));
  return (high << 32n) | low;
}

export function detectBinaryMagicType(bytes: Uint8Array): SafeDetectedMime | 'unknown' {
  if (bytes.length === 0) return 'unknown';

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (hasBytesAt(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (hasBytesAt(bytes, [0xff, 0xd8, 0xff], 0)) {
    return 'image/jpeg';
  }

  // GIF87a / GIF89a
  if (
    hasBytesAt(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], 0) ||
    hasBytesAt(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0)
  ) {
    return 'image/gif';
  }

  // WebP: RIFF....WEBP
  if (
    hasBytesAt(bytes, [0x52, 0x49, 0x46, 0x46], 0) &&
    hasBytesAt(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (hasBytesAt(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d], 0)) {
    return 'application/pdf';
  }

  // ISO BMFF (MP4 / QuickTime MOV): ftyp at offset 4
  if (bytes.length >= 12 && hasBytesAt(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    const brand = String.fromCharCode(
      bytes[8] ?? 0,
      bytes[9] ?? 0,
      bytes[10] ?? 0,
      bytes[11] ?? 0
    );
    if (brand === 'qt  ' || brand === 'mqt ') {
      return 'video/quicktime';
    }
    return 'video/mp4';
  }

  // EBML Header (WebM / Matroska MKV): 1A 45 DF A3
  if (bytes.length >= 4 && hasBytesAt(bytes, [0x1a, 0x45, 0xdf, 0xa3], 0)) {
    const scanLen = Math.min(bytes.length, 512);
    const asciiWindow = String.fromCharCode(...bytes.subarray(0, scanLen));
    if (asciiWindow.includes('matroska')) {
      return 'video/x-matroska';
    }
    return 'video/webm';
  }

  return 'unknown';
}
