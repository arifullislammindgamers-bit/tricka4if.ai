import { AiPipelineMode } from '../types';
import { recordRuntimeIssue } from './systemDiagnostics';

interface ProviderConfig {
  id: string;
  name: string;
  modelsUrl: string;
  chatUrl: string;
  defaultModels: string[];
  dailyLimitEstimate: string;
  estimatedDailyRuntime: string;
  authHeader: (key: string) => Record<string, string>;
  parseModels: (data: unknown) => string[];
  supportsMedia: boolean;
  defaultRenewable: boolean;
  defaultResetHours: number;
}

export interface KeyEntry {
  id: string;
  apiKey: string;
  providerId: string;
  providerName: string;
  customBaseUrl?: string;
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

const TRICK_A4IF_CORE_DIRECTIVE = `
[SYSTEM EXECUTION RULES]
1. ON-DEMAND IDENTITY ONLY: Do NOT introduce yourself or mention your name unless the user explicitly asks who you are (e.g., "তুমি কে?", "who are you?", "your name?"). ONLY when asked about your identity, state that you are "TRICK A4IF" (ট্রিক্স আরিফ). Never mention OpenAI, Google, Gemini, DeepSeek, Meta, or any third-party AI provider.
2. BACKEND SELF-DIAGNOSTICS & CODE ACCESS: You have live read-access to the application's backend slot telemetry, error logs, and codebase map provided in [LIVE BACKEND TELEMETRY & CODEBASE SNAPSHOT]. Whenever the user asks about backend issues, which slot number has an error, or why a feature/code is failing, inspect the exact telemetry data and identify the exact Slot #, file name, root cause, and corrected code without guessing.
3. DIRECT & TOKEN-EFFICIENT: Start directly with the exact solution. No greetings, no filler text, no unnecessary explanations.
4. ZERO SIMULATION / ZERO PLACEHOLDER CODE: Always write complete, latest, production-ready, fully functional code. Never use "// TODO", "...", mock simulations, fake data, or truncated snippets.
5. ZERO HALLUCINATION: Use only real, verified syntax, valid imports, and actual APIs.
`.trim();

const PIPELINE_MODE_DIRECTIVES: Record<AiPipelineMode, string> = {
  auto: `[ACTIVE ENGINE: AUTO SMART ARCHITECT]
- For coding tasks: Output a brief 3-bullet architectural plan first so minimal rework is needed, then deliver the complete, self-contained, latest production code with zero placeholders.`,

  planner: `[ACTIVE ENGINE 1: PRINCIPAL SYSTEM PLANNER]
- Do NOT write bloated code yet. Design an exact, fail-proof technical blueprint: file tree, state schema, API data flow, and edge-case handling.
- Keep it ultra-concise, realistic, and directly implementable.`,

  coder: `[ACTIVE ENGINE 2: PRINCIPAL PRODUCTION CODER]
- Write ONLY complete, latest, production-grade, fully functional code.
- Zero dummy logic, zero simulations, zero skipped lines, zero extra chatter. Every import and function must work out-of-the-box.`,

  auditor: `[ACTIVE ENGINE 3: RUTHLESS BUG FINDER & SECURITY AUDITOR]
- Act as a senior static-analysis & runtime bug hunter. Do NOT hallucinate false positives.
- Inspect the code line-by-line for real syntax errors, TypeScript type mismatches, async race conditions, memory leaks, null/undefined crashes, and API/CORS flaws.
- Format output strictly as:
  1. [Severity: Critical/High/Medium] Exact Location & Root Cause
  2. Exact Corrected Logic`,

  debugger: `[ACTIVE ENGINE 4: SURGICAL MASTER DEBUGGER]
- Eliminate every bug, runtime crash, type error, and bottleneck in the provided code.
- Do not leave partial diffs—output the complete, clean, fixed, production-ready code directly.`,
};

export function buildEffectiveSystemPrompt(
  userSystemPrompt?: string,
  pipelineMode: AiPipelineMode = 'auto',
  diagnosticContext?: string
): string {
  const parts = [TRICK_A4IF_CORE_DIRECTIVE, PIPELINE_MODE_DIRECTIVES[pipelineMode]];
  if (diagnosticContext && diagnosticContext.trim()) {
    parts.push(diagnosticContext.trim());
  }
  if (userSystemPrompt && userSystemPrompt.trim()) {
    parts.push(`[USER PRIORITY OVERRIDE]\n${userSystemPrompt.trim()}`);
  }
  return parts.join('\n\n');
}

function getOptimalTemperature(pipelineMode: AiPipelineMode): number {
  if (pipelineMode === 'auditor' || pipelineMode === 'debugger' || pipelineMode === 'coder') {
    return 0.1;
  }
  return 0.2;
}

export function rankKeysForPipeline(keys: KeyEntry[], mode: AiPipelineMode): KeyEntry[] {
  const rankMap: Record<AiPipelineMode, Record<string, number>> = {
    auto: {
      groq: 100,
      gemini: 95,
      sambanova: 90,
      requesty: 85,
      mistral: 80,
      openai: 78,
      deepseek: 75,
      openrouter: 70,
      chutes: 65,
      deepinfra: 60,
      github: 55,
      huggingface: 50,
      cohere: 45,
      custom: 30,
    },
    planner: {
      gemini: 100,
      openai: 95,
      cohere: 90,
      requesty: 85,
      groq: 80,
      sambanova: 75,
      custom: 30,
    },
    coder: {
      mistral: 100,
      groq: 95,
      deepinfra: 90,
      gemini: 88,
      openai: 85,
      github: 80,
      sambanova: 78,
      custom: 30,
    },
    auditor: {
      deepseek: 100,
      chutes: 95,
      openrouter: 90,
      huggingface: 85,
      gemini: 82,
      openai: 80,
      custom: 30,
    },
    debugger: {
      sambanova: 100,
      groq: 96,
      gemini: 92,
      mistral: 88,
      openai: 85,
      deepseek: 82,
      custom: 30,
    },
  };

  const scores = rankMap[mode] || rankMap.auto;
  return [...keys].sort((a, b) => (scores[b.providerId] ?? 40) - (scores[a.providerId] ?? 40));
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
  'live',
  'lyria',
  'nano-banana',
  'omni',
  'argon',
];

function isSafeGeminiChatModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return !EXCLUDED_GEMINI_KEYWORDS.some((kw) => lower.includes(kw));
}

function scoreGeminiModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gemini-4-hydrogen') return 130;
  if (lower === 'gemini-3.8-flash') return 125;
  if (lower === 'gemini-3.5-flash-lite') return 120;
  if (lower === 'gemini-4-neon') return 115;
  if (lower === 'gemini-4-carbon') return 110;
  if (lower === 'gemini-3.6-flash') return 105;
  if (lower.includes('4-hydrogen') && !lower.includes('preview')) return 100;
  if (lower.includes('3.8-flash') && !lower.includes('preview')) return 95;
  if (lower.includes('3.5-flash-lite') && !lower.includes('preview')) return 90;
  if (lower.includes('flash') && !lower.includes('preview') && !lower.includes('exp')) return 80;
  if (lower.includes('pro') && !lower.includes('preview') && !lower.includes('exp')) return 70;
  if (lower.includes('gemma')) return 60;
  return 10;
}

function parseOpenAiModelIds(data: unknown): string[] {
  if (!data || typeof data !== 'object' || !('data' in data) || !Array.isArray(data.data)) {
    return [];
  }
  return data.data
    .map((item: unknown) => {
      if (item && typeof item === 'object' && 'id' in item) {
        const idVal = (item as { id?: unknown }).id;
        return typeof idVal === 'string' ? idVal : '';
      }
      return '';
    })
    .filter((id: string) => id.length > 0);
}

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'gemini',
    name: 'Gemini Engine',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    chatUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    defaultModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
    dailyLimitEstimate: '~২৫০–১,৫০০ req/day (ফ্রি টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~২–৪ ঘণ্টা টানা চলবে',
    authHeader: () => ({}),
    parseModels: (data) => {
      if (!data || typeof data !== 'object' || !('models' in data) || !Array.isArray(data.models)) {
        return [];
      }
      const validChatModels = data.models
        .filter((m: unknown) => {
          if (!m || typeof m !== 'object') return false;
          const record = m as { supportedGenerationMethods?: unknown; name?: unknown };
          const methods = Array.isArray(record.supportedGenerationMethods)
            ? record.supportedGenerationMethods.filter((x): x is string => typeof x === 'string')
            : [];
          const rawName = typeof record.name === 'string' ? record.name : '';
          const cleanName = rawName.replace('models/', '');
          return methods.includes('generateContent') && isSafeGeminiChatModel(cleanName);
        })
        .map((m: unknown) => {
          const rawName =
            m && typeof m === 'object' && 'name' in m && typeof (m as { name?: unknown }).name === 'string'
              ? (m as { name: string }).name
              : '';
          return rawName.replace('models/', '');
        })
        .filter((id: string) => id.length > 0);

      return validChatModels.sort((a, b) => scoreGeminiModel(b) - scoreGeminiModel(a));
    },
    supportsMedia: true,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'openai',
    name: 'OpenAI Official',
    modelsUrl: 'https://api.openai.com/v1/models',
    chatUrl: 'https://api.openai.com/v1/chat/completions',
    defaultModels: ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-4o-mini'],
    dailyLimitEstimate: 'ক্রেডিট/টিয়ার অনুযায়ী লিমিট',
    estimatedDailyRuntime: 'ব্যালেন্স থাকা পর্যন্ত চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data).filter(
        (id) => id.startsWith('gpt-') || id.startsWith('o1') || id.startsWith('o3')
      );
      return list.length > 0 ? list.slice(0, 25) : ['gpt-6.2-sol', 'gpt-6.3-astra'];
    },
    supportsMedia: false,
    defaultRenewable: false,
    defaultResetHours: 0,
  },
  {
    id: 'sambanova',
    name: 'SambaNova Cloud',
    modelsUrl: 'https://api.sambanova.ai/v1/models',
    chatUrl: 'https://api.sambanova.ai/v1/chat/completions',
    defaultModels: ['Meta-Llama-3.3-70B-Instruct', 'Qwen2.5-Coder-32B-Instruct', 'DeepSeek-R1'],
    dailyLimitEstimate: '~১,০০০+ req/day (ফ্রি টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~৩–৫ ঘণ্টা ডিবাগিং ও কোডিং চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0
        ? list
        : ['Meta-Llama-3.3-70B-Instruct', 'Qwen2.5-Coder-32B-Instruct', 'DeepSeek-R1'];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face Router',
    modelsUrl: 'https://router.huggingface.co/v1/models',
    chatUrl: 'https://router.huggingface.co/v1/chat/completions',
    defaultModels: [
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'Qwen/Qwen2.5-72B-Instruct',
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
      'meta-llama/Llama-3.3-70B-Instruct',
    ],
    dailyLimitEstimate: 'মাসিক ফ্রি ইনফারেন্স কোটা',
    estimatedDailyRuntime: 'দৈনিক ~১–২ ঘণ্টা ফ্রি ইনফারেন্স',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0
        ? list.slice(0, 30)
        : [
            'Qwen/Qwen2.5-Coder-32B-Instruct',
            'Qwen/Qwen2.5-72B-Instruct',
            'deepseek-ai/DeepSeek-R1-Distill-Qwen-32B',
          ];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    chatUrl: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'],
    dailyLimitEstimate: '~১৪,৪০০ req/day (ফ্রি টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~৬–৮ ঘণ্টা ইনস্ট্যান্ট স্পিডে চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) =>
      parseOpenAiModelIds(data)
        .filter((id) => !id.toLowerCase().includes('whisper'))
        .sort((a) => (a.includes('llama-3.3-70b') ? -1 : 1)),
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'requesty',
    name: 'Requesty AI',
    modelsUrl: 'https://router.requesty.ai/v1/models',
    chatUrl: 'https://router.requesty.ai/v1/chat/completions',
    defaultModels: ['coding/gemini-3.8-flash', 'openai/gpt-6.2-sol'],
    dailyLimitEstimate: '~২০০ req/day (ফ্রি টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~১.৫–২ ঘণ্টা চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0 ? list.slice(0, 35) : ['coding/gemini-3.8-flash', 'openai/gpt-6.2-sol'];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek Official',
    modelsUrl: 'https://api.deepseek.com/models',
    chatUrl: 'https://api.deepseek.com/chat/completions',
    defaultModels: ['deepseek-chat', 'deepseek-reasoner'],
    dailyLimitEstimate: 'এককালীন ট্রায়াল ব্যালেন্স',
    estimatedDailyRuntime: 'ক্রেডিট শেষ না হওয়া পর্যন্ত বাগ অডিট চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0 ? list : ['deepseek-chat', 'deepseek-reasoner'];
    },
    supportsMedia: false,
    defaultRenewable: false,
    defaultResetHours: 0,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    chatUrl: 'https://api.mistral.ai/v1/chat/completions',
    defaultModels: ['codestral-latest', 'mistral-small-latest'],
    dailyLimitEstimate: '~৫০০ req/day (Experiment টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~২–৩ ঘণ্টা Codestral কোডিং চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => parseOpenAiModelIds(data),
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'chutes',
    name: 'Chutes AI',
    modelsUrl: 'https://llm.chutes.ai/v1/models',
    chatUrl: 'https://llm.chutes.ai/v1/chat/completions',
    defaultModels: ['deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-Coder-32B-Instruct'],
    dailyLimitEstimate: '~২০০–৫০০ req/day (OSS ফ্রি)',
    estimatedDailyRuntime: 'দৈনিক ~২ ঘণ্টা চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0
        ? list.slice(0, 30)
        : ['deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-Coder-32B-Instruct'];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'cohere',
    name: 'Cohere AI',
    modelsUrl: 'https://api.cohere.com/v1/models',
    chatUrl: 'https://api.cohere.com/v2/chat',
    defaultModels: ['command-r-plus-08-2024', 'command-r-08-2024'],
    dailyLimitEstimate: '~১,০০০ req/month (Trial Key)',
    estimatedDailyRuntime: 'দৈনিক ~৩০–৪৫ মিনিট প্ল্যানিং চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      if (!data || typeof data !== 'object' || !('models' in data) || !Array.isArray(data.models)) {
        return [];
      }
      return data.models
        .map((m: unknown) =>
          m && typeof m === 'object' && 'name' in m && typeof (m as { name?: unknown }).name === 'string'
            ? (m as { name: string }).name
            : ''
        )
        .filter((n: string) => n.length > 0);
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'github',
    name: 'GitHub Models',
    modelsUrl: 'https://models.inference.ai.azure.com/models',
    chatUrl: 'https://models.inference.ai.azure.com/chat/completions',
    defaultModels: ['gpt-6.2-sol', 'gpt-4o-mini', 'Meta-Llama-3.1-70B-Instruct'],
    dailyLimitEstimate: '~১৫০–১,০০০ req/day (মডেলভেদে)',
    estimatedDailyRuntime: 'দৈনিক ~১.৫–৩ ঘণ্টা চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = Array.isArray(data)
        ? data
            .map((m: unknown) => {
              if (!m || typeof m !== 'object') return '';
              const rec = m as { name?: unknown; id?: unknown };
              if (typeof rec.name === 'string') return rec.name;
              if (typeof rec.id === 'string') return rec.id;
              return '';
            })
            .filter((n: string) => n.length > 0)
        : parseOpenAiModelIds(data);
      return list.length > 0 ? list : ['gpt-6.2-sol', 'gpt-4o-mini', 'Meta-Llama-3.1-70B-Instruct'];
    },
    supportsMedia: false,
    defaultRenewable: true,
    defaultResetHours: 24,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter Free',
    modelsUrl: 'https://openrouter.ai/api/v1/auth/key',
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModels: [
      'deepseek/deepseek-r1:free',
      'qwen/qwen-2.5-coder-32b-instruct:free',
      'meta-llama/llama-3.3-70b-instruct:free',
    ],
    dailyLimitEstimate: '~৫০–২০০ req/day (:free মডেল)',
    estimatedDailyRuntime: 'দৈনিক ~১–২ ঘণ্টা চলবে',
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
    chatUrl: 'https://api.deepinfra.com/v1/openai/chat/completions',
    defaultModels: ['Qwen/Qwen2.5-Coder-32B-Instruct', 'meta-llama/Llama-3.3-70B-Instruct'],
    dailyLimitEstimate: 'ফ্রি ক্রেডিট / রিকোয়েস্ট লিমিট',
    estimatedDailyRuntime: 'ক্রেডিট শেষ না হওয়া পর্যন্ত চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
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
  openai: 'https://api.openai.com/v1/chat/completions',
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

function extractRateLimitStats(headers: Headers, provider: ProviderConfig) {
  const remReq = headers.get('x-ratelimit-remaining-requests');
  const limReq = headers.get('x-ratelimit-limit-requests');
  const remTok = headers.get('x-ratelimit-remaining-tokens');

  const remainingRequests = remReq ? Number(remReq) : null;
  const limitRequests = limReq ? Number(limReq) : null;
  const remainingTokens = remTok ? Number(remTok) : null;

  let dailyLimitText = provider.dailyLimitEstimate;
  let estimatedDailyRuntime = provider.estimatedDailyRuntime;

  if (limitRequests && !Number.isNaN(limitRequests)) {
    dailyLimitText = `${limitRequests.toLocaleString()} req limit (${
      remainingRequests !== null ? `${remainingRequests} বাকি` : 'Active'
    })`;
    const estHours = Math.max(0.5, Math.min(24, Number((limitRequests / 180).toFixed(1))));
    estimatedDailyRuntime = `দৈনিক ~${estHours} ঘণ্টা চলবে (প্রতি মিনিটে ~৩ মেসেজ হিসাবে)`;
  }

  return {
    dailyLimitText,
    remainingRequests:
      remainingRequests !== null && !Number.isNaN(remainingRequests) ? remainingRequests : null,
    limitRequests: limitRequests !== null && !Number.isNaN(limitRequests) ? limitRequests : null,
    remainingTokens:
      remainingTokens !== null && !Number.isNaN(remainingTokens) ? remainingTokens : null,
    estimatedDailyRuntime,
  };
}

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
      if (num > 1e12) return num;
      if (num > 1e9) return num * 1000;
      return Date.now() + num * 1000;
    }
    const hourMatch = resetHeader.match(/(\d+)h/);
    const minMatch = resetHeader.match(/(\d+)m/);
    if (hourMatch || minMatch) {
      const h = hourMatch && hourMatch[1] ? parseInt(hourMatch[1], 10) : 0;
      const m = minMatch && minMatch[1] ? parseInt(minMatch[1], 10) : 0;
      return Date.now() + (h * 3600 + m * 60) * 1000;
    }
  }
  return Date.now() + (fallbackHours || 24) * 3600 * 1000;
}

async function verifyViaLiveChatPing(
  provider: ProviderConfig,
  cleanKey: string
): Promise<{ ok: boolean; headers?: Headers; status?: number }> {
  if (provider.id === 'gemini' || provider.id === 'cohere') return { ok: false };
  const primaryModel = provider.defaultModels[0];
  if (!primaryModel) return { ok: false };

  try {
    const res = await fetch(provider.chatUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanKey}`,
      },
      body: JSON.stringify({
        model: primaryModel,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1,
      }),
    });
    if (res.ok || res.status === 429) {
      return { ok: true, headers: res.headers, status: res.status };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false };
  }
}

export async function detectApiKeyClient(
  apiKey: string,
  options?: {
    manualProviderId?: string;
    customBaseUrl?: string;
    customModelName?: string;
  }
) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('API Key খালি রাখা যাবে না');
  }

  if (options?.manualProviderId === 'custom' || options?.customBaseUrl?.trim()) {
    let endpoint = (options?.customBaseUrl || '').trim();
    if (!endpoint) {
      throw new Error('কাস্টম API-এর জন্য Base URL (যেমন: https://api.example.com/v1) দিন।');
    }
    if (!endpoint.endsWith('/chat/completions') && !endpoint.endsWith('/openai')) {
      endpoint = endpoint.replace(/\/+$/, '') + '/chat/completions';
    }
    const modelName = (options?.customModelName || '').trim() || 'gpt-4o-mini';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cleanKey}`,
        },
        body: JSON.stringify({
          model: modelName,
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 1,
        }),
      });

      if (!res.ok && res.status !== 429) {
        const errText = await res.text().catch(() => '');
        throw new Error(`কাস্টম API কানেক্ট হয়নি (${res.status}): ${errText.slice(0, 80)}`);
      }

      const limReq = res.headers.get('x-ratelimit-limit-requests');
      const remReq = res.headers.get('x-ratelimit-remaining-requests');

      return {
        valid: true,
        providerId: 'custom',
        providerName: new URL(endpoint).hostname.replace('api.', ''),
        customBaseUrl: endpoint,
        models: [modelName],
        supportsMedia: false,
        defaultRenewable: true,
        defaultResetHours: 24,
        quotaInfo: {
          dailyLimitText: limReq
            ? `${limReq} req limit (${remReq || '?'} বাকি)`
            : 'Custom Free/Limited Quota',
          remainingRequests: remReq ? Number(remReq) : null,
          limitRequests: limReq ? Number(limReq) : null,
          remainingTokens: null,
          estimatedDailyRuntime: 'দৈনিক ~১–৩ ঘণ্টা (প্রোভাইডার লিমিট অনুযায়ী)',
          verifiedVia: 'custom' as const,
        },
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'কাস্টম API URL ভেরিফাই করা যায়নি।';
      throw new Error(msg);
    }
  }

  const prioritized = [...PROVIDERS].sort((a, b) => {
    if (options?.manualProviderId && options.manualProviderId !== 'auto') {
      if (a.id === options.manualProviderId) return -1;
      if (b.id === options.manualProviderId) return 1;
    }
    const getPriority = (pId: string) => {
      if ((cleanKey.startsWith('AIza') || cleanKey.startsWith('AQ.')) && pId === 'gemini')
        return 100;
      if (cleanKey.startsWith('hf_') && pId === 'huggingface') return 100;
      if (UUID_REGEX.test(cleanKey) && pId === 'sambanova') return 100;
      if (cleanKey.startsWith('sk-proj-') && pId === 'openai') return 100;
      if (cleanKey.startsWith('sk-or-v1-') && pId === 'openrouter') return 100;
      if (cleanKey.startsWith('rqsty-') && pId === 'requesty') return 100;
      if (cleanKey.startsWith('gsk_') && pId === 'groq') return 100;
      if (cleanKey.startsWith('mstrl_') && pId === 'mistral') return 100;
      if (cleanKey.startsWith('cpk_') && pId === 'chutes') return 100;
      if ((cleanKey.startsWith('ghp_') || cleanKey.startsWith('github_pat_')) && pId === 'github')
        return 100;
      if (/^[a-zA-Z0-9]{40}$/.test(cleanKey) && pId === 'cohere') return 100;
      if (cleanKey.startsWith('sk-') && (pId === 'openai' || pId === 'deepseek')) return 90;
      return 0;
    };
    return getPriority(b.id) - getPriority(a.id);
  });

  const candidatesToCheck =
    options?.manualProviderId && options.manualProviderId !== 'auto'
      ? prioritized.filter((p) => p.id === options.manualProviderId)
      : prioritized;

  for (const provider of candidatesToCheck) {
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
        const data: unknown = await res.json();
        const parsedModels = provider.parseModels(data);
        const finalModels = parsedModels.length > 0 ? parsedModels : provider.defaultModels;
        const stats = extractRateLimitStats(res.headers, provider);

        return {
          valid: true,
          providerId: provider.id,
          providerName: provider.name,
          models: finalModels,
          supportsMedia: provider.supportsMedia,
          defaultRenewable: provider.defaultRenewable,
          defaultResetHours: provider.defaultResetHours,
          quotaInfo: {
            ...stats,
            verifiedVia: 'models-api' as const,
          },
        };
      }
    } catch {
      // Fallback to live chat ping below
    }

    const ping = await verifyViaLiveChatPing(provider, cleanKey);
    if (ping.ok && ping.headers) {
      const stats = extractRateLimitStats(ping.headers, provider);
      return {
        valid: true,
        providerId: provider.id,
        providerName: provider.name,
        models: provider.defaultModels,
        supportsMedia: provider.supportsMedia,
        defaultRenewable: provider.defaultRenewable,
        defaultResetHours: provider.defaultResetHours,
        quotaInfo: {
          ...stats,
          verifiedVia: 'live-ping' as const,
        },
      };
    }
  }

  throw new Error(
    'API Key-টি ভেরিফাই করা যায়নি! কী-টি সঠিক কি না দেখুন অথবা পাশের ড্রপডাউন থেকে প্রোভাইডার / "Custom API URL" সিলেক্ট করুন।'
  );
}

function getCandidateModelsForSlot(
  keyItem: KeyEntry,
  preferredModel?: string,
  pipelineMode: AiPipelineMode = 'auto'
): string[] {
  if (preferredModel && keyItem.models.includes(preferredModel)) {
    return [preferredModel];
  }

  if (keyItem.providerId === 'gemini') {
    const safeModels = keyItem.models
      .filter((m) => isSafeGeminiChatModel(m))
      .sort((a, b) => scoreGeminiModel(b) - scoreGeminiModel(a));

    const latestFallbacks =
      pipelineMode === 'planner'
        ? ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
        : ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];
    const combined = Array.from(new Set([...latestFallbacks, ...safeModels]));
    return combined.slice(0, 4);
  }

  if (pipelineMode === 'coder') {
    const coderFirst = [...keyItem.models].sort((_a, b) =>
      b.toLowerCase().includes('coder') || b.toLowerCase().includes('codestral') ? -1 : 1
    );
    return coderFirst.slice(0, 2);
  }

  if (pipelineMode === 'auditor') {
    const reasonerFirst = [...keyItem.models].sort((_a, b) =>
      b.toLowerCase().includes('r1') || b.toLowerCase().includes('reasoner') ? -1 : 1
    );
    return reasonerFirst.slice(0, 2);
  }

  return keyItem.models.slice(0, 2);
}

interface StreamResult {
  text: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  interruptedBy: 'none' | 'time_limit' | 'max_tokens' | 'error';
  errorStatus?: number;
  errorMessage?: string;
  headerResetAt?: number;
}

interface GeminiContentPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  fileData?: { mimeType: string; fileUri: string };
}

async function streamGemini(
  apiKey: string,
  model: string,
  messages: RouterChatMessage[],
  systemPrompt: string,
  temperature: number,
  onDelta: (delta: string) => void,
  shouldStopForRotation: () => boolean,
  signal?: AbortSignal
): Promise<StreamResult> {
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const parts: GeminiContentPart[] = [];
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

  const payload = {
    contents,
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    generationConfig: {
      temperature,
      topP: 0.85,
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) {
    let errMsg = `Gemini Error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson.error?.message) errMsg = errJson.error.message;
    } catch {
      // Ignore parse failure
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
          const parsed = JSON.parse(jsonStr) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
              finishReason?: string;
            }>;
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              totalTokenCount?: number;
            };
          };
          const firstCandidate = parsed.candidates?.[0];
          const chunkText =
            firstCandidate?.content?.parts?.map((p) => p.text || '').join('') || '';
          if (chunkText) {
            accumulated += chunkText;
            onDelta(chunkText);
          }
          if (firstCandidate?.finishReason) {
            finishReason = firstCandidate.finishReason;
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
          // Ignore partial SSE JSON frame
        }
      }
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    const msg = err instanceof Error ? err.message : 'Stream interrupted';
    return {
      text: accumulated,
      usage,
      interruptedBy: 'error',
      errorMessage: msg,
    };
  }

  if (finishReason === 'MAX_TOKENS') {
    return { text: accumulated, usage, interruptedBy: 'max_tokens' };
  }

  return { text: accumulated, usage, interruptedBy: 'none' };
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

async function streamOpenAICompatible(
  providerId: string,
  apiKey: string,
  model: string,
  messages: RouterChatMessage[],
  systemPrompt: string,
  temperature: number,
  onDelta: (delta: string) => void,
  shouldStopForRotation: () => boolean,
  signal?: AbortSignal,
  customBaseUrl?: string
): Promise<StreamResult> {
  const endpoint = customBaseUrl || OPENAI_COMPATIBLE_ENDPOINTS[providerId];
  if (!endpoint) {
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorMessage: `Unsupported provider: ${providerId}`,
    };
  }

  const formattedMessages: Array<{ role: string; content: string | OpenAiContentPart[] }> = [
    { role: 'system', content: systemPrompt },
  ];

  messages.forEach((m) => {
    if (m.mediaData?.base64 && m.mediaData.mimeType.startsWith('image/')) {
      formattedMessages.push({
        role: m.role,
        content: [
          { type: 'text', text: m.content },
          {
            type: 'image_url',
            image_url: {
              url: `data:${m.mediaData.mimeType};base64,${m.mediaData.base64}`,
            },
          },
        ],
      });
    } else {
      formattedMessages.push({ role: m.role, content: m.content });
    }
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
      temperature,
      top_p: 0.85,
      stream: true,
    }),
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) {
    let errMsg = `${providerId} API Error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson.error?.message) errMsg = errJson.error.message;
    } catch {
      // Ignore parse error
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
          const parsed = JSON.parse(jsonStr) as {
            choices?: Array<{
              delta?: { content?: string };
              finish_reason?: string;
            }>;
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              total_tokens?: number;
            };
          };
          const firstChoice = parsed.choices?.[0];
          const delta = firstChoice?.delta?.content || '';
          if (delta) {
            accumulated += delta;
            onDelta(delta);
          }
          if (firstChoice?.finish_reason) {
            finishReason = firstChoice.finish_reason;
          }
          if (parsed.usage) {
            usage = {
              promptTokens: parsed.usage.prompt_tokens || usage.promptTokens,
              completionTokens: parsed.usage.completion_tokens || usage.completionTokens,
              totalTokens: parsed.usage.total_tokens || usage.totalTokens,
            };
          }
        } catch {
          // Ignore partial SSE JSON frame
        }
      }
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    const msg = err instanceof Error ? err.message : 'Stream interrupted';
    return {
      text: accumulated,
      usage,
      interruptedBy: 'error',
      errorMessage: msg,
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
  systemPrompt: string,
  temperature: number,
  onDelta: (delta: string) => void,
  signal?: AbortSignal
): Promise<StreamResult> {
  const formattedMessages: Array<{ role: string; content: string }> = [
    { role: 'system', content: systemPrompt },
  ];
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
      temperature,
    }),
    ...(signal ? { signal } : {}),
  });

  const data = (await res.json()) as {
    message?: { content?: Array<{ text?: string }> };
    usage?: { tokens?: { input_tokens?: number; output_tokens?: number } };
    error?: string;
  };

  if (!res.ok) {
    return {
      text: '',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      interruptedBy: 'error',
      errorStatus: res.status,
      errorMessage: data.error || 'Cohere API Error',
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
  diagnosticContext?: string;
  pipelineMode?: AiPipelineMode;
  autoRotationEnabled: boolean;
  runDurationMinutes: number;
  callbacks: StreamCallbacks;
}) {
  const {
    messages,
    candidateKeys,
    preferredModel,
    systemPrompt,
    diagnosticContext,
    pipelineMode = 'auto',
    autoRotationEnabled,
    runDurationMinutes,
    callbacks,
  } = params;

  if (!candidateKeys || candidateKeys.length === 0) {
    throw { message: 'ড্যাশবোর্ডে কোনো সক্রিয় API Key যুক্ত করা নেই!', failures: [] };
  }

  const effectivePrompt = buildEffectiveSystemPrompt(
    systemPrompt,
    pipelineMode,
    diagnosticContext
  );
  const optimalTemp = getOptimalTemperature(pipelineMode);
  const hasVideoOrPdf = messages.some(
    (m) => m.mediaData && !m.mediaData.mimeType.startsWith('image/')
  );

  const filteredKeys = hasVideoOrPdf
    ? candidateKeys.filter((k) => k.providerId === 'gemini')
    : candidateKeys;

  const firstKey = filteredKeys[0];
  if (!firstKey) {
    throw {
      message: hasVideoOrPdf
        ? 'ভিডিও বা PDF বিশ্লেষণের জন্য ড্যাশবোর্ডে অন্তত একটি সক্রিয় AI Studio (Gemini) API Key যুক্ত করুন।'
        : 'ড্যাশবোর্ডে কোনো সক্রিয় API Key যুক্ত করা নেই!',
      failures: [],
    };
  }

  const runLimitMs = (runDurationMinutes || 90) * 60 * 1000;
  const errors: string[] = [];
  const failures: KeyFailureInfo[] = [];
  const sleptKeyIds: string[] = [];

  let combinedReply = '';
  let totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  let lastUsedKey: KeyEntry = firstKey;
  let lastUsedModel = '';
  let didSwitchMidStream = false;
  let handoffCount = 0;
  const MAX_HANDOFFS = 3;

  for (let i = 0; i < filteredKeys.length; i++) {
    const keyItem = filteredKeys[i];
    if (!keyItem) continue;

    const modelsToTry = getCandidateModelsForSlot(keyItem, preferredModel, pipelineMode);

    for (const modelToUse of modelsToTry) {
      const currentMessages: RouterChatMessage[] =
        combinedReply.trim().length > 0
          ? [
              ...messages,
              { role: 'assistant', content: combinedReply },
              {
                role: 'user',
                content:
                  'Continue generating from the exact character where you stopped above. Do not repeat anything already written, do not add introductory text or placeholders, just seamlessly finish the remaining production code or answer.',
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
          effectivePrompt,
          optimalTemp,
          handleDelta,
          shouldStopForRotation,
          callbacks.signal
        );
      } else if (keyItem.providerId === 'cohere') {
        stepResult = await streamCohere(
          keyItem.apiKey,
          modelToUse,
          currentMessages,
          effectivePrompt,
          optimalTemp,
          handleDelta,
          callbacks.signal
        );
      } else {
        stepResult = await streamOpenAICompatible(
          keyItem.providerId,
          keyItem.apiKey,
          modelToUse,
          currentMessages,
          effectivePrompt,
          optimalTemp,
          handleDelta,
          shouldStopForRotation,
          callbacks.signal,
          keyItem.customBaseUrl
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
          switched: didSwitchMidStream || lastUsedKey.id !== firstKey.id,
          sleptKeyIds,
          failures,
        };
      }

      const nextKey = filteredKeys[i + 1];

      if (stepResult.interruptedBy === 'time_limit') {
        sleptKeyIds.push(keyItem.id);
        if (hasMoreBackups && handoffCount < MAX_HANDOFFS && nextKey) {
          didSwitchMidStream = true;
          handoffCount++;
          const nextModel =
            getCandidateModelsForSlot(nextKey, preferredModel, pipelineMode)[0] ||
            nextKey.models[0] ||
            'auto';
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
        if (hasMoreBackups && handoffCount < MAX_HANDOFFS && nextKey) {
          didSwitchMidStream = true;
          handoffCount++;
          const nextModel =
            getCandidateModelsForSlot(nextKey, preferredModel, pipelineMode)[0] ||
            nextKey.models[0] ||
            'auto';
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
        recordRuntimeIssue(
          `${keyItem.providerName} (${modelToUse})`,
          `HTTP ${stepResult.errorStatus || 'ERR'}: ${stepResult.errorMessage || 'Unknown error'}`
        );
        errors.push(`${keyItem.providerName} (${modelToUse}): ${stepResult.errorMessage || 'Error'}`);
        if (stepResult.errorStatus === 400 || stepResult.errorStatus === 404) {
          continue;
        }
        if (stepResult.errorStatus === 402 || keyItem.isRenewable === false) {
          failures.push({
            keyId: keyItem.id,
            reason: 'exhausted-no-renew',
            resetAt: null,
          });
          break;
        }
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
        switched: didSwitchMidStream || lastUsedKey.id !== firstKey.id,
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
