/* =========================================================
   ADVANCED FREE AI PROVIDER REGISTRY
   Version: 2.0.0
   TypeScript
========================================================= */

// ---------------------------------------------------------
// 1. TYPES
// ---------------------------------------------------------

export type ProviderId =
  | "gemini"
  | "cerebras"
  | "nvidia"
  | "sambanova"
  | "groq"
  | "mistral"
  | "deepseek"
  | "openrouter"
  | "together"
  | "github";

export type AIProviderStatus =
  | "active"
  | "maintenance"
  | "unavailable"
  | "disabled";

export type AIProviderMode =
  | "chat"
  | "coder"
  | "debugger"
  | "bugfinder"
  | "planner"
  | "reviewer"
  | "reasoning";

export type QuotaResetType =
  | "daily"
  | "hourly"
  | "monthly"
  | "rolling"
  | "none"
  | "unknown";

export interface ProviderCapabilities {
  chat: boolean;
  coding: boolean;
  reasoning: boolean;
  image: boolean;
  audio: boolean;
  video: boolean;
  files: boolean;
  streaming: boolean;
  toolCalling: boolean;
  jsonMode: boolean;
}

export interface ProviderQuota {
  requestsPerMinute?: number;
  requestsPerDay?: number;
  tokensPerMinute?: number;
  tokensPerDay?: number;
  resetType: QuotaResetType;
  resetHours: number;
  renewable: boolean;
  freeTier: boolean;
}

export interface ProviderModel {
  id: string;
  name: string;
  modes: readonly AIProviderMode[];
  enabled: boolean;
  capabilities?: Partial<ProviderCapabilities>;
}

export interface FreeProviderInfo {
  id: ProviderId;
  name: string;
  url: string;
  keyPrefix: string;

  freeLimitNote: string;
  bestFor: string;

  supportsVideoAndFiles: boolean;
  defaultRenewable: boolean;
  defaultResetHours: number;

  // Advanced optional properties
  apiBaseUrl?: string;
  documentationUrl?: string;
  priority?: number;
  status?: AIProviderStatus;
  quota?: ProviderQuota;
  capabilities?: ProviderCapabilities;
  models?: readonly ProviderModel[];
}

// ---------------------------------------------------------
// 2. DEFAULT CAPABILITIES
// ---------------------------------------------------------

const DEFAULT_CAPABILITIES: ProviderCapabilities = {
  chat: true,
  coding: true,
  reasoning: true,
  image: false,
  audio: false,
  video: false,
  files: false,
  streaming: true,
  toolCalling: false,
  jsonMode: false,
};

// ---------------------------------------------------------
// 3. PROVIDER REGISTRY
// ---------------------------------------------------------

export const FREE_AI_PROVIDERS: readonly FreeProviderInfo[] = [
  {
    id: "gemini",
    name: "Google AI Studio (Gemini)",
    url: "https://aistudio.google.com/app/apikey",
    keyPrefix: "AIza",

    freeLimitNote: "মডেলভেদে পরিবর্তনশীল ফ্রি API কোটা",
    bestFor: "Planner, multimodal analysis, coding ও reasoning",

    supportsVideoAndFiles: true,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 100,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
      image: true,
      audio: true,
      video: true,
      files: true,
      toolCalling: true,
      jsonMode: true,
    },

    quota: {
      resetType: "daily",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },

  {
    id: "cerebras",
    name: "Cerebras Cloud",
    url: "https://cloud.cerebras.ai/",
    keyPrefix: "csk-",

    freeLimitNote: "পরিবর্তনশীল ফ্রি API usage limits",
    bestFor: "High-speed coding, debugging ও code generation",

    supportsVideoAndFiles: false,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 95,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
      streaming: true,
    },

    quota: {
      resetType: "unknown",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },

  {
    id: "nvidia",
    name: "NVIDIA NIM",
    url: "https://build.nvidia.com/",
    keyPrefix: "nvapi-",

    freeLimitNote: "মডেল ও অ্যাকাউন্টভেদে usage limits",
    bestFor: "Bug Finder, reasoning ও architecture review",

    supportsVideoAndFiles: false,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 90,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
      streaming: true,
    },

    quota: {
      resetType: "unknown",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },

  {
    id: "sambanova",
    name: "SambaNova Cloud",
    url: "https://cloud.sambanova.ai/apis",
    keyPrefix: "API key",

    freeLimitNote: "অ্যাকাউন্ট ও মডেলভেদে পরিবর্তনশীল",
    bestFor: "Coder, Bug Finder ও Debugger",

    supportsVideoAndFiles: false,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 85,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
    },

    quota: {
      resetType: "unknown",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },

  {
    id: "groq",
    name: "Groq Cloud",
    url: "https://console.groq.com/keys",
    keyPrefix: "gsk_",

    freeLimitNote: "মডেলভেদে পরিবর্তনশীল rate limits",
    bestFor: "Fast debugging ও backup provider",

    supportsVideoAndFiles: false,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 98,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
    },

    quota: {
      resetType: "unknown",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },

  {
    id: "mistral",
    name: "Mistral AI",
    url: "https://console.mistral.ai/api-keys/",
    keyPrefix: "API key",

    freeLimitNote: "Experiment tier usage limits প্রযোজ্য",
    bestFor: "Production coding ও code review",

    supportsVideoAndFiles: false,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 80,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
    },

    quota: {
      resetType: "unknown",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },

  {
    id: "deepseek",
    name: "DeepSeek Official",
    url: "https://platform.deepseek.com/api_keys",
    keyPrefix: "sk-",

    freeLimitNote: "বর্তমান pricing ও credit policy প্রযোজ্য",
    bestFor: "Deep reasoning, logic analysis ও bug finding",

    supportsVideoAndFiles: false,
    defaultRenewable: false,
    defaultResetHours: 0,

    priority: 88,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
    },

    quota: {
      resetType: "none",
      resetHours: 0,
      renewable: false,
      freeTier: false,
    },

    models: [],
  },

  {
    id: "openrouter",
    name: "OpenRouter",
    url: "https://openrouter.ai/keys",
    keyPrefix: "sk-or-v1-",

    freeLimitNote: "Free model availability ও limits পরিবর্তনশীল",
    bestFor: "Multi-model routing ও fallback",

    supportsVideoAndFiles: false,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 92,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
    },

    quota: {
      resetType: "unknown",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },

  {
    id: "together",
    name: "Together AI",
    url: "https://api.together.xyz/settings/api-keys",
    keyPrefix: "API key",

    freeLimitNote: "বর্তমান account credit policy প্রযোজ্য",
    bestFor: "Advanced coding ও multi-model review",

    supportsVideoAndFiles: false,
    defaultRenewable: false,
    defaultResetHours: 0,

    priority: 75,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
    },

    quota: {
      resetType: "none",
      resetHours: 0,
      renewable: false,
      freeTier: false,
    },

    models: [],
  },

  {
    id: "github",
    name: "GitHub Models",
    url: "https://github.com/marketplace/models",
    keyPrefix: "GitHub token",

    freeLimitNote: "মডেল ও অ্যাকাউন্টভেদে rate limits",
    bestFor: "AI code review ও model experimentation",

    supportsVideoAndFiles: false,
    defaultRenewable: true,
    defaultResetHours: 24,

    priority: 82,
    status: "active",

    capabilities: {
      ...DEFAULT_CAPABILITIES,
    },

    quota: {
      resetType: "unknown",
      resetHours: 24,
      renewable: true,
      freeTier: true,
    },

    models: [],
  },
] as const;

// ---------------------------------------------------------
// 4. PROVIDER LOOKUP
// ---------------------------------------------------------

export function getFreeProviderById(
  id: string
): FreeProviderInfo | undefined {
  return FREE_AI_PROVIDERS.find(
    (provider) => provider.id === id
  );
}

export function getAllProviderIds(): ProviderId[] {
  return FREE_AI_PROVIDERS.map(
    (provider) => provider.id
  );
}

// ---------------------------------------------------------
// 5. FILTER PROVIDERS
// ---------------------------------------------------------

export function getActiveProviders(): FreeProviderInfo[] {
  return FREE_AI_PROVIDERS.filter(
    (provider) => (provider.status ?? "active") === "active"
  );
}

export function getProvidersByMode(
  mode: AIProviderMode
): FreeProviderInfo[] {
  return FREE_AI_PROVIDERS.filter((provider) =>
    (provider.models ?? []).some(
      (model) =>
        model.enabled && model.modes.includes(mode)
    )
  );
}

export function getProvidersByCapability(
  capability: keyof ProviderCapabilities
): FreeProviderInfo[] {
  return FREE_AI_PROVIDERS.filter(
    (provider) =>
      provider.capabilities?.[capability] === true
  );
}

// ---------------------------------------------------------
// 6. PRIORITY-BASED PROVIDER SELECTION
// ---------------------------------------------------------

export function getBestProvider(
  mode: AIProviderMode
): FreeProviderInfo | undefined {
  return FREE_AI_PROVIDERS
    .filter((provider) => {
      if ((provider.status ?? "active") !== "active") {
        return false;
      }

      return (provider.models ?? []).some(
        (model) =>
          model.enabled && model.modes.includes(mode)
      );
    })
    .sort(
      (a, b) =>
        (b.priority ?? 0) - (a.priority ?? 0)
    )[0];
}

// ---------------------------------------------------------
// 7. API KEY VALIDATION
// ---------------------------------------------------------

export function validateProviderApiKey(
  id: string,
  apiKey: string
): boolean {
  const provider = getFreeProviderById(id);

  if (!provider || typeof apiKey !== "string") {
    return false;
  }

  const key = apiKey.trim();

  if (!key || /\s/.test(key)) {
    return false;
  }

  // Prefix checks are preliminary only.
  // They do not prove that a key is valid.
  switch (provider.id) {
    case "gemini":
      return /^AIza[\w-]{20,}$/.test(key);

    case "cerebras":
      return key.startsWith("csk-");

    case "nvidia":
      return key.startsWith("nvapi-");

    case "groq":
      return key.startsWith("gsk_");

    case "deepseek":
      return key.startsWith("sk-");

    case "openrouter":
      return key.startsWith("sk-or-v1-");

    default:
      return key.length >= 8;
  }
}

// ---------------------------------------------------------
// 8. CONFIGURATION VALIDATION
// ---------------------------------------------------------

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateFreeProviders(): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();

  for (const provider of FREE_AI_PROVIDERS) {
    const prefix = `Provider [${provider.id}]`;

    if (!provider.id || !provider.name) {
      errors.push(`${prefix}: Missing ID or name`);
    }

    if (ids.has(provider.id)) {
      errors.push(`${prefix}: Duplicate provider ID`);
    }

    ids.add(provider.id);

    try {
      const url = new URL(provider.url);

      if (url.protocol !== "https:") {
        errors.push(`${prefix}: URL must use HTTPS`);
      }
    } catch {
      errors.push(`${prefix}: Invalid provider URL`);
    }

    if (
      !Number.isFinite(provider.defaultResetHours) ||
      provider.defaultResetHours < 0
    ) {
      errors.push(`${prefix}: Invalid reset hours`);
    }

    if (
      !Number.isFinite(provider.priority ?? 0) ||
      (provider.priority ?? 0) < 0
    ) {
      errors.push(`${prefix}: Invalid priority`);
    }

    if (
      provider.quota &&
      (
        !Number.isFinite(provider.quota.resetHours) ||
        provider.quota.resetHours < 0
      )
    ) {
      errors.push(`${prefix}: Invalid quota reset hours`);
    }

    if (
      provider.quota &&
      provider.quota.resetType === "none" &&
      provider.quota.renewable
    ) {
      errors.push(
        `${prefix}: Non-resetting quota cannot be renewable`
      );
    }

    if (
      (provider.models ?? []).length === 0
    ) {
      warnings.push(
        `${prefix}: No models configured yet`
      );
    }

    if (
      provider.supportsVideoAndFiles &&
      !(
        provider.capabilities?.video &&
        provider.capabilities?.files
      )
    ) {
      errors.push(
        `${prefix}: Legacy capability flag mismatch`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

// ---------------------------------------------------------
// 9. PROVIDER STATISTICS
// ---------------------------------------------------------

export interface ProviderStatistics {
  total: number;
  active: number;
  disabled: number;
  withVideo: number;
  withFiles: number;
  withModels: number;
}

export function getProviderStatistics(): ProviderStatistics {
  return {
    total: FREE_AI_PROVIDERS.length,

    active: FREE_AI_PROVIDERS.filter(
      (p) => (p.status ?? "active") === "active"
    ).length,

    disabled: FREE_AI_PROVIDERS.filter(
      (p) => p.status === "disabled"
    ).length,

    withVideo: FREE_AI_PROVIDERS.filter(
      (p) => p.capabilities?.video
    ).length,

    withFiles: FREE_AI_PROVIDERS.filter(
      (p) => p.capabilities?.files
    ).length,

    withModels: FREE_AI_PROVIDERS.filter(
      (p) => (p.models ?? []).length > 0
    ).length,
  };
}

// ---------------------------------------------------------
// 10. SAFE PROVIDER CONFIGURATION
// ---------------------------------------------------------

export function getProviderConfiguration(id: string) {
  const provider = getFreeProviderById(id);

  if (!provider) {
    return null;
  }

  return {
    id: provider.id,
    name: provider.name,
    url: provider.url,
    status: provider.status ?? "active",
    priority: provider.priority ?? 0,
    capabilities: provider.capabilities,
    quota: provider.quota,
    models: provider.models ?? [],
  };
}

// ---------------------------------------------------------
// 11. INITIALIZATION
// ---------------------------------------------------------

export function initializeProviderRegistry(): ValidationResult {
  return validateFreeProviders();
}
