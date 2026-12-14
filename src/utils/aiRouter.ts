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
  lastRotatedAt?: number;
  addedAt?: number;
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

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'gemini',
    name: 'Gemini Engine',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    authHeader: () => ({}),
    parseModels: (data) =>
      (data.models || [])
        .filter((m: any) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: any) => m.name.replace('models/', '')),
    supportsMedia: true,
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    modelsUrl: 'https://integrate.api.nvidia.com/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = (data.data || []).map((m: any) => m.id);
      return list.length > 0
        ? list.slice(0, 35)
        : [
            'deepseek-ai/deepseek-r1',
            'qwen/qwen2.5-coder-32b-instruct',
            'meta/llama-3.3-70b-instruct',
            'nvidia/llama-3.1-nemotron-70b-instruct',
          ];
    },
    supportsMedia: false,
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
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) =>
      (data.data || [])
        .map((m: any) => m.id)
        .filter((id: string) => !id.toLowerCase().includes('whisper')),
    supportsMedia: false,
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
    id: 'zhipu',
    name: 'Zhipu AI (GLM)',
    modelsUrl: 'https://open.bigmodel.cn/api/paas/v4/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: () => ['glm-4-flash', 'glm-4-flashx', 'glm-z1-flash'],
    supportsMedia: false,
  },
  {
    id: 'cohere',
    name: 'Cohere AI',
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
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'Qwen/Qwen2.5-72B-Instruct',
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
      'mistralai/Mistral-7B-Instruct-v0.3',
    ],
    supportsMedia: false,
  },
  {
    id: 'pollinations',
    name: 'Pollinations AI',
    modelsUrl: 'https://text.pollinations.ai/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = Array.isArray(data)
        ? data.map((m: any) => m.name || m.id).filter(Boolean)
        : [];
      return list.length > 0 ? list : ['openai', 'qwen-coder', 'deepseek', 'mistral'];
    },
    supportsMedia: false,
  },
  {
    id: 'llm7',
    name: 'LLM7.io',
    modelsUrl: 'https://api.llm7.io/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = (data.data || []).map((m: any) => m.id);
      return list.length > 0 ? list : ['gpt-4o-mini', 'deepseek-r1', 'qwen2.5-coder-32b-instruct'];
    },
    supportsMedia: false,
  },
  {
    id: 'ollama',
    name: 'Ollama Local',
    modelsUrl: 'http://localhost:11434/api/tags',
    authHeader: () => ({}),
    parseModels: (data) => (data.models || []).map((m: any) => m.name),
    supportsMedia: false,
  },
];

const OPENAI_COMPATIBLE_ENDPOINTS: Record<string, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
  github: 'https://models.inference.ai.azure.com/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  chutes: 'https://llm.chutes.ai/v1/chat/completions',
  cerebras: 'https://api.cerebras.ai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  sambanova: 'https://api.sambanova.ai/v1/chat/completions',
  zhipu: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
  pollinations: 'https://text.pollinations.ai/openai',
  llm7: 'https://api.llm7.io/v1/chat/completions',
  ollama: 'http://localhost:11434/v1/chat/completions',
};

export async function detectApiKeyClient(apiKey: string) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('API Key খালি রাখা যাবে না');
  }

  const prioritized = [...PROVIDERS].sort((a, b) => {
    if (cleanKey === 'ollama-local' && a.id === 'ollama') return -1;
    if (cleanKey.startsWith('AIza') && a.id === 'gemini') return -1;
    if (cleanKey.startsWith('nvapi-') && a.id === 'nvidia') return -1;
    if ((cleanKey.startsWith('ghp_') || cleanKey.startsWith('github_pat_')) && a.id === 'github')
      return -1;
    if (cleanKey.startsWith('gsk_') && a.id === 'groq') return -1;
    if (cleanKey.startsWith('cpk_') && a.id === 'chutes') return -1;
    if (cleanKey.startsWith('csk-') && a.id === 'cerebras') return -1;
    if (cleanKey.startsWith('hf_') && a.id === 'huggingface') return -1;
    if (cleanKey.startsWith('plln_') && a.id === 'pollinations') return -1;
    if (cleanKey.includes('.') && cleanKey.length > 40 && a.id === 'zhipu') return -1;
    return 0;
  });

  for (const provider of prioritized) {
    if (provider.id === 'ollama' && cleanKey !== 'ollama-local') continue;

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

  throw new Error(
    cleanKey === 'ollama-local'
      ? 'আপনার ল্যাপটপে Ollama চালু নেই অথবা কোনো মডেল ডাউনলোড করা নেই।'
      : 'API Key-টি ভ্যালিড নয় অথবা সাপোর্টেড ফ্রি প্রোভাইডারের সাথে মেলেনি।'
  );
}

interface StreamResult {
  text: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  interruptedBy: 'none' | 'time_limit' | 'max_tokens' | 'error';
  errorStatus?: number;
  errorMessage?: string;
}

// ১. Gemini Real-Time SSE Streaming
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

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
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
    let errMsg = 'Gemini Engine Error';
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
          // আংশিক JSON চাঙ্ক ইগনোর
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

// ২. OpenAI-Compatible Real-Time SSE Streaming (Groq, NVIDIA, GitHub, Cerebras, Mistral, Chutes, etc.)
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

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey && apiKey !== 'ollama-local' ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages: formattedMessages,
      temperature: 0.7,
      stream: true,
    }),
    signal,
  });

  if (!res.ok) {
    let errMsg = `${providerId} API Error`;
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
          // আংশিক JSON চাঙ্ক ইগনোর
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

  // স্ট্রিমিংয়ে অনেক প্রোভাইডার usage পাঠায় না, তাই আনুমানিক টোকেন গণনা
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

// ৩. Cohere Streaming / Fallback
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

// ৪. মাস্টার রাউটার: রিয়েল-টাইম স্ট্রিমিং + মাঝপথে অটো-সুইচ ও কন্টিনিউয়েশন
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
    throw { message: 'ড্যাশবোর্ডে কোনো সক্রিয় API Key যুক্ত করা নেই!', failedKeyIds: [] };
  }

  const hasMedia = messages.some((m) => m.mediaData);
  const filteredKeys = hasMedia
    ? candidateKeys.filter((k) => k.providerId === 'gemini')
    : candidateKeys;

  if (hasMedia && filteredKeys.length === 0) {
    throw {
      message:
        'ভিডিও বা ফাইল বিশ্লেষণের জন্য ড্যাশবোর্ডে অন্তত একটি সক্রিয় AI Studio (Gemini) API Key যুক্ত করুন।',
      failedKeyIds: [],
    };
  }

  const runLimitMs = (runDurationMinutes || 90) * 60 * 1000;
  const errors: string[] = [];
  const failedKeyIds: string[] = [];
  const sleptKeyIds: string[] = [];

  let combinedReply = '';
  let totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  let lastUsedKey: KeyEntry = filteredKeys[0];
  let lastUsedModel = '';
  let didSwitchMidStream = false;
  let handoffCount = 0;
  const MAX_HANDOFFS = 4; // একটি উত্তরে সর্বোচ্চ ৪ বার পর্যন্ত হ্যান্ডওভার

  for (let i = 0; i < filteredKeys.length; i++) {
    const keyItem = filteredKeys[i];
    const modelToUse =
      preferredModel && keyItem.models.includes(preferredModel)
        ? preferredModel
        : keyItem.models[0];

    if (!modelToUse) continue;

    // যদি আগের মডেল থেকে আংশিক লেখা এসে থাকে, তবে হ্যান্ডওভার কনটেক্সট তৈরি করা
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

    // চলমান লেখার মাঝেই ১–২ ঘণ্টার সময় পূর্ণ হয়েছে কি না চেক করার ফাংশন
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

    // কেস ১: লেখা সম্পূর্ণভাবে শেষ হয়েছে!
    if (stepResult.interruptedBy === 'none') {
      return {
        reply: combinedReply,
        usage: totalUsage,
        usedKeyId: lastUsedKey.id,
        usedProvider: lastUsedKey.providerName,
        usedModel: lastUsedModel || modelToUse,
        switched: didSwitchMidStream || lastUsedKey.id !== filteredKeys[0].id,
        sleptKeyIds,
        failedKeyIds,
      };
    }

    // কেস ২: চলমান লেখার মাঝেই ১–২ ঘণ্টা সময় পূর্ণ হয়েছে -> Auto-Sleep দিয়ে পরের মডেলে হ্যান্ডওভার
    if (stepResult.interruptedBy === 'time_limit') {
      sleptKeyIds.push(keyItem.id);
      if (hasMoreBackups && handoffCount < MAX_HANDOFFS) {
        didSwitchMidStream = true;
        handoffCount++;
        const nextKey = filteredKeys[i + 1];
        const nextModel =
          preferredModel && nextKey.models.includes(preferredModel)
            ? preferredModel
            : nextKey.models[0];
        callbacks.onSwitch?.(
          keyItem.providerName,
          nextKey.providerName,
          nextModel,
          'সময় পূর্ণ হওয়ায় Auto-Sleep ও লাইভ হ্যান্ডওভার'
        );
        continue;
      }
    }

    // কেস ৩: টোকেন লিমিট (MAX_TOKENS) শেষ হওয়ায় কোড মাঝপথে থেমেছে -> পরের স্লটে কন্টিনিউ
    if (stepResult.interruptedBy === 'max_tokens') {
      if (hasMoreBackups && handoffCount < MAX_HANDOFFS) {
        didSwitchMidStream = true;
        handoffCount++;
        const nextKey = filteredKeys[i + 1];
        const nextModel =
          preferredModel && nextKey.models.includes(preferredModel)
            ? preferredModel
            : nextKey.models[0];
        callbacks.onSwitch?.(
          keyItem.providerName,
          nextKey.providerName,
          nextModel,
          'আউটপুট লিমিট পূর্ণ হওয়ায় পরের মডেলে কন্টিনিউ'
        );
        continue;
      }
    }

    // কেস ৪: মাঝপথে Rate Limit (429) বা এরর খেয়েছে -> কুলডাউনে পাঠিয়ে পরের স্লটে সুইচ
    if (stepResult.interruptedBy === 'error') {
      errors.push(`${keyItem.providerName} (${modelToUse}): ${stepResult.errorMessage}`);
      if (
        stepResult.errorStatus === 429 ||
        stepResult.errorStatus === 402 ||
        stepResult.errorStatus === 403
      ) {
        failedKeyIds.push(keyItem.id);
      }

      if (hasMoreBackups && handoffCount < MAX_HANDOFFS) {
        if (combinedReply.length > 0) {
          didSwitchMidStream = true;
          handoffCount++;
          const nextKey = filteredKeys[i + 1];
          const nextModel =
            preferredModel && nextKey.models.includes(preferredModel)
              ? preferredModel
              : nextKey.models[0];
          callbacks.onSwitch?.(
            keyItem.providerName,
            nextKey.providerName,
            nextModel,
            'লিমিট শেষ হওয়ায় মাঝপথে অটো-সুইচ'
          );
        }
        continue;
      }
    }

    // যদি আংশিক লেখা ইতিমধ্যে জেনারেট হয়ে থাকে, তবে সেটা হারিয়ে না ফেলে রিটার্ন করা
    if (combinedReply.trim().length > 0) {
      return {
        reply: combinedReply,
        usage: totalUsage,
        usedKeyId: lastUsedKey.id,
        usedProvider: lastUsedKey.providerName,
        usedModel: lastUsedModel || modelToUse,
        switched: didSwitchMidStream || lastUsedKey.id !== filteredKeys[0].id,
        sleptKeyIds,
        failedKeyIds,
      };
    }
  }

  throw {
    message: 'সবগুলো যুক্ত করা API Key-এর লিমিট শেষ বা সাময়িক ত্রুটি দেখা দিয়েছে।',
    details: errors,
    failedKeyIds,
  };
}
