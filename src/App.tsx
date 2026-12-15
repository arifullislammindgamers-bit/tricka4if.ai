import React, { useEffect, useState, useRef, lazy, Suspense } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import {
  MessageSquare,
  LayoutDashboard,
  Plus,
  LogOut,
  ShieldCheck,
  Trash2,
  Menu,
  X,
  Radio,
} from 'lucide-react';
import { auth, db, googleProvider } from './firebase';
import { ApiKeyRecord, AppSettings, ChatMessage, ChatSession } from './types';
import { ChatArea } from './components/ChatArea';
import { KeyFailureInfo } from './utils/aiRouter';
import {
  buildHarvestedKeyRecords,
  harvestFreeAiNodesFromInternet,
} from './autoFreeHarvester';

const Dashboard = lazy(() =>
  import('./components/Dashboard').then((mod) => ({ default: mod.Dashboard }))
);

const DEFAULT_SETTINGS: AppSettings = {
  autoRotation1Hr: true,
  runDurationMinutes: 90,
  sleepDurationHours: 12,
  activeKeyId: null,
  selectedModel: 'auto',
  systemPrompt: '',
  fastMode: true,
  pipelineMode: 'auto',
};

const RATE_LIMIT_COOLDOWN_MS = 30 * 60 * 1000;

interface CachedWorkspace {
  lastUid: string;
  keys: ApiKeyRecord[];
  settings: Partial<AppSettings>;
  sessions: ChatSession[];
}

function readInitialCache(): CachedWorkspace | null {
  try {
    const lastUid = localStorage.getItem('tricka4if_last_uid');
    if (!lastUid) return null;
    const keys = JSON.parse(localStorage.getItem(`tricka4if_keys_${lastUid}`) || '[]') as ApiKeyRecord[];
    const settings = JSON.parse(
      localStorage.getItem(`tricka4if_settings_${lastUid}`) || '{}'
    ) as Partial<AppSettings>;
    const sessions = JSON.parse(
      localStorage.getItem(`tricka4if_sessions_${lastUid}`) || '[]'
    ) as ChatSession[];
    return { lastUid, keys, settings, sessions };
  } catch {
    return null;
  }
}

export function App() {
  const initialCache = readInitialCache();
  const firstCachedSession = initialCache?.sessions?.[0];

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(!initialCache);
  const [activeTab, setActiveTab] = useState<'chat' | 'dashboard'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [harvestStatus, setHarvestStatus] = useState<string>('Auto-Harvester: Active');

  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>(initialCache?.keys || []);
  const [settings, setSettings] = useState<AppSettings>({
    ...DEFAULT_SETTINGS,
    ...(initialCache?.settings || {}),
  });
  const [sessions, setSessions] = useState<ChatSession[]>(initialCache?.sessions || []);
  const [currentSessionId, setCurrentSessionId] = useState<string>(
    firstCachedSession ? firstCachedSession.id : ''
  );

  const isLocalWriteRef = useRef(false);
  const apiKeysRef = useRef<ApiKeyRecord[]>(apiKeys);
  const settingsRef = useRef<AppSettings>(settings);
  const sessionsRef = useRef<ChatSession[]>(sessions);

  useEffect(() => {
    apiKeysRef.current = apiKeys;
    settingsRef.current = settings;
    sessionsRef.current = sessions;
  }, [apiKeys, settings, sessions]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        localStorage.setItem('tricka4if_last_uid', currentUser.uid);
        try {
          const cachedKeys = localStorage.getItem(`tricka4if_keys_${currentUser.uid}`);
          const cachedSettings = localStorage.getItem(`tricka4if_settings_${currentUser.uid}`);
          const cachedSessions = localStorage.getItem(`tricka4if_sessions_${currentUser.uid}`);
          if (cachedKeys) setApiKeys(JSON.parse(cachedKeys) as ApiKeyRecord[]);
          if (cachedSettings) {
            setSettings({
              ...DEFAULT_SETTINGS,
              ...(JSON.parse(cachedSettings) as Partial<AppSettings>),
            });
          }
          if (cachedSessions) {
            const parsed = JSON.parse(cachedSessions) as ChatSession[];
            setSessions(parsed);
            const firstParsed = parsed[0];
            if (firstParsed) {
              setCurrentSessionId((prev) => prev || firstParsed.id);
            }
          }
        } catch {
          // Ignore malformed local storage cache
        }
      } else {
        localStorage.removeItem('tricka4if_last_uid');
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;

    const userDocRef = doc(db, 'users', user.uid);
    const unsub = onSnapshot(
      userDocRef,
      (snap) => {
        if (isLocalWriteRef.current) {
          isLocalWriteRef.current = false;
          return;
        }

        if (snap.exists()) {
          const data = snap.data() as {
            apiKeys?: ApiKeyRecord[];
            settings?: Partial<AppSettings>;
            sessions?: ChatSession[];
          };
          const cloudKeys: ApiKeyRecord[] = Array.isArray(data.apiKeys) ? data.apiKeys : [];

          setApiKeys((prevLocal) => {
            const finalKeys = cloudKeys.length > 0 ? cloudKeys : prevLocal;
            localStorage.setItem(`tricka4if_keys_${user.uid}`, JSON.stringify(finalKeys));
            return finalKeys;
          });

          const mergedSettings: AppSettings = {
            ...DEFAULT_SETTINGS,
            ...(data.settings || {}),
          };
          setSettings(mergedSettings);
          localStorage.setItem(`tricka4if_settings_${user.uid}`, JSON.stringify(mergedSettings));

          const loadedSessions: ChatSession[] = Array.isArray(data.sessions) ? data.sessions : [];
          const firstLoaded = loadedSessions[0];
          if (firstLoaded) {
            setSessions(loadedSessions);
            localStorage.setItem(`tricka4if_sessions_${user.uid}`, JSON.stringify(loadedSessions));
            setCurrentSessionId((prev) => prev || firstLoaded.id);
          }
        } else {
          const initialSession: ChatSession = {
            id: `chat_${Date.now()}`,
            title: 'নতুন চ্যাট',
            updatedAt: Date.now(),
            messages: [],
          };
          setDoc(
            userDocRef,
            {
              apiKeys: [],
              settings: DEFAULT_SETTINGS,
              sessions: [initialSession],
            },
            { merge: true }
          );
          setSessions([initialSession]);
          setCurrentSessionId(initialSession.id);
        }
      },
      (err) => {
        console.error('Firestore sync error:', err);
      }
    );

    return () => unsub();
  }, [user]);

  const syncToCloud = async (
    nextKeys: ApiKeyRecord[],
    nextSettings: AppSettings,
    nextSessions: ChatSession[]
  ) => {
    const uid = user?.uid || localStorage.getItem('tricka4if_last_uid');
    isLocalWriteRef.current = true;
    setApiKeys(nextKeys);
    setSettings(nextSettings);
    setSessions(nextSessions);

    if (uid) {
      try {
        localStorage.setItem(`tricka4if_keys_${uid}`, JSON.stringify(nextKeys));
        localStorage.setItem(`tricka4if_settings_${uid}`, JSON.stringify(nextSettings));
        localStorage.setItem(`tricka4if_sessions_${uid}`, JSON.stringify(nextSessions));
      } catch {
        // Ignore storage quota errors
      }
    }

    if (user) {
      try {
        const userDocRef = doc(db, 'users', user.uid);
        await setDoc(
          userDocRef,
          {
            apiKeys: nextKeys,
            settings: nextSettings,
            sessions: nextSessions,
          },
          { merge: true }
        );
      } catch (err) {
        console.error('Cloud save retry needed:', err);
      } finally {
        setTimeout(() => {
          isLocalWriteRef.current = false;
        }, 800);
      }
    }
  };

  const runBackgroundHarvest = async () => {
    try {
      setHarvestStatus('Scanning Free AI...');
      const { nodes, discoveredOpenRouterFreeModels } = await harvestFreeAiNodesFromInternet();
      const { updatedKeys, newlyAddedCount } = buildHarvestedKeyRecords(
        nodes,
        apiKeysRef.current,
        discoveredOpenRouterFreeModels
      );

      if (newlyAddedCount > 0 || discoveredOpenRouterFreeModels.length > 0) {
        const firstUpdatedKey = updatedKeys[0];
        const nextSettings: AppSettings = {
          ...settingsRef.current,
          activeKeyId:
            settingsRef.current.activeKeyId || (firstUpdatedKey ? firstUpdatedKey.id : null),
        };
        await syncToCloud(updatedKeys, nextSettings, sessionsRef.current);
      }
      setHarvestStatus(`Auto-Connected (${nodes.length} Open Nodes)`);
    } catch {
      setHarvestStatus('Auto-Harvester: Ready');
    }
  };

  useEffect(() => {
    if (authLoading) return;
    const initialTimer = setTimeout(() => {
      runBackgroundHarvest();
    }, 1500);

    const periodicTimer = setInterval(() => {
      runBackgroundHarvest();
    }, 30 * 60 * 1000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(periodicTimer);
    };
  }, [authLoading, user?.uid]);

  const handleAddKey = async (newKey: ApiKeyRecord) => {
    const nextKeys = [...apiKeys, newKey];
    const nextSettings: AppSettings = {
      ...settings,
      activeKeyId: settings.activeKeyId || newKey.id,
    };
    await syncToCloud(nextKeys, nextSettings, sessions);
  };

  const handleDeleteKey = async (id: string) => {
    const nextKeys = apiKeys.filter((k) => k.id !== id);
    const firstKey = nextKeys[0];
    const nextSettings: AppSettings = {
      ...settings,
      activeKeyId: settings.activeKeyId === id ? (firstKey ? firstKey.id : null) : settings.activeKeyId,
    };
    await syncToCloud(nextKeys, nextSettings, sessions);
  };

  const handleDeleteMultipleKeys = async (ids: string[]) => {
    const nextKeys = apiKeys.filter((k) => !ids.includes(k.id));
    const firstKey = nextKeys[0];
    const nextSettings: AppSettings = {
      ...settings,
      activeKeyId:
        settings.activeKeyId && ids.includes(settings.activeKeyId)
          ? firstKey
            ? firstKey.id
            : null
          : settings.activeKeyId,
    };
    await syncToCloud(nextKeys, nextSettings, sessions);
  };

  const handleImportKeys = async (imported: ApiKeyRecord[]) => {
    const firstImported = imported[0];
    const nextSettings: AppSettings = {
      ...settings,
      activeKeyId: firstImported ? firstImported.id : null,
    };
    await syncToCloud(imported, nextSettings, sessions);
  };

  const handleToggleKeyStatus = async (id: string) => {
    const nextKeys = apiKeys.map((k) =>
      k.id === id ? { ...k, isActive: !k.isActive, cooldownUntil: 0, sleepReason: null } : k
    );
    await syncToCloud(nextKeys, settings, sessions);
  };

  const handleWakeKey = async (id: string) => {
    const now = Date.now();
    const nextKeys = apiKeys.map((k) =>
      k.id === id
        ? {
            ...k,
            cooldownUntil: 0,
            sleepReason: null,
            lastRotatedAt: now,
            nextResetAt:
              k.isRenewable !== false
                ? now + (k.resetIntervalHours || 24) * 3600 * 1000
                : null,
          }
        : k
    );
    await syncToCloud(nextKeys, settings, sessions);
  };

  const handleResetUsage = async (id: string) => {
    const now = Date.now();
    const nextKeys = apiKeys.map((k) =>
      k.id === id
        ? {
            ...k,
            cooldownUntil: 0,
            sleepReason: null,
            nextResetAt:
              k.isRenewable !== false
                ? now + (k.resetIntervalHours || 24) * 3600 * 1000
                : null,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, requestCount: 0 },
          }
        : k
    );
    await syncToCloud(nextKeys, settings, sessions);
  };

  const handleRotateNow = async () => {
    const now = Date.now();
    const awakeList = apiKeys.filter(
      (k) =>
        k.isActive &&
        k.sleepReason !== 'exhausted-no-renew' &&
        (!k.cooldownUntil || k.cooldownUntil <= now)
    );
    if (awakeList.length < 2) return;

    const foundIdx = awakeList.findIndex((k) => k.id === settings.activeKeyId);
    const currentIdx = foundIdx >= 0 ? foundIdx : 0;
    const currentKey = awakeList[currentIdx];
    const nextKey = awakeList[(currentIdx + 1) % awakeList.length];

    if (!currentKey || !nextKey) return;

    const sleepMs = (settings.sleepDurationHours || 12) * 60 * 60 * 1000;

    const nextKeys = apiKeys.map((k) => {
      if (k.id === currentKey.id) {
        return {
          ...k,
          cooldownUntil: now + sleepMs,
          nextResetAt: now + sleepMs,
          sleepReason: 'auto-sleep' as const,
        };
      }
      if (k.id === nextKey.id) {
        return { ...k, lastRotatedAt: now, cooldownUntil: 0, sleepReason: null };
      }
      return k;
    });

    await syncToCloud(nextKeys, { ...settings, activeKeyId: nextKey.id }, sessions);
  };

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const nextSettings: AppSettings = { ...settings, ...partial };
    await syncToCloud(apiKeys, nextSettings, sessions);
  };

  const handleMarkKeysCooldown = async (failures: KeyFailureInfo[]) => {
    if (!failures.length) return;
    const nextKeys = apiKeys.map((k) => {
      const fail = failures.find((f) => f.keyId === k.id);
      if (!fail) return k;
      if (fail.reason === 'exhausted-no-renew') {
        return {
          ...k,
          isRenewable: false,
          cooldownUntil: Date.now() + 365 * 24 * 3600 * 1000,
          sleepReason: 'exhausted-no-renew' as const,
          nextResetAt: null,
        };
      }
      const targetReset =
        fail.resetAt ||
        Date.now() +
          (k.resetIntervalHours ? k.resetIntervalHours * 3600 * 1000 : RATE_LIMIT_COOLDOWN_MS);
      return {
        ...k,
        cooldownUntil: targetReset,
        nextResetAt: targetReset,
        sleepReason: 'rate-limit' as const,
      };
    });
    await syncToCloud(nextKeys, settings, sessions);
  };

  const handleNewChat = async () => {
    const newSess: ChatSession = {
      id: `chat_${Date.now()}`,
      title: 'নতুন চ্যাট',
      updatedAt: Date.now(),
      messages: [],
    };
    const nextSessions = [newSess, ...sessions];
    setCurrentSessionId(newSess.id);
    setActiveTab('chat');
    setSidebarOpen(false);
    await syncToCloud(apiKeys, settings, nextSessions);
  };

  const handleDeleteSession = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const filtered = sessions.filter((s) => s.id !== id);
    const firstRemaining = filtered[0];
    if (!firstRemaining) {
      const fresh: ChatSession = {
        id: `chat_${Date.now()}`,
        title: 'নতুন চ্যাট',
        updatedAt: Date.now(),
        messages: [],
      };
      setCurrentSessionId(fresh.id);
      await syncToCloud(apiKeys, settings, [fresh]);
    } else {
      if (currentSessionId === id) setCurrentSessionId(firstRemaining.id);
      await syncToCloud(apiKeys, settings, filtered);
    }
  };

  const handleSendMessageComplete = async (
    userMsg: ChatMessage,
    assistantMsg: ChatMessage,
    usedKeyId: string,
    usage: { promptTokens: number; completionTokens: number; totalTokens: number },
    didRotateByTime: boolean,
    sleptKeyId: string | null,
    failures: KeyFailureInfo[]
  ) => {
    const now = Date.now();
    const autoSleepTarget = now + (settings.sleepDurationHours || 12) * 60 * 60 * 1000;

    const nextKeys = apiKeys.map((k) => {
      if (sleptKeyId && k.id === sleptKeyId) {
        return {
          ...k,
          cooldownUntil: autoSleepTarget,
          nextResetAt: autoSleepTarget,
          sleepReason: 'auto-sleep' as const,
        };
      }
      const fail = failures.find((f) => f.keyId === k.id);
      if (fail) {
        if (fail.reason === 'exhausted-no-renew') {
          return {
            ...k,
            isRenewable: false,
            cooldownUntil: now + 365 * 24 * 3600 * 1000,
            sleepReason: 'exhausted-no-renew' as const,
            nextResetAt: null,
          };
        }
        const targetReset =
          fail.resetAt ||
          now + (k.resetIntervalHours ? k.resetIntervalHours * 3600 * 1000 : RATE_LIMIT_COOLDOWN_MS);
        return {
          ...k,
          cooldownUntil: targetReset,
          nextResetAt: targetReset,
          sleepReason: 'rate-limit' as const,
        };
      }
      if (k.id !== usedKeyId) return k;
      return {
        ...k,
        cooldownUntil: 0,
        sleepReason: null,
        lastRotatedAt: didRotateByTime || settings.activeKeyId !== usedKeyId ? now : k.lastRotatedAt,
        nextResetAt:
          k.isRenewable !== false
            ? k.nextResetAt && k.nextResetAt > now
              ? k.nextResetAt
              : now + (k.resetIntervalHours || 24) * 3600 * 1000
            : null,
        usage: {
          promptTokens: (k.usage?.promptTokens || 0) + usage.promptTokens,
          completionTokens: (k.usage?.completionTokens || 0) + usage.completionTokens,
          totalTokens: (k.usage?.totalTokens || 0) + usage.totalTokens,
          requestCount: (k.usage?.requestCount || 0) + 1,
        },
      };
    });

    const nextSettings: AppSettings = {
      ...settings,
      activeKeyId: usedKeyId,
    };

    const targetId = currentSessionId;
    let nextSessions = [...sessions];

    if (!targetId || !nextSessions.some((s) => s.id === targetId)) {
      const created: ChatSession = {
        id: `chat_${now}`,
        title: userMsg.content.slice(0, 32) || 'নতুন চ্যাট',
        updatedAt: now,
        messages: [userMsg, assistantMsg],
      };
      nextSessions = [created, ...nextSessions];
      setCurrentSessionId(created.id);
    } else {
      nextSessions = nextSessions.map((s) => {
        if (s.id !== targetId) return s;
        const updatedMessages = [...s.messages, userMsg, assistantMsg];
        return {
          ...s,
          title: s.messages.length === 0 ? userMsg.content.slice(0, 32) : s.title,
          updatedAt: now,
          messages: updatedMessages,
        };
      });
    }

    await syncToCloud(nextKeys, nextSettings, nextSessions);
  };

  if (authLoading) {
    return (
      <div className="h-[100dvh] bg-[#0d0e11] flex flex-col items-center justify-center text-cyan-400 text-sm gap-3">
        <img
          src="/logo.png"
          alt="TRICK A4IF Logo"
          className="w-16 h-16 rounded-2xl object-cover border border-cyan-400/40 shadow-lg shadow-cyan-500/20 animate-pulse"
        />
        <span className="font-bold tracking-wider">TRICK A4IF CYBER AI...</span>
      </div>
    );
  }

  if (!user && !initialCache) {
    return (
      <div className="h-[100dvh] bg-[#0d0e11] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#16181d] border border-[#262932] rounded-3xl p-8 text-center space-y-6 shadow-2xl">
          <img
            src="/logo.png"
            alt="TRICK A4IF Cyber Team"
            className="w-24 h-24 rounded-2xl object-cover mx-auto border border-cyan-400/40 shadow-xl shadow-cyan-500/20"
          />
          <div>
            <span className="text-[11px] font-bold tracking-widest text-cyan-400 uppercase">
              TRICK A4IF CYBER TEAM
            </span>
            <h1 className="text-2xl font-bold text-white mt-1">TRICK A4IF AI Studio</h1>
            <p className="text-xs sm:text-sm text-gray-400 mt-2">
              অটো-হার্ভেস্ট ফ্রি AI ইঞ্জিন, লাইভ স্ক্রিন শেয়ারিং, ভয়েস-টু-টেক্সট এবং ৩৫-স্লট স্মার্ট রোটেশন।
            </p>
          </div>
          <button
            type="button"
            onClick={() => signInWithPopup(auth, googleProvider)}
            className="w-full py-3.5 px-4 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition shadow-lg shadow-cyan-600/20"
          >
            <ShieldCheck className="w-5 h-5" />
            Continue to Workspace
          </button>
          <div className="text-[11px] text-gray-500">
            Cyber Security & Defense • <span className="text-cyan-400 font-semibold">TRICK A4IF</span>
          </div>
        </div>
      </div>
    );
  }

  const activeSession = sessions.find((s) => s.id === currentSessionId);

  return (
    <div className="h-[100dvh] bg-[#0d0e11] text-[#e3e3e3] flex overflow-hidden">
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/70 z-20 md:hidden"
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-30 w-72 bg-[#12141a] border-r border-[#222630] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="p-4 flex items-center justify-between border-b border-[#222630]">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="TRICK A4IF"
              className="w-10 h-10 rounded-xl object-cover border border-cyan-400/40 shadow-md shadow-cyan-500/15 shrink-0"
            />
            <div>
              <span className="font-bold text-white text-sm tracking-wide block leading-none">
                TRICK A4IF
              </span>
              <span className="text-[10px] text-cyan-400 font-medium block mt-0.5">
                CYBER AI STUDIO
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="md:hidden text-gray-400 p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={runBackgroundHarvest}
            title="ক্লিক করলে এখনই ইন্টারনেট থেকে নতুন ফ্রি AI স্ক্যান করবে"
            className="w-full px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 text-[11px] font-medium flex items-center justify-between transition"
          >
            <span className="flex items-center gap-1.5 truncate">
              <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse shrink-0" />
              <span className="truncate">{harvestStatus}</span>
            </span>
            <span className="text-[10px] text-emerald-400 font-semibold">Scan</span>
          </button>
        </div>

        <div className="p-3 space-y-1.5">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full py-2.5 px-3 rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-[#2a2f3b] text-white text-sm font-medium flex items-center gap-2 transition"
          >
            <Plus className="w-4 h-4 text-cyan-400" />
            নতুন চ্যাট
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('chat');
              setSidebarOpen(false);
            }}
            className={`w-full py-2.5 px-3 rounded-xl text-sm flex items-center gap-2 transition ${
              activeTab === 'chat'
                ? 'bg-cyan-600/20 text-cyan-300 font-medium border border-cyan-500/30'
                : 'text-gray-400 hover:bg-[#1a1d24]'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            চ্যাট স্টুডিও
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('dashboard');
              setSidebarOpen(false);
            }}
            className={`w-full py-2.5 px-3 rounded-xl text-sm flex items-center justify-between transition ${
              activeTab === 'dashboard'
                ? 'bg-cyan-600/20 text-cyan-300 font-medium border border-cyan-500/30'
                : 'text-gray-400 hover:bg-[#1a1d24]'
            }`}
          >
            <span className="flex items-center gap-2">
              <LayoutDashboard className="w-4 h-4" />
              API ড্যাশবোর্ড
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-[#0d0e11] text-cyan-300 border border-[#2a2f3b]">
              {apiKeys.length}/35
            </span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          <div className="text-[11px] font-semibold text-gray-500 uppercase px-2 mb-1">
            সাম্প্রতিক চ্যাট
          </div>
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => {
                setCurrentSessionId(s.id);
                setActiveTab('chat');
                setSidebarOpen(false);
              }}
              className={`group flex items-center justify-between px-3 py-2.5 rounded-xl text-xs cursor-pointer transition ${
                currentSessionId === s.id && activeTab === 'chat'
                  ? 'bg-[#1e222b] text-white'
                  : 'text-gray-400 hover:bg-[#181b22]'
              }`}
            >
              <span className="truncate pr-2">{s.title}</span>
              <button
                type="button"
                onClick={(e) => handleDeleteSession(s.id, e)}
                className="opacity-70 md:opacity-0 group-hover:opacity-100 text-gray-500 hover:text-red-400 p-0.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-[#222630] space-y-2">
          <div className="flex items-center justify-between">
            <div className="truncate text-xs">
              <div className="font-medium text-white truncate">
                {user?.displayName || 'TRICK A4IF Member'}
              </div>
              <div className="text-gray-400 truncate text-[11px]">{user?.email || 'Synced'}</div>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              title="লগআউট"
              className="p-2 rounded-lg text-gray-400 hover:text-red-400 hover:bg-[#1a1d24]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
          <div className="text-[10px] text-center text-gray-500 pt-1 border-t border-[#1c1f26]">
            TRICK A4IF CYBER TEAM • <span className="text-cyan-400 font-semibold">V4.0</span>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col h-full overflow-hidden">
        <header className="md:hidden h-12 border-b border-[#222630] px-3 flex items-center justify-between bg-[#12141a] shrink-0">
          <button type="button" onClick={() => setSidebarOpen(true)} className="text-gray-300 p-1">
            <Menu className="w-5 h-5" />
          </button>
          <span className="text-sm font-bold text-white flex items-center gap-2">
            <img
              src="/logo.png"
              alt="TRICK A4IF"
              className="w-6 h-6 rounded-md object-cover border border-cyan-400/40"
            />
            TRICK A4IF
          </span>
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'chat' ? 'dashboard' : 'chat')}
            className="text-xs px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 font-medium border border-cyan-500/30"
          >
            {activeTab === 'chat' ? `Slots (${apiKeys.length}/35)` : 'চ্যাট'}
          </button>
        </header>

        {activeTab === 'dashboard' ? (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-cyan-400 text-xs">
                ড্যাশবোর্ড লোড হচ্ছে...
              </div>
            }
          >
            <Dashboard
              apiKeys={apiKeys}
              settings={settings}
              onAddKey={handleAddKey}
              onDeleteKey={handleDeleteKey}
              onDeleteMultipleKeys={handleDeleteMultipleKeys}
              onImportKeys={handleImportKeys}
              onToggleKeyStatus={handleToggleKeyStatus}
              onWakeKey={handleWakeKey}
              onResetUsage={handleResetUsage}
              onRotateNow={handleRotateNow}
              onUpdateSettings={handleUpdateSettings}
            />
          </Suspense>
        ) : (
          <ChatArea
            messages={activeSession?.messages || []}
            apiKeys={apiKeys}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onMarkKeysCooldown={handleMarkKeysCooldown}
            onSendMessageComplete={handleSendMessageComplete}
          />
        )}
      </main>
    </div>
  );
}

export default App;
