
import { AiPipelineMode, ApiKeyRecord, AppSettings } from '../types';

type CandidateResult = {
  orderedKeys: ApiKeyRecord[];
  didRotateByTime: boolean;
  sleptKeyId: string | null;
  nextActiveKeyId: string | null;
};

const PIPELINE_PROVIDER_PRIORITY: Record<
  AiPipelineMode,
  Record<string, number>
> = {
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

const DEFAULT_RUN_DURATION_MINUTES = 90;

function isTimestampExpired(
  timestamp: number | undefined,
  now: number
): boolean {
  return !timestamp || !Number.isFinite(timestamp) || timestamp <= now;
}

function isKeyAvailable(
  key: ApiKeyRecord,
  now: number
): boolean {
  if (!key.isActive) return false;

  if (key.sleepReason === 'exhausted-no-renew') {
    return false;
  }

  // Both cooldown and reset restrictions must be cleared.
  const cooldownExpired = isTimestampExpired(key.cooldownUntil, now);
  const resetExpired = isTimestampExpired(key.nextResetAt, now);

  return cooldownExpired && resetExpired;
}

function supportsSelectedModel(
  key: ApiKeyRecord,
  selectedModel?: string
): boolean {
  if (!selectedModel || selectedModel === 'auto') {
    return true;
  }

  return Array.isArray(key.models) &&
    key.models.includes(selectedModel);
}

function getProviderPriority(
  providerId: string,
  mode: AiPipelineMode
): number {
  return (
    PIPELINE_PROVIDER_PRIORITY[mode]?.[providerId] ??
    PIPELINE_PROVIDER_PRIORITY.auto[providerId] ??
    0
  );
}

function rotateQueue(
  keys: ApiKeyRecord[],
  startIndex: number
): ApiKeyRecord[] {
  if (keys.length === 0) return [];

  const index = Math.max(0, startIndex) % keys.length;

  return [
    ...keys.slice(index),
    ...keys.slice(0, index),
  ];
}

export function getOrderedCandidateKeys(
  keys: ApiKeyRecord[],
  settings: AppSettings,
  requireMedia: boolean,
  overrideMode?: AiPipelineMode
): CandidateResult {
  const now = Date.now();

  const configuredDuration =
    settings.runDurationMinutes || DEFAULT_RUN_DURATION_MINUTES;

  const runLimitMs =
    Math.max(1, configuredDuration) * 60 * 1000;

  const activeMode: AiPipelineMode =
    overrideMode || settings.pipelineMode || 'auto';

  const selectedModel = settings.selectedModel;

  // 1. Filter unavailable keys.
  let readyKeys = keys.filter((key) =>
    isKeyAvailable(key, now)
  );

  // 2. Apply media compatibility.
  if (requireMedia) {
    readyKeys = readyKeys.filter(
      (key) =>
        key.providerId === 'gemini' ||
        key.supportsMedia
    );
  }

  // 3. Planner mode exclusively uses Gemini.
  if (activeMode === 'planner') {
    readyKeys = readyKeys.filter(
      (key) => key.providerId === 'gemini'
    );
  }

  // 4. Apply selected-model preference.
  if (selectedModel && selectedModel !== 'auto') {
    const matchingKeys = readyKeys.filter((key) =>
      supportsSelectedModel(key, selectedModel)
    );

    const fallbackKeys = readyKeys.filter(
      (key) => !supportsSelectedModel(key, selectedModel)
    );

    readyKeys = [
      ...matchingKeys,
      ...fallbackKeys,
    ];
  }

  if (readyKeys.length === 0) {
    return {
      orderedKeys: [],
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: null,
    };
  }

  // 5. Sort by provider priority for advanced pipeline modes.
  // Stable ordering preserves original key order for equal priorities.
  if (activeMode !== 'auto') {
    readyKeys = readyKeys
      .map((key, index) => ({ key, index }))
      .sort((a, b) => {
        const priorityDifference =
          getProviderPriority(b.key.providerId, activeMode) -
          getProviderPriority(a.key.providerId, activeMode);

        return priorityDifference || a.index - b.index;
      })
      .map(({ key }) => key);

    return {
      orderedKeys: readyKeys,
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: readyKeys[0]?.id ?? null,
    };
  }

  // 6. Auto mode: prioritize the configured active key.
  const activeIndex = readyKeys.findIndex(
    (key) => key.id === settings.activeKeyId
  );

  const currentActiveIndex = activeIndex >= 0
    ? activeIndex
    : 0;

  const currentKey = readyKeys[currentActiveIndex];

  // 7. Time-based automatic rotation.
  if (
    settings.autoRotation1Hr &&
    readyKeys.length > 1 &&
    currentKey
  ) {
    const lastRotation =
      currentKey.lastRotatedAt || currentKey.addedAt;

    const elapsed = now - lastRotation;

    if (
      Number.isFinite(lastRotation) &&
      elapsed >= runLimitMs
    ) {
      const nextIndex =
        (currentActiveIndex + 1) % readyKeys.length;

      const rotatedQueue = rotateQueue(
        readyKeys,
        nextIndex
      );

      return {
        orderedKeys: rotatedQueue,
        didRotateByTime: true,
        sleptKeyId: currentKey.id,
        nextActiveKeyId: rotatedQueue[0]?.id ?? null,
      };
    }
  }

  // 8. Keep the current active key first.
  const orderedKeys = rotateQueue(
    readyKeys,
    currentActiveIndex
  );

  return {
    orderedKeys,
    didRotateByTime: false,
    sleptKeyId: null,
    nextActiveKeyId: orderedKeys[0]?.id ?? null,
  };
}
