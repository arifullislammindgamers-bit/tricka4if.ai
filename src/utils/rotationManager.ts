import { ApiKeyRecord, AppSettings } from '../types';

export function getOrderedCandidateKeys(
  keys: ApiKeyRecord[],
  settings: AppSettings,
  requireMedia: boolean
): {
  orderedKeys: ApiKeyRecord[];
  didRotateByTime: boolean;
  sleptKeyId: string | null;
  nextActiveKeyId: string | null;
} {
  const now = Date.now();
  const runLimitMs = (settings.runDurationMinutes || 90) * 60 * 1000;

  let available = keys.filter((k) => {
    if (!k.isActive) return false;
    if (k.sleepReason === 'exhausted-no-renew') return false;
    const cooldownExpired = !k.cooldownUntil || k.cooldownUntil <= now;
    const resetExpired = !k.nextResetAt || k.nextResetAt <= now;
    return cooldownExpired || resetExpired;
  });

  if (requireMedia) {
    available = available.filter((k) => k.providerId === 'gemini' || k.supportsMedia);
  }

  if (available.length === 0) {
    return {
      orderedKeys: [],
      didRotateByTime: false,
      sleptKeyId: null,
      nextActiveKeyId: null,
    };
  }

  if (settings.selectedModel && settings.selectedModel !== 'auto') {
    const matching = available.filter((k) => k.models.includes(settings.selectedModel));
    const others = available.filter((k) => !k.models.includes(settings.selectedModel));
    available = [...matching, ...others];
  }

  let currentActiveIndex = available.findIndex((k) => k.id === settings.activeKeyId);
  if (currentActiveIndex === -1) currentActiveIndex = 0;

  const currentKey = available[currentActiveIndex];

  if (
    settings.autoRotation1Hr &&
    available.length > 1 &&
    currentKey &&
    now - (currentKey.lastRotatedAt || currentKey.addedAt) >= runLimitMs
  ) {
    const nextIndex = (currentActiveIndex + 1) % available.length;
    const rotatedList = [
      ...available.slice(nextIndex),
      ...available.slice(0, nextIndex),
    ];

    return {
      orderedKeys: rotatedList,
      didRotateByTime: true,
      sleptKeyId: currentKey.id,
      nextActiveKeyId: rotatedList[0].id,
    };
  }

  const prioritized = [
    ...available.slice(currentActiveIndex),
    ...available.slice(0, currentActiveIndex),
  ];

  return {
    orderedKeys: prioritized,
    didRotateByTime: false,
    sleptKeyId: null,
    nextActiveKeyId: prioritized[0]?.id || null,
  };
}
