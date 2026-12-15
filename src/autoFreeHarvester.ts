import { ApiKeyRecord } from '../types';

export interface HarvestedFreeNode {
  id: string;
  providerId: string;
  providerName: string;
  endpointUrl: string;
  models: string[];
  latencyMs: number;
}

interface KeylessFreeSource {
  id: string;
  name: string;
  modelsUrl: string;
  chatUrl: string;
  testModel: string;
  fallbackModels: string[];
}

const KEYLESS_FREE_SOURCES: KeylessFreeSource[] = [
  {
    id: 'pollinations',
    name: 'Pollinations Free AI (Auto-Harvested)',
    modelsUrl: 'https://text.pollinations.ai/models',
    chatUrl: 'https://text.pollinations.ai/openai',
    testModel: 'openai',
    fallbackModels: ['openai', 'deepseek-r1', 'qwen-coder', 'mistral', 'llama'],
  },
  {
    id: 'llm7',
    name: 'LLM7 Open Gateway (Auto-Harvested)',
    modelsUrl: 'https://api.llm7.io/v1/models',
    chatUrl: 'https://api.llm7.io/v1/chat/completions',
    testModel: 'gpt-4o-mini',
    fallbackModels: ['gpt-4o-mini', 'deepseek-r1', 'qwen2.5-coder-32b-instruct'],
  },
];

async function verifyOpenNodeAlive(chatUrl: string, model: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(chatUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer free',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'ok' }],
        max_tokens: 1,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    clearTimeout(timer);
    return false;
  }
}

export async function harvestFreeAiNodesFromInternet(): Promise<{
  nodes: HarvestedFreeNode[];
  discoveredOpenRouterFreeModels: string[];
}> {
  const verifiedNodes: HarvestedFreeNode[] = [];
  let discoveredOpenRouterFreeModels: string[] = [];

  try {
    const orRes = await fetch('https://openrouter.ai/api/v1/models');
    if (orRes.ok) {
      const orData: unknown = await orRes.json();
      const rawList =
        orData && typeof orData === 'object' && 'data' in orData && Array.isArray(orData.data)
          ? orData.data
          : [];

      discoveredOpenRouterFreeModels = rawList
        .filter((item: unknown) => {
          if (!item || typeof item !== 'object') return false;
          const record = item as {
            id?: unknown;
            pricing?: { prompt?: unknown; completion?: unknown };
          };
          const id = typeof record.id === 'string' ? record.id : '';
          const promptPrice = Number(record.pricing?.prompt ?? 1);
          const completionPrice = Number(record.pricing?.completion ?? 1);
          return id.endsWith(':free') || (promptPrice === 0 && completionPrice === 0);
        })
        .map((item: unknown) => {
          const record = item as { id?: unknown };
          return typeof record.id === 'string' ? record.id : '';
        })
        .filter((id: string) => id.length > 0)
        .slice(0, 30);
    }
  } catch {
    // Network error ignored safely
  }

  for (const src of KEYLESS_FREE_SOURCES) {
    const start = performance.now();
    const isAlive = await verifyOpenNodeAlive(src.chatUrl, src.testModel);
    const latencyMs = Math.round(performance.now() - start);

    if (!isAlive) {
      continue;
    }

    let parsedModels: string[] = [];
    try {
      const res = await fetch(src.modelsUrl, { method: 'GET' });
      if (res.ok) {
        const data: unknown = await res.json();
        if (Array.isArray(data)) {
          parsedModels = data
            .map((entry: unknown) => {
              if (typeof entry === 'string') return entry;
              if (entry && typeof entry === 'object') {
                const obj = entry as { id?: unknown; name?: unknown };
                if (typeof obj.id === 'string') return obj.id;
                if (typeof obj.name === 'string') return obj.name;
              }
              return '';
            })
            .filter((m: string) => m.length > 0);
        } else if (data && typeof data === 'object' && 'data' in data && Array.isArray(data.data)) {
          parsedModels = data.data
            .map((entry: unknown) => {
              if (entry && typeof entry === 'object' && 'id' in entry) {
                const idVal = (entry as { id?: unknown }).id;
                return typeof idVal === 'string' ? idVal : '';
              }
              return '';
            })
            .filter((m: string) => m.length > 0);
        }
      }
    } catch {
      // Fallback models used below
    }

    verifiedNodes.push({
      id: `harvest_${src.id}`,
      providerId: 'custom',
      providerName: src.name,
      endpointUrl: src.chatUrl,
      models: parsedModels.length > 0 ? parsedModels.slice(0, 20) : src.fallbackModels,
      latencyMs,
    });
  }

  return {
    nodes: verifiedNodes,
    discoveredOpenRouterFreeModels,
  };
}

export function buildHarvestedKeyRecords(
  nodes: HarvestedFreeNode[],
  existingKeys: ApiKeyRecord[],
  discoveredOrModels: string[]
): { updatedKeys: ApiKeyRecord[]; newlyAddedCount: number } {
  const now = Date.now();
  let newlyAddedCount = 0;

  const activeNodeIds = new Set(nodes.map((n) => n.id));
  const nextKeys: ApiKeyRecord[] = existingKeys
    .filter((k) => {
      if (k.id.startsWith('harvest_') && nodes.length > 0) {
        return activeNodeIds.has(k.id);
      }
      return true;
    })
    .map((k) => {
      if (k.providerId === 'openrouter' && discoveredOrModels.length > 0) {
        const merged = Array.from(new Set([...discoveredOrModels, ...k.models])).slice(0, 35);
        return { ...k, models: merged };
      }
      return k;
    });

  for (const node of nodes) {
    const alreadyExists = nextKeys.some(
      (k) => k.id === node.id || k.customBaseUrl === node.endpointUrl
    );
    if (!alreadyExists && nextKeys.length < 35) {
      newlyAddedCount += 1;
      const shortName = node.providerName.split(' ')[0] || 'FreeNode';
      nextKeys.push({
        id: node.id,
        label: `Auto-Free: ${shortName} (${node.latencyMs}ms)`,
        apiKey: 'free',
        providerId: 'custom',
        providerName: node.providerName,
        customBaseUrl: node.endpointUrl,
        models: node.models,
        supportsMedia: false,
        isActive: true,
        addedAt: now,
        lastRotatedAt: now,
        cooldownUntil: 0,
        sleepReason: null,
        isRenewable: true,
        resetIntervalHours: 24,
        nextResetAt: now + 24 * 3600 * 1000,
        quotaInfo: {
          dailyLimitText: `Auto-Collected Free (${node.models.length} models)`,
          estimatedDailyRuntime: 'দৈনিক আনলিমিটেড ব্যাকআপ (Live Verified)',
          verifiedVia: 'live-ping',
        },
        usage: {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          requestCount: 0,
        },
      });
    }
  }

  return { updatedKeys: nextKeys, newlyAddedCount };
}
