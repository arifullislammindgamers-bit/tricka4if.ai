interface ProviderConfig {
  id: string;
  name: string;
  modelsUrl: string;
  authHeader: (key: string) => Record<string, string>;
  parseModels: (data: any) => string[];
  supportsMedia: boolean;
}

export interface KeyEntry {
  id: string;
  apiKey: string;
  providerId: string;
  providerName: string;
  models: string[];
  supportsMedia: boolean;
}

export interface RouterChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  mediaData?: {
    mimeType: string;
    base64?: string;
    fileUri?: string;
  };
}

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    authHeader: () => ({}),
    parseModels: (data) =>
      (data.models || [])
        .filter((m: any) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: any) => m.name.replace('models/', '')),
    supportsMedia: true,
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'cerebras',
    name: 'Cerebras AI',
    modelsUrl: 'https://api.cerebras.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'sambanova',
    name: 'SambaNova Cloud',
    modelsUrl: 'https://api.sambanova.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'cohere',
    name: 'Cohere',
    modelsUrl: 'https://api.cohere.com/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.models || []).map((m: any) => m.name),
    supportsMedia: false,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    modelsUrl: 'https://huggingface.co/api/whoami-v2',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: () => [
      'Qwen/Qwen2.5-72B-Instruct',
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'mistralai/Mistral-7B-Instruct-v0.3',
      'HuggingFaceH4/zephyr-7b-beta',
    ],
    supportsMedia: false,
  },
];

const OPENAI_COMPATIBLE_ENDPOINTS: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  cerebras: 'https://api.cerebras.ai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  sambanova: 'https://api.sambanova.ai/v1/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
};

export async function detectApiKeyClient(apiKey: string) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('API Key খালি রাখা যাবে না');
  }

  const prioritized = [...PROVIDERS].sort((a, b) => {
    if (cleanKey.startsWith('AIza') && a.id === 'gemini') return -1;
    if (cleanKey.startsWith('gsk_') && a.id === 'groq') return -1;
    if (cleanKey.startsWith('csk-') && a.id === 'cerebras') return -1;
    if (cleanKey.startsWith('hf_') && a.id === 'huggingface') return -1;
    return 0;
  });

  for (const provider of prioritized) {
    try {
      const url =
        provider.id === 'gemini'
          ? `${provider.modelsUrl}?key=${encodeURIComponent(cleanKey)}`
          : provider.modelsUrl;

      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...provider.authHeader(cleanKey),
        },
      });

      if (res.ok) {
        const data = await res.json();
        const models = provider.parseModels(data);
        if (models.length > 0) {
          return {
            valid: true,
            providerId: provider.id,
            providerName: provider.name,
            models,
            supportsMedia: provider.supportsMedia,
          };
        }
      }
    } catch {
      // পরের প্রোভাইডার চেক করবে
    }
  }

  throw new Error('API Key-টি ভ্যালিড নয় অথবা সাপোর্টেড ফ্রি প্রোভাইডারের সাথে মেলেনি।');
}

async function callGemini(apiKey: string, model: string, messages: RouterChatMessage[]) {
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const parts: any[] = [];
      if (m.mediaData?.fileUri) {
        parts.push({
          fileData: {
            mimeType: m.mediaData.mimeType,
            fileUri: m.mediaData.fileUri,
          },
        });
      } else if (m.mediaData?.base64) {
        parts.push({
          inlineData: {
            mimeType: m.mediaData.mimeType,
            data: m.mediaData.base64,
          },
        });
      }
      if (m.content) {
        parts.push({ text: m.content });
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw { status: res.status, message: data.error?.message || 'Gemini API Error' };
  }

  const reply = data.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') || '';
  const usage = {
    promptTokens: data.usageMetadata?.promptTokenCount || 0,
    completionTokens: data.usageMetadata?.candidatesTokenCount || 0,
    totalTokens: data.usageMetadata?.totalTokenCount || 0,
  };

  return { reply, usage };
}

async function callOpenAICompatible(
  providerId: string,
  apiKey: string,
  model: string,
  messages: RouterChatMessage[]
) {
  const endpoint = OPENAI_COMPATIBLE_ENDPOINTS[providerId];
  if (!endpoint) throw { status: 400, message: `Unsupported provider: ${providerId}` };

  const formattedMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: formattedMessages,
      temperature: 0.7,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw { status: res.status, message: data.error?.message || `${providerId} API Error` };
  }

  const reply = data.choices?.[0]?.message?.content || '';
  const usage = {
    promptTokens: data.usage?.prompt_tokens || 0,
    completionTokens: data.usage?.completion_tokens || 0,
    totalTokens: data.usage?.total_tokens || 0,
  };

  return { reply, usage };
}

async function callCohere(apiKey: string, model: string, messages: RouterChatMessage[]) {
  const formattedMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const res = await fetch('https://api.cohere.com/v2/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: formattedMessages,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw { status: res.status, message: data.message || 'Cohere API Error' };
  }

  const reply = data.message?.content?.[0]?.text || '';
  const usage = {
    promptTokens: data.usage?.tokens?.input_tokens || 0,
    completionTokens: data.usage?.tokens?.output_tokens || 0,
    totalTokens:
      (data.usage?.tokens?.input_tokens || 0) + (data.usage?.tokens?.output_tokens || 0),
  };

  return { reply, usage };
}

export async function routeChatClient(params: {
  messages: RouterChatMessage[];
  candidateKeys: KeyEntry[];
  preferredModel?: string;
}) {
  const { messages, candidateKeys, preferredModel } = params;

  if (!candidateKeys || candidateKeys.length === 0) {
    throw { message: 'ড্যাশবোর্ডে কোনো সক্রিয় API Key যুক্ত করা নেই!', failedKeyIds: [] };
  }

  const hasMedia = messages.some((m) => m.mediaData);
  const filteredKeys = hasMedia
    ? candidateKeys.filter((k) => k.providerId === 'gemini')
    : candidateKeys;

  if (hasMedia && filteredKeys.length === 0) {
    throw {
      message: 'ভিডিও বা ফাইল বিশ্লেষণের জন্য ড্যাশবোর্ডে অন্তত একটি ফ্রি Google Gemini API Key যুক্ত করুন।',
      failedKeyIds: [],
    };
  }

  const errors: string[] = [];
  const failedKeyIds: string[] = [];

  for (const keyItem of filteredKeys) {
    const modelToUse =
      preferredModel && keyItem.models.includes(preferredModel)
        ? preferredModel
        : keyItem.models[0];

    if (!modelToUse) continue;

    try {
      let result;
      if (keyItem.providerId === 'gemini') {
        result = await callGemini(keyItem.apiKey, modelToUse, messages);
      } else if (keyItem.providerId === 'cohere') {
        result = await callCohere(keyItem.apiKey, modelToUse, messages);
      } else {
        result = await callOpenAICompatible(
          keyItem.providerId,
          keyItem.apiKey,
          modelToUse,
          messages
        );
      }

      return {
        reply: result.reply,
        usage: result.usage,
        usedKeyId: keyItem.id,
        usedProvider: keyItem.providerName,
        usedModel: modelToUse,
        switched: keyItem.id !== filteredKeys[0].id,
        failedKeyIds,
      };
    } catch (err: any) {
      errors.push(`${keyItem.providerName} (${modelToUse}): ${err.message}`);
      if (err.status === 429 || err.status === 402 || err.status === 403) {
        failedKeyIds.push(keyItem.id);
      }
      continue;
    }
  }

  throw {
    message: 'সবগুলো যুক্ত করা API Key-এর লিমিট শেষ বা সাময়িক ত্রুটি দেখা দিয়েছে।',
    details: errors,
    failedKeyIds,
  };
}
