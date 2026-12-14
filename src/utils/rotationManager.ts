import { ApiKeyRecord, AppSettings } from '../types';

const ONE_HOUR_MS = 60 * 60 * 1000;

export function getOrderedCandidateKeys(
  keys: ApiKeyRecord[],
  settings: AppSettings,
  requireMedia: boolean
): { orderedKeys: ApiKeyRecord[]; didRotateByTime: boolean; nextActiveKeyId: string | null } {
  const now = Date.now();

  let available = keys.filter(
    (k) => k.isActive && (!k.cooldownUntil || k.cooldownUntil <= now)
  );

  if (requireMedia) {
    available = available.filter((k) => k.providerId === 'gemini');
  }

  if (available.length === 0) {
    return { orderedKeys: [], didRotateByTime: false, nextActiveKeyId: null };
  }

  if (settings.selectedModel && settings.selectedModel !== 'auto') {
    const matching = available.filter((k) => k.models.includes(settings.selectedModel));
    const others = available.filter((k) => !k.models.includes(settings.selectedModel));
    available = [...matching, ...others];
  }

  let didRotateByTime = false;
  let currentActiveIndex = available.findIndex((k) => k.id === settings.activeKeyId);
  if (currentActiveIndex === -1) currentActiveIndex = 0;

  const currentKey = available[currentActiveIndex];

  if (
    settings.autoRotation1Hr &&
    available.length > 1 &&
    currentKey &&
    now - (currentKey.lastRotatedAt || currentKey.addedAt) >= ONE_HOUR_MS
  ) {
    const nextIndex = (currentActiveIndex + 1) % available.length;
    const rotatedList = [
      ...available.slice(nextIndex),
      ...available.slice(0, nextIndex),
    ];
    didRotateByTime = true;
    return {
      orderedKeys: rotatedList,
      didRotateByTime: true,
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
    nextActiveKeyId: prioritized[0]?.id || null,
  };
}
