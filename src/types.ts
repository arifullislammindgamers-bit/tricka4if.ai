export interface ApiKeyRecord {
  id: string;
  label: string;
  apiKey: string;
  providerId: string;
  providerName: string;
  models: string[];
  supportsMedia: boolean;
  isActive: boolean;
  addedAt: number;
  lastRotatedAt: number;
  cooldownUntil: number;
  sleepReason?: 'auto-sleep' | 'rate-limit' | 'exhausted-no-renew' | null;
  isRenewable: boolean; // true = প্রতিদিন/ঘণ্টায় রিসেট হয়, false = এককালীন ক্রেডিট (রিনিউ হয় না)
  resetIntervalHours: number; // কত ঘণ্টা পরপর রিসেট হয় (যেমন 24, 1, বা 0 যদি রিনিউ না হয়)
  nextResetAt?: number | null; // নির্দিষ্ট রিসেট টাইমস্ট্যাম্প (ms)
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
