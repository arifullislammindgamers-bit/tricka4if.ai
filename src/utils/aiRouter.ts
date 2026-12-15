interface ProviderConfig {
  id: string;
  name: string;
  modelsUrl: string;
  authHeader: (key: string) => Record<string, string>;
  parseModels: (data: any) => string[];
  supportsMedia: boolean;
  defaultRenewable: boolean;
  defaultResetHours: number;
}

export interface KeyEntry {
  id: string;
  apiKey: string;
  providerId: string;
  providerName: string;
  models: string[];
  supportsMedia: boolean;
  lastRotatedAt?: number;
  addedAt?: number;
  isRenewable?: boolean;
  resetIntervalHours?: number;
}

export interface KeyFailureInfo {
  keyId: string;
  reason: 'rate-limit' | 'exhausted-no-renew';
  resetAt: number | null;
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

export interface StreamCallbacks {
  onChunk: (fullTextSoFar: string, activeProvider: string, activeModel: string) => void;
  onSwitch?: (fromProvider: string, toProvider: string, toModel: string, reason: string) => void;
  signal?: AbortSignal;
}

const EXCLUDED_GEMINI_KEYWORDS = [
  'embedding',
  'aqa',
  'imagen',
  'veo',
  'tts',
  'audio',
  'image',
  'robotics',
  'computer-use',
  'bisect',
];

function isSafeGeminiChatModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return !EXCLUDED_GEMINI_KEYWORDS.some((kw) => lower.includes(kw));
}

function scoreGeminiModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gemini-3.5-flash-lite') return 120;
  if (lower === 'gemini-3.5-flash') return 115;
  if (lower === 'gemini-3-flash') return 110;
  if (lower === 'gemini-3.5-pro') return 105;
  if (lower.includes('3.5-flash') && !lower.includes('preview')) return 100;
  if (lower.includes('3-flash') && !lower.includes('preview')) return 95;
  if (lower.includes('flash-lite') && !lower.includes('preview')) return 90;
  if (lower.includes('flash') && !lower.includes('preview') && !lower.includes('exp')) return 80;
  if (lower.includes('pro') && !lower.includes('preview') && !lower.includes('exp')) return 70;
  if (lower.includes('gemma')) return 60;
  return 10;
}

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'gemini',
    name: 'Gemini Engine',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    authHeader: () => ({}),
    parseModels: (data) => {
      const validChatModels = (data.models || [])
        .filter((m: any) => {
          const methods: string[] = m.supportedGenerationMethods || [];
          const cleanName = (m.name || '').replace('models/', '');
          return methods.includes('generateContent') && isSafeGeminiChatModel(cleanName);
        })
        .map((m: any) => m.name.replace('models/', ''));

      return validChatModels.sort((a: string, b: string) => scoreGeminiModel(b) - scoreGeminiModel(a));
    },
    supportsMedia: true,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'requesty',
    name: 'Requesty AI',
    modelsUrl: 'https://router.requesty.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = (data.data || []).map((m: any) => m.id);
      return list.length > 0 ? list.slice(0, 35) : ['coding/gemini-2.5-flash', 'openai/gpt-4o-mini'];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek Official',
    modelsUrl: 'https://api.deepseek.com/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = (data.data || []).map((m: any) => m.id);
      return list.length > 0 ? list : ['deepseek-flash', 'deepseek-v4-pro'];
    },
    supportsMedia: false,
    defaultRenewable: false,
    defaultResetHours: 0,
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) =>
      (data.data || [])
        .map((m: any) => m.id)
        .filter((id: string) => !id.toLowerCase().includes('whisper'))
        .sort((a: string) => (a.includes('llama-3.3-70b') ? -1 : 1)),
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'chutes',
    name: 'Chutes AI',
    modelsUrl: 'https://llm.chutes.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = (data.data || []).map((m: any) => m.id);
      return list.length > 0
        ? list.slice(0, 30)
        : ['deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-Coder-32B-Instruct'];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'sambanova',
    name: 'SambaNova Cloud',
    modelsUrl: 'https://api.sambanova.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'cohere',
    name: 'Cohere AI',
    modelsUrl: 'https://api.cohere.com/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.models || []).map((m: any) => m.name),
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    modelsUrl: 'https://huggingface.co/api/whoami-v2',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: () => [
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'Qwen/Qwen2.5-72B-Instruct',
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
      'mistralai/Mistral-7B-Instruct-v0.3',
    ],
    supportsMedia: false,
    defaultRenewable: false,
    defaultResetHours: 0,
  },
  {
    id: 'github',
    name: 'GitHub Models',
    modelsUrl: 'https://models.inference.ai.azure.com/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = Array.isArray(data)
        ? data.map((m: any) => m.name || m.id).filter(Boolean)
        : (data.data || []).map((m: any) => m.id);
      return list.length > 0
        ? list
        : ['gpt-4o', 'gpt-4o-mini', 'Meta-Llama-3.1-70B-Instruct', 'Phi-3.5-MoE-instruct'];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter Free',
    modelsUrl: 'https://openrouter.ai/api/v1/auth/key',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: () => [
      'deepseek/deepseek-r1:free',
      'deepseek/deepseek-chat-v3-0324:free',
      'qwen/qwen-2.5-coder-32b-instruct:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'google/gemma-3-27b-it:free',
    ],
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'deepinfra',
    name: 'DeepInfra',
    modelsUrl: 'https://api.deepinfra.com/v1/openai/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = (data.data || []).map((m: any) => m.id);
      const preferred = [
        'Qwen/Qwen2.5-Coder-32B-Instruct',
        'meta-llama/Llama-3.3-70B-Instruct',
        'deepseek-ai/DeepSeek-R1',
      ];
      const availablePreferred = preferred.filter((p) => list.includes(p));
      return availablePreferred.length > 0 ? availablePreferred : list.slice(0, 25);
    },
    supportsMedia: false,
    defaultRenewable: false,
    defaultResetHours: 0,
  },
];

const OPENAI_COMPATIBLE_ENDPOINTS: Record<string, string> = {
  requesty: 'https://router.requesty.ai/v1/chat/completions',
  deepseek: 'https://api.deepseek.com/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  chutes: 'https://llm.chutes.ai/v1/chat/completions',
  sambanova: 'https://api.sambanova.ai/v1/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
  github: 'https://models.inference.ai.azure.com/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  deepinfra: 'https://api.deepinfra.com/v1/openai/chat/completions',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// API Response Headers থেকে রিসেট টাইমস্ট্যাম্প পার্স করা
function parseHeaderResetTime(headers: Headers, fallbackHours: number): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (!Number.isNaN(secs) && secs > 0) return Date.now() + secs * 1000;
  }
  const resetHeader =
    headers.get('x-ratelimit-reset-requests') ||
    headers.get('x-ratelimit-reset-tokens') ||
    headers.get('x-ratelimit-reset');

  if (resetHeader) {
    const num = Number(resetHeader);
    if (!Number.isNaN(num)) {
      if (num > 1e12) return num; // ms timestamp
      if (num > 1e9) return num * 1000; // unix seconds
      return Date.now() + num * 1000; // relative seconds
    }
    const hourMatch = resetHeader.match(/(\d+)h/);
    const minMatch = resetHeader.match(/(\d+)m/);
    if (hourMatch || minMatch) {
      const h = hourMatch ? parseInt(hourMatch[1], 10) : 0;
      const m = minMatch ? parseInt(minMatch[1], 10) : 0;
      return Date.now() + (h * 3600 + m * 60) * 1000;
    }
  }
  return Date.now() + (fallbackHours || 24) * 3600 * 1000;
}

export async function detectApiKeyClient(apiKey: string) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('API Key খালি রাখা যাবে না');
  }

  const prioritized = [...PROVIDERS].sort((a, b) => {
    const getPriority = (pId: string) => {
      if ((cleanKey.startsWith('AIza') || cleanKey.startsWith('AQ.')) && pId === 'gemini')
        return 100;
      if (cleanKey.startsWith('rqsty-') && pId === 'requesty') return 100;
      if (cleanKey.startsWith('sk-or-v1-') && pId === 'openrouter') return 100;
      if (cleanKey.startsWith('sk-') && !cleanKey.startsWith('sk-or-') && pId === 'deepseek')
        return 95;
      if (cleanKey.startsWith('gsk_') && pId === 'groq') return 100;
      if (cleanKey.startsWith('mstrl_') && pId === 'mistral') return 100;
      if (cleanKey.startsWith('cpk_') && pId === 'chutes') return 100;
      if (cleanKey.startsWith('hf_') && pId === 'huggingface') return 100;
      if ((cleanKey.startsWith('ghp_') || cleanKey.startsWith('github_pat_')) && pId === 'github')
        return 100;
      if (UUID_REGEX.test(cleanKey) && pId === 'sambanova') return 100;
      if (/^[a-zA-Z0-9]{40}$/.test(cleanKey) && pId === 'cohere') return 100;
      return 0;
    };
    return getPriority(b.id) - getPriority(a.id);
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
            defaultRenewable: provider.defaultRenewable,
            defaultResetHours: provider.defaultResetHours,
          };
        }
      }
    } catch {
      // পরের প্রোভাইডার চেক করবে
    }
  }

  throw new Error('API Key-টি ভ্যালিড নয় অথবা সাপোর্টেড ১২টি ফ্রি প্রোভাইডারের সাথে মেলেনি।');
}

function getCandidateModelsForSlot(keyItem: KeyEntry, preferredModel?: string): string[] {
  if (preferredModel && keyItem.models.includes(preferredModel)) {
    return [preferredModel];
  }

  if (keyItem.providerId === 'gemini') {
    const safeModels = keyItem.models
      .filter((m) => isSafeGeminiChatModel(m))
      .sort((a, b) => scoreGeminiModel(b) - scoreGeminiModel(a));

    const latestFallbacks = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3-flash'];
    const combined = Array.from(new Set([...latestFallbacks, ...safeModels]));
    return combined.slice(0, 6);
  }

  return keyItem.models.slice(0, 3);
}

interface StreamResult {
  text: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  interruptedBy: 'none' | 'time_limit' | 'max_tokens' | 'error';
  errorStatus?: number;
  errorMessage?: string;
  headerResetAt?: number;
}

async function streamGemini(
  apiKey: string,
  model: string,
  messages: RouterChatMessage[],
  systemPrompt: string | undefined,
  onDelta: (delta: string) => void,
  shouldStopForRotation: () => boolean,
  signal?: AbortSignal
): Promise<StreamResult> {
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

  const cleanModel = model.replace(/^models\//, '');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
    apiKey
  )}`;

  const payload: any = { contents };
  if (systemPrompt?.trim()) {
    payload.systemInstruction = {
      parts: [{ text: systemPrompt.trim() }],
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    let errMsg = `Gemini Error (${res.status})`;
    try {
      const errJson = await res.json();
      errMsg = errJson.error?.message || errMsg;
    } catch {
      // ignore
    }
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorStatus: res.status,
      errorMessage: errMsg,
      headerResetAt: parseHeaderResetTime(res.headers, 24),
    };
  }

  const reader = res.body?.getReader();
  if (!reader) {
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorMessage: 'Stream reader unavailable',
    };
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  let finishReason = '';

  try {
    while (true) {
      if (shouldStopForRotation()) {
        await reader.cancel();
        return { text: accumulated, usage, interruptedBy: 'time_limit' };
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;

        try {
          const parsed = JSON.parse(jsonStr);
          const chunkText =
            parsed.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') || '';
          if (chunkText) {
            accumulated += chunkText;
            onDelta(chunkText);
          }
          if (parsed.candidates?.[0]?.finishReason) {
            finishReason = parsed.candidates[0].finishReason;
          }
          if (parsed.usageMetadata) {
            usage = {
              promptTokens: parsed.usageMetadata.promptTokenCount || usage.promptTokens,
              completionTokens:
                parsed.usageMetadata.candidatesTokenCount || usage.completionTokens,
              totalTokens: parsed.usageMetadata.totalTokenCount || usage.totalTokens,
            };
          }
        } catch {
          // ignore
        }
      }
    }
  } catch (err: any) {
    if (err.name === 'AbortError') throw err;
    return {
      text: accumulated,
      usage,
      interruptedBy: 'error',
      errorMessage: err.message || 'Stream interrupted',
    };
  }

  if (finishReason === 'MAX_TOKENS') {
    return { text: accumulated, usage, interruptedBy: 'max_tokens' };
  }

  return { text: accumulated, usage, interruptedBy: 'none' };
}

async function streamOpenAICompatible(
  providerId: string,
  apiKey: string,
  model: string,
  messages: RouterChatMessage[],
  systemPrompt: string | undefined,
  onDelta: (delta: string) => void,
  shouldStopForRotation: () => boolean,
  signal?: AbortSignal
): Promise<StreamResult> {
  const endpoint = OPENAI_COMPATIBLE_ENDPOINTS[providerId];
  if (!endpoint) {
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorMessage: `Unsupported provider: ${providerId}`,
    };
  }

  const formattedMessages: { role: string; content: string }[] = [];
  if (systemPrompt?.trim()) {
    formattedMessages.push({ role: 'system', content: systemPrompt.trim() });
  }
  messages.forEach((m) => {
    formattedMessages.push({ role: m.role, content: m.content });
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (providerId === 'openrouter' || providerId === 'requesty') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'TRICK A4IF AI Studio';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: formattedMessages,
      temperature: 0.7,
      stream: true,
    }),
    signal,
  });

  if (!res.ok) {
    let errMsg = `${providerId} API Error (${res.status})`;
    try {
      const errJson = await res.json();
      errMsg = errJson.error?.message || errMsg;
    } catch {
      // ignore
    }
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorStatus: res.status,
      errorMessage: errMsg,
      headerResetAt: parseHeaderResetTime(res.headers, 24),
    };
  }

  const reader = res.body?.getReader();
  if (!reader) {
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorMessage: 'Stream reader unavailable',
    };
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  let finishReason = '';

  try {
    while (true) {
      if (shouldStopForRotation()) {
        await reader.cancel();
        return { text: accumulated, usage, interruptedBy: 'time_limit' };
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;

        try {
          const parsed = JSON.parse(jsonStr);
          const delta = parsed.choices?.[0]?.delta?.content || '';
          if (delta) {
            accumulated += delta;
            onDelta(delta);
          }
          if (parsed.choices?.[0]?.finish_reason) {
            finishReason = parsed.choices[0].finish_reason;
          }
          if (parsed.usage) {
            usage = {
              promptTokens: parsed.usage.prompt_tokens || usage.promptTokens,
              completionTokens: parsed.usage.completion_tokens || usage.completionTokens,
              totalTokens: parsed.usage.total_tokens || usage.totalTokens,
            };
          }
        } catch {
          // ignore
        }
      }
    }
  } catch (err: any) {
    if (err.name === 'AbortError') throw err;
    return {
      text: accumulated,
      usage,
      interruptedBy: 'error',
      errorMessage: err.message || 'Stream interrupted',
    };
  }

  if (usage.totalTokens === 0 && accumulated.length > 0) {
    const estOut = Math.ceil(accumulated.length / 4);
    const estIn = Math.ceil(
      messages.reduce((sum, m) => sum + (m.content?.length || 0), 0) / 4
    );
    usage = { promptTokens: estIn, completionTokens: estOut, totalTokens: estIn + estOut };
  }

  if (finishReason === 'length') {
    return { text: accumulated, usage, interruptedBy: 'max_tokens' };
  }

  return { text: accumulated, usage, interruptedBy: 'none' };
}

async function streamCohere(
  apiKey: string,
  model: string,
  messages: RouterChatMessage[],
  systemPrompt: string | undefined,
  onDelta: (delta: string) => void,
  signal?: AbortSignal
): Promise<StreamResult> {
  const formattedMessages: { role: string; content: string }[] = [];
  if (systemPrompt?.trim()) {
    formattedMessages.push({ role: 'system', content: systemPrompt.trim() });
  }
  messages.forEach((m) => {
    formattedMessages.push({ role: m.role, content: m.content });
  });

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
    signal,
  });

  const data = await res.json();
  if (!res.ok) {
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorStatus: res.status,
      errorMessage: data.message || 'Cohere API Error',
      headerResetAt: parseHeaderResetTime(res.headers, 24),
    };
  }

  const reply = data.message?.content?.[0]?.text || '';
  if (reply) onDelta(reply);

  const inTok = data.usage?.tokens?.input_tokens || 0;
  const outTok = data.usage?.tokens?.output_tokens || 0;

  return {
    text: reply,
    usage: { promptTokens: inTok, completionTokens: outTok, totalTokens: inTok + outTok },
    interruptedBy: 'none',
  };
}

export async function streamChatWithAutoSwitch(params: {
  messages: RouterChatMessage[];
  candidateKeys: KeyEntry[];
  preferredModel?: string;
  systemPrompt?: string;
  autoRotationEnabled: boolean;
  runDurationMinutes: number;
  callbacks: StreamCallbacks;
}) {
  const {
    messages,
    candidateKeys,
    preferredModel,
    systemPrompt,
    autoRotationEnabled,
    runDurationMinutes,
    callbacks,
  } = params;

  if (!candidateKeys || candidateKeys.length === 0) {
    throw { message: 'ড্যাশবোর্ডে কোনো সক্রিয় API Key যুক্ত করা নেই!', failures: [] };
  }

  const hasMedia = messages.some((m) => m.mediaData);
  const filteredKeys = hasMedia
    ? candidateKeys.filter((k) => k.providerId === 'gemini')
    : candidateKeys;

  if (hasMedia && filteredKeys.length === 0) {
    throw {
      message:
        'ভিডিও বা ফাইল বিশ্লেষণের জন্য ড্যাশবোর্ডে অন্তত একটি সক্রিয় AI Studio (Gemini) API Key যুক্ত করুন।',
      failures: [],
    };
  }

  const runLimitMs = (runDurationMinutes || 90) * 60 * 1000;
  const errors: string[] = [];
  const failures: KeyFailureInfo[] = [];
  const sleptKeyIds: string[] = [];

  let combinedReply = '';
  let totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  let lastUsedKey: KeyEntry = filteredKeys[0];
  let lastUsedModel = '';
  let didSwitchMidStream = false;
  let handoffCount = 0;
  const MAX_HANDOFFS = 4;

  for (let i = 0; i < filteredKeys.length; i++) {
    const keyItem = filteredKeys[i];
    const modelsToTry = getCandidateModelsForSlot(keyItem, preferredModel);

    for (const modelToUse of modelsToTry) {
      const currentMessages: RouterChatMessage[] =
        combinedReply.trim().length > 0
          ? [
              ...messages,
              { role: 'assistant', content: combinedReply },
              {
                role: 'user',
                content:
                  'Continue generating from the exact character where you stopped above. Do not repeat anything already written, do not add introductory text, just seamlessly finish the remaining code or answer.',
              },
            ]
          : messages;

      const slotStartedAt = keyItem.lastRotatedAt || keyItem.addedAt || Date.now();
      const hasMoreBackups = i < filteredKeys.length - 1;

      const shouldStopForRotation = () => {
        if (!autoRotationEnabled || !hasMoreBackups) return false;
        return Date.now() - slotStartedAt >= runLimitMs;
      };

      const handleDelta = (delta: string) => {
        combinedReply += delta;
        callbacks.onChunk(combinedReply, keyItem.providerName, modelToUse);
      };

      let stepResult: StreamResult;

      if (keyItem.providerId === 'gemini') {
        stepResult = await streamGemini(
          keyItem.apiKey,
          modelToUse,
          currentMessages,
          systemPrompt,
          handleDelta,
          shouldStopForRotation,
          callbacks.signal
        );
      } else if (keyItem.providerId === 'cohere') {
        stepResult = await streamCohere(
          keyItem.apiKey,
          modelToUse,
          currentMessages,
          systemPrompt,
          handleDelta,
          callbacks.signal
        );
      } else {
        stepResult = await streamOpenAICompatible(
          keyItem.providerId,
          keyItem.apiKey,
          modelToUse,
          currentMessages,
          systemPrompt,
          handleDelta,
          shouldStopForRotation,
          callbacks.signal
        );
      }

      totalUsage.promptTokens += stepResult.usage.promptTokens;
      totalUsage.completionTokens += stepResult.usage.completionTokens;
      totalUsage.totalTokens += stepResult.usage.totalTokens;

      if (stepResult.text.length > 0) {
        lastUsedKey = keyItem;
        lastUsedModel = modelToUse;
      }

      if (stepResult.interruptedBy === 'none') {
        return {
          reply: combinedReply,
          usage: totalUsage,
          usedKeyId: lastUsedKey.id,
          usedProvider: lastUsedKey.providerName,
          usedModel: lastUsedModel || modelToUse,
          switched: didSwitchMidStream || lastUsedKey.id !== filteredKeys[0].id,
          sleptKeyIds,
          failures,
        };
      }

      if (stepResult.interruptedBy === 'time_limit') {
        sleptKeyIds.push(keyItem.id);
        if (hasMoreBackups && handoffCount < MAX_HANDOFFS) {
          didSwitchMidStream = true;
          handoffCount++;
          const nextKey = filteredKeys[i + 1];
          const nextModel = getCandidateModelsForSlot(nextKey, preferredModel)[0];
          callbacks.onSwitch?.(
            keyItem.providerName,
            nextKey.providerName,
            nextModel,
            'সময় পূর্ণ হওয়ায় Auto-Sleep ও লাইভ হ্যান্ডওভার'
          );
          break;
        }
      }

      if (stepResult.interruptedBy === 'max_tokens') {
        if (hasMoreBackups && handoffCount < MAX_HANDOFFS) {
          didSwitchMidStream = true;
          handoffCount++;
          const nextKey = filteredKeys[i + 1];
          const nextModel = getCandidateModelsForSlot(nextKey, preferredModel)[0];
          callbacks.onSwitch?.(
            keyItem.providerName,
            nextKey.providerName,
            nextModel,
            'আউটপুট লিমিট পূর্ণ হওয়ায় পরের মডেলে কন্টিনিউ'
          );
          break;
        }
      }

      if (stepResult.interruptedBy === 'error') {
        errors.push(`${keyItem.providerName} (${modelToUse}): ${stepResult.errorMessage}`);
        if (stepResult.errorStatus === 400 || stepResult.errorStatus === 404) {
          continue;
        }
        // 402 = এককালীন ব্যালেন্স/ক্রেডিট শেষ (কখনো রিনিউ হবে না)
        if (stepResult.errorStatus === 402 || keyItem.isRenewable === false) {
          failures.push({
            keyId: keyItem.id,
            reason: 'exhausted-no-renew',
            resetAt: null,
          });
          break;
        }
        // 429 / 403 = সাময়িক কোটা শেষ (নির্দিষ্ট ঘণ্টা পর রিসেট হবে)
        if (stepResult.errorStatus === 429 || stepResult.errorStatus === 403) {
          const fallbackHours = keyItem.resetIntervalHours || 24;
          failures.push({
            keyId: keyItem.id,
            reason: 'rate-limit',
            resetAt: stepResult.headerResetAt || Date.now() + fallbackHours * 3600 * 1000,
          });
          break;
        }
      }
    }

    if (combinedReply.trim().length > 0 && i === filteredKeys.length - 1) {
      return {
        reply: combinedReply,
        usage: totalUsage,
        usedKeyId: lastUsedKey.id,
        usedProvider: lastUsedKey.providerName,
        usedModel: lastUsedModel,
        switched: didSwitchMidStream || lastUsedKey.id !== filteredKeys[0].id,
        sleptKeyIds,
        failures,
      };
    }
  }

  throw {
    message: errors[0] || 'সবগুলো যুক্ত করা API Key-এর লিমিট শেষ বা সাময়িক ত্রুটি দেখা দিয়েছে।',
    details: errors,
    failures,
  };
}
