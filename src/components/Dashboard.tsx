import React, { useState, useEffect } from 'react';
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
  Terminal,
  Sliders,
  Shuffle,
  Moon,
  Sun,
} from 'lucide-react';
import { ApiKeyRecord, AppSettings } from '../types';
import { FREE_AI_PROVIDERS } from '../data/freeProviders';
import { detectApiKeyClient } from '../utils/aiRouter';

interface DashboardProps {
  apiKeys: ApiKeyRecord[];
  settings: AppSettings;
  onAddKey: (newKey: ApiKeyRecord) => Promise<void>;
  onDeleteKey: (id: string) => Promise<void>;
  onToggleKeyStatus: (id: string) => Promise<void>;
  onWakeKey: (id: string) => Promise<void>;
  onResetUsage: (id: string) => Promise<void>;
  onRotateNow: () => Promise<void>;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
}

export const Dashboard: React.FC<DashboardProps> = ({
  apiKeys,
  settings,
  onAddKey,
  onDeleteKey,
  onToggleKeyStatus,
  onWakeKey,
  onResetUsage,
  onRotateNow,
  onUpdateSettings,
}) => {
  const [rawKey, setRawKey] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [systemPromptDraft, setSystemPromptDraft] = useState(settings.systemPrompt || '');
  const [promptSaved, setPromptSaved] = useState(false);
  const [minutesLeft, setMinutesLeft] = useState<number>(settings.runDurationMinutes || 90);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    setSystemPromptDraft(settings.systemPrompt || '');
  }, [settings.systemPrompt]);

  useEffect(() => {
    const updateTimer = () => {
      const runMs = (settings.runDurationMinutes || 90) * 60 * 1000;
      const activeObj = apiKeys.find((k) => k.id === settings.activeKeyId) || apiKeys[0];
      if (!activeObj) {
        setMinutesLeft(settings.runDurationMinutes || 90);
        return;
      }
      const elapsed = Date.now() - (activeObj.lastRotatedAt || activeObj.addedAt);
      const remaining = Math.max(0, Math.ceil((runMs - elapsed) / 60000));
      setMinutesLeft(remaining);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 15000);
    return () => clearInterval(interval);
  }, [apiKeys, settings.activeKeyId, settings.runDurationMinutes]);

  const handleDetectAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = rawKey.trim();
    if (!trimmed) return;

    if (trimmed !== 'ollama-local' && apiKeys.some((k) => k.apiKey === trimmed)) {
      setStatusMsg({ type: 'error', text: 'এই API Key-টি ইতিমধ্যে ড্যাশবোর্ডে যুক্ত আছে!' });
      return;
    }

    setDetecting(true);
    setStatusMsg(null);

    try {
      const data = await detectApiKeyClient(trimmed);

      const now = Date.now();
      const newRecord: ApiKeyRecord = {
        id: `key_${now}_${Math.random().toString(36).slice(2, 7)}`,
        label: customLabel.trim() || `Slot #${apiKeys.length + 1} (${data.providerName})`,
        apiKey: trimmed,
        providerId: data.providerId,
        providerName: data.providerName,
        models: data.models || [],
        supportsMedia: Boolean(data.supportsMedia),
        isActive: true,
        addedAt: now,
        lastRotatedAt: now,
        cooldownUntil: 0,
        sleepReason: null,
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
        text: `সফল! Slot #${apiKeys.length + 1} (${data.providerName}) যুক্ত হয়েছে (${data.models.length}টি মডেল)।`,
      });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'সংযোগ ত্রুটি হয়েছে।' });
    } finally {
      setDetecting(false);
    }
  };

  const handleSaveSystemPrompt = async () => {
    await onUpdateSettings({ systemPrompt: systemPromptDraft });
    setPromptSaved(true);
    setTimeout(() => setPromptSaved(false), 2000);
  };

  const now = Date.now();
  const awakeKeys = apiKeys.filter(
    (k) => k.isActive && (!k.cooldownUntil || k.cooldownUntil <= now)
  );
  const sleepingKeys = apiKeys.filter(
    (k) => k.isActive && k.cooldownUntil && k.cooldownUntil > now
  );
  const totalAllTokens = apiKeys.reduce((acc, k) => acc + (k.usage?.totalTokens || 0), 0);
  const totalAllRequests = apiKeys.reduce((acc, k) => acc + (k.usage?.requestCount || 0), 0);
  const totalModelsCount = new Set(apiKeys.flatMap((k) => k.models)).size;
  const targetProgress = Math.min(100, Math.round((apiKeys.length / 35) * 100));

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-6xl mx-auto w-full space-y-6 pb-20">
      {/* TRICK A4IF ৩৫-স্লট টার্গেট হেডার */}
      <div className="bg-gradient-to-r from-[#141923] via-[#181c26] to-[#12161f] border border-cyan-500/25 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
              <Terminal className="w-6 h-6 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-wide text-white">
                TRICK A4IF <span className="text-cyan-400">35-SLOT AUTO-SLEEP ENGINE</span>
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                প্রতিটি স্লট ১–২ ঘণ্টা চলার পর অটো-স্লিপে যাবে এবং পরের স্লট চালু হবে
              </p>
            </div>
          </div>

          {awakeKeys.length > 1 && (
            <button
              onClick={onRotateNow}
              className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-medium flex items-center gap-1.5 transition"
            >
              <Shuffle className="w-3.5 h-3.5" />
              এখনই Sleep দিয়ে পরেরটা চালান
            </button>
          )}
        </div>

        {/* ৩৫-স্লট প্রগ্রেস বার */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-gray-300 font-medium">
              ৩৫-মডেল/স্লট টার্গেট প্রগ্রেস: <strong className="text-cyan-400">{apiKeys.length} / 35</strong> টি যুক্ত হয়েছে
            </span>
            <span className="text-gray-400">
              Awake: <span className="text-emerald-400 font-semibold">{awakeKeys.length}</span> • Sleeping:{' '}
              <span className="text-amber-400 font-semibold">{sleepingKeys.length}</span>
            </span>
          </div>
          <div className="w-full h-2.5 bg-[#0d0e11] rounded-full overflow-hidden border border-[#262932]">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
              style={{ width: `${targetProgress}%` }}
            />
          </div>
        </div>
      </div>

      {/* স্ট্যাটাস ও টাইমার কন্ট্রোল কার্ডস */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-4">
          <div className="flex items-center justify-between text-gray-400 text-xs sm:text-sm mb-1">
            <span>Awake / Sleeping</span>
            <Key className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-white">
            <span className="text-emerald-400">{awakeKeys.length}</span>{' '}
            <span className="text-xs font-normal text-gray-400">
              Awake / {sleepingKeys.length} Sleep
            </span>
          </div>
        </div>

        <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-4">
          <div className="flex items-center justify-between text-gray-400 text-xs sm:text-sm mb-1">
            <span>মোট ইউনিক মডেল</span>
            <Cpu className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-white">{totalModelsCount} টি</div>
        </div>

        <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-4">
          <div className="flex items-center justify-between text-gray-400 text-xs sm:text-sm mb-1">
            <span>টোকেন ইউজেস</span>
            <Activity className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-white">
            {totalAllTokens.toLocaleString()}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">{totalAllRequests} রিকোয়েস্ট</div>
        </div>

        {/* ১–২ ঘণ্টা রান ও অটো-স্লিপ সেটিংস */}
        <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-sm text-gray-300 flex items-center gap-1.5 font-medium">
              <Clock className="w-4 h-4 text-amber-400" />
              Auto-Sleep রোটেশন
            </span>
            <button
              onClick={() => onUpdateSettings({ autoRotation1Hr: !settings.autoRotation1Hr })}
              className={`w-11 h-6 rounded-full transition-colors p-1 shrink-0 ${
                settings.autoRotation1Hr ? 'bg-cyan-600' : 'bg-[#2e323d]'
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full bg-white transition-transform ${
                  settings.autoRotation1Hr ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <div>
              <label className="text-gray-400 block mb-0.5">টানা চলবে:</label>
              <select
                value={settings.runDurationMinutes || 90}
                onChange={(e) =>
                  onUpdateSettings({ runDurationMinutes: Number(e.target.value) })
                }
                className="w-full bg-[#0d0e11] border border-[#2e323d] rounded-lg px-2 py-1 text-white"
              >
                <option value={60}>১ ঘণ্টা</option>
                <option value={90}>১.৫ ঘণ্টা</option>
                <option value={120}>২ ঘণ্টা</option>
              </select>
            </div>
            <div>
              <label className="text-gray-400 block mb-0.5">স্লিপ থাকবে:</label>
              <select
                value={settings.sleepDurationHours || 12}
                onChange={(e) =>
                  onUpdateSettings({ sleepDurationHours: Number(e.target.value) })
                }
                className="w-full bg-[#0d0e11] border border-[#2e323d] rounded-lg px-2 py-1 text-white"
              >
                <option value={6}>৬ ঘণ্টা</option>
                <option value={12}>১২ ঘণ্টা</option>
                <option value={22}>২২ ঘণ্টা</option>
              </select>
            </div>
          </div>

          <p className="text-[11px] text-cyan-400">
            {settings.autoRotation1Hr
              ? `বর্তমান স্লট স্লিপ হতে বাকি ~${minutesLeft} মিনিট`
              : 'অটো-স্লিপ বন্ধ আছে'}
          </p>
        </div>
      </div>

      {/* নতুন স্লট / API Key যুক্ত করার ফর্ম */}
      <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-5 sm:p-6">
        <h2 className="text-base sm:text-lg font-semibold text-white mb-1 flex items-center gap-2">
          <Plus className="w-5 h-5 text-cyan-400" />
          নতুন AI স্লট যুক্ত করুন (একই সাইটের একাধিক অ্যাকাউন্টও দিতে পারবেন)
        </h2>
        <p className="text-xs sm:text-sm text-gray-400 mb-4">
          যেকোনো ফ্রি AI সাইটের API Key পেস্ট করুন। ব্যাকএন্ড অটোমেটিক প্রোভাইডার চিনে স্লট লিস্টে যোগ করবে।
        </p>

        <form onSubmit={handleDetectAndSave} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder={`স্লট নাম (যেমন: Slot #${apiKeys.length + 1})`}
            className="md:col-span-3 bg-[#0d0e11] border border-[#2e323d] rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-cyan-500"
          />
          <input
            type="password"
            required
            value={rawKey}
            onChange={(e) => setRawKey(e.target.value)}
            placeholder="API Key পেস্ট করুন (AIza..., nvapi-..., gsk_..., ghp_..., cpk_...)"
            className="md:col-span-6 bg-[#0d0e11] border border-[#2e323d] rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-cyan-500 font-mono"
          />
          <button
            type="submit"
            disabled={detecting}
            className="md:col-span-3 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold rounded-xl px-4 py-3 text-sm flex items-center justify-center gap-2 transition"
          >
            {detecting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                কানেক্ট হচ্ছে...
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                স্লট যুক্ত করুন
              </>
            )}
          </button>
        </form>

        {statusMsg && (
          <div
            className={`mt-4 p-3 rounded-xl text-xs sm:text-sm flex items-center gap-2 ${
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

      {/* কাস্টম সিস্টেম ইনস্ট্রাকশন */}
      <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-cyan-400" />
            Custom AI System Instruction (ঐচ্ছিক)
          </h3>
          <button
            onClick={handleSaveSystemPrompt}
            className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/30 text-cyan-300 text-xs font-medium transition"
          >
            {promptSaved ? '✓ সেভ হয়েছে' : 'ইনস্ট্রাকশন সেভ করুন'}
          </button>
        </div>
        <textarea
          rows={2}
          value={systemPromptDraft}
          onChange={(e) => setSystemPromptDraft(e.target.value)}
          placeholder="যেমন: তুমি TRICK A4IF-এর প্রো কোডিং অ্যাসিস্ট্যান্ট। সবসময় সম্পূর্ণ এবং নির্ভুল কোড দেবে..."
          className="w-full bg-[#0d0e11] border border-[#2e323d] rounded-xl p-3 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
        />
      </div>

      {/* সংযুক্ত স্লট ও স্লিপ স্ট্যাটাস লিস্ট */}
      <div className="space-y-3">
        <h3 className="text-base font-semibold text-white">
          সংযুক্ত AI স্লটসমূহ ({apiKeys.length} / 35)
        </h3>

        {apiKeys.length === 0 ? (
          <div className="bg-[#16181d] border border-dashed border-[#2e323d] rounded-2xl p-8 text-center text-gray-400 text-sm">
            এখনো কোনো স্লট যুক্ত করা হয়নি। নিচের ১৪টি ফ্রি প্রোভাইডার থেকে কী নিয়ে উপরে পেস্ট করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {apiKeys.map((item) => {
              const isSleeping = Boolean(item.cooldownUntil && item.cooldownUntil > now);
              const sleepHoursLeft = isSleeping
                ? Math.max(1, Math.ceil((item.cooldownUntil - now) / (60 * 60 * 1000)))
                : 0;
              const isCurrentActive = settings.activeKeyId === item.id && !isSleeping;

              return (
                <div
                  key={item.id}
                  className={`bg-[#16181d] border rounded-2xl p-4 sm:p-5 transition ${
                    isCurrentActive
                      ? 'border-cyan-500/60'
                      : isSleeping
                      ? 'border-amber-500/30 opacity-75'
                      : 'border-[#262932]'
                  } ${!item.isActive ? 'opacity-50' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-white text-sm sm:text-base">
                          {item.label}
                        </span>
                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          {item.providerName}
                        </span>
                        {item.supportsMedia && (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                            ভিডিও ও ফাইল
                          </span>
                        )}
                        {isSleeping ? (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 inline-flex items-center gap-1">
                            <Moon className="w-3 h-3" /> Sleeping (~{sleepHoursLeft}h বাকি)
                          </span>
                        ) : isCurrentActive ? (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            ● রানিং স্লট
                          </span>
                        ) : (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-500/15 text-gray-300">
                            Awake (রেডি)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-400 font-mono mt-1">
                        Key: {item.apiKey.slice(0, 8)}••••••••••••{item.apiKey.slice(-4)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isSleeping && (
                        <button
                          onClick={() => onWakeKey(item.id)}
                          title="এখনই স্লিপ থেকে জাগান"
                          className="px-2.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-medium flex items-center gap-1 transition"
                        >
                          <Sun className="w-3.5 h-3.5" />
                          Wake Now
                        </button>
                      )}
                      <button
                        onClick={() => onResetUsage(item.id)}
                        title="টোকেন কাউন্টার রিসেট করুন"
                        className="p-2.5 rounded-xl bg-[#0d0e11] hover:bg-[#222630] text-gray-300 transition"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => onToggleKeyStatus(item.id)}
                        title={item.isActive ? 'সাময়িক বন্ধ রাখুন' : 'চালু করুন'}
                        className={`p-2.5 rounded-xl transition ${
                          item.isActive
                            ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                            : 'bg-[#0d0e11] text-gray-500 hover:text-gray-300'
                        }`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => onDeleteKey(item.id)}
                        title="মুছে ফেলুন"
                        className="p-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-4 bg-[#0d0e11] rounded-xl p-3 border border-[#222630] text-xs">
                    <div>
                      <span className="text-gray-400 block">Input</span>
                      <span className="text-white font-semibold text-sm">
                        {(item.usage?.promptTokens || 0).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 block">Output</span>
                      <span className="text-white font-semibold text-sm">
                        {(item.usage?.completionTokens || 0).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 block">
                        Total ({item.usage?.requestCount || 0} req)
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
                          className="text-[11px] px-2 py-0.5 rounded-md bg-[#222630] text-gray-300 font-mono"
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

      {/* কার্ড ছাড়া ফ্রি API সাইট লিস্ট */}
      <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-5 sm:p-6">
        <h3 className="text-base sm:text-lg font-semibold text-white mb-1">
          কার্ড ছাড়া ১০০% ফ্রি API পাওয়া যায় এমন ১৪টি AI সোর্স
        </h3>
        <p className="text-xs sm:text-sm text-gray-400 mb-4">
          প্রতিটি সাইট থেকে ২–৩টি আলাদা অ্যাকাউন্টের API Key যুক্ত করলেই আপনার ৩৫টি স্লট পূর্ণ হয়ে যাবে:
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {FREE_AI_PROVIDERS.map((site) => (
            <div
              key={site.id}
              className="bg-[#0d0e11] border border-[#262932] rounded-xl p-4 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-semibold text-white text-sm">{site.name}</h4>
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium shrink-0"
                  >
                    API নিন <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <p className="text-xs text-gray-300 mt-2">{site.freeLimitNote}</p>
                <p className="text-xs text-gray-400 mt-1">সেরা ব্যবহার: {site.bestFor}</p>
              </div>
              <div className="mt-3 pt-2 border-t border-[#1e222b] flex items-center justify-between text-[11px] text-gray-400">
                <span>ফরম্যাট: {site.keyPrefix}</span>
                {site.supportsVideoAndFiles && (
                  <span className="text-purple-400 font-medium">★ ভিডিও ও ফাইল সাপোর্ট</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="text-center text-xs text-gray-500 pt-2">
        Engineered & Branded by <span className="text-cyan-400 font-semibold">TRICK A4IF</span>
      </div>
    </div>
  );
};
