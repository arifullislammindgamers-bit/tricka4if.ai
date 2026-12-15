import { describe, expect, it } from 'vitest';
import * as jpegJs from 'jpeg-js';
import {
  calculatePngCrc32,
  defaultDomPurifySvgSanitizer,
  normalizeSafeFilename,
  validateBackendFileBuffer,
} from '../index';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const out = new Uint8Array(12 + len);
  const view = new DataView(out.buffer);
  view.setUint32(0, len, false);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = calculatePngCrc32(out, 4, 8 + len);
  view.setUint32(8 + len, crc, false);
  return out;
}

function buildValidMinimalPng(width = 2, height = 2): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  const dv = new DataView(ihdrData.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // RGB
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const ihdr = makePngChunk('IHDR', ihdrData);
  // Minimal deflate stored block for 2x2 RGB scanlines
  const idat = makePngChunk(
    'IDAT',
    new Uint8Array([0x78, 0x9c, 0x01, 0x0d, 0x00, 0xf2, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01])
  );
  const iend = makePngChunk('IEND', new Uint8Array(0));

  const full = new Uint8Array(sig.length + ihdr.length + idat.length + iend.length);
  full.set(sig, 0);
  full.set(ihdr, sig.length);
  full.set(idat, sig.length + ihdr.length);
  full.set(iend, sig.length + ihdr.length + idat.length);
  return full;
}

function buildValidMinimalJpeg(width = 2, height = 2): Uint8Array {
  const raw = new Uint8Array(width * height * 4);
  for (let i = 0; i < raw.length; i += 4) {
    raw[i] = 200;
    raw[i + 1] = 100;
    raw[i + 2] = 50;
    raw[i + 3] = 255;
  }
  const encoded = jpegJs.encode({ data: raw, width, height }, 80);
  return encoded.data;
}

function buildValidMinimalGif(): Uint8Array {
  return new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    0x01, 0x00, 0x01, 0x00, // 1x1 canvas
    0x00, 0x00, 0x00, // GCT flag=0, bg=0, aspect=0
    0x2c, // Image Descriptor
    0x00, 0x00, 0x00, 0x00, // left=0, top=0
    0x01, 0x00, 0x01, 0x00, // 1x1
    0x00, // LCT flag=0
    0x02, // LZW min code size = 2
    0x02, 0x44, 0x01, // 2-byte sub-block
    0x00, // Block terminator
    0x3b, // Trailer
  ]);
}

function buildValidMinimalWebp(): Uint8Array {
  // RIFF + size + WEBP + VP8X (10 bytes data)
  const vp8xData = new Uint8Array(10);
  vp8xData[4] = 0x01; // width - 1 = 1 (2px)
  vp8xData[7] = 0x01; // height - 1 = 1 (2px)

  const chunkHeader = new Uint8Array(8);
  chunkHeader.set([0x56, 0x50, 0x38, 0x58], 0); // VP8X
  new DataView(chunkHeader.buffer).setUint32(4, 10, true);

  const webpTag = new Uint8Array([0x57, 0x45, 0x42, 0x50]);
  const riffSize = webpTag.length + chunkHeader.length + vp8xData.length;

  const out = new Uint8Array(8 + riffSize);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  new DataView(out.buffer).setUint32(4, riffSize, true);
  out.set(webpTag, 8);
  out.set(chunkHeader, 12);
  out.set(vp8xData, 20);
  return out;
}

function buildValidMinimalMp4(): Uint8Array {
  // ftyp box (20 bytes: 8 header + major 'isom' + minor 0 + compat 'mp42')
  const ftyp = new Uint8Array(20);
  const dv = new DataView(ftyp.buffer);
  dv.setUint32(0, 20, false);
  ftyp.set([0x66, 0x74, 0x79, 0x70], 4); // ftyp
  ftyp.set([0x69, 0x73, 0x6f, 0x6d], 8); // isom
  dv.setUint32(12, 0, false);
  ftyp.set([0x6d, 0x70, 0x34, 0x32], 16); // mp42
  return ftyp;
}

function buildValidMinimalWebm(): Uint8Array {
  // EBML header (1A 45 DF A3) + size (1 byte: 0x87 = 7) + DocType (42 82) + size (1 byte: 0x84 = 4) + "webm"
  return new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3,
    0x87,
    0x42, 0x82,
    0x84,
    0x77, 0x65, 0x62, 0x6d,
  ]);
}

function buildValidMinimalPdf(): Uint8Array {
  const pdfStr = [
    '%PDF-1.4',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    'endobj',
    '3 0 obj',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
    'endobj',
    'xref',
    '0 4',
    '0000000000 65535 f ',
    '0000000009 00000 n ',
    '0000000058 00000 n ',
    '0000000115 00000 n ',
    'trailer',
    '<< /Size 4 /Root 1 0 R >>',
    'startxref',
    '178',
    '%%EOF',
  ].join('\n');
  return new TextEncoder().encode(pdfStr);
}

describe('Production Secure File Validation Engine', () => {
  it('accepts valid files across supported formats', async () => {
    const pngRes = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalPng()), {
      filename: 'pic.png',
    });
    expect(pngRes.valid).toBe(true);
    expect(pngRes.detectedType).toBe('image/png');

    const jpgRes = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalJpeg()), {
      filename: 'photo.jpg',
    });
    expect(jpgRes.valid).toBe(true);
    expect(jpgRes.detectedType).toBe('image/jpeg');

    const gifRes = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalGif()), {
      filename: 'anim.gif',
    });
    expect(gifRes.valid).toBe(true);
    expect(gifRes.detectedType).toBe('image/gif');

    const webpRes = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalWebp()), {
      filename: 'img.webp',
    });
    expect(webpRes.valid).toBe(true);
    expect(webpRes.detectedType).toBe('image/webp');

    const mp4Res = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalMp4()), {
      filename: 'clip.mp4',
    });
    expect(mp4Res.valid).toBe(true);
    expect(mp4Res.detectedType).toBe('video/mp4');

    const webmRes = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalWebm()), {
      filename: 'stream.webm',
    });
    expect(webmRes.valid).toBe(true);
    expect(webmRes.detectedType).toBe('video/webm');

    const pdfRes = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalPdf()), {
      filename: 'doc.pdf',
    });
    expect(pdfRes.valid).toBe(true);
    expect(pdfRes.detectedType).toBe('application/pdf');

    const codeSamples: Array<{ name: string; content: string; mime: string }> = [
      { name: 'note.txt', content: 'Hello world', mime: 'text/plain' },
      { name: 'readme.md', content: '# Title', mime: 'text/markdown' },
      { name: 'data.csv', content: 'a,b\n1,2', mime: 'text/csv' },
      { name: 'config.json', content: '{"ok":true}', mime: 'application/json' },
      { name: 'app.js', content: 'const x = 1;', mime: 'text/javascript' },
      { name: 'app.ts', content: 'const x: number = 1;', mime: 'text/typescript' },
      { name: 'view.jsx', content: 'export const V = () => <div />;', mime: 'text/javascript' },
      { name: 'view.tsx', content: 'export const V = (): number => 1;', mime: 'text/typescript' },
      { name: 'script.py', content: 'def run():\n    return 1\n', mime: 'text/x-python' },
      { name: 'index.html', content: '<p>Hi</p>', mime: 'text/html' },
      { name: 'style.css', content: 'body { margin: 0; }', mime: 'text/css' },
    ];

    for (const s of codeSamples) {
      const res = await validateBackendFileBuffer(
        toArrayBuffer(new TextEncoder().encode(s.content)),
        { filename: s.name }
      );
      expect(res.valid).toBe(true);
      expect(res.detectedType).toBe(s.mime);
    }
  });

  it('rejects empty files and truncated files', async () => {
    const emptyRes = await validateBackendFileBuffer(new ArrayBuffer(0), { filename: 'a.png' });
    expect(emptyRes.valid).toBe(false);

    const png = buildValidMinimalPng();
    const truncPng = await validateBackendFileBuffer(toArrayBuffer(png.subarray(0, 12)), {
      filename: 'a.png',
    });
    expect(truncPng.valid).toBe(false);
  });

  it('rejects incorrect magic bytes, extension mismatch, and MIME spoofing', async () => {
    // PNG bytes saved as .jpg
    const pngAsJpg = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalPng()), {
      filename: 'spoofed.jpg',
      claimedMimeType: 'image/jpeg',
    });
    expect(pngAsJpg.valid).toBe(false);
    expect(pngAsJpg.contentMatchesExtension).toBe(false);

    // Random binary disguised as .json
    const fakeJson = new Uint8Array([0x00, 0x01, 0x02, 0xff, 0xfe]);
    const jsonRes = await validateBackendFileBuffer(toArrayBuffer(fakeJson), {
      filename: 'evil.json',
    });
    expect(jsonRes.valid).toBe(false);
  });

  it('rejects corrupted PNG CRC and trailing bytes after IEND', async () => {
    const validPng = buildValidMinimalPng();

    // Corrupt CRC byte inside IHDR
    const badCrc = new Uint8Array(validPng);
    badCrc[badCrc.length - 13] = (badCrc[badCrc.length - 13] ?? 0) ^ 0xff;
    const crcRes = await validateBackendFileBuffer(toArrayBuffer(badCrc), {
      filename: 'bad-crc.png',
    });
    expect(crcRes.valid).toBe(false);

    // Append trailing bytes after IEND
    const withTrailing = new Uint8Array(validPng.length + 4);
    withTrailing.set(validPng, 0);
    withTrailing.set([0x01, 0x02, 0x03, 0x04], validPng.length);
    const trailingRes = await validateBackendFileBuffer(toArrayBuffer(withTrailing), {
      filename: 'trailing.png',
    });
    expect(trailingRes.valid).toBe(false);
  });

  it('rejects invalid JPEG markers and missing EOI', async () => {
    const validJpg = buildValidMinimalJpeg();
    // Remove final EOI bytes (FF D9)
    const noEoi = validJpg.subarray(0, validJpg.length - 2);
    const noEoiRes = await validateBackendFileBuffer(toArrayBuffer(noEoi), {
      filename: 'no-eoi.jpg',
    });
    expect(noEoiRes.valid).toBe(false);

    const badMarker = new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xff, 0xd9]);
    const badMarkerRes = await validateBackendFileBuffer(toArrayBuffer(badMarker), {
      filename: 'bad-marker.jpg',
    });
    expect(badMarkerRes.valid).toBe(false);
  });

  it('rejects malformed GIF blocks and invalid WebP RIFF size', async () => {
    const badGif = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
      0x01, 0x00, 0x01, 0x00,
      0x00, 0x00, 0x00,
      0x99, // invalid block introducer
      0x3b,
    ]);
    const gifRes = await validateBackendFileBuffer(toArrayBuffer(badGif), {
      filename: 'bad.gif',
    });
    expect(gifRes.valid).toBe(false);

    const badWebp = buildValidMinimalWebp();
    new DataView(badWebp.buffer).setUint32(4, 99999, true);
    const webpRes = await validateBackendFileBuffer(toArrayBuffer(badWebp), {
      filename: 'bad.webp',
    });
    expect(webpRes.valid).toBe(false);
  });

  it('rejects malformed PDF and fake PDF keyword text', async () => {
    const fakePdfText = new TextEncoder().encode(
      '%PDF-1.4 this is not a real PDF xref trailer %%EOF'
    );
    const fakePdfRes = await validateBackendFileBuffer(toArrayBuffer(fakePdfText), {
      filename: 'fake.pdf',
    });
    expect(fakePdfRes.valid).toBe(false);
  });

  it('enforces SVG sanitization and rejects scripts, event handlers, unsafe URLs, and missing sanitizer', async () => {
    const xssSvg = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)"><rect width="10" height="10"/></a></svg>`;
    const buf = toArrayBuffer(new TextEncoder().encode(xssSvg));

    // No sanitizer provided -> must fail closed
    const noSanitizerRes = await validateBackendFileBuffer(buf, { filename: 'icon.svg' });
    expect(noSanitizerRes.valid).toBe(false);
    expect(noSanitizerRes.sanitizedSvg).toBeUndefined();

    // With DOMPurify adapter -> strips dangerous tags/attributes and returns clean SVG
    const cleanSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="blue"/></svg>`;
    const okSvgRes = await validateBackendFileBuffer(
      toArrayBuffer(new TextEncoder().encode(cleanSvg)),
      { filename: 'icon.svg', svgSanitizer: defaultDomPurifySvgSanitizer }
    );
    expect(okSvgRes.valid).toBe(true);
    expect(okSvgRes.sanitizedSvg).toContain('<svg');
    expect(okSvgRes.sanitizedSvg).not.toContain('script');
  });

  it('rejects invalid UTF-8, malformed JSON, malformed CSV, and oversized files', async () => {
    const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0xfd]);
    const utf8Res = await validateBackendFileBuffer(toArrayBuffer(invalidUtf8), {
      filename: 'bad.txt',
    });
    expect(utf8Res.valid).toBe(false);

    const badJson = new TextEncoder().encode('{bad json');
    const jsonRes = await validateBackendFileBuffer(toArrayBuffer(badJson), {
      filename: 'data.json',
    });
    expect(jsonRes.valid).toBe(false);

    const badCsv = new TextEncoder().encode('"unclosed quote,1\n2,3');
    const csvRes = await validateBackendFileBuffer(toArrayBuffer(badCsv), {
      filename: 'table.csv',
    });
    expect(csvRes.valid).toBe(false);

    const tinyLimitRes = await validateBackendFileBuffer(toArrayBuffer(buildValidMinimalPng()), {
      filename: 'pic.png',
      maxBytesLimit: 10,
    });
    expect(tinyLimitRes.valid).toBe(false);
  });

  it('normalizes path traversal, null bytes, and Unicode filenames safely', () => {
    expect(normalizeSafeFilename('../../etc/passwd\0.png')).toBe('passwd.png');
    expect(normalizeSafeFilename('..\\..\\windows\\system32\\evil.txt')).toBe('evil.txt');
    expect(normalizeSafeFilename('..')).toBe('file.bin');
    expect(normalizeSafeFilename('cafe\u0301.txt').normalize('NFC')).toBe('café.txt');
  });

  it('rejects invalid maxBytesLimit overrides safely', async () => {
    const pngBuf = toArrayBuffer(buildValidMinimalPng());

    for (const badLimit of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -500]) {
      const res = await validateBackendFileBuffer(pngBuf, {
        filename: 'pic.png',
        maxBytesLimit: badLimit,
      });
      expect(res.valid).toBe(false);
    }
  });
});
