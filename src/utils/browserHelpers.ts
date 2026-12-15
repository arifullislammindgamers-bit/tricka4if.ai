const ALLOWED_EXTENSIONS = [
  '.pdf',
  '.txt',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.html',
  '.css',
  '.json',
  '.csv',
  '.md',
];

const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const ALLOWED_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
  'video/x-matroska',
];

const ALLOWED_VIDEO_EXTENSIONS = [
  '.mp4',
  '.webm',
  '.mov',
  '.avi',
  '.mkv',
];

export function extractErrorMessage(
  err: unknown,
  fallback = 'অপ্রত্যাশিত সমস্যা হয়েছে।'
): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }

  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }

  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim();
    }
  }

  return fallback;
}

export async function copyTextSafe(text: string): Promise<boolean> {
  if (!text || typeof text !== 'string') return false;

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof window !== 'undefined' &&
    window.isSecureContext
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand
    }
  }

  let textarea: HTMLTextAreaElement | null = null;

  try {
    textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    textarea.style.opacity = '0';

    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea?.remove();
  }
}

export function downloadTextFileSafe(
  content: string,
  filename: string
): boolean {
  let url: string | null = null;
  let link: HTMLAnchorElement | null = null;

  try {
    if (typeof content !== 'string' || !filename.trim()) {
      return false;
    }

    const safeFilename =
      filename
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
        .replace(/^\.+/, '')
        .trim() || 'download.txt';

    const blob = new Blob([content], {
      type: 'text/plain;charset=utf-8',
    });

    url = URL.createObjectURL(blob);

    link = document.createElement('a');
    link.href = url;
    link.download = safeFilename;
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();

    return true;
  } catch {
    return false;
  } finally {
    link?.remove();

    if (url) {
      const targetUrl = url;
      setTimeout(() => {
        URL.revokeObjectURL(targetUrl);
      }, 1500);
    }
  }
}

export function validateSelectedFile(
  file: File,
  expectedCategory: 'document' | 'video'
): string | null {
  if (!(file instanceof File)) {
    return 'অবৈধ ফাইল নির্বাচন করা হয়েছে।';
  }

  if (file.size <= 0) {
    return 'খালি ফাইল আপলোড করা যাবে না।';
  }

  const lowerName = file.name.toLowerCase();
  const mime = file.type.toLowerCase();

  if (expectedCategory === 'video') {
    const validVideoExtension = ALLOWED_VIDEO_EXTENSIONS.some((ext) =>
      lowerName.endsWith(ext)
    );
    const validVideoMime = ALLOWED_VIDEO_MIMES.includes(mime);

    if (!validVideoExtension && !validVideoMime) {
      return 'শুধুমাত্র MP4, WebM, MOV, AVI অথবা MKV ভিডিও আপলোড করুন।';
    }

    if (file.size > MAX_VIDEO_BYTES) {
      return 'ভিডিও ফাইলের আকার সর্বোচ্চ ৫০ MB হতে পারবে।';
    }

    return null;
  }

  const validExtension = ALLOWED_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext)
  );
  const validImage = mime.startsWith('image/');
  const validText = mime.startsWith('text/') || mime === 'application/json';
  const validPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');

  if (!validExtension && !validImage && !validText && !validPdf) {
    return 'অসমর্থিত ফাইল ফরম্যাট। ছবি, PDF অথবা অনুমোদিত কোড ফাইল আপলোড করুন।';
  }

  if (file.size > MAX_DOCUMENT_BYTES) {
    return 'ফাইলের আকার সর্বোচ্চ ১৫ MB হতে পারবে।';
  }

  return null;
}

export function normalizeStreamingMarkdown(raw: string): string {
  if (!raw) return '';

  const lines = raw.split('\n');
  let fenceChar: string | null = null;
  let fenceLength = 0;

  for (const line of lines) {
    const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    const marker = match?.[1];
    if (!marker) continue;

    const char = marker[0];
    if (!char) continue;

    if (!fenceChar) {
      fenceChar = char;
      fenceLength = marker.length;
    } else if (char === fenceChar && marker.length >= fenceLength) {
      fenceChar = null;
      fenceLength = 0;
    }
  }

  if (fenceChar && fenceLength > 0) {
    return `${raw}\n${fenceChar.repeat(fenceLength)}`;
  }

  return raw;
}
