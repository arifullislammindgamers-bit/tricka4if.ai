import React, { useState } from 'react';
import {
  Key,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Cpu,
  Activity,
  Clock,
  Power,
  RotateCcw,
} from 'lucide-react';
import { ApiKeyRecord, AppSettings } from '../types';
import { FREE_AI_PROVIDERS } from '../data/freeProviders';

interface DashboardProps {
  apiKeys: ApiKeyRecord[];
  settings: AppSettings;
  onAddKey: (newKey: ApiKeyRecord) => Promise<void>;
  onDeleteKey: (id: string) => Promise<void>;
  onToggleKeyStatus: (id: string) => Promise<void>;
  onResetUsage: (id: string) => Promise<void>;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
}

export const Dashboard: React.FC<DashboardProps> = ({
  apiKeys,
  settings,
  onAddKey,
  onDeleteKey,
  onToggleKeyStatus,
  onResetUsage,
  onUpdateSettings,
}) => {
  const [rawKey, setRawKey] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const handleDetectAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = rawKey.trim();
    if (!trimmed) return;

    if (apiKeys.some((k) => k.apiKey === trimmed)) {
      setStatusMsg({ type: 'error', text: 'এই API Key-টি ইতিমধ্যে ড্যাশবোর্ডে যুক্ত আছে!' });
      return;
    }

    setDetecting(true);
    setStatusMsg(null);

    try {
      const res = await fetch('/api/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: trimmed }),
      });

      const data = await res.json();

      if (!res.ok || !data.valid) {
        throw new Error(data.error || 'API Key শনাক্ত করা যায়নি।');
      }

      const now = Date.now();
      const newRecord: ApiKeyRecord = {
        id: `key_${now}_${Math.random().toString(36).slice(2, 7)}`,
        label: customLabel.trim() || `${data.providerName} #${apiKeys.length + 1}`,
        apiKey: trimmed,
        providerId: data.providerId,
        providerName: data.providerName,
        models: data.models || [],
        supportsMedia: Boolean(data.supportsMedia),
        isActive: true,
        addedAt: now,
        lastRotatedAt: now,
        cooldownUntil: 0,
        usage: {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          requestCount: 0,
        },
      };

      await onAddKey(newRecord);
      setRawKey('');
      setCustomLabel('');
      setStatusMsg({
        type: 'success',
        text: `সফল! ${data.providerName} শনাক্ত হয়েছে এবং ${data.models.length}টি ফ্রি মডেল যুক্ত হয়েছে।`,
      });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'সংযোগ ত্রুটি হয়েছে।' });
    } finally {
      setDetecting(false);
    }
  };

  const totalAllTokens = apiKeys.reduce((acc, k) => acc + (k.usage?.totalTokens || 0), 0);
  const totalAllRequests = apiKeys.reduce((acc, k) => acc + (k.usage?.requestCount || 0), 0);
  const totalModelsCount = new Set(apiKeys.flatMap((k) => k.models)).size;

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-6xl mx-auto w-full space-y-8">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#1e1f20] border border-[#2e2f32] rounded-2xl p-4">
          <div className="flex items-center justify-between text-gray-400 text-sm mb-1">
            <span>মোট API Keys</span>
            <Key className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl font-bold text-white">
            {apiKeys.filter((k) => k.isActive).length}{' '}
            <span className="text-xs font-normal text-gray-400">/ {apiKeys.length} সক্রিয়</span>
          </div>
        </div>

        <div className="bg-[#1e1f20] border border-[#2e2f32] rounded-2xl p-4">
          <div className="flex items-center justify-between text-gray-400 text-sm mb-1">
            <span>উপলব্ধ ফ্রি মডেল</span>
            <Cpu className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-2xl font-bold text-white">{totalModelsCount} টি</div>
        </div>

        <div className="bg-[#1e1f20] border border-[#2e2f32] rounded-2xl p-4">
          <div className="flex items-center justify-between text-gray-400 text-sm mb-1">
            <span>মোট ব্যবহৃত টোকেন</span>
            <Activity className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white">{totalAllTokens.toLocaleString()}</div>
          <div className="text-xs text-gray-400 mt-0.5">{totalAllRequests} টি রিকোয়েস্ট</div>
        </div>

        <div className="bg-[#1e1f20] border border-[#2e2f32] rounded-2xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-sm text-gray-300 flex items-center gap-1.5 font-medium">
              <Clock className="w-4 h-4 text-amber-400" />
              ১-ঘণ্টা অটো রোটেশন
            </span>
            <button
              onClick={() => onUpdateSettings({ autoRotation1Hr: !settings.autoRotation1Hr })}
              className={`w-12 h-6 rounded-full transition-colors p-1 ${
                settings.autoRotation1Hr ? 'bg-blue-600' : 'bg-[#333537]'
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full bg-white transition-transform ${
                  settings.autoRotation1Hr ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
          <p className="text-xs text-gray-400 mt-2">
            {settings.autoRotation1Hr
              ? 'চালু আছে: প্রতি ১ ঘণ্টা পরপর স্বয়ংক্রিয়ভাবে পরের API ও মডেলে সুইচ হবে।'
              : 'বন্ধ আছে: শুধু লিমিট শেষ হলে অটো সুইচ হবে।'}
          </p>
        </div>
      </div>

      <div className="bg-[#1e1f20] border border-[#2e2f32] rounded-2xl p-6">
        <h2 className="text-lg font-semibold text-white mb-1 flex items-center gap-2">
          <Plus className="w-5 h-5 text-blue-400" />
          আনলিমিটেড ফ্রি API Key যুক্ত করুন (Auto-Detect)
        </h2>
        <p className="text-sm text-gray-400 mb-4">
          যেকোনো ফ্রি AI সাইটের API Key পেস্ট করুন। ব্যাকএন্ড অটোমেটিক প্রোভাইডার চিনে সব মডেল ড্যাশবোর্ডে যোগ করবে।
        </p>

        <form onSubmit={handleDetectAndSave} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder="নাম দিন (ঐচ্ছিক, যেমন: My Groq 1)"
            className="md:col-span-3 bg-[#131314] border border-[#333537] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <input
            type="password"
            required
            value={rawKey}
            onChange={(e) => setRawKey(e.target.value)}
            placeholder="এখানে API Key পেস্ট করুন (AIza..., gsk_..., csk-..., hf_...)"
            className="md:col-span-6 bg-[#131314] border border-[#333537] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 font-mono"
          />
          <button
            type="submit"
            disabled={detecting}
            className="md:col-span-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium rounded-xl px-4 py-2.5 text-sm flex items-center justify-center gap-2 transition"
          >
            {detecting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                ডিটেক্ট হচ্ছে...
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                ডিটেক্ট ও সেভ করুন
              </>
            )}
          </button>
        </form>

        {statusMsg && (
          <div
            className={`mt-4 p-3 rounded-xl text-sm flex items-center gap-2 ${
              statusMsg.type === 'success'
                ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border border-red-500/30 text-red-300'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="text-base font-semibold text-white">
          সংযুক্ত API Keys ও অটো-ডিটেক্টেড মডেলসমূহ ({apiKeys.length})
        </h3>

        {apiKeys.length === 0 ? (
          <div className="bg-[#1e1f20] border border-dashed border-[#333537] rounded-2xl p-8 text-center text-gray-400 text-sm">
            এখনো কোনো API Key যুক্ত করা হয়নি। নিচের ফ্রি সাইট লিস্ট থেকে কী নিয়ে উপরে পেস্ট করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {apiKeys.map((item) => {
              const isCurrentActive = settings.activeKeyId === item.id;
              return (
                <div
                  key={item.id}
                  className={`bg-[#1e1f20] border rounded-2xl p-5 transition ${
                    isCurrentActive ? 'border-blue-500/60' : 'border-[#2e2f32]'
                  } ${!item.isActive ? 'opacity-60' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-white">{item.label}</span>
                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                          {item.providerName}
                        </span>
                        {item.supportsMedia && (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                            ভিডিও ও ফাইল সাপোর্টেড
                          </span>
                        )}
                        {isCurrentActive && (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            বর্তমান রোটেশন স্লট
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-400 font-mono mt-1">
                        Key: {item.apiKey.slice(0, 8)}••••••••••••••••{item.apiKey.slice(-4)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onResetUsage(item.id)}
                        title="টোকেন কাউন্টার রিসেট করুন"
                        className="p-2 rounded-lg bg-[#131314] hover:bg-[#2a2b2e] text-gray-300 transition"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => onToggleKeyStatus(item.id)}
                        title={item.isActive ? 'সাময়িক বন্ধ রাখুন' : 'চালু করুন'}
                        className={`p-2 rounded-lg transition ${
                          item.isActive
                            ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                            : 'bg-[#131314] text-gray-500 hover:text-gray-300'
                        }`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => onDeleteKey(item.id)}
                        title="মুছে ফেলুন"
                        className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 mt-4 bg-[#131314] rounded-xl p-3 border border-[#2a2b2e] text-xs">
                    <div>
                      <span className="text-gray-400 block">Input Tokens</span>
                      <span className="text-white font-semibold text-sm">
                        {(item.usage?.promptTokens || 0).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Output Tokens</span>
                      <span className="text-white font-semibold text-sm">
                        {(item.usage?.completionTokens || 0).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 block">
                        Total Tokens ({item.usage?.requestCount || 0} req)
                      </span>
                      <span className="text-emerald-400 font-semibold text-sm">
                        {(item.usage?.totalTokens || 0).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3">
                    <span className="text-xs text-gray-400 block mb-1.5">
                      অটো-ডিটেক্টেড মডেল ({item.models.length} টি):
                    </span>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {item.models.map((m) => (
                        <span
                          key={m}
                          className="text-[11px] px-2 py-0.5 rounded-md bg-[#28292c] text-gray-300 font-mono"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-[#1e1f20] border border-[#2e2f32] rounded-2xl p-6">
        <h3 className="text-lg font-semibold text-white mb-1">
          কার্ড ছাড়া ১০০% ফ্রি API পাওয়া যায় এমন AI সাইট লিস্ট
        </h3>
        <p className="text-sm text-gray-400 mb-4">
          নিচের যেকোনো সাইটে ফ্রি অ্যাকাউন্ট খুলে API Key জেনারেট করুন এবং উপরের বক্সে পেস্ট করুন:
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FREE_AI_PROVIDERS.map((site) => (
            <div
              key={site.id}
              className="bg-[#131314] border border-[#2e2f32] rounded-xl p-4 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-semibold text-white text-sm">{site.name}</h4>
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 font-medium"
                  >
                    API নিন <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <p className="text-xs text-gray-300 mt-2">{site.freeLimitNote}</p>
                <p className="text-xs text-gray-400 mt-1">সেরা ব্যবহার: {site.bestFor}</p>
              </div>
              <div className="mt-3 pt-2 border-t border-[#222326] flex items-center justify-between text-[11px] text-gray-400">
                <span>ফরম্যাট: {site.keyPrefix}</span>
                {site.supportsVideoAndFiles && (
                  <span className="text-purple-400 font-medium">★ ভিডিও ও ফাইল সাপোর্ট</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
