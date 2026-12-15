import Papa from 'papaparse';
import { SafeDetectedMime } from './types';

const MAX_CSV_ROWS = 50_000;
const MAX_CSV_COLUMNS = 500;
const MAX_CSV_FIELD_CHARS = 32_768;

function decodeStrictUtf8(bytes: Uint8Array): { text?: string; reason?: string } {
  // Reject NUL bytes and non-whitespace ASCII control chars (0x01-0x08, 0x0B-0x0C, 0x0E-0x1F, 0x7F)
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    if (b === 0x00) {
      return { reason: 'File contains null byte' };
    }
    if ((b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) || b === 0x7f) {
      return { reason: 'File contains disallowed binary control character' };
    }
  }

  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: decoded };
  } catch {
    return { reason: 'Invalid UTF-8 encoding' };
  }
}

export function validateTextOrStructuredFile(
  bytes: Uint8Array,
  extension: string,
  maxTextScanBytes: number
): { valid: boolean; detectedType: SafeDetectedMime | 'unknown'; reason?: string } {
  if (bytes.byteLength > maxTextScanBytes) {
    return {
      valid: false,
      detectedType: 'unknown',
      reason: 'Text content exceeds maximum scan limit',
    };
  }

  const decodedResult = decodeStrictUtf8(bytes);
  if (!decodedResult.text && decodedResult.reason) {
    return {
      valid: false,
      detectedType: 'unknown',
      reason: decodedResult.reason,
    };
  }

  const text = decodedResult.text ?? '';

  if (extension === '.json') {
    try {
      JSON.parse(text);
      return { valid: true, detectedType: 'application/json' };
    } catch {
      return { valid: false, detectedType: 'unknown', reason: 'Malformed JSON content' };
    }
  }

  if (extension === '.csv') {
    const parsed = Papa.parse<string[]>(text, {
      header: false,
      skipEmptyLines: false,
    });

    if (parsed.errors && parsed.errors.length > 0) {
      const firstErr = parsed.errors[0];
      return {
        valid: false,
        detectedType: 'unknown',
        reason: `CSV parse error: ${firstErr?.message ?? 'Invalid CSV'}`,
      };
    }

    const rows = parsed.data;
    if (!Array.isArray(rows) || rows.length === 0) {
      return { valid: false, detectedType: 'unknown', reason: 'Empty CSV data' };
    }

    if (rows.length > MAX_CSV_ROWS) {
      return { valid: false, detectedType: 'unknown', reason: 'CSV exceeds maximum row limit' };
    }

    for (const row of rows) {
      if (!Array.isArray(row)) {
        return { valid: false, detectedType: 'unknown', reason: 'Malformed CSV row' };
      }
      if (row.length > MAX_CSV_COLUMNS) {
        return { valid: false, detectedType: 'unknown', reason: 'CSV exceeds maximum column limit' };
      }
      for (const cell of row) {
        if (typeof cell === 'string' && cell.length > MAX_CSV_FIELD_CHARS) {
          return { valid: false, detectedType: 'unknown', reason: 'CSV field exceeds maximum length' };
        }
      }
    }

    return { valid: true, detectedType: 'text/csv' };
  }

  const extToMimeMap: Record<string, SafeDetectedMime> = {
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.js': 'text/javascript',
    '.jsx': 'text/javascript',
    '.ts': 'text/typescript',
    '.tsx': 'text/typescript',
    '.py': 'text/x-python',
    '.html': 'text/html',
    '.css': 'text/css',
  };

  return {
    valid: true,
    detectedType: extToMimeMap[extension] ?? 'text/plain',
  };
}
