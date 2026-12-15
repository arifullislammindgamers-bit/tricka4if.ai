import React, { useState, useEffect, useRef } from 'react';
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
  Sliders,
  Shuffle,
  Moon,
  Sun,
  Download,
  Upload,
  ShieldAlert,
  Gauge,
  Stethoscope,
  Wrench,
  ShieldCheck,
} from 'lucide-react';
import { ApiKeyRecord, AppSettings } from '../types';
import { FREE_AI_PROVIDERS } from '../data/freeProviders';
import { detectApiKeyClient } from '../utils/aiRouter';
import { extractErrorMessage } from '../utils/browserHelpers';
import {
  buildAutoFixedSlotRecords,
  runLiveSlotHealthCheck,
  runPreDeploySanityCheck,
  SystemHealthReport,
} from '../utils/systemDiagnostics';

interface DashboardProps {
  apiKeys: ApiKeyRecord[];
  settings: AppSettings;
  onAddKey: (newKey: ApiKeyRecord) => Promise<void>;
  onDeleteKey: (id: string) => Promise<void>;
  onDeleteMultipleKeys?: (ids: string[]) => Promise<void>;
  onImportKeys?: (keys: ApiKeyRecord[]) => Promise<void>;
  onToggleKeyStatus: (id: string) => Promise<void>;
  onWakeKey: (id: string) => Promise<void>;
  onResetUsage: (id: string) => Promise<void>;
  onRotateNow: () => Promise<void>;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
}

type RenewPolicyOption = 'auto' | 'daily-24h' | 'hourly-1h' | 'no-renew';

function formatLiveCountdown(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, targetMs - nowMs);
  if (diff === 0) return 'এখনই রিসেট হচ্ছে';
  const totalSec = Math.floor(diff / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}ঘ ${mins}মি ${secs}সে`;
  return `${mins}মি ${secs}সে`;
}

export const Dashboard: React.FC<DashboardProps> = ({
  apiKeys,
  settings,
  onAddKey,
  onDeleteKey,
  onDeleteMultipleKeys,
  onImportKeys,
  onToggleKeyStatus,
  onWakeKey,
  onResetUsage,
  onRotateNow,
  onUpdateSettings,
}) => {
  const [rawKey, setRawKey] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [selectedProviderMode, setSelectedProviderMode] = useState<string>('auto');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customModelName, setCustomModelName] = useState('');
  const [renewPolicy, setRenewPolicy] = useState<RenewPolicyOption>('auto');
  const [detecting, setDetecting] = useState(false);
  const [systemPromptDraft, setSystemPromptDraft] = useState(settings.systemPrompt || '');
  const [promptSaved, setPromptSaved] = useState(false);
  const [minutesLeft, setMinutesLeft] = useState<number>(settings.runDurationMinutes || 90);
  const [now, setNow] = useState<number>(() => Date.now());
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthReport, setHealthReport] = useState<SystemHealthReport | null>(null);
  const healthAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setSystemPromptDraft(settings.systemPrompt || '');
  }, [settings.systemPrompt]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(tick);
      healthAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const runMs = (settings.runDurationMinutes || 90) * 60 * 1000;
    const activeObj = apiKeys.find((k) => k.id === settings.activeKeyId) || apiKeys[0];
    if (!activeObj) {
      setMinutesLeft(settings.runDurationMinutes || 90);
      return;
    }
    const elapsed = now - (activeObj.lastRotatedAt || activeObj.addedAt);
    const remaining = Math.max(0, Math.ceil((runMs - elapsed) / 60000));
    setMinutesLeft(remaining);
  }, [apiKeys, settings.activeKeyId, settings.runDurationMinutes, now]);

  const handleRunHealthAudit = async () => {
    if (checkingHealth || apiKeys.length === 0) return;
    healthAbortRef.current?.abort();
    const controller = new AbortController();
    healthAbortRef.current = controller;

    setCheckingHealth(true);
    setStatusMsg(null);
    try {
      const report = await runLiveSlotHealthCheck(apiKeys, controller.signal);
      if (!controller.signal.aborted) {
        setHealthReport(report);
      }
    } catch (err: unknown) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setStatusMsg({
          type: 'error',
          text: extractErrorMessage(err, 'হেলথ চেক চালানো যায়নি।'),
        });
      }
    } finally {
      if (!controller.signal.aborted) {
        setCheckingHealth(false);
      }
    }
  };

  const handleAutoFixHealthIssues = async () => {
    if (!healthReport || !onImportKeys) return;
    const { updatedKeys, fixedCount } = buildAutoFixedSlotRecords(apiKeys, healthReport);
    if (fixedCount === 0) {
      setStatusMsg({
        type: 'success',
        text: 'কোনো অটো-ফিক্সযোগ্য লক বা মডেল ত্রুটি পাওয়া যায়নি।',
      });
      return;
    }
    await onImportKeys(updatedKeys);
    setHealthReport(null);
    setStatusMsg({
      type: 'success',
      text: `${fixedCount}টি স্লটের লক/মডেল সমস্যা স্বয়ংক্রিয়ভাবে সমাধান করা হয়েছে!`,
    });
  };

  const handleDetectAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = rawKey.trim();
    if (!trimmed) return;

    if (apiKeys.length >= 35) {
      setStatusMsg({
        type: 'error',
        text: 'সর্বোচ্চ ৩৫টি স্লট পূর্ণ হয়ে গেছে! নতুন যুক্ত করতে পুরনো একটি ডিলিট করুন।',
      });
      return;
    }

    if (trimmed !== 'free' && apiKeys.some((k) => k.apiKey === trimmed)) {
      setStatusMsg({ type: 'error', text: 'এই API Key-টি ইতিমধ্যে ড্যাশবোর্ডে যুক্ত আছে!' });
      return;
    }

    setDetecting(true);
    setStatusMsg(null);

    try {
      const data = await detectApiKeyClient(trimmed, {
        manualProviderId: selectedProviderMode,
        customBaseUrl: selectedProviderMode === 'custom' ? customBaseUrl : undefined,
        customModelName: selectedProviderMode === 'custom' ? customModelName : undefined,
      });

      const isRenewable =
        renewPolicy === 'no-renew'
          ? false
          : renewPolicy === 'daily-24h' || renewPolicy === 'hourly-1h'
          ? true
          : data.defaultRenewable;

      const resetIntervalHours =
        renewPolicy === 'no-renew'
          ? 0
          : renewPolicy === 'hourly-1h'
          ? 1
          : renewPolicy === 'daily-24h'
          ? 24
          : data.defaultResetHours;

      const currentTs = Date.now();
      const newRecord: ApiKeyRecord = {
        id: `key_${currentTs}_${Math.random().toString(36).slice(2, 7)}`,
        label: customLabel.trim() || `Slot #${apiKeys.length + 1} (${data.providerName})`,
        apiKey: trimmed,
        providerId: data.providerId,
        providerName: data.providerName,
        ...(data.customBaseUrl ? { customBaseUrl: data.customBaseUrl } : {}),
        models: data.models || [],
        supportsMedia: Boolean(data.supportsMedia),
        isActive: true,
        addedAt: currentTs,
        lastRotatedAt: currentTs,
        cooldownUntil: 0,
        sleepReason: null,
        isRenewable,
        resetIntervalHours,
        nextResetAt: isRenewable ? currentTs + resetIntervalHours * 3600 * 1000 : null,
        quotaInfo: data.quotaInfo,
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
      setCustomBaseUrl('');
      setCustomModelName('');
      setSelectedProviderMode('auto');
      setRenewPolicy('auto');
      setStatusMsg({
        type: 'success',
        text: `সফল! ${data.providerName} যুক্ত হয়েছে • লিমিট: ${data.quotaInfo.dailyLimitText} (${data.quotaInfo.estimatedDailyRuntime})`,
      });
    } catch (err: unknown) {
      setStatusMsg({ type: 'error', text: extractErrorMessage(err, 'সংযোগ ত্রুটি হয়েছে।') });
    } finally {
      setDetecting(false);
    }
  };

  const handleSaveSystemPrompt = async () => {
    await onUpdateSettings({ systemPrompt: systemPromptDraft });
    setPromptSaved(true);
    setTimeout(() => setPromptSaved(false), 2000);
  };

  const handleCleanDeadKeys = async () => {
    const deadIds = apiKeys
      .filter((k) => k.sleepReason === 'exhausted-no-renew')
      .map((k) => k.id);
    if (deadIds.length === 0) return;

    if (onDeleteMultipleKeys) {
      await onDeleteMultipleKeys(deadIds);
    } else {
      for (const id of deadIds) {
        await onDeleteKey(id);
      }
    }
    setStatusMsg({
      type: 'success',
      text: `${deadIds.length}টি নন-রিনিউয়েবল ডেড স্লট রিমুভ করা হয়েছে।`,
    });
  };

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(apiKeys, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trick-a4if-slots-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportKeys) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed: unknown = JSON.parse(String(reader.result));
        if (Array.isArray(parsed)) {
          const validRecords = parsed.slice(0, 35) as ApiKeyRecord[];
          await onImportKeys(validRecords);
          setStatusMsg({
            type: 'success',
            text: `${validRecords.length}টি API স্লট ব্যাকআপ থেকে রিস্টোর হয়েছে!`,
          });
        } else {
          setStatusMsg({ type: 'error', text: 'ভ্যালিড JSON ব্যাকআপ অ্যারে নয়।' });
        }
      } catch {
        setStatusMsg({ type: 'error', text: 'ভ্যালিড JSON ব্যাকআপ ফাইল নয়।' });
      }
    };
    reader.readAsText(file);
  };

  const awakeKeys = apiKeys.filter(
    (k) =>
      k.isActive &&
      k.sleepReason !== 'exhausted-no-renew' &&
      (!k.cooldownUntil || k.cooldownUntil <= now)
  );
  const sleepingKeys = apiKeys.filter(
    (k) =>
      k.isActive &&
      k.sleepReason !== 'exhausted-no-renew' &&
      k.cooldownUntil &&
      k.cooldownUntil > now
  );
  const nonRenewableKeys = apiKeys.filter(
    (k) => k.isRenewable === false || k.sleepReason === 'exhausted-no-renew'
  );
  const exhaustedDeadCount = apiKeys.filter((k) => k.sleepReason === 'exhausted-no-renew').length;

  const totalAllTokens = apiKeys.reduce((acc, k) => acc + (k.usage?.totalTokens || 0), 0);
  const totalAllRequests = apiKeys.reduce((acc, k) => acc + (k.usage?.requestCount || 0), 0);
  const totalModelsCount = new Set(apiKeys.flatMap((k) => k.models)).size;
  const targetProgress = Math.min(100, Math.round((apiKeys.length / 35) * 100));
  const fixableCount = healthReport ? healthReport.results.filter((r) => r.fixable).length : 0;
  const preDeployChecks = runPreDeploySanityCheck(apiKeys, settings);

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-6xl mx-auto w-full space-y-6 pb-20">
      <div className="bg-gradient-to-r from-[#141923] via-[#181c26] to-[#12161f] border border-cyan-500/25 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/logo.png"
              alt="TRICK A4IF"
              className="w-12 h-12 rounded-xl object-cover border border-cyan-400/40 shadow-md shrink-0"
            />
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-wide text-white">
                TRICK A4IF <span className="text-cyan-400">UNIVERSAL 35-SLOT ENGINE</span>
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                যেকোনো ফ্রি বা কাস্টম API যুক্ত করুন, ডেইলি কোটা/লিমিট এবং কতক্ষণ চলবে তা লাইভ দেখুন
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunHealthAudit}
              disabled={checkingHealth || apiKeys.length === 0}
              className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-40"
            >
              <Stethoscope className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
              {checkingHealth ? 'সিস্টেম চেক হচ্ছে...' : 'System Health Check'}
            </button>

            {exhaustedDeadCount > 0 && (
              <button
                type="button"
                onClick={handleCleanDeadKeys}
                className="px-3 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 text-xs font-medium flex items-center gap-1.5 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Dead ({exhaustedDeadCount})
              </button>
            )}

            <button
              type="button"
              onClick={handleExportBackup}
              disabled={apiKeys.length === 0}
              className="px-3 py-2 rounded-xl bg-[#0d0e11] hover:bg-[#1e222b] border border-[#2a2f3b] text-gray-300 text-xs font-medium flex items-center gap-1.5 transition disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              Export
            </button>

            {onImportKeys && (
              <label className="px-3 py-2 rounded-xl bg-[#0d0e11] hover:bg-[#1e222b] border border-[#2a2f3b] text-gray-300 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                Import
                <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
              </label>
            )}

            {awakeKeys.length > 1 && (
              <button
                type="button"
                onClick={onRotateNow}
                className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-medium flex items-center gap-1.5 transition"
              >
                <Shuffle className="w-3.5 h-3.5" />
                স্লট বদলান
              </button>
            )}
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between text-xs mb-1.5 gap-2">
            <span className="text-gray-300 font-medium">
              ৩৫-স্লট টার্গেট প্রগ্রেস:{' '}
              <strong className="text-cyan-400">{apiKeys.length} / 35</strong> টি যুক্ত হয়েছে
            </span>
            <span className="text-gray-400">
              Awake: <span className="text-emerald-400 font-semibold">{awakeKeys.length}</span> •
              Reset Wait:{' '}
              <span className="text-amber-400 font-semibold">{sleepingKeys.length}</span> •
              No-Renew:{' '}
              <span className="text-rose-400 font-semibold">{nonRenewableKeys.length}</span>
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

      {/* Pre-Deploy Sanity Check Card */}
      <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            Pre-Deploy & Runtime Sanity Check
          </h2>
          <span className="text-[11px] text-gray-400">
            {preDeployChecks.filter((c) => c.passed).length}/{preDeployChecks.length} Passed
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {preDeployChecks.map((chk) => (
            <div
              key={chk.id}
              className={`p-3 rounded-xl border text-xs ${
                chk.passed
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
              }`}
            >
              <div className="font-semibold text-white flex items-center gap-1.5">
                {chk.passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span>{chk.titleBn}</span>
              </div>
              <p className="text-[11px] mt-1 opacity-90">{chk.detailBn}</p>
            </div>
          ))}
        </div>
      </div>

      {healthReport && (
        <div className="bg-[#16181d] border border-emerald-500/35 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-emerald-400" />
                অভ্যন্তরীণ সিস্টেম ও স্লট ডায়াগনস্টিক রিপোর্ট
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                সুস্থ: <span className="text-emerald-400 font-bold">{healthReport.healthyCount}</span>{' '}
                • সাময়িক লিমিট (429):{' '}
                <span className="text-amber-400 font-bold">{healthReport.rateLimitedCount}</span> •
                ত্রুটি: <span className="text-red-400 font-bold">{healthReport.errorCount}</span>
              </p>
            </div>

            <div className="flex items-center gap-2">
              {fixableCount > 0 && onImportKeys && (
                <button
                  type="button"
                  onClick={handleAutoFixHealthIssues}
                  className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Auto-Fix ({fixableCount} Issues)
                </button>
              )}
              <button
                type="button"
                onClick={() => setHealthReport(null)}
                className="px-3 py-2 rounded-xl bg-[#0d0e11] text-gray-400 hover:text-white text-xs"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {healthReport.results.map((r) => (
              <div
                key={r.keyId}
                className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                  r.status === 'healthy'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : r.status === 'rate-limited'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : r.status === 'error'
                    ? 'bg-red-500/10 border-red-500/30 text-red-200'
                    : 'bg-[#0d0e11] border-[#262932] text-gray-400'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="font-semibold text-white truncate">
                    Slot #{r.slotNumber} • {r.providerName}
                  </div>
                  <div className="text-[11px] leading-relaxed">{r.summaryBn}</div>
                </div>
                {r.latencyMs > 0 && (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-black/30 shrink-0">
                    {r.latencyMs}ms
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-4">
          <div className="flex items-center justify-between text-gray-400 text-xs sm:text-sm mb-1">
            <span>Awake / Reset Wait</span>
            <Key className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-white">
            <span className="text-emerald-400">{awakeKeys.length}</span>{' '}
            <span className="text-xs font-normal text-gray-400">
              Awake / {sleepingKeys.length} Sleep
            </span>
          </div>
          <div className="text-[11px] text-rose-400 mt-0.5">
            {nonRenewableKeys.length}টি নন-রিনিউয়েবল স্লট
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
          <div className="text-[11px] text-gray-400 mt-0.5">{totalAllRequests} রিকোয়েস্ট</div>
        </div>

        <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-sm text-gray-300 flex items-center gap-1.5 font-medium">
              <Clock className="w-4 h-4 text-amber-400" />
              Auto-Sleep রোটেশন
            </span>
            <button
              type="button"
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

      <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-white mb-1 flex items-center gap-2">
            <Plus className="w-5 h-5 text-cyan-400" />
            যেকোনো ফ্রি বা কাস্টম API Key যুক্ত করুন (Universal Connector)
          </h2>
          <p className="text-xs sm:text-sm text-gray-400">
            OpenAI, SambaNova, Hugging Face, Gemini বা যেকোনো নতুন ফ্রি সাইটের API পেস্ট করুন—লাইভ পিং দিয়ে ভ্যালিডেশন ও ডেইলি লিমিট বের হয়ে যাবে।
          </p>
        </div>

        <form onSubmit={handleDetectAndSave} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <select
              value={selectedProviderMode}
              onChange={(e) => setSelectedProviderMode(e.target.value)}
              className="md:col-span-3 bg-[#0d0e11] border border-[#2e323d] rounded-xl px-3 py-3 text-xs sm:text-sm text-cyan-300 font-medium focus:outline-none focus:border-cyan-500"
            >
              <option value="auto">Auto-Detect Provider</option>
              <option value="openai">OpenAI Official (sk-...)</option>
              <option value="sambanova">SambaNova Cloud</option>
              <option value="huggingface">Hugging Face (hf_...)</option>
              <option value="gemini">Google AI Studio (Gemini)</option>
              <option value="groq">Groq Cloud (gsk_...)</option>
              <option value="requesty">Requesty AI (rqsty-...)</option>
              <option value="deepseek">DeepSeek Official</option>
              <option value="mistral">Mistral AI (mstrl_...)</option>
              <option value="chutes">Chutes AI (cpk_...)</option>
              <option value="cohere">Cohere AI</option>
              <option value="github">GitHub Models</option>
              <option value="openrouter">OpenRouter (sk-or-...)</option>
              <option value="deepinfra">DeepInfra</option>
              <option value="custom">Custom / Any New Free API</option>
            </select>

            <input
              type="password"
              required
              value={rawKey}
              onChange={(e) => setRawKey(e.target.value)}
              placeholder="আপনার API Key পেস্ট করুন..."
              className="md:col-span-4 bg-[#0d0e11] border border-[#2e323d] rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-cyan-500 font-mono"
            />

            <select
              value={renewPolicy}
              onChange={(e) => setRenewPolicy(e.target.value as RenewPolicyOption)}
              className="md:col-span-3 bg-[#0d0e11] border border-[#2e323d] rounded-xl px-3 py-3 text-xs sm:text-sm text-gray-200 focus:outline-none focus:border-cyan-500"
            >
              <option value="auto">রিসেট: অটো-ডিটেক্ট</option>
              <option value="daily-24h">প্রতি ২৪ ঘণ্টায় রিসেট</option>
              <option value="hourly-1h">প্রতি ১ ঘণ্টায় রিসেট</option>
              <option value="no-renew">রিনিউ হবে না (এককালীন)</option>
            </select>

            <button
              type="submit"
              disabled={detecting}
              className="md:col-span-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold rounded-xl px-4 py-3 text-sm flex items-center justify-center gap-2 transition"
            >
              {detecting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  চেক হচ্ছে...
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  যুক্ত করুন
                </>
              )}
            </button>
          </div>

          {selectedProviderMode === 'custom' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#0d0e11] border border-cyan-500/30">
              <input
                type="url"
                required
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="Base URL (যেমন: https://api.together.xyz/v1)"
                className="bg-[#16181d] border border-[#2e323d] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                required
                value={customModelName}
                onChange={(e) => setCustomModelName(e.target.value)}
                placeholder="Model ID (যেমন: meta-llama/Llama-3.3-70B-Instruct)"
                className="bg-[#16181d] border border-[#2e323d] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-cyan-500 font-mono"
              />
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="স্লটের নাম (ঐচ্ছিক)"
                className="bg-[#16181d] border border-[#2e323d] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          )}
        </form>

        {statusMsg && (
          <div
            className={`p-3 rounded-xl text-xs sm:text-sm flex items-center gap-2 ${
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
          সংযুক্ত AI স্লট, ডেইলি কোটা ও রিসেট মনিটর ({apiKeys.length} / 35)
        </h3>

        {apiKeys.length === 0 ? (
          <div className="bg-[#16181d] border border-dashed border-[#2e323d] rounded-2xl p-8 text-center text-gray-400 text-sm">
            এখনো কোনো স্লট যুক্ত করা হয়নি। উপরে আপনার API Key পেস্ট করে ভেরিফাই করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {apiKeys.map((item) => {
              const isExhaustedNoRenew = item.sleepReason === 'exhausted-no-renew';
              const isNonRenewable = item.isRenewable === false || isExhaustedNoRenew;
              const isSleeping =
                !isExhaustedNoRenew && Boolean(item.cooldownUntil && item.cooldownUntil > now);
              const isCurrentActive =
                settings.activeKeyId === item.id && !isSleeping && !isExhaustedNoRenew;

              const resetTargetMs = isSleeping
                ? item.cooldownUntil
                : item.nextResetAt && item.nextResetAt > now
                ? item.nextResetAt
                : (item.lastRotatedAt || item.addedAt || now) +
                  (item.resetIntervalHours || 24) * 3600 * 1000;

              return (
                <div
                  key={item.id}
                  className={`bg-[#16181d] border rounded-2xl p-4 sm:p-5 transition ${
                    isExhaustedNoRenew
                      ? 'border-red-500/50 bg-red-950/10'
                      : isCurrentActive
                      ? 'border-cyan-500/60'
                      : isSleeping
                      ? 'border-amber-500/30 opacity-85'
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

                        {isExhaustedNoRenew ? (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 inline-flex items-center gap-1 font-semibold">
                            <ShieldAlert className="w-3 h-3" /> ক্রেডিট শেষ • রিনিউ হবে না
                          </span>
                        ) : isSleeping ? (
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 inline-flex items-center gap-1">
                            <Moon className="w-3 h-3" />{' '}
                            {item.sleepReason === 'rate-limit' ? 'Quota Limit' : 'Auto-Sleep'}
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
                      {isExhaustedNoRenew ? (
                        <button
                          type="button"
                          onClick={() => onDeleteKey(item.id)}
                          className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove Dead Key
                        </button>
                      ) : (
                        <>
                          {isSleeping && (
                            <button
                              type="button"
                              onClick={() => onWakeKey(item.id)}
                              className="px-2.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-medium flex items-center gap-1 transition"
                            >
                              <Sun className="w-3.5 h-3.5" />
                              Wake Now
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onResetUsage(item.id)}
                            title="টোকেন কাউন্টার রিসেট করুন"
                            className="p-2.5 rounded-xl bg-[#0d0e11] hover:bg-[#222630] text-gray-300 transition"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleKeyStatus(item.id)}
                            title={item.isActive ? 'সাময়িক বন্ধ রাখুন' : 'চালু করুন'}
                            className={`p-2.5 rounded-xl transition ${
                              item.isActive
                                ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                                : 'bg-[#0d0e11] text-gray-500 hover:text-gray-300'
                            }`}
                          >
                            <Power className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteKey(item.id)}
                            title="মুছে ফেলুন"
                            className="p-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {item.quotaInfo && (
                    <div className="mt-3 rounded-xl px-3.5 py-2.5 bg-cyan-500/10 border border-cyan-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 text-cyan-300 font-medium">
                        <Gauge className="w-3.5 h-3.5 shrink-0" />
                        <span>কোটা ও লিমিট: {item.quotaInfo.dailyLimitText}</span>
                      </span>
                      <span className="text-emerald-300 font-semibold">
                        ⏱ {item.quotaInfo.estimatedDailyRuntime}
                      </span>
                    </div>
                  )}

                  <div
                    className={`mt-2 rounded-xl px-3.5 py-2 border flex flex-wrap items-center justify-between gap-2 text-xs ${
                      isNonRenewable
                        ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                        : 'bg-[#0d0e11] border-[#222630] text-gray-300'
                    }`}
                  >
                    {isNonRenewable ? (
                      <>
                        <span className="font-medium">
                          রিনিউ হবে না (এককালীন ফ্রি ক্রেডিট — শেষ হলে রিমুভ করুন)
                        </span>
                        <span className="text-[11px] font-semibold text-rose-400">
                          No Auto-Reset
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="flex items-center gap-1.5 text-gray-300">
                          <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                          <span>
                            {isSleeping
                              ? 'লিমিট রিসেট হতে বাকি:'
                              : `প্রতি ${item.resetIntervalHours || 24} ঘণ্টায় অটো রিসেট:`}
                          </span>
                        </span>
                        <span className="font-mono font-semibold text-amber-300">
                          {formatLiveCountdown(resetTargetMs, now)}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-3 bg-[#0d0e11] rounded-xl p-3 border border-[#222630] text-xs">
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

      <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-cyan-400" />
            Custom AI System Instruction (ঐচ্ছিক)
          </h3>
          <button
            type="button"
            onClick={handleSaveSystemPrompt}
            className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/30 text-cyan-300 text-xs font-medium transition"
          >
            {promptSaved ? '✓ সেভ হয়েছে' : 'ইনস্ট্রাকশন সেভ করুন'}
          </button>
        </div>
        <textarea
          rows={2}
          value={systemPromptDraft}
          onChange={(e) => setSystemPromptDraft(e.target.value)}
          placeholder="যেমন: সবসময় সম্পূর্ণ এবং নির্ভুল কোড দেবে..."
          className="w-full bg-[#0d0e11] border border-[#2e323d] rounded-xl p-3 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
        />
      </div>

      <div className="bg-[#16181d] border border-[#262932] rounded-2xl p-5 sm:p-6">
        <h3 className="text-base sm:text-lg font-semibold text-white mb-1">
          ভেরিফাইড ফ্রি API সোর্সসমূহ (রিসেট ও লিমিট তথ্যসহ)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 mt-4">
          {FREE_AI_PROVIDERS.map((site) => (
            <div
              key={site.id}
              className="bg-[#0d0e11] border border-[#262932] rounded-xl p-4 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-semibold text-white text-sm">{site.name}</h4>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                        site.defaultRenewable
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {site.defaultRenewable ? `${site.defaultResetHours}h Reset` : 'No Renew'}
                    </span>
                  </div>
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
    </div>
  );
};
