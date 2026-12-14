import { MediaAttachment } from '../types';

export async function prepareMediaForChat(
  file: File,
  geminiApiKey?: string
): Promise<MediaAttachment> {
  const textExtensions = [
    '.txt',
    '.md',
    '.js',
    '.ts',
    '.tsx',
    '.jsx',
    '.py',
    '.html',
    '.css',
    '.json',
    '.csv',
  ];
  const isTextFile =
    file.type.startsWith('text/') ||
    textExtensions.some((ext) => file.name.toLowerCase().endsWith(ext));

  if (isTextFile && file.size < 500 * 1024) {
    const textContent = await file.text();
    return {
      name: file.name,
      mimeType: 'text/plain',
      size: file.size,
      base64: btoa(unescape(encodeURIComponent(textContent))),
    };
  }

  if (file.type.startsWith('image/') && file.size <= 2.5 * 1024 * 1024) {
    const base64 = await fileToBase64(file);
    return {
      name: file.name,
      mimeType: file.type,
      size: file.size,
      base64,
      previewUrl: URL.createObjectURL(file),
    };
  }

  if (!geminiApiKey) {
    throw new Error(
      'ভিডিও বা বড় ফাইল আপলোড করতে ড্যাশবোর্ডে অন্তত একটি সক্রিয় AI Studio (Media Engine) API Key যুক্ত থাকতে হবে।'
    );
  }

  const startRes = await fetch(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(
      geminiApiKey
    )}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': file.size.toString(),
        'X-Goog-Upload-Header-Content-Type': file.type || 'application/octet-stream',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        file: { display_name: file.name },
      }),
    }
  );

  if (!startRes.ok) {
    throw new Error('মিডিয়া সার্ভারে ফাইল আপলোড শুরু করা যায়নি।');
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('আপলোড লিংক পাওয়া যায়নি।');
  }

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': file.size.toString(),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error('ভিডিও বা ফাইল আপলোড ব্যর্থ হয়েছে।');
  }

  const uploadData = await uploadRes.json();
  const fileUri = uploadData.file?.uri;
  const fileName = uploadData.file?.name;

  // ভিডিও, অডিও বা বড় PDF প্রসেস হয়ে ACTIVE হওয়া পর্যন্ত অপেক্ষা
  if (fileName) {
    for (let i = 0; i < 20; i++) {
      const checkRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${encodeURIComponent(
          geminiApiKey
        )}`
      );
      const checkData = await checkRes.json();
      if (checkData.state === 'ACTIVE') break;
      if (checkData.state === 'FAILED') throw new Error('সার্ভার ফাইলটি প্রসেস করতে পারেনি।');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  return {
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    fileUri,
    previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
