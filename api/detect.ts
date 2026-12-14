export const config = {
  runtime: 'edge',
};

interface ProviderConfig {
  id: string;
  name: string;
  modelsUrl: string;
  authHeader: (key: string) => Record<string, string>;
  parseModels: (data: any) => string[];
  supportsMedia: boolean;
}

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    authHeader: () => ({}),
    parseModels: (data) =>
      (data.models || [])
        .filter((m: any) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: any) => m.name.replace('models/', '')),
    supportsMedia: true,
  },
  {
    id: 'groq',
    name: 'Groq Cloud',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'cerebras',
    name: 'Cerebras AI',
    modelsUrl: 'https://api.cerebras.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'sambanova',
    name: 'SambaNova Cloud',
    modelsUrl: 'https://api.sambanova.ai/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.data || []).map((m: any) => m.id),
    supportsMedia: false,
  },
  {
    id: 'cohere',
    name: 'Cohere',
    modelsUrl: 'https://api.cohere.com/v1/models',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: (data) => (data.models || []).map((m: any) => m.name),
    supportsMedia: false,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    modelsUrl: 'https://huggingface.co/api/whoami-v2',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
    parseModels: () => [
      'Qwen/Qwen2.5-72B-Instruct',
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'mistralai/Mistral-7B-Instruct-v0.3',
      'HuggingFaceH4/zephyr-7b-beta',
    ],
    supportsMedia: false,
  },
];

export default async function handler(req: Request) {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  try {
    const { apiKey } = await req.json();
    const cleanKey = (apiKey || '').trim();

    if (!cleanKey) {
      return new Response(JSON.stringify({ error: 'API Key খালি রাখা যাবে না' }), { status: 400 });
    }

    const prioritized = [...PROVIDERS].sort((a, b) => {
      if (cleanKey.startsWith('AIza') && a.id === 'gemini') return -1;
      if (cleanKey.startsWith('gsk_') && a.id === 'groq') return -1;
      if (cleanKey.startsWith('csk-') && a.id === 'cerebras') return -1;
      if (cleanKey.startsWith('hf_') && a.id === 'huggingface') return -1;
      return 0;
    });

    for (const provider of prioritized) {
      try {
        const url =
          provider.id === 'gemini'
            ? `${provider.modelsUrl}?key=${encodeURIComponent(cleanKey)}`
            : provider.modelsUrl;

        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            ...provider.authHeader(cleanKey),
          },
        });

        if (res.ok) {
          const data = await res.json();
          const models = provider.parseModels(data);
          if (models.length > 0) {
            return new Response(
              JSON.stringify({
                valid: true,
                providerId: provider.id,
                providerName: provider.name,
                models,
                supportsMedia: provider.supportsMedia,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
      } catch {
        // পরের প্রোভাইডার চেক করবে
      }
    }

    return new Response(
      JSON.stringify({
        valid: false,
        error: 'API Key-টি ভ্যালিড নয় অথবা সাপোর্টেড ফ্রি প্রোভাইডারের সাথে মেলেনি।',
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || 'Server error' }), { status: 500 });
  }
}
