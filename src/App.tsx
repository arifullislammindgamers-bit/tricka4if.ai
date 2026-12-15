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
  Terminal,
} from 'lucide-react';
import { auth, db, googleProvider } from './firebase';
import { ApiKeyRecord, AppSettings, ChatMessage, ChatSession } from './types';
import { ChatArea } from './components/ChatArea';

// ড্যাশবোর্ড লেজি-লোড করা হয়েছে যাতে মেইন চ্যাট পেজ তাৎক্ষণিক ওপেন হয়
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
};

const RATE_LIMIT_COOLDOWN_MS = 30 * 60 * 1000;

function readInitialCache() {
  try {
    const lastUid = localStorage.getItem('tricka4if_last_uid');
    if (!lastUid) return null;
    const keys = JSON.parse(localStorage.getItem(`tricka4if_keys_${lastUid}`) || '[]');
    const settings = JSON.parse(localStorage.getItem(`tricka4if_settings_${lastUid}`) || '{}');
    const sessions = JSON.parse(localStorage.getItem(`tricka4if_sessions_${lastUid}`) || '[]');
    return { lastUid, keys, settings, sessions };
  } catch {
    return null;
  }
}

export function App() {
  const initialCache = readInitialCache();

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(!initialCache);
  const [activeTab, setActiveTab] = useState<'chat' | 'dashboard'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>(initialCache?.keys || []);
  const [settings, setSettings] = useState<AppSettings>({
    ...DEFAULT_SETTINGS,
    ...(initialCache?.settings || {}),
  });
  const [sessions, setSessions] = useState<ChatSession[]>(initialCache?.sessions || []);
  const [currentSessionId, setCurrentSessionId] = useState<string>(
    initialCache?.sessions?.[0]?.id || ''
  );

  const isLocalWriteRef = useRef(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        localStorage.setItem('tricka4if_last_uid', currentUser.uid);
        try {
          const cachedKeys = localStorage.getItem(`tricka4if_keys_${currentUser.uid}`);
          const cachedSettings = localStorage.getItem(`tricka4if_settings_${currentUser.uid}`);
          const cachedSessions = localStorage.getItem(`tricka4if_sessions_${currentUser.uid}`);
          if (cachedKeys) setApiKeys(JSON.parse(cachedKeys));
          if (cachedSettings) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(cachedSettings) });
          if (cachedSessions) {
            const parsed = JSON.parse(cachedSessions);
            setSessions(parsed);
            if (parsed.length > 0) setCurrentSessionId((prev) => prev || parsed[0].id);
          }
        } catch {
          // ignore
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
          const data = snap.data();
          const cloudKeys: ApiKeyRecord[] = Array.isArray(data.apiKeys) ? data.apiKeys : [];

          setApiKeys((prevLocal) => {
            const finalKeys = cloudKeys.length > 0 ? cloudKeys : prevLocal;
            localStorage.setItem(`tricka4if_keys_${user.uid}`, JSON.stringify(finalKeys));
            return finalKeys;
          });

          const mergedSettings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
          setSettings(mergedSettings);
          localStorage.setItem(`tricka4if_settings_${user.uid}`, JSON.stringify(mergedSettings));

          const loadedSessions: ChatSession[] = Array.isArray(data.sessions) ? data.sessions : [];
          if (loadedSessions.length > 0) {
            setSessions(loadedSessions);
            localStorage.setItem(`tricka4if_sessions_${user.uid}`, JSON.stringify(loadedSessions));
            setCurrentSessionId((prev) => prev || loadedSessions[0].id);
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
    if (!uid) return;

    isLocalWriteRef.current = true;
    setApiKeys(nextKeys);
    setSettings(nextSettings);
    setSessions(nextSessions);

    try {
      localStorage.setItem(`tricka4if_keys_${uid}`, JSON.stringify(nextKeys));
      localStorage.setItem(`tricka4if_settings_${uid}`, JSON.stringify(nextSettings));
      localStorage.setItem(`tricka4if_sessions_${uid}`, JSON.stringify(nextSessions));
    } catch {
      // ignore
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

  const handleAddKey = async (newKey: ApiKeyRecord) => {
    const nextKeys = [...apiKeys, newKey];
    const nextSettings = {
      ...settings,
      activeKeyId: settings.activeKeyId || newKey.id,
    };
    await syncToCloud(nextKeys, nextSettings, sessions);
  };

  const handleDeleteKey = async (id: string) => {
    const nextKeys = apiKeys.filter((k) => k.id !== id);
    const nextSettings = {
      ...settings,
      activeKeyId: settings.activeKeyId === id ? nextKeys[0]?.id || null : settings.activeKeyId,
    };
    await syncToCloud(nextKeys, nextSettings, sessions);
  };

  const handleDeleteMultipleKeys = async (ids: string[]) => {
    const nextKeys = apiKeys.filter((k) => !ids.includes(k.id));
    const nextSettings = {
      ...settings,
      activeKeyId:
        settings.activeKeyId && ids.includes(settings.activeKeyId)
          ? nextKeys[0]?.id || null
          : settings.activeKeyId,
    };
    await syncToCloud(nextKeys, nextSettings, sessions);
  };

  const handleImportKeys = async (imported: ApiKeyRecord[]) => {
    const nextSettings = {
      ...settings,
      activeKeyId: imported[0]?.id || null,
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

    const currentIdx = Math.max(
      0,
      awakeList.findIndex((k) => k.id === settings.activeKeyId)
    );
    const currentKey = awakeList[currentIdx];
    const nextKey = awakeList[(currentIdx + 1) % awakeList.length];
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
    const nextSettings = { ...settings, ...partial };
    await syncToCloud(apiKeys, nextSettings, sessions);
  };

  const handleMarkKeysCooldown = async (
    failures: { keyId: string; reason: 'rate-limit' | 'exhausted-no-renew'; resetAt: number | null }[]
  ) => {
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
        Date.now() + (k.resetIntervalHours ? k.resetIntervalHours * 3600 * 1000 : RATE_LIMIT_COOLDOWN_MS);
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
    if (filtered.length === 0) {
      const fresh: ChatSession = {
        id: `chat_${Date.now()}`,
        title: 'নতুন চ্যাট',
        updatedAt: Date.now(),
        messages: [],
      };
      setCurrentSessionId(fresh.id);
      await syncToCloud(apiKeys, settings, [fresh]);
    } else {
      if (currentSessionId === id) setCurrentSessionId(filtered[0].id);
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
    failures: { keyId: string; reason: 'rate-limit' | 'exhausted-no-renew'; resetAt: number | null }[]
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

    let targetId = currentSessionId;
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
      <div className="h-[100dvh] bg-[#0d0e11] flex flex-col items-center justify-center text-cyan-400 text-sm gap-2">
        <Terminal className="w-7 h-7 animate-pulse" />
        <span>TRICK A4IF AI...</span>
      </div>
    );
  }

  if (!user && !initialCache) {
    return (
      <div className="h-[100dvh] bg-[#0d0e11] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#16181d] border border-[#262932] rounded-3xl p-8 text-center space-y-6 shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 mx-auto flex items-center justify-center">
            <Terminal className="w-8 h-8 text-cyan-400" />
          </div>
          <div>
            <span className="text-[11px] font-bold tracking-widest text-cyan-400 uppercase">
              TRICK A4IF OFFICIAL
            </span>
            <h1 className="text-2xl font-bold text-white mt-1">TRICK A4IF AI Studio</h1>
            <p className="text-xs sm:text-sm text-gray-400 mt-2">
              আপনার মোবাইল ও ল্যাপটপে ৩৫+ ফ্রি AI স্লট, অটো-স্লিপ রোটেশন এবং চ্যাট হিস্ট্রি সিঙ্ক রাখতে অ্যাকাউন্ট ভেরিফাই করুন।
            </p>
          </div>
          <button
            onClick={() => signInWithPopup(auth, googleProvider)}
            className="w-full py-3.5 px-4 bg-cyan-600 hover:bg-cyan-500 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition shadow-lg shadow-cyan-600/20"
          >
            <ShieldCheck className="w-5 h-5" />
            Continue to Workspace
          </button>
          <div className="text-[11px] text-gray-500">
            Powered by <span className="text-gray-300 font-semibold">TRICK A4IF</span>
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
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
              <Terminal className="w-4 h-4 text-cyan-400" />
            </div>
            <div>
              <span className="font-bold text-white text-sm tracking-wide block leading-none">
                TRICK A4IF
              </span>
              <span className="text-[10px] text-cyan-400 font-medium">35-SLOT AI STUDIO</span>
            </div>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="md:hidden text-gray-400 p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 space-y-1.5">
          <button
            onClick={handleNewChat}
            className="w-full py-2.5 px-3 rounded-xl bg-[#1a1d24] hover:bg-[#222630] border border-[#2a2f3b] text-white text-sm font-medium flex items-center gap-2 transition"
          >
            <Plus className="w-4 h-4 text-cyan-400" />
            নতুন চ্যাট
          </button>

          <button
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
              onClick={() => signOut(auth)}
              title="লগআউট"
              className="p-2 rounded-lg text-gray-400 hover:text-red-400 hover:bg-[#1a1d24]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
          <div className="text-[10px] text-center text-gray-500 pt-1 border-t border-[#1c1f26]">
            Powered by <span className="text-cyan-400 font-semibold">TRICK A4IF</span>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col h-full overflow-hidden">
        <header className="md:hidden h-12 border-b border-[#222630] px-3 flex items-center justify-between bg-[#12141a] shrink-0">
          <button onClick={() => setSidebarOpen(true)} className="text-gray-300 p-1">
            <Menu className="w-5 h-5" />
          </button>
          <span className="text-sm font-bold text-white flex items-center gap-1.5">
            <Terminal className="w-4 h-4 text-cyan-400" />
            TRICK A4IF
          </span>
          <button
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
