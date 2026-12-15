import { AiPipelineMode, ApiKeyRecord, AppSettings } from '../types';

/**
 * Normal chat ('auto') prioritizes Gemini Free Flash for speed & free quota preservation.
 * Planner mode strictly locks to Gemini High models only.
 * Coding/Auditor/Debugger prioritize advanced coding & reasoning providers.
 */
const PIPELINE_PROVIDER_PRIORITY: Record<AiPipelineMode, Record<string, number>> = {
  auto: {
    gemini: 100,
    groq: 92,
    sambanova: 85,
    requesty: 80,
    mistral: 75,
    openai: 72,
    deepseek: 70,
    openrouter: 65,
    chutes: 60,
    deepinfra: 55,
    github: 50,
    huggingface: 45,
    cohere: 40,
    custom: 30,
  },
  planner: {
    gemini: 100,
  },
  coder: {
    mistral: 100,
    sambanova: 96,
    deepinfra: 94,
    gemini: 92,
    openai: 90,
    groq: 88,
    github: 84,
    huggingface: 80,
    custom: 30,
  },
  auditor: {
    deepseek: 100,
    sambanova: 96,
    chutes: 94,
    openrouter: 90,
    gemini: 88,
    openai: 86,
    huggingface: 82,
    custom: 30,
  },
  debugger: {
    sambanova: 100,
    deepseek: 96,
    mistral: 94,
    gemini: 92,
    openai: 90,
    groq: 88,
    custom: 30,
  },
};

export function getOrderedCandidateKeys(
  keys: ApiKeyRecord[],
  settings: AppSettings,
  requireMedia: boolean,
  overrideMode?: AiPipelineMode
): {
  orderedKeys: ApiKeyRecord[];
  didRotateByTime: boolean;
  sleptKeyId: string | null;
  nextActiveKeyId: string | null;
} {
  const now = Date.now();
  const runLimitMs = (settings.runDurationMinutes || 90) * 60 * 1000;
  const activeMode: AiPipelineMode = overrideMode || settings.pipelineMode || 'auto';

  let readyKeys = keys.filter((k) => {
    if (!k.isActive) return false;
    if (k.sleepReason === 'exhausted-no-renew') return false;
    const cooldownExpired = !k.cooldownUntil || k.cooldownUntil <= now;
    const resetExpired = !k.nextResetAt || k.nextResetAt <= now;
    return cooldownExpired || resetExpired;
  });

  // Strict lock: Planner mode MUST ONLY use Gemini slots (no other providers allowed)
  if (activeMode === 'planner') {
    readyKeys = readyKeys.filter((k) => k.providerId === 'gemini');
    const firstGemini = readyKeys[0];
    return {
      orderedKeys: readyKeys,
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: firstGemini ? firstGemini.id : null,
    };
  }

  if (requireMedia) {
    readyKeys = readyKeys.filter((k) => k.providerId === 'gemini' || k.supportsMedia);
  }

  if (readyKeys.length === 0) {
    return {
      orderedKeys: [],
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: null,
    };
  }

  if (settings.selectedModel && settings.selectedModel !== 'auto') {
    const matching = readyKeys.filter((k) => k.models.includes(settings.selectedModel));
    if (matching.length > 0) {
      const others = readyKeys.filter((k) => !k.models.includes(settings.selectedModel));
      readyKeys = [...matching, ...others];
    }
  } else {
    const priorityMap =
      PIPELINE_PROVIDER_PRIORITY[activeMode] || PIPELINE_PROVIDER_PRIORITY.auto;
    readyKeys = [...readyKeys].sort(
      (a, b) => (priorityMap[b.providerId] ?? 40) - (priorityMap[a.providerId] ?? 40)
    );

    if (activeMode !== 'auto') {
      const firstAdvanced = readyKeys[0];
      return {
        orderedKeys: readyKeys,
        didRotateByTime: false,
        sleptKeyId: null,
        nextActiveKeyId: firstAdvanced ? firstAdvanced.id : null,
      };
    }
  }

  const foundIndex = readyKeys.findIndex((k) => k.id === settings.activeKeyId);
  const currentActiveIndex = foundIndex >= 0 ? foundIndex : 0;
  const currentKey = readyKeys[currentActiveIndex];

  if (
    settings.autoRotation1Hr &&
    readyKeys.length > 1 &&
    currentKey &&
    now - (currentKey.lastRotatedAt || currentKey.addedAt) >= runLimitMs
  ) {
    const nextIndex = (currentActiveIndex + 1) % readyKeys.length;
    const rotatedQueue = [...readyKeys.slice(nextIndex), ...readyKeys.slice(0, nextIndex)];
    const firstRotated = rotatedQueue[0];

    return {
      orderedKeys: rotatedQueue,
      didRotateByTime: true,
      sleptKeyId: currentKey.id,
      nextActiveKeyId: firstRotated ? firstRotated.id : null,
    };
  }

  const singleActiveQueue = [
    ...readyKeys.slice(currentActiveIndex),
    ...readyKeys.slice(0, currentActiveIndex),
  ];
  const firstActive = singleActiveQueue[0];

  return {
    orderedKeys: singleActiveQueue,
    didRotateByTime: false,
    sleptKeyId: null,
    nextActiveKeyId: firstActive ? firstActive.id : null,
  };
}
