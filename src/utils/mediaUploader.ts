import { MediaAttachment } from '../types';

const INLINE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!base64) {
        reject(new Error('ফাইল থেকে Base64 ডেটা তৈরি করা যায়নি।'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => {
      reject(new Error('ফাইল রিড করতে সমস্যা হয়েছে।'));
    };
    reader.readAsDataURL(file);
  });
}

async function uploadMediaToGeminiFileApi(
  file: File,
  apiKey: string
): Promise<string> {
  const startRes = await fetch(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(
      apiKey
    )}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(file.size),
        'X-Goog-Upload-Header-Content-Type': file.type || 'application/octet-stream',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        file: { displayName: file.name },
      }),
    }
  );

  if (!startRes.ok) {
    throw new Error(`মিডিয়া আপলোড শুরু করা যায়নি (${startRes.status})।`);
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('আপলোড সেশন URL পাওয়া যায়নি।');
  }

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Command': 'upload, finalize',
      'X-Goog-Upload-Offset': '0',
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error(`মিডিয়া আপলোড ব্যর্থ হয়েছে (${uploadRes.status})।`);
  }

  const resultJson = (await uploadRes.json()) as {
    file?: { uri?: string };
  };
  const fileUri = resultJson.file?.uri;
  if (!fileUri) {
    throw new Error('আপলোডকৃত ফাইলের URI পাওয়া যায়নি।');
  }

  return fileUri;
}

export async function prepareMediaForChat(
  file: File,
  geminiApiKey?: string
): Promise<MediaAttachment> {
  const mimeType = file.type || 'application/octet-stream';
  const isImage = mimeType.startsWith('image/');

  if (isImage || (!mimeType.startsWith('video/') && file.size <= INLINE_MAX_BYTES)) {
    const base64 = await fileToBase64(file);
    return {
      name: file.name,
      mimeType,
      size: file.size,
      base64,
    };
  }

  const cleanKey = (geminiApiKey || '').trim();
  if (!cleanKey) {
    throw new Error(
      'বড় ফাইল বা ভিডিও প্রসেস করার জন্য ড্যাশবোর্ডে সক্রিয় Gemini API Key প্রয়োজন।'
    );
  }

  const fileUri = await uploadMediaToGeminiFileApi(file, cleanKey);
  return {
    name: file.name,
    mimeType,
    size: file.size,
    fileUri,
  };
}
