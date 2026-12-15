import { AiPipelineMode, ApiKeyRecord, AppSettings } from '../types';

const PIPELINE_PROVIDER_PRIORITY: Record<AiPipelineMode, Record<string, number>> = {
  auto: {
    gemini: 100,
    cerebras: 95,
    groq: 92,
    sambanova: 88,
    nvidia: 85,
    requesty: 80,
    mistral: 75,
    openai: 72,
    deepseek: 70,
    openrouter: 65,
    together: 62,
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
    cerebras: 100,
    sambanova: 97,
    mistral: 95,
    nvidia: 93,
    gemini: 90,
    together: 88,
    deepinfra: 86,
    openai: 85,
    groq: 82,
    github: 80,
    huggingface: 78,
    custom: 30,
  },
  auditor: {
    deepseek: 100,
    nvidia: 98,
    sambanova: 95,
    cerebras: 92,
    chutes: 90,
    openrouter: 88,
    together: 86,
    gemini: 84,
    openai: 82,
    huggingface: 80,
    custom: 30,
  },
  debugger: {
    cerebras: 100,
    sambanova: 97,
    nvidia: 95,
    deepseek: 93,
    mistral: 91,
    gemini: 89,
    openai: 87,
    groq: 85,
    together: 83,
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
    const matching = readyKeys.filter((k) => (k.models ?? []).includes(settings.selectedModel));
    if (matching.length > 0) {
      const others = readyKeys.filter((k) => !(k.models ?? []).includes(settings.selectedModel));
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
  const currentKeyStartMs = currentKey?.lastRotatedAt ?? currentKey?.addedAt ?? now;

  if (
    settings.autoRotation1Hr &&
    readyKeys.length > 1 &&
    currentKey &&
    now - currentKeyStartMs >= runLimitMs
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
