import * as pdfjsLib from 'pdfjs-dist';
import { hasBytesAt } from './mime-detection';

const MAX_PDF_PAGES_TO_INSPECT = 200;

export async function validatePdfStructure(
  bytes: Uint8Array,
  maxProcessingMs: number
): Promise<{ valid: boolean; reason?: string }> {
  // PDF header must begin with %PDF-1.x or %PDF-2.x
  if (!hasBytesAt(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d], 0)) {
    return { valid: false, reason: 'Missing %PDF- header' };
  }

  // Require %%EOF marker near the end of the file (allowing trailing whitespace/EOL)
  const tailStart = Math.max(0, bytes.length - 1024);
  const tailAscii = String.fromCharCode(...bytes.subarray(tailStart));
  if (!tailAscii.includes('%%EOF')) {
    return { valid: false, reason: 'Missing %%EOF marker in PDF' };
  }

  const timeoutPromise = new Promise<{ valid: boolean; reason: string }>((resolve) => {
    setTimeout(() => {
      resolve({ valid: false, reason: 'PDF parsing exceeded time limit' });
    }, maxProcessingMs);
  });

  const parsePromise = (async (): Promise<{ valid: boolean; reason?: string }> => {
    const loadingTask = pdfjsLib.getDocument({
      data: bytes,
      disableFontFace: true,
      isEvalSupported: false,
      stopAtErrors: true,
      useSystemFonts: false,
    });

    try {
      const pdfDoc = await loadingTask.promise;
      const numPages = pdfDoc.numPages;

      if (numPages <= 0 || numPages > MAX_PDF_PAGES_TO_INSPECT) {
        await pdfDoc.destroy();
        return { valid: false, reason: 'Invalid or excessive PDF page count' };
      }

      // Inspect first page structure to verify valid object/page tree
      const firstPage = await pdfDoc.getPage(1);
      const viewport = firstPage.getViewport({ scale: 1.0 });
      if (viewport.width <= 0 || viewport.height <= 0) {
        firstPage.cleanup();
        await pdfDoc.destroy();
        return { valid: false, reason: 'Invalid PDF page dimensions' };
      }

      firstPage.cleanup();
      await pdfDoc.destroy();
      return { valid: true };
    } catch (err: unknown) {
      try {
        await loadingTask.destroy();
      } catch {
        // Ignore cleanup failure
      }
      const message = err instanceof Error ? err.message : 'PDF parser rejected document';
      return { valid: false, reason: `Malformed PDF structure: ${message}` };
    }
  })();

  return Promise.race([parsePromise, timeoutPromise]);
}
