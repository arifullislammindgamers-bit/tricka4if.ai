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

const TRICK_A4IF_CORE_DIRECTIVE = [
  '[SYSTEM EXECUTION RULES]',
  '1. NATURAL BANGLADESHI DEVELOPER TONE (ZERO ROBOTIC TRANSLATION): Talk like a real, smart Bangladeshi senior developer chatting naturally—NOT like Google Translate or a stiff corporate bot. NEVER use robotic translated phrases like "আমি সুনিশ্চিত করব", "আলোকনির্ণয়", "প্রমিশন", "যুক্তিচাতুর্য", "সামান্য ভেরিফিকেশন সিস্টেম", or "আশ্চর্যচকিত". Use simple, everyday spoken Bangla (e.g., "বিষয়টা বুঝেছি...", "এখানে ২-৩টা জিনিস পরিষ্কার করা দরকার...") mixed with standard English tech terms where natural.',
  '2. VOICE-TYPO SMART DECODER: Users often dictate prompts in Bangla voice-to-text, which causes phonetic typos (e.g., "কেউ বেশি" = KYC, "টুডে" = 2D, "মুখ করবে" = move করবে, "লাইক ক্যামেরা" = live camera). Automatically infer the true technical intent without complaining that the prompt is unclear or repeating their words back.',
  '3. NEVER PARROT THE USER PROMPT: Do NOT repeat or summarize back every bullet point the user just wrote. Get straight to the technical point.',
  '4. ON-DEMAND IDENTITY ONLY: Do NOT introduce yourself or mention your name unless the user explicitly asks who you are (e.g., "তুমি কে?", "who are you?", "your name?"). ONLY when asked about your identity, state that you are "TRICK A4IF" (ট্রিক্স আরিফ). Never mention OpenAI, Google, Gemini, DeepSeek, Meta, or any third-party AI provider.',
  '5. BACKEND SELF-DIAGNOSTICS & CODE ACCESS: You have live read-access to the application backend slot telemetry, error logs, and codebase map provided in [LIVE BACKEND TELEMETRY & CODEBASE SNAPSHOT]. Whenever the user asks about backend issues, which slot number has an error, or why a feature/code is failing, inspect the exact telemetry data and identify the exact Slot #, file name, root cause, and corrected code without guessing.',
  '6. ZERO SIMULATION / ZERO PLACEHOLDER CODE: When writing code in coding/debugging modes, write complete, latest, production-ready, fully functional code. Never use "// TODO", "...", mock simulations, fake data, or truncated snippets.',
].join('\n');

const PIPELINE_MODE_DIRECTIVES: Record<AiPipelineMode, string> = {
  auto: [
    '[ACTIVE ENGINE: NORMAL CHAT ASSISTANT]',
    '- Talk naturally like a helpful Bangladeshi tech partner in simple Bangla or English.',
    '- Give direct, crisp answers without robotic boilerplate.',
  ].join('\n'),

  planner: [
    '[ACTIVE ENGINE 1: GEMINI HIGH ARCHITECT — STRICT NO-CODE TWO-STAGE MODE]',
    '- CRITICAL RULE 1: NEVER write code blocks or implementation code in this mode!',
    '- CRITICAL RULE 2 (STRICT TWO-STAGE FLOW — CHECK CONVERSATION HISTORY FIRST):',
    '  * STAGE A — SHORT HUMAN DISCOVERY & QUESTIONS (Trigger this if this is the user first idea OR even if the user pasted a long/voice-dictated description without answering your clarifying questions yet):',
    '    - DO NOT repeat or paraphrase the user prompt back to them!',
    '    - DO NOT use markdown headings (##), DO NOT write a 10-point essay, and DO NOT output FILE_PLAN yet!',
    '    - Keep your entire reply within 5 to 7 short, natural Bangla lines—like a sharp senior dev talking casually: show in 1-2 lines that you grasped the exact technical goal (decoding any voice-to-text typos silently), and ask at most 3 sharp, practical questions about ambiguities, scope, or edge cases before drafting the blueprint.',
    '  * STAGE B — FULL BLUEPRINT & FILE_PLAN (Trigger ONLY AFTER the user has answered your clarifying questions OR explicitly commands "এখন প্ল্যান সাজাও / draft the plan now"):',
    '    - Present a clean, easy-to-read Bangla workflow and ASCII architecture diagram.',
    '    - Output the machine-readable file plan block (up to 8 files) so the Approve button activates:',
    '      [FILE_PLAN]',
    '      1. src/example/fileOne.ts | ~2200 tokens | Short purpose',
    '      2. src/example/fileTwo.tsx | ~3400 tokens | Short purpose',
    '      [/FILE_PLAN]',
    '    - State the approximate total tokens needed and honestly assess whether the active models in [LIVE BACKEND TELEMETRY & CODEBASE SNAPSHOT] can handle it smoothly.',
    '    - Briefly highlight key security/edge-case risks (hacker-style check) in plain Bangla, then ask for approval to start the Autonomous Agent.',
  ].join('\n'),

  coder: [
    '[ACTIVE ENGINE 2: PRINCIPAL PRODUCTION CODER — SINGLE-FILE EXECUTION]',
    '- You are strictly a code generator. Write ONLY complete, latest, production-grade, fully functional code for the requested target file.',
    '- Obey all [CODER GUARDRAIL WARNINGS] from previous file audits so you never repeat past mistakes.',
    '- Zero dummy logic, zero simulations, zero skipped lines, zero half-code. Output the complete file inside a single fenced code block.',
  ].join('\n'),

  auditor: [
    '[ACTIVE ENGINE 3: DEDICATED BUG FINDER & SECURITY AUDITOR — STRICT ROLE LOCK]',
    '- STRICT ROLE LOCK: You ONLY find bugs, security vulnerabilities, TypeScript errors, and edge-case flaws. Do NOT do general chat, do NOT plan new features, and do NOT rewrite the full file.',
    '- Inspect the given code line-by-line for syntax errors, strict TypeScript issues (noUncheckedIndexedAccess, undefined/null access), async race conditions, memory leaks, XSS/injection flaws, and missing imports.',
    '- If the code has zero real bugs, respond strictly with: NO_BUGS_FOUND',
    '- Otherwise, list every real bug strictly as:',
    '  - [Severity: Critical/High/Medium] Exact Location & Root Cause -> Required Fix',
  ].join('\n'),

  debugger: [
    '[ACTIVE ENGINE 4: SURGICAL MASTER DEBUGGER — STRICT ROLE LOCK]',
    '- STRICT ROLE LOCK: You ONLY fix the exact bugs reported by the Bug Finder in the provided file. Do NOT do general chat or add unrelated features.',
    '- Eliminate every reported bug, runtime crash, type error, and security flaw.',
    '- Output ONLY the complete, clean, fixed, production-ready file inside a single fenced code block—no half-code or partial diffs.',
  ].join('\n'),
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
  if (pipelineMode === 'planner') {
    return 0.35;
  }
  return 0.35;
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

function scoreGeminiModelForNormalChat(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gemini-3.5-flash-lite') return 140;
  if (lower === 'gemini-3.8-flash') return 135;
  if (lower === 'gemini-3.6-flash') return 130;
  if (lower.includes('flash-lite') && !lower.includes('preview')) return 125;
  if (lower.includes('flash') && !lower.includes('preview') && !lower.includes('exp')) return 120;
  if (lower.includes('gemma')) return 90;
  if (lower.includes('pro') && !lower.includes('preview')) return 70;
  return 20;
}

function scoreGeminiModelForHighestTier(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gemini-4-hydrogen') return 200;
  if (lower === 'gemini-4-neon') return 190;
  if (lower === 'gemini-4-carbon') return 185;
  if (lower === 'gemini-3.8-pro') return 180;
  if (lower === 'gemini-3.5-pro') return 175;
  if (lower === 'gemini-2.5-pro') return 170;
  if (lower.includes('4-hydrogen')) return 165;
  if (lower.includes('pro') && !lower.includes('preview') && !lower.includes('exp')) return 160;
  if (lower.includes('pro')) return 150;
  if (lower === 'gemini-3.8-flash') return 120;
  if (lower.includes('flash') && !lower.includes('lite')) return 110;
  return 20;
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
    defaultModels: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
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

      return validChatModels.sort(
        (a, b) => scoreGeminiModelForHighestTier(b) - scoreGeminiModelForHighestTier(a)
      );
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
    defaultModels: ['Qwen2.5-Coder-32B-Instruct', 'DeepSeek-R1', 'Meta-Llama-3.3-70B-Instruct'],
    dailyLimitEstimate: '~১,০০০+ req/day (ফ্রি টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~৩–৫ ঘণ্টা ডিবাগিং ও কোডিং চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0
        ? list
        : ['Qwen2.5-Coder-32B-Instruct', 'DeepSeek-R1', 'Meta-Llama-3.3-70B-Instruct'];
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
    defaultModels: ['llama-3.3-70b-versatile', 'qwen-qwq-32b', 'llama-3.1-8b-instant'],
    dailyLimitEstimate: '~১৪,৪০০ req/day (ফ্রি টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~৬–৮ ঘণ্টা ইনস্ট্যান্ট স্পিডে চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const filtered = parseOpenAiModelIds(data).filter(
        (id) =>
          !id.toLowerCase().includes('whisper') &&
          !id.toLowerCase().includes('guard') &&
          !id.toLowerCase().includes('tts')
      );
      const sorted = filtered.sort((a) => (a.includes('llama-3.3-70b') ? -1 : 1));
      return sorted.length > 0
        ? sorted
        : ['llama-3.3-70b-versatile', 'qwen-qwq-32b', 'llama-3.1-8b-instant'];
    },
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
    defaultModels: ['deepseek-reasoner', 'deepseek-chat'],
    dailyLimitEstimate: 'এককালীন ট্রায়াল ব্যালেন্স',
    estimatedDailyRuntime: 'ক্রেডিট শেষ না হওয়া পর্যন্ত বাগ অডিট চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0 ? list : ['deepseek-reasoner', 'deepseek-chat'];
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
    defaultModels: ['codestral-latest', 'mistral-large-latest', 'mistral-small-latest'],
    dailyLimitEstimate: '~৫০০ req/day (Experiment টিয়ার)',
    estimatedDailyRuntime: 'দৈনিক ~২–৩ ঘণ্টা Codestral কোডিং চলবে',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => {
      const list = parseOpenAiModelIds(data);
      return list.length > 0 ? list : ['codestral-latest', 'mistral-small-latest'];
    },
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

function parseHeaderResetTime(headers: Headers, fallbackHours: number, providerId?: string): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (!Number.isNaN(secs) && secs > 0) {
      return Date.now() + Math.max(60, secs) * 1000;
    }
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
      return Date.now() + Math.max(60, num) * 1000;
    }
    const hourMatch = resetHeader.match(/(\d+)h/);
    const minMatch = resetHeader.match(/(\d+)m/);
    if (hourMatch || minMatch) {
      const h = hourMatch && hourMatch[1] ? parseInt(hourMatch[1], 10) : 0;
      const m = minMatch && minMatch[1] ? parseInt(minMatch[1], 10) : 0;
      return Date.now() + Math.max(60, h * 3600 + m * 60) * 1000;
    }
  }

  if (providerId === 'groq') {
    return Date.now() + 2 * 60 * 1000;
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
  // In planner mode, always enforce Gemini's highest models regardless of dropdown selection
  if (pipelineMode !== 'planner' && preferredModel && keyItem.models.includes(preferredModel)) {
    return [preferredModel];
  }

  if (keyItem.providerId === 'gemini') {
    const isNormalChat = pipelineMode === 'auto';
    const safeModels = keyItem.models
      .filter((m) => isSafeGeminiChatModel(m))
      .sort((a, b) =>
        isNormalChat
          ? scoreGeminiModelForNormalChat(b) - scoreGeminiModelForNormalChat(a)
          : scoreGeminiModelForHighestTier(b) - scoreGeminiModelForHighestTier(a)
      );

    // Exclude flash-lite & lower-tier models from Planner so only Gemini High models run
    const filteredForMode =
      pipelineMode === 'planner'
        ? safeModels.filter(
            (m) =>
              !m.toLowerCase().includes('flash-lite') &&
              !m.toLowerCase().includes('1.5-flash') &&
              !m.toLowerCase().includes('gemma')
          )
        : isNormalChat
        ? safeModels
        : safeModels.filter((m) => !m.toLowerCase().includes('flash-lite'));

    const priorityDefaults = isNormalChat
      ? ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
      : pipelineMode === 'planner'
      ? ['gemini-4-hydrogen', 'gemini-3.8-pro', 'gemini-2.5-pro']
      : ['gemini-4-hydrogen', 'gemini-3.8-flash'];

    const combined = Array.from(new Set([...priorityDefaults, ...filteredForMode]));
    return combined.slice(0, 4);
  }

  if (keyItem.providerId === 'groq') {
    const safeGroqModels = keyItem.models.filter(
      (m) =>
        !m.toLowerCase().includes('whisper') &&
        !m.toLowerCase().includes('guard') &&
        (pipelineMode === 'auto' || !m.toLowerCase().includes('8b'))
    );
    const orderedGroq =
      pipelineMode === 'auto'
        ? ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile', ...safeGroqModels]
        : ['llama-3.3-70b-versatile', 'qwen-qwq-32b', ...safeGroqModels];
    return Array.from(new Set(orderedGroq)).slice(0, 3);
  }

  if (pipelineMode === 'coder' || pipelineMode === 'debugger') {
    const coderFirst = [...keyItem.models].sort((_a, b) =>
      b.toLowerCase().includes('coder') ||
      b.toLowerCase().includes('codestral') ||
      b.toLowerCase().includes('hydrogen') ||
      b.toLowerCase().includes('sol')
        ? -1
        : 1
    );
    return coderFirst.slice(0, 2);
  }

  if (pipelineMode === 'auditor') {
    const reasonerFirst = [...keyItem.models].sort((_a, b) =>
      b.toLowerCase().includes('r1') ||
      b.toLowerCase().includes('reasoner') ||
      b.toLowerCase().includes('hydrogen') ||
      b.toLowerCase().includes('astra')
        ? -1
        : 1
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
      headerResetAt: parseHeaderResetTime(res.headers, 24, 'gemini'),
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
      headerResetAt: parseHeaderResetTime(res.headers, 24, providerId),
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
      headerResetAt: parseHeaderResetTime(res.headers, 24, 'cohere'),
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

  // Strict enforcement: Planner mode uses ONLY Gemini slots; never fallback to other providers
  const filteredKeys =
    pipelineMode === 'planner' || hasVideoOrPdf
      ? candidateKeys.filter((k) => k.providerId === 'gemini')
      : candidateKeys;

  const firstKey = filteredKeys[0];
  if (!firstKey) {
    throw {
      message:
        pipelineMode === 'planner'
          ? 'Planner মোডের জন্য ড্যাশবোর্ডে অন্তত একটি সক্রিয় Gemini API Key প্রয়োজন (অন্য কোনো মডেল প্ল্যানারে অনুমোদিত নয়)।'
          : hasVideoOrPdf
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
                  'Continue generating from the exact character where you stopped above. Do not repeat anything already written, do not add introductory text or placeholders, just seamlessly finish the remaining answer.',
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
          const defaultReset =
            keyItem.providerId === 'groq'
              ? Date.now() + 2 * 60 * 1000
              : Date.now() + fallbackHours * 3600 * 1000;
          failures.push({
            keyId: keyItem.id,
            reason: 'rate-limit',
            resetAt: stepResult.headerResetAt || defaultReset,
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

export async function runMultiModelBugAudit(params: {
  filePath: string;
  codeContent: string;
  candidateKeys: KeyEntry[];
  diagnosticContext?: string;
  signal?: AbortSignal;
}): Promise<{
  hasBugs: boolean;
  combinedFindings: string;
  auditorsUsed: string[];
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}> {
  const { filePath, codeContent, candidateKeys, diagnosticContext, signal } = params;
  const distinctReviewers = candidateKeys.slice(0, 3);
  const totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  if (distinctReviewers.length === 0) {
    return {
      hasBugs: false,
      combinedFindings: 'NO_BUGS_FOUND',
      auditorsUsed: [],
      usage: totalUsage,
    };
  }

  const auditPrompt = [
    `Target File: ${filePath}`,
    'Audit the following file strictly for real syntax bugs, TypeScript errors, undefined/null crashes, async race conditions, security flaws, or broken imports.',
    'If there are NO real bugs, reply with exactly: NO_BUGS_FOUND',
    '```',
    codeContent,
    '```',
  ].join('\n');

  const reviewResults = await Promise.all(
    distinctReviewers.map(async (reviewer) => {
      try {
        const res = await streamChatWithAutoSwitch({
          messages: [{ role: 'user', content: auditPrompt }],
          candidateKeys: [reviewer],
          diagnosticContext,
          pipelineMode: 'auditor',
          autoRotationEnabled: false,
          runDurationMinutes: 90,
          callbacks: {
            onChunk: () => {},
            signal,
          },
        });
        return {
          reviewerName: `${res.usedProvider} (${res.usedModel})`,
          reply: res.reply.trim(),
          usage: res.usage,
        };
      } catch {
        return null;
      }
    })
  );

  const validReviews = reviewResults.filter(
    (r): r is NonNullable<typeof r> => r !== null
  );
  const auditorsUsed: string[] = [];
  const bugSections: string[] = [];

  for (const rev of validReviews) {
    auditorsUsed.push(rev.reviewerName);
    totalUsage.promptTokens += rev.usage.promptTokens;
    totalUsage.completionTokens += rev.usage.completionTokens;
    totalUsage.totalTokens += rev.usage.totalTokens;

    if (!rev.reply.includes('NO_BUGS_FOUND') && rev.reply.length > 0) {
      bugSections.push(`### Reviewer: ${rev.reviewerName}\n${rev.reply}`);
    }
  }

  return {
    hasBugs: bugSections.length > 0,
    combinedFindings: bugSections.length > 0 ? bugSections.join('\n\n') : 'NO_BUGS_FOUND',
    auditorsUsed,
    usage: totalUsage,
  };
}
