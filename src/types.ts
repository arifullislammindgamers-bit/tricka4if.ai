export interface ApiKeyRecord {
  id: string;
  label: string;
  apiKey: string;
  providerId: string;
  providerName: string;
  customBaseUrl?: string; // যেকোনো কাস্টম বা নতুন ফ্রি API সাইটের জন্য
  models: string[];
  supportsMedia: boolean;
  isActive: boolean;
  addedAt: number;
  lastRotatedAt: number;
  cooldownUntil: number;
  sleepReason?: 'auto-sleep' | 'rate-limit' | 'exhausted-no-renew' | null;
  isRenewable: boolean;
  resetIntervalHours: number;
  nextResetAt?: number | null;
  quotaInfo?: {
    dailyLimitText: string; // যেমন: "14,400 req/day" বা "Unlimited / Pay-as-you-go"
    remainingRequests?: number | null;
    limitRequests?: number | null;
    remainingTokens?: number | null;
    estimatedDailyRuntime: string; // যেমন: "~৬-৮ ঘণ্টা/দিন চলবে"
    verifiedVia: 'models-api' | 'live-ping' | 'custom';
  };
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    requestCount: number;
  };
}

export interface FreeProviderInfo {
  id: string;
  name: string;
  url: string;
  keyPrefix: string;
  freeLimitNote: string;
  bestFor: string;
  supportsVideoAndFiles: boolean;
  defaultRenewable: boolean;
  defaultResetHours: number;
}

export interface MediaAttachment {
  name: string;
  mimeType: string;
  size: number;
  base64?: string;
  fileUri?: string;
  previewUrl?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  attachment?: {
    name: string;
    mimeType: string;
  };
  meta?: {
    provider: string;
    model: string;
    tokens: number;
    autoSwitched?: boolean;
  };
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface AppSettings {
  autoRotation1Hr: boolean;
  runDurationMinutes: number;
  sleepDurationHours: number;
  activeKeyId: string | null;
  selectedModel: string;
  systemPrompt: string;
  fastMode: boolean;
}
