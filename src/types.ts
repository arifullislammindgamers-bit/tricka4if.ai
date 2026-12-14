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
  cooldownUntil: number; // রেট-লিমিট বা অটো-স্লিপ শেষ হওয়ার সময় (Timestamp)
  sleepReason?: 'auto-sleep' | 'rate-limit' | null;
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
  runDurationMinutes: number;   // ৬০, ৯০, বা ১২০ মিনিট (১ থেকে ২ ঘণ্টা)
  sleepDurationHours: number;   // অটো-স্লিপ কত ঘণ্টা থাকবে (যেমন ১২ বা ২২ ঘণ্টা)
  activeKeyId: string | null;
  selectedModel: string;
  systemPrompt: string;
}
