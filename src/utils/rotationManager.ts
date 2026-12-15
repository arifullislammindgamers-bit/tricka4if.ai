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

  // ১. যেসব কী সক্রিয়, নন-রিনিউয়েবল ডেড নয় এবং স্লিপ/রিসেট টাইম পার হয়ে গেছে সেগুলো ফিল্টার করা
  let available = keys.filter((k) => {
    if (!k.isActive) return false;
    if (k.sleepReason === 'exhausted-no-renew') return false;

    const cooldownExpired = !k.cooldownUntil || k.cooldownUntil <= now;
    const resetExpired = !k.nextResetAt || k.nextResetAt <= now;

    // যদি কুলডাউনে থাকে এবং রিসেট টাইম এখনো বাকি থাকে, তবে স্কিপ করবে
    if (!cooldownExpired && !resetExpired) return false;

    return true;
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

  // ২. নির্দিষ্ট মডেল সিলেক্ট করা থাকলে সেই মডেল সাপোর্ট করা কী আগে রাখবে
  if (settings.selectedModel && settings.selectedModel !== 'auto') {
    const matching = available.filter((k) => k.models.includes(settings.selectedModel));
    const others = available.filter((k) => !k.models.includes(settings.selectedModel));
    available = [...matching, ...others];
  }

  let currentActiveIndex = available.findIndex((k) => k.id === settings.activeKeyId);
  if (currentActiveIndex === -1) currentActiveIndex = 0;

  const currentKey = available[currentActiveIndex];

  // ৩. ১–২ ঘণ্টা পূর্ণ হলে বর্তমান কী-টিকে Auto-Sleep-এ পাঠিয়ে পরের কী চালু করা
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
