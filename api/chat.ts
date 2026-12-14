export const config = {
  runtime: 'edge',
};

interface KeyEntry {
  id: string;
  apiKey: string;
  providerId: string;
  providerName: string;
  models: string[];
  supportsMedia: boolean;
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  mediaData?: {
    mimeType: string;
    base64?: string;
    fileUri?: string;
  };
}

const OPENAI_COMPATIBLE_ENDPOINTS: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  cerebras: 'https://api.cerebras.ai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  sambanova: 'https://api.sambanova.ai/v1/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
};

async function callGemini(apiKey: string, model: string, messages: ChatMessage[]) {
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const parts: any[] = [];
      if (m.mediaData?.fileUri) {
        parts.push({
          fileData: {
            mimeType: m.mediaData.mimeType,
            fileUri: m.mediaData.fileUri,
          },
        });
      } else if (m.mediaData?.base64) {
        parts.push({
          inlineData: {
            mimeType: m.mediaData.mimeType,
            data: m.mediaData.base64,
          },
        });
      }
      if (m.content) {
        parts.push({ text: m.content });
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw { status: res.status, message: data.error?.message || 'Gemini API Error' };
  }

  const reply = data.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') || '';
  const usage = {
    promptTokens: data.usageMetadata?.promptTokenCount || 0,
    completionTokens: data.usageMetadata?.candidatesTokenCount || 0,
    totalTokens: data.usageMetadata?.totalTokenCount || 0,
  };

  return { reply, usage };
}

async function callOpenAICompatible(
  providerId: string,
  apiKey: string,
  model: string,
  messages: ChatMessage[]
) {
  const endpoint = OPENAI_COMPATIBLE_ENDPOINTS[providerId];
  if (!endpoint) throw { status: 400, message: `Unsupported provider: ${providerId}` };

  const formattedMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: formattedMessages,
      temperature: 0.7,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw { status: res.status, message: data.error?.message || `${providerId} API Error` };
  }

  const reply = data.choices?.[0]?.message?.content || '';
  const usage = {
    promptTokens: data.usage?.prompt_tokens || 0,
    completionTokens: data.usage?.completion_tokens || 0,
    totalTokens: data.usage?.total_tokens || 0,
  };

  return { reply, usage };
}

async function callCohere(apiKey: string, model: string, messages: ChatMessage[]) {
  const formattedMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const res = await fetch('https://api.cohere.com/v2/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: formattedMessages,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw { status: res.status, message: data.message || 'Cohere API Error' };
  }

  const reply = data.message?.content?.[0]?.text || '';
  const usage = {
    promptTokens: data.usage?.tokens?.input_tokens || 0,
    completionTokens: data.usage?.tokens?.output_tokens || 0,
    totalTokens:
      (data.usage?.tokens?.input_tokens || 0) + (data.usage?.tokens?.output_tokens || 0),
  };

  return { reply, usage };
}

export default async function handler(req: Request) {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  try {
    const { messages, candidateKeys, preferredModel } = (await req.json()) as {
      messages: ChatMessage[];
      candidateKeys: KeyEntry[];
      preferredModel?: string;
    };

    if (!candidateKeys || candidateKeys.length === 0) {
      return new Response(
        JSON.stringify({ error: 'ড্যাশবোর্ডে কোনো সক্রিয় API Key যুক্ত করা নেই!' }),
        { status: 400 }
      );
    }

    const hasMedia = messages.some((m) => m.mediaData);
    const filteredKeys = hasMedia
      ? candidateKeys.filter((k) => k.providerId === 'gemini')
      : candidateKeys;

    if (hasMedia && filteredKeys.length === 0) {
      return new Response(
        JSON.stringify({
          error: 'ভিডিও বা ফাইল বিশ্লেষণের জন্য ড্যাশবোর্ডে অন্তত একটি ফ্রি Google Gemini API Key যুক্ত করুন।',
        }),
        { status: 400 }
      );
    }

    const errors: string[] = [];
    const failedKeyIds: string[] = [];

    for (const keyItem of filteredKeys) {
      const modelToUse =
        preferredModel && keyItem.models.includes(preferredModel)
          ? preferredModel
          : keyItem.models[0];

      if (!modelToUse) continue;

      try {
        let result;
        if (keyItem.providerId === 'gemini') {
          result = await callGemini(keyItem.apiKey, modelToUse, messages);
        } else if (keyItem.providerId === 'cohere') {
          result = await callCohere(keyItem.apiKey, modelToUse, messages);
        } else {
          result = await callOpenAICompatible(
            keyItem.providerId,
            keyItem.apiKey,
            modelToUse,
            messages
          );
        }

        return new Response(
          JSON.stringify({
            reply: result.reply,
            usage: result.usage,
            usedKeyId: keyItem.id,
            usedProvider: keyItem.providerName,
            usedModel: modelToUse,
            switched: keyItem.id !== filteredKeys[0].id,
            failedKeyIds,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      } catch (err: any) {
        errors.push(`${keyItem.providerName} (${modelToUse}): ${err.message}`);
        if (err.status === 429 || err.status === 402 || err.status === 403) {
          failedKeyIds.push(keyItem.id);
        }
        continue;
      }
    }

    return new Response(
      JSON.stringify({
        error: 'সবগুলো যুক্ত করা API Key-এর লিমিট শেষ বা সাময়িক ত্রুটি দেখা দিয়েছে।',
        details: errors,
        failedKeyIds,
      }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || 'Internal Server Error' }), {
      status: 500,
    });
  }
                        }
