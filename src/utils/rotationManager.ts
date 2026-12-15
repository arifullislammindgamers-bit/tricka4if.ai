import { AiPipelineMode, ApiKeyRecord, AppSettings } from '../types';

const PIPELINE_PROVIDER_PRIORITY: Record<AiPipelineMode, Record<string, number>> = {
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
  } else if (activeMode !== 'auto') {
    const priorityMap =
      PIPELINE_PROVIDER_PRIORITY[activeMode] || PIPELINE_PROVIDER_PRIORITY.auto;
    readyKeys = [...readyKeys].sort(
      (a, b) => (priorityMap[b.providerId] ?? 40) - (priorityMap[a.providerId] ?? 40)
    );
    const firstKey = readyKeys[0];
    return {
      orderedKeys: readyKeys,
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: firstKey ? firstKey.id : null,
    };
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
