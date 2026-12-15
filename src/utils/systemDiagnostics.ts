import { ApiKeyRecord, AppSettings } from '../types';

export interface RuntimeIssueLog {
  timestamp: number;
  source: string;
  detail: string;
}

export interface SlotHealthResult {
  keyId: string;
  slotNumber: number;
  label: string;
  providerId: string;
  providerName: string;
  status: 'healthy' | 'rate-limited' | 'error' | 'disabled';
  latencyMs: number;
  testedModel: string;
  summaryBn: string;
  fixable: boolean;
  recommendedResetAt?: number;
}

export interface SystemHealthReport {
  checkedAt: number;
  totalSlots: number;
  healthyCount: number;
  rateLimitedCount: number;
  errorCount: number;
  disabledCount: number;
  results: SlotHealthResult[];
}

export interface PreDeployCheckItem {
  id: string;
  titleBn: string;
  passed: boolean;
  detailBn: string;
}

const runtimeIssues: RuntimeIssueLog[] = [];
let globalCaptureInitialized = false;

export function recordRuntimeIssue(source: string, detail: string): void {
  const cleanDetail = detail.slice(0, 240);
  const last = runtimeIssues[runtimeIssues.length - 1];
  if (
    last &&
    last.source === source &&
    last.detail === cleanDetail &&
    Date.now() - last.timestamp < 5000
  ) {
    return;
  }
  runtimeIssues.push({
    timestamp: Date.now(),
    source,
    detail: cleanDetail,
  });
  if (runtimeIssues.length > 25) {
    runtimeIssues.shift();
  }
}

export function initGlobalErrorCapture(): void {
  if (globalCaptureInitialized || typeof window === 'undefined') return;
  globalCaptureInitialized = true;

  window.addEventListener('error', (event) => {
    recordRuntimeIssue('WindowError', event.message || 'Unhandled runtime error');
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason =
      event.reason instanceof Error
        ? event.reason.message
        : typeof event.reason === 'string'
        ? event.reason
        : 'Unhandled promise rejection';
    recordRuntimeIssue('PromiseRejection', reason);
  });
}

export function runPreDeploySanityCheck(
  apiKeys: ApiKeyRecord[],
  settings: AppSettings
): PreDeployCheckItem[] {
  const now = Date.now();
  const activeReady = apiKeys.filter(
    (k) =>
      k.isActive &&
      k.sleepReason !== 'exhausted-no-renew' &&
      (!k.cooldownUntil || k.cooldownUntil <= now)
  );
  const hasGemini = activeReady.some((k) => k.providerId === 'gemini');
  const hasAdvancedCoder = activeReady.some((k) =>
    ['gemini', 'openai', 'sambanova', 'mistral', 'deepseek', 'groq'].includes(k.providerId)
  );
  const hasFirebaseEnv = Boolean(import.meta.env.VITE_FIREBASE_API_KEY);

  return [
    {
      id: 'active-slots',
      titleBn: 'সক্রিয় API স্লট প্রস্তুত',
      passed: activeReady.length > 0,
      detailBn:
        activeReady.length > 0
          ? `${activeReady.length}টি স্লট এখনই রিকোয়েস্ট নেওয়ার জন্য রেডি আছে।`
          : 'কোনো সক্রিয় স্লট রেডি নেই—অন্তত একটি API Key যুক্ত বা Wake করুন।',
    },
    {
      id: 'normal-chat-flash',
      titleBn: 'সাধারণ চ্যাট (Gemini Free Flash)',
      passed: hasGemini,
      detailBn: hasGemini
        ? 'সাধারণ চ্যাটের জন্য Gemini Free Flash ইঞ্জিন সক্রিয় আছে।'
        : 'Gemini স্লট না থাকায় সাধারণ চ্যাটে অন্য প্রোভাইডার ফলব্যাক হবে।',
    },
    {
      id: 'autonomous-agent-ready',
      titleBn: 'Autonomous Coding & Bug-Audit ইঞ্জিন',
      passed: hasAdvancedCoder,
      detailBn:
        activeReady.length >= 2
          ? `${activeReady.length}টি স্লট দিয়ে মাল্টি-AI বাগ অডিট ও এজেন্ট লুপ চলবে।`
          : hasAdvancedCoder
          ? '১টি অ্যাডভান্স স্লট সক্রিয় আছে (২-৩টি স্লট থাকলে ক্রস-অডিট আরও শক্তিশালী হবে)।'
          : 'কোডিং এজেন্টের জন্য অন্তত একটি সক্রিয় স্লট প্রয়োজন।',
    },
    {
      id: 'firebase-env',
      titleBn: 'Firebase ক্লাউড সিঙ্ক কনফিগারেশন',
      passed: hasFirebaseEnv,
      detailBn: hasFirebaseEnv
        ? 'VITE_FIREBASE_API_KEY সঠিকভাবে সেট করা আছে।'
        : 'ফায়ারবেস এনভায়রনমেন্ট ভেরিয়েবল পাওয়া যায়নি (শুধু লোকাল ক্যাশ কাজ করবে)।',
    },
    {
      id: 'selected-model-sync',
      titleBn: 'মডেল সিলেকশন সামঞ্জস্য',
      passed:
        settings.selectedModel === 'auto' ||
        activeReady.some((k) => k.models.includes(settings.selectedModel)),
      detailBn:
        settings.selectedModel === 'auto'
          ? 'Auto Router চালু আছে—মোড অনুযায়ী সেরা মডেল অটো সিলেক্ট হবে।'
          : `নির্বাচিত মডেল: ${settings.selectedModel}`,
    },
  ];
}

export function buildLiveBackendDiagnosticContext(
  apiKeys: ApiKeyRecord[],
  settings: AppSettings
): string {
  const now = Date.now();
  const slotLines = apiKeys.map((k, idx) => {
    const isSleeping = Boolean(k.cooldownUntil && k.cooldownUntil > now);
    const statusText = !k.isActive
      ? 'DISABLED'
      : k.sleepReason === 'exhausted-no-renew'
      ? 'EXHAUSTED_NO_RENEW'
      : isSleeping
      ? `SLEEPING (${k.sleepReason || 'cooldown'})`
      : settings.activeKeyId === k.id
      ? 'ACTIVE_RUNNING'
      : 'AWAKE_READY';

    return `  - Slot #${idx + 1} [${k.providerName} | id=${k.id}]: ${statusText} | models=${k.models
      .slice(0, 4)
      .join(', ')} | req=${k.usage?.requestCount || 0}`;
  });

  const recentErrorLines =
    runtimeIssues.length > 0
      ? runtimeIssues
          .slice(-6)
          .map((e) => `  - [${new Date(e.timestamp).toISOString()}] ${e.source}: ${e.detail}`)
      : ['  - No runtime errors recorded in current session.'];

  return [
    '[LIVE BACKEND TELEMETRY & CODEBASE SNAPSHOT]',
    `Active Mode: ${settings.pipelineMode || 'auto'} | Selected Model: ${settings.selectedModel} | AutoRotation: ${
      settings.autoRotation1Hr ? 'ON' : 'OFF'
    }`,
    `Configured Slots (${apiKeys.length}/35):`,
    ...(slotLines.length > 0 ? slotLines : ['  - No API keys configured.']),
    'Recent Runtime Logs:',
    ...recentErrorLines,
  ].join('\n');
}

const HEALTH_ENDPOINTS: Record<string, string> = {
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

const SAFE_GROQ_FALLBACK_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'qwen-qwq-32b',
];

async function pingSingleSlot(
  keyItem: ApiKeyRecord,
  slotNumber: number,
  signal?: AbortSignal
): Promise<SlotHealthResult> {
  if (!keyItem.isActive) {
    return {
      keyId: keyItem.id,
      slotNumber,
      label: keyItem.label,
      providerId: keyItem.providerId,
      providerName: keyItem.providerName,
      status: 'disabled',
      latencyMs: 0,
      testedModel: keyItem.models[0] || 'none',
      summaryBn: 'স্লটটি ম্যানুয়ালি বন্ধ (Disabled) রাখা হয়েছে।',
      fixable: false,
    };
  }

  const start = performance.now();
  const modelToTest =
    keyItem.providerId === 'groq'
      ? keyItem.models.find((m) => !m.toLowerCase().includes('whisper')) ||
        SAFE_GROQ_FALLBACK_MODELS[0]!
      : keyItem.models[0] || 'gemini-3.5-flash-lite';

  try {
    if (keyItem.providerId === 'gemini') {
      const cleanModel = modelToTest.replace(/^models\//, '');
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${encodeURIComponent(
        keyItem.apiKey
      )}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
          generationConfig: { maxOutputTokens: 1 },
        }),
        ...(signal ? { signal } : {}),
      });
      const latencyMs = Math.round(performance.now() - start);

      if (res.ok) {
        const wasLocked = Boolean(keyItem.cooldownUntil && keyItem.cooldownUntil > Date.now());
        return {
          keyId: keyItem.id,
          slotNumber,
          label: keyItem.label,
          providerId: keyItem.providerId,
          providerName: keyItem.providerName,
          status: 'healthy',
          latencyMs,
          testedModel: cleanModel,
          summaryBn: wasLocked
            ? `API একদম সুস্থ (${latencyMs}ms), কিন্তু ভুলবশত Sleep/Lock হয়ে ছিল—Auto-Fix চাপলে আনলক হবে।`
            : `সুস্থ ও সক্রিয় (${latencyMs}ms • ${cleanModel})`,
          fixable: wasLocked,
        };
      }

      if (res.status === 429) {
        return {
          keyId: keyItem.id,
          slotNumber,
          label: keyItem.label,
          providerId: keyItem.providerId,
          providerName: keyItem.providerName,
          status: 'rate-limited',
          latencyMs,
          testedModel: cleanModel,
          summaryBn: 'সাময়িক ফ্রি কোটা লিমিট (429) পূর্ণ হয়েছে। কিছুক্ষণ পর রিসেট হবে।',
          fixable: false,
        };
      }

      return {
        keyId: keyItem.id,
        slotNumber,
        label: keyItem.label,
        providerId: keyItem.providerId,
        providerName: keyItem.providerName,
        status: 'error',
        latencyMs,
        testedModel: cleanModel,
        summaryBn:
          res.status === 400 || res.status === 404
            ? `মডেল (${cleanModel}) সাপোর্ট করছে না (HTTP ${res.status})—Auto-Fix দিয়ে মডেল ঠিক করা যাবে।`
            : `API Key ত্রুটি (HTTP ${res.status})—কী-টি সঠিক কি না যাচাই করুন।`,
        fixable: res.status === 400 || res.status === 404,
      };
    }

    if (keyItem.providerId === 'cohere') {
      const res = await fetch('https://api.cohere.com/v2/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${keyItem.apiKey}`,
        },
        body: JSON.stringify({
          model: modelToTest,
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 1,
        }),
        ...(signal ? { signal } : {}),
      });
      const latencyMs = Math.round(performance.now() - start);
      if (res.ok) {
        return {
          keyId: keyItem.id,
          slotNumber,
          label: keyItem.label,
          providerId: keyItem.providerId,
          providerName: keyItem.providerName,
          status: 'healthy',
          latencyMs,
          testedModel: modelToTest,
          summaryBn: `সুস্থ ও সক্রিয় (${latencyMs}ms)`,
          fixable: Boolean(keyItem.cooldownUntil && keyItem.cooldownUntil > Date.now()),
        };
      }
      return {
        keyId: keyItem.id,
        slotNumber,
        label: keyItem.label,
        providerId: keyItem.providerId,
        providerName: keyItem.providerName,
        status: res.status === 429 ? 'rate-limited' : 'error',
        latencyMs,
        testedModel: modelToTest,
        summaryBn: `Cohere রেসপন্স কোড: HTTP ${res.status}`,
        fixable: false,
      };
    }

    const endpoint = keyItem.customBaseUrl || HEALTH_ENDPOINTS[keyItem.providerId];
    if (!endpoint) {
      return {
        keyId: keyItem.id,
        slotNumber,
        label: keyItem.label,
        providerId: keyItem.providerId,
        providerName: keyItem.providerName,
        status: 'error',
        latencyMs: 0,
        testedModel: modelToTest,
        summaryBn: `অজানা প্রোভাইডার এন্ডপয়েন্ট (${keyItem.providerId})`,
        fixable: false,
      };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${keyItem.apiKey}`,
      },
      body: JSON.stringify({
        model: modelToTest,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1,
      }),
      ...(signal ? { signal } : {}),
    });

    const latencyMs = Math.round(performance.now() - start);
    const wasLocked = Boolean(keyItem.cooldownUntil && keyItem.cooldownUntil > Date.now());

    if (res.ok) {
      return {
        keyId: keyItem.id,
        slotNumber,
        label: keyItem.label,
        providerId: keyItem.providerId,
        providerName: keyItem.providerName,
        status: 'healthy',
        latencyMs,
        testedModel: modelToTest,
        summaryBn: wasLocked
          ? `API সচল (${latencyMs}ms), কিন্তু কুলডাউন লক হয়ে ছিল—Auto-Fix চাপলে এখনই সচল হবে।`
          : `সুস্থ ও সক্রিয় (${latencyMs}ms • ${modelToTest})`,
        fixable: wasLocked,
      };
    }

    if (res.status === 429) {
      const retrySec = Number(res.headers.get('retry-after') || '90');
      const shortResetMs =
        Date.now() +
        Math.min(300, Math.max(60, Number.isNaN(retrySec) ? 90 : retrySec)) * 1000;
      const lockedOverOneHour = Boolean(
        keyItem.cooldownUntil && keyItem.cooldownUntil - Date.now() > 3600 * 1000
      );

      return {
        keyId: keyItem.id,
        slotNumber,
        label: keyItem.label,
        providerId: keyItem.providerId,
        providerName: keyItem.providerName,
        status: 'rate-limited',
        latencyMs,
        testedModel: modelToTest,
        summaryBn: lockedOverOneHour
          ? 'সাময়িক স্পিড লিমিট (429), কিন্তু ২৪ ঘণ্টার জন্য লক হয়ে আছে—Auto-Fix দিলে ২ মিনিটে আনলক হবে।'
          : 'সাময়িক স্পিড লিমিট (429)—১ থেকে ২ মিনিট পর অটো সচল হবে।',
        fixable: lockedOverOneHour,
        recommendedResetAt: shortResetMs,
      };
    }

    if (res.status === 400 || res.status === 404) {
      return {
        keyId: keyItem.id,
        slotNumber,
        label: keyItem.label,
        providerId: keyItem.providerId,
        providerName: keyItem.providerName,
        status: 'error',
        latencyMs,
        testedModel: modelToTest,
        summaryBn: `মডেল আইডি (${modelToTest}) অচল বা ডিপ্রিকেটেড (HTTP ${res.status})—Auto-Fix চাপলে নতুন মডেল বসবে।`,
        fixable: true,
      };
    }

    return {
      keyId: keyItem.id,
      slotNumber,
      label: keyItem.label,
      providerId: keyItem.providerId,
      providerName: keyItem.providerName,
      status: 'error',
      latencyMs,
      testedModel: modelToTest,
      summaryBn:
        res.status === 401 || res.status === 403
          ? `অবৈধ বা মেয়াদোত্তীর্ণ API Key (HTTP ${res.status})`
          : `সার্ভার ত্রুটি (HTTP ${res.status})`,
      fixable: false,
    };
  } catch (err: unknown) {
    const latencyMs = Math.round(performance.now() - start);
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    const msg = err instanceof Error ? err.message : 'Network/CORS failure';
    recordRuntimeIssue(`HealthCheck Slot #${slotNumber}`, msg);
    return {
      keyId: keyItem.id,
      slotNumber,
      label: keyItem.label,
      providerId: keyItem.providerId,
      providerName: keyItem.providerName,
      status: 'error',
      latencyMs,
      testedModel: modelToTest,
      summaryBn: `নেটওয়ার্ক বা CORS সংযোগ ব্যর্থ (${msg.slice(0, 60)})`,
      fixable: false,
    };
  }
}

export async function runLiveSlotHealthCheck(
  apiKeys: ApiKeyRecord[],
  signal?: AbortSignal
): Promise<SystemHealthReport> {
  const results: SlotHealthResult[] = [];
  const BATCH_SIZE = 3;

  for (let i = 0; i < apiKeys.length; i += BATCH_SIZE) {
    if (signal?.aborted) break;
    const batch = apiKeys.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map((item, batchIdx) => pingSingleSlot(item, i + batchIdx + 1, signal))
    );
    results.push(...batchResults);
  }

  return {
    checkedAt: Date.now(),
    totalSlots: apiKeys.length,
    healthyCount: results.filter((r) => r.status === 'healthy').length,
    rateLimitedCount: results.filter((r) => r.status === 'rate-limited').length,
    errorCount: results.filter((r) => r.status === 'error').length,
    disabledCount: results.filter((r) => r.status === 'disabled').length,
    results,
  };
}

export function buildAutoFixedSlotRecords(
  apiKeys: ApiKeyRecord[],
  report: SystemHealthReport
): { updatedKeys: ApiKeyRecord[]; fixedCount: number } {
  let fixedCount = 0;
  const resultMap = new Map(report.results.map((r) => [r.keyId, r]));

  const updatedKeys = apiKeys.map((k) => {
    const diag = resultMap.get(k.id);
    if (!diag || !diag.fixable) return k;

    fixedCount += 1;

    if (diag.status === 'healthy') {
      return {
        ...k,
        cooldownUntil: 0,
        sleepReason: null,
      };
    }

    if (diag.status === 'rate-limited' && diag.recommendedResetAt) {
      return {
        ...k,
        cooldownUntil: diag.recommendedResetAt,
        nextResetAt: diag.recommendedResetAt,
        sleepReason: 'rate-limit' as const,
      };
    }

    if (diag.status === 'error') {
      if (k.providerId === 'groq') {
        const cleaned = k.models.filter(
          (m) => m !== diag.testedModel && !m.toLowerCase().includes('whisper')
        );
        const mergedModels = Array.from(new Set([...SAFE_GROQ_FALLBACK_MODELS, ...cleaned]));
        return {
          ...k,
          models: mergedModels,
          cooldownUntil: 0,
          sleepReason: null,
        };
      }
      if (k.providerId === 'gemini') {
        const cleaned = k.models.filter((m) => m !== diag.testedModel);
        const mergedModels = Array.from(
          new Set(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen', ...cleaned])
        );
        return {
          ...k,
          models: mergedModels,
          cooldownUntil: 0,
          sleepReason: null,
        };
      }
    }

    return k;
  });

  return { updatedKeys, fixedCount };
}
