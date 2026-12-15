
import {
  AiPipelineMode,
  ApiKeyRecord,
  AppSettings,
} from '../types';

// ==========================================
// PIPELINE PROVIDER PRIORITY
// ==========================================

const PIPELINE_PROVIDER_PRIORITY: Record<
  AiPipelineMode,
  Record<string, number>
> = {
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

// ==========================================
// TYPES
// ==========================================

interface RotationResult {
  orderedKeys: ApiKeyRecord[];
  didRotateByTime: boolean;
  sleptKeyId: string | null;
  nextActiveKeyId: string | null;
}

// ==========================================
// HELPER: VALIDATE TIMESTAMP
// ==========================================

function isTimestampExpired(
  timestamp: number | undefined,
  now: number
): boolean {
  return (
    !timestamp ||
    !Number.isFinite(timestamp) ||
    timestamp <= now
  );
}

// ==========================================
// HELPER: CHECK SLOT AVAILABILITY
// ==========================================

function isKeyReady(
  key: ApiKeyRecord,
  now: number
): boolean {
  if (!key.isActive) return false;

  if (key.sleepReason === 'exhausted-no-renew') {
    return false;
  }

  const cooldownExpired = isTimestampExpired(
    key.cooldownUntil,
    now
  );

  const resetExpired = isTimestampExpired(
    key.nextResetAt,
    now
  );

  // Both cooldown and reset timers must be finished.
  return cooldownExpired && resetExpired;
}

// ==========================================
// HELPER: PIPELINE PRIORITY
// ==========================================

function getProviderPriority(
  providerId: string,
  mode: AiPipelineMode
): number {
  const priorityMap =
    PIPELINE_PROVIDER_PRIORITY[mode] ||
    PIPELINE_PROVIDER_PRIORITY.auto;

  return priorityMap[providerId] ?? 40;
}

// ==========================================
// HELPER: ROTATION DURATION
// ==========================================

function getRunLimitMs(
  settings: AppSettings
): number {
  const minutes = Number(settings.runDurationMinutes);

  const validMinutes =
    Number.isFinite(minutes) && minutes > 0
      ? minutes
      : 90;

  return validMinutes * 60 * 1000;
}

// ==========================================
// MAIN ROTATION MANAGER
// ==========================================

export function getOrderedCandidateKeys(
  keys: ApiKeyRecord[],
  settings: AppSettings,
  requireMedia: boolean,
  overrideMode?: AiPipelineMode
): RotationResult {
  const now = Date.now();

  const activeMode: AiPipelineMode =
    overrideMode || settings.pipelineMode || 'auto';

  // ----------------------------------------
  // 1. Validate API key list
  // ----------------------------------------

  if (!Array.isArray(keys) || keys.length === 0) {
    return {
      orderedKeys: [],
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: null,
    };
  }

  // ----------------------------------------
  // 2. Filter active and available slots
  // ----------------------------------------

  let readyKeys = keys.filter((key) =>
    isKeyReady(key, now)
  );

  // ----------------------------------------
  // 3. Media capability filtering
  // ----------------------------------------

  if (requireMedia) {
    readyKeys = readyKeys.filter(
      (key) =>
        key.providerId === 'gemini' ||
        key.supportsMedia === true
    );
  }

  // ----------------------------------------
  // 4. Selected model filtering
  // ----------------------------------------

  const selectedModel = settings.selectedModel;

  if (
    selectedModel &&
    selectedModel !== 'auto'
  ) {
    readyKeys = readyKeys.filter(
      (key) =>
        Array.isArray(key.models) &&
        key.models.includes(selectedModel)
    );
  }

  // ----------------------------------------
  // 5. No available API slots
  // ----------------------------------------

  if (readyKeys.length === 0) {
    return {
      orderedKeys: [],
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: null,
    };
  }

  // ----------------------------------------
  // 6. Sort according to pipeline priority
  // ----------------------------------------

  readyKeys = [...readyKeys].sort(
    (a, b) =>
      getProviderPriority(b.providerId, activeMode) -
      getProviderPriority(a.providerId, activeMode)
  );

  // ----------------------------------------
  // 7. Find currently active slot
  // ----------------------------------------

  let currentActiveIndex = readyKeys.findIndex(
    (key) => key.id === settings.activeKeyId
  );

  // If current slot is unavailable,
  // start from highest priority ready slot.
  if (currentActiveIndex === -1) {
    currentActiveIndex = 0;
  }

  const currentKey = readyKeys[currentActiveIndex];

  // ----------------------------------------
  // 8. Check automatic time rotation
  // ----------------------------------------

  const runLimitMs = getRunLimitMs(settings);

  const rotationTimestamp =
    currentKey.lastRotatedAt || currentKey.addedAt;

  const elapsedTime =
    typeof rotationTimestamp === 'number' &&
    Number.isFinite(rotationTimestamp) &&
    rotationTimestamp > 0
      ? now - rotationTimestamp
      : 0;

  const shouldRotate =
    settings.autoRotation1Hr === true &&
    readyKeys.length > 1 &&
    elapsedTime >= runLimitMs;

  if (shouldRotate) {
    // Move to the next available slot.
    const nextIndex =
      (currentActiveIndex + 1) % readyKeys.length;

    const rotatedQueue = [
      ...readyKeys.slice(nextIndex),
      ...readyKeys.slice(0, nextIndex),
    ];

    return {
      orderedKeys: rotatedQueue,
      didRotateByTime: true,
      sleptKeyId: currentKey.id,
      nextActiveKeyId: rotatedQueue[0]?.id || null,
    };
  }

  // ----------------------------------------
  // 9. Build active-first queue
  // ----------------------------------------

  const orderedQueue = [
    ...readyKeys.slice(currentActiveIndex),
    ...readyKeys.slice(0, currentActiveIndex),
  ];

  // ----------------------------------------
  // 10. Return rotation result
  // ----------------------------------------

  return {
    orderedKeys: orderedQueue,
    didRotateByTime: false,
    sleptKeyId: null,
    nextActiveKeyId: orderedQueue[0]?.id || null,
  };
}
