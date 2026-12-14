import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import {
  MessageSquare,
  LayoutDashboard,
  Plus,
  LogOut,
  LogIn,
  Trash2,
  Menu,
  X,
  Sparkles,
} from 'lucide-react';
import { auth, db, googleProvider } from './firebase';
import { ApiKeyRecord, AppSettings, ChatMessage, ChatSession } from './types';
import { ChatArea } from './components/ChatArea';
import { Dashboard } from './components/Dashboard';

const DEFAULT_SETTINGS: AppSettings = {
  autoRotation1Hr: true,
  activeKeyId: null,
  selectedModel: 'auto',
};

const COOLDOWN_DURATION_MS = 15 * 60 * 1000; // লিমিট খেলে ১৫ মিনিট বিশ্রাম

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'chat' | 'dashboard'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string>('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) {
      setApiKeys([]);
      setSessions([]);
      return;
    }

    const userDocRef = doc(db, 'users', user.uid);
    const unsub = onSnapshot(userDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setApiKeys(data.apiKeys || []);
        setSettings({ ...DEFAULT_SETTINGS, ...(data.settings || {}) });
        const loadedSessions: ChatSession[] = data.sessions || [];
        setSessions(loadedSessions);

        if (loadedSessions.length > 0 && !currentSessionId) {
          setCurrentSessionId(loadedSessions[0].id);
        }
      } else {
        const initialSession: ChatSession = {
          id: `chat_${Date.now()}`,
          title: 'নতুন চ্যাট',
          updatedAt: Date.now(),
          messages: [],
        };
        setDoc(userDocRef, {
          apiKeys: [],
          settings: DEFAULT_SETTINGS,
          sessions: [initialSession],
        });
        setCurrentSessionId(initialSession.id);
      }
    });

    return () => unsub();
  }, [user]);

  const syncToCloud = async (
    nextKeys: ApiKeyRecord[],
    nextSettings: AppSettings,
    nextSessions: ChatSession[]
  ) => {
    if (!user) return;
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

  const handleToggleKeyStatus = async (id: string) => {
    const nextKeys = apiKeys.map((k) =>
      k.id === id ? { ...k, isActive: !k.isActive, cooldownUntil: 0 } : k
    );
    await syncToCloud(nextKeys, settings, sessions);
  };

  const handleResetUsage = async (id: string) => {
    const nextKeys = apiKeys.map((k) =>
      k.id === id
        ? {
            ...k,
            cooldownUntil: 0,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, requestCount: 0 },
          }
        : k
    );
    await syncToCloud(nextKeys, settings, sessions);
  };

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const nextSettings = { ...settings, ...partial };
    await syncToCloud(apiKeys, nextSettings, sessions);
  };

  const handleMarkKeysCooldown = async (failedKeyIds: string[]) => {
    if (!failedKeyIds.length) return;
    const until = Date.now() + COOLDOWN_DURATION_MS;
    const nextKeys = apiKeys.map((k) =>
      failedKeyIds.includes(k.id) ? { ...k, cooldownUntil: until } : k
    );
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
    failedKeyIds: string[]
  ) => {
    const now = Date.now();
    const cooldownTarget = now + COOLDOWN_DURATION_MS;

    const nextKeys = apiKeys.map((k) => {
      if (failedKeyIds.includes(k.id)) {
        return { ...k, cooldownUntil: cooldownTarget };
      }
      if (k.id !== usedKeyId) return k;
      return {
        ...k,
        cooldownUntil: 0,
        lastRotatedAt: didRotateByTime || settings.activeKeyId !== usedKeyId ? now : k.lastRotatedAt,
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
      <div className="h-screen bg-[#131314] flex items-center justify-center text-gray-300 text-sm">
        লোড হচ্ছে...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen bg-[#131314] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#1e1f20] border border-[#2e2f32] rounded-3xl p-8 text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-purple-600 mx-auto flex items-center justify-center">
            <Sparkles className="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Custom Gemini AI Router</h1>
            <p className="text-sm text-gray-400 mt-2">
              আপনার ফোন ও ল্যাপটপে ফ্রি API Keys, অটো-রোটেশন এবং চ্যাট হিস্ট্রি সিঙ্ক রাখতে Google দিয়ে সাইন-ইন করুন।
            </p>
          </div>
          <button
            onClick={() => signInWithPopup(auth, googleProvider)}
            className="w-full py-3 px-4 bg-white hover:bg-gray-100 text-black font-semibold rounded-xl flex items-center justify-center gap-2 transition"
          >
            <LogIn className="w-5 h-5" />
            Google দিয়ে লগইন করুন
          </button>
        </div>
      </div>
    );
  }

  const activeSession = sessions.find((s) => s.id === currentSessionId);

  return (
    <div className="h-screen bg-[#131314] text-[#e3e3e3] flex overflow-hidden">
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/60 z-20 md:hidden"
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-30 w-68 bg-[#1e1f20] border-r border-[#28292c] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="p-4 flex items-center justify-between border-b border-[#28292c]">
          <span className="font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-400" />
            Gemini Custom
          </span>
          <button onClick={() => setSidebarOpen(false)} className="md:hidden text-gray-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 space-y-1.5">
          <button
            onClick={handleNewChat}
            className="w-full py-2.5 px-3 rounded-xl bg-[#282a2d] hover:bg-[#333538] text-white text-sm font-medium flex items-center gap-2 transition"
          >
            <Plus className="w-4 h-4 text-blue-400" />
            নতুন চ্যাট
          </button>

          <button
            onClick={() => {
              setActiveTab('chat');
              setSidebarOpen(false);
            }}
            className={`w-full py-2 px-3 rounded-xl text-sm flex items-center gap-2 transition ${
              activeTab === 'chat'
                ? 'bg-blue-600/20 text-blue-300 font-medium'
                : 'text-gray-400 hover:bg-[#282a2d]'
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
            className={`w-full py-2 px-3 rounded-xl text-sm flex items-center justify-between transition ${
              activeTab === 'dashboard'
                ? 'bg-blue-600/20 text-blue-300 font-medium'
                : 'text-gray-400 hover:bg-[#282a2d]'
            }`}
          >
            <span className="flex items-center gap-2">
              <LayoutDashboard className="w-4 h-4" />
              API ড্যাশবোর্ড
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-[#131314] text-gray-300">
              {apiKeys.length}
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
              className={`group flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer transition ${
                currentSessionId === s.id && activeTab === 'chat'
                  ? 'bg-[#282a2d] text-white'
                  : 'text-gray-400 hover:bg-[#252629]'
              }`}
            >
              <span className="truncate pr-2">{s.title}</span>
              <button
                onClick={(e) => handleDeleteSession(s.id, e)}
                className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-[#28292c] flex items-center justify-between">
          <div className="truncate text-xs">
            <div className="font-medium text-white truncate">{user.displayName}</div>
            <div className="text-gray-400 truncate">{user.email}</div>
          </div>
          <button
            onClick={() => signOut(auth)}
            title="লগআউট"
            className="p-2 rounded-lg text-gray-400 hover:text-red-400 hover:bg-[#282a2d]"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col h-full overflow-hidden">
        <header className="md:hidden h-12 border-b border-[#28292c] px-4 flex items-center justify-between bg-[#1e1f20] shrink-0">
          <button onClick={() => setSidebarOpen(true)} className="text-gray-300">
            <Menu className="w-5 h-5" />
          </button>
          <span className="text-sm font-semibold text-white">
            {activeTab === 'chat' ? 'Gemini Chat' : 'API Dashboard'}
          </span>
          <button
            onClick={() => setActiveTab(activeTab === 'chat' ? 'dashboard' : 'chat')}
            className="text-xs text-blue-400 font-medium"
          >
            {activeTab === 'chat' ? 'ড্যাশবোর্ড' : 'চ্যাট'}
          </button>
        </header>

        {activeTab === 'dashboard' ? (
          <Dashboard
            apiKeys={apiKeys}
            settings={settings}
            onAddKey={handleAddKey}
            onDeleteKey={handleDeleteKey}
            onToggleKeyStatus={handleToggleKeyStatus}
            onResetUsage={handleResetUsage}
            onUpdateSettings={handleUpdateSettings}
          />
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
