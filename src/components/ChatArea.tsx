import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Send,
  Paperclip,
  Video,
  X,
  Terminal,
  Bot,
  User,
  RefreshCw,
  AlertTriangle,
  FileText,
  ArrowRightLeft,
  Copy,
  Check,
  Code2,
  Film,
  Zap,
  Square,
  Gauge,
} from 'lucide-react';
import { ApiKeyRecord, AppSettings, ChatMessage, MediaAttachment } from '../types';
import { prepareMediaForChat } from '../utils/mediaUploader';
import { getOrderedCandidateKeys } from '../utils/rotationManager';
import { KeyFailureInfo, streamChatWithAutoSwitch } from '../utils/aiRouter';

interface ChatAreaProps {
  messages: ChatMessage[];
  apiKeys: ApiKeyRecord[];
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onMarkKeysCooldown: (failures: KeyFailureInfo[]) => Promise<void>;
  onSendMessageComplete: (
    userMsg: ChatMessage,
    assistantMsg: ChatMessage,
    usedKeyId: string,
    usage: { promptTokens: number; completionTokens: number; totalTokens: number },
    didRotateByTime: boolean,
    sleptKeyId: string | null,
    failures: KeyFailureInfo[]
  ) => Promise<void>;
}

const CodeBlock: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => {
  const [copied, setCopied] = useState(false);
  const codeText = String(children).replace(/\n$/, '');
  const language = className ? className.replace('language-', '') : 'code';

  const handleCopy = () => {
    navigator.clipboard.writeText(codeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!className && !codeText.includes('\n')) {
    return (
      <code className="bg-[#222630] text-cyan-300 px-1.5 py-0.5 rounded font-mono text-xs">
        {children}
      </code>
    );
  }

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-[#2e323d] bg-[#0d0e11]">
      <div className="flex items-center justify-between px-3 py-2 bg-[#16181d] border-b border-[#262932] text-xs text-gray-400">
        <span className="font-mono uppercase text-[11px]">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-gray-300 hover:text-cyan-300 transition py-0.5 px-2 rounded bg-[#222630]"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>{copied ? 'কপি হয়েছে' : 'Copy Code'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-xs font-mono text-gray-200 leading-relaxed">
        <code>{codeText}</code>
      </pre>
    </div>
  );
};

export const ChatArea: React.FC<ChatAreaProps> = ({
  messages,
  apiKeys,
  settings,
  onUpdateSettings,
  onMarkKeysCooldown,
  onSendMessageComplete,
}) => {
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<MediaAttachment | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const [pendingUserMsg, setPendingUserMsg] = useState<ChatMessage | null>(null);
  const [streamingText, setStreamingText] = useState<string>('');
  const [streamingMeta, setStreamingMeta] = useState<{ provider: string; model: string } | null>(
    null
  );
  const [liveSwitchNotice, setLiveSwitchNotice] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, streamingText, pendingUserMsg]);

  const now = Date.now();
  const activeAwakeKeys = apiKeys.filter(
    (k) =>
      k.isActive &&
      k.sleepReason !== 'exhausted-no-renew' &&
      (!k.cooldownUntil || k.cooldownUntil <= now)
  );
  const sleepingCount = apiKeys.filter(
    (k) =>
      k.isActive &&
      k.sleepReason !== 'exhausted-no-renew' &&
      k.cooldownUntil &&
      k.cooldownUntil > now
  ).length;
  const allAvailableModels = Array.from(new Set(activeAwakeKeys.flatMap((k) => k.models)));

  const handleCopyFullMessage = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedMsgId(id);
    setTimeout(() => setCopiedMsgId(null), 2000);
  };

  const handleStopGenerating = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setSending(false);
    setPendingUserMsg(null);
    setStreamingText('');
    setStreamingMeta(null);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingMedia(true);
    setErrorBanner(null);

    try {
      const geminiKeyObj = activeAwakeKeys.find((k) => k.providerId === 'gemini');
      const prepared = await prepareMediaForChat(file, geminiKeyObj?.apiKey);
      setAttachment(prepared);
    } catch (err: any) {
      setErrorBanner(err.message || 'ফাইল প্রসেস করা যায়নি।');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleSend = async (e?: React.FormEvent, overridePrompt?: string) => {
    if (e) e.preventDefault();
    if (sending || uploadingMedia) return;

    const promptText = (overridePrompt !== undefined ? overridePrompt : input).trim();
    if (!promptText && !attachment) return;

    if (apiKeys.filter((k) => k.isActive && k.sleepReason !== 'exhausted-no-renew').length === 0) {
      setErrorBanner('চ্যাট শুরু করার আগে API ড্যাশবোর্ডে গিয়ে অন্তত একটি সক্রিয় API Key যুক্ত করুন।');
      return;
    }

    const currentAttachment = attachment;
    const finalUserText =
      promptText || (currentAttachment ? `ফাইলটি বিশ্লেষণ করো: ${currentAttachment.name}` : '');

    setInput('');
    setAttachment(null);
    setErrorBanner(null);
    setLiveSwitchNotice(null);
    setSending(true);
    setStreamingText('');
    setStreamingMeta(null);

    const userMessage: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: finalUserText,
      timestamp: Date.now(),
      ...(currentAttachment
        ? {
            attachment: {
              name: currentAttachment.name,
              mimeType: currentAttachment.mimeType,
            },
          }
        : {}),
    };

    setPendingUserMsg(userMessage);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Fast Mode অন থাকলে ১২ সেকেন্ড, নরমাল মোডে ২৫ সেকেন্ড টাইমআউট
    const timeoutLimit = settings.fastMode ? 12000 : 25000;
    let hasReceivedFirstChunk = false;
    const connectionWatchdog = setTimeout(() => {
      if (!hasReceivedFirstChunk) {
        controller.abort();
      }
    }, timeoutLimit);

    let latestStreamedText = '';
    let latestProvider = '';
    let latestModel = '';

    try {
      const requireMedia = Boolean(currentAttachment);
      const { orderedKeys, didRotateByTime, sleptKeyId } = getOrderedCandidateKeys(
        apiKeys,
        settings,
        requireMedia
      );

      if (orderedKeys.length === 0) {
        throw new Error(
          requireMedia
            ? 'ভিডিও বা ফাইল বিশ্লেষণের জন্য ড্যাশবোর্ডে সক্রিয় ও Awake থাকা Gemini API Key প্রয়োজন।'
            : 'সবগুলো API Key বর্তমানে Sleep মোডে আছে বা ক্রেডিট শেষ। ড্যাশবোর্ড থেকে Wake করুন বা নতুন কী দিন।'
        );
      }

      // Fast Mode অন থাকলে আল্ট্রা-ফাস্ট প্রোভাইডার (Groq, Gemini Flash Lite, SambaNova) আগে সাজানো
      const finalOrderedKeys =
        settings.fastMode && !requireMedia
          ? [...orderedKeys].sort((a, b) => {
              const speedRank = (p: string) => {
                if (p === 'groq') return 3;
                if (p === 'gemini' || p === 'sambanova' || p === 'requesty') return 2;
                return 1;
              };
              return speedRank(b.providerId) - speedRank(a.providerId);
            })
          : orderedKeys;

      // Fast Mode-এ শেষ ৬টি মেসেজ কনটেক্সট যাবে যাতে রিকোয়েস্ট আরও দ্রুত প্রসেস হয়
      const contextSlice = settings.fastMode ? -6 : -10;
      const apiMessages = [...messages.slice(contextSlice), userMessage].map((m, idx, arr) => {
        const isLast = idx === arr.length - 1;
        return {
          role: m.role,
          content: m.content,
          ...(isLast && currentAttachment
            ? {
                mediaData: {
                  mimeType: currentAttachment.mimeType,
                  base64: currentAttachment.base64,
                  fileUri: currentAttachment.fileUri,
                },
              }
            : {}),
        };
      });

      const data = await streamChatWithAutoSwitch({
        messages: apiMessages,
        candidateKeys: finalOrderedKeys.map((k) => ({
          id: k.id,
          apiKey: k.apiKey,
          providerId: k.providerId,
          providerName: k.providerName,
          customBaseUrl: k.customBaseUrl,
          models: k.models,
          supportsMedia: k.supportsMedia,
          lastRotatedAt: k.lastRotatedAt,
          addedAt: k.addedAt,
          isRenewable: k.isRenewable,
          resetIntervalHours: k.resetIntervalHours,
        })),
        preferredModel: settings.selectedModel === 'auto' ? undefined : settings.selectedModel,
        systemPrompt: settings.systemPrompt,
        autoRotationEnabled: settings.autoRotation1Hr,
        runDurationMinutes: settings.runDurationMinutes || 90,
        callbacks: {
          signal: controller.signal,
          onChunk: (fullText, provider, model) => {
            hasReceivedFirstChunk = true;
            clearTimeout(connectionWatchdog);
            latestStreamedText = fullText;
            latestProvider = provider;
            latestModel = model;
            setStreamingText(fullText);
            setStreamingMeta({ provider, model });
          },
          onSwitch: (fromProv, toProv, toMod, reason) => {
            setLiveSwitchNotice(`⚡ মাঝপথে সুইচ (${reason}): ${fromProv} ➔ ${toProv} (${toMod})`);
          },
        },
      });

      clearTimeout(connectionWatchdog);

      const assistantMessage: ChatMessage = {
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        content: data.reply,
        timestamp: Date.now(),
        meta: {
          provider: data.usedProvider,
          model: data.usedModel,
          tokens: data.usage?.totalTokens || 0,
          autoSwitched: Boolean(data.switched || didRotateByTime),
        },
      };

      const primarySleptId =
        sleptKeyId || (data.sleptKeyIds && data.sleptKeyIds.length > 0 ? data.sleptKeyIds[0] : null);

      // উত্তর আসার সাথে সাথেই স্পিনার বন্ধ করে UI পরিষ্কার করা
      setSending(false);
      setPendingUserMsg(null);
      setStreamingText('');
      setStreamingMeta(null);

      // ব্যাকগ্রাউন্ডে লোকাল ও ক্লাউড ডাটাবেসে সেভ
      onSendMessageComplete(
        userMessage,
        assistantMessage,
        data.usedKeyId,
        data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        didRotateByTime || Boolean(data.sleptKeyIds?.length),
        primarySleptId,
        data.failures || []
      ).catch(() => {});
    } catch (err: any) {
      clearTimeout(connectionWatchdog);
      setSending(false);
      setPendingUserMsg(null);
      setStreamingText('');
      setStreamingMeta(null);

      if (err.name === 'AbortError') {
        if (latestStreamedText.trim().length > 0) {
          const stoppedAssistantMsg: ChatMessage = {
            id: `msg_${Date.now()}_a`,
            role: 'assistant',
            content: latestStreamedText + '\n\n*(জেনারেশন থামানো হয়েছে)*',
            timestamp: Date.now(),
            meta: {
              provider: latestProvider || 'TRICK A4IF',
              model: latestModel || 'stream',
              tokens: Math.ceil(latestStreamedText.length / 4),
              autoSwitched: false,
            },
          };
          const fallbackKeyId = activeAwakeKeys[0]?.id || apiKeys[0]?.id || '';
          onSendMessageComplete(
            userMessage,
            stoppedAssistantMsg,
            fallbackKeyId,
            {
              promptTokens: 0,
              completionTokens: 0,
              totalTokens: Math.ceil(latestStreamedText.length / 4),
            },
            false,
            null,
            []
          ).catch(() => {});
        } else if (!hasReceivedFirstChunk) {
          setErrorBanner(
            'রেসপন্স ধীর হওয়ায় Fast Mode রিকোয়েস্টটি থামিয়েছে। আবার সেন্ড করুন বা ড্যাশবোর্ডে আরও API Key যুক্ত করুন।'
          );
          setInput(promptText);
        }
      } else {
        if (err.failures?.length > 0) {
          onMarkKeysCooldown(err.failures).catch(() => {});
        }
        setErrorBanner(err.message || 'সমস্যা হয়েছে, আবার চেষ্টা করুন।');
        setInput(promptText);
      }
    } finally {
      setSending(false);
      abortControllerRef.current = null;
    }
  };

  const displayMessages = pendingUserMsg ? [...messages, pendingUserMsg] : messages;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#0d0e11]">
      {/* টপ মডেল সিলেক্টর ও Fast Mode বার */}
      <div className="h-13 sm:h-14 border-b border-[#222630] px-3 sm:px-5 flex items-center justify-between bg-[#12141a] shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <select
            value={settings.selectedModel}
            onChange={(e) => onUpdateSettings({ selectedModel: e.target.value })}
            className="bg-[#1a1d24] border border-[#2e323d] text-white text-xs sm:text-sm rounded-xl px-2.5 sm:px-3 py-1.5 focus:outline-none focus:border-cyan-500 w-full max-w-[210px] sm:max-w-xs truncate"
          >
            <option value="auto">⚡ TRICK A4IF Auto Smart Router</option>
            {allAvailableModels.map((modelName) => (
              <option key={modelName} value={modelName}>
                {modelName}
              </option>
            ))}
          </select>

          {/* Fast Mode টগল বাটন */}
          <button
            type="button"
            onClick={() => onUpdateSettings({ fastMode: !settings.fastMode })}
            title="Fast Mode: আল্ট্রা-ফাস্ট মডেল ও কুইক রেসপন্স মোড"
            className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 border transition shrink-0 ${
              settings.fastMode
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#1a1d24] border-[#2e323d] text-gray-400 hover:text-white'
            }`}
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>{settings.fastMode ? 'Fast: ON' : 'Fast: OFF'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] sm:text-xs text-gray-400 shrink-0">
          <span
            className={`inline-block w-2 h-2 rounded-full ${
              activeAwakeKeys.length > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
            }`}
          />
          <span className="hidden md:inline">
            Awake: {activeAwakeKeys.length} | Sleep: {sleepingCount}
          </span>
        </div>
      </div>

      {/* লাইভ মিড-স্ট্রিম সুইচ নোটিফিকেশন ব্যানার */}
      {liveSwitchNotice && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-center text-xs text-amber-300 flex items-center justify-center gap-2">
          <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
          <span>{liveSwitchNotice}</span>
        </div>
      )}

      {/* মেসেজ লিস্ট এরিয়া */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-5">
        <div className="max-w-3xl mx-auto space-y-5">
          {displayMessages.length === 0 && !sending ? (
            <div className="text-center py-10 sm:py-16 space-y-5 px-2">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-cyan-500/20 to-blue-600/20 border border-cyan-400/30 mx-auto flex items-center justify-center shadow-lg">
                <Terminal className="w-8 h-8 text-cyan-400" />
              </div>
              <div>
                <span className="text-[11px] uppercase tracking-widest text-cyan-400 font-semibold">
                  TRICK A4IF FAST AI ENGINE
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
                  স্বাগতম <span className="text-cyan-400">TRICK A4IF</span> স্টুডিওতে
                </h1>
                <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto mt-2">
                  জিরো-ল্যাটেন্সি ফাস্ট লোডিং, লাইভ স্ট্রিমিং এবং মিড-স্ট্রিম অটো-সুইচ ইঞ্জিন।
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-2xl mx-auto pt-2 text-left">
                <button
                  type="button"
                  onClick={() =>
                    handleSend(
                      undefined,
                      'একটি আধুনিক রেসপন্সিভ ল্যান্ডিং পেজের সম্পূর্ণ HTML এবং Tailwind CSS কোড লিখে দাও।'
                    )
                  }
                  className="p-3.5 rounded-2xl bg-[#16181d] hover:bg-[#1d2027] border border-[#262932] transition space-y-1.5"
                >
                  <Code2 className="w-4 h-4 text-cyan-400" />
                  <div className="text-xs font-semibold text-white">ফুল কোড লিখুন</div>
                  <div className="text-[11px] text-gray-400">
                    রেসপন্সিভ ওয়েব পেজ বা স্ক্রিপ্ট তৈরি করুন
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="p-3.5 rounded-2xl bg-[#16181d] hover:bg-[#1d2027] border border-[#262932] transition space-y-1.5"
                >
                  <Film className="w-4 h-4 text-purple-400" />
                  <div className="text-xs font-semibold text-white">ভিডিও ও ফাইল অ্যানালাইসিস</div>
                  <div className="text-[11px] text-gray-400">
                    যেকোনো ভিডিও বা কোড ফাইল আপলোড করুন
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleSend(
                      undefined,
                      'আমাকে ইউটিউব ও ফেসবুকের জন্য ৫টি ভাইরাল টেক ভিডিও আইডিয়া ও স্ক্রিপ্ট দাও।'
                    )
                  }
                  className="p-3.5 rounded-2xl bg-[#16181d] hover:bg-[#1d2027] border border-[#262932] transition space-y-1.5"
                >
                  <Zap className="w-4 h-4 text-amber-400" />
                  <div className="text-xs font-semibold text-white">কনটেন্ট ও স্ক্রিপ্ট</div>
                  <div className="text-[11px] text-gray-400">
                    TRICK A4IF চ্যানেলের জন্য স্ক্রিপ্ট লিখুন
                  </div>
                </button>
              </div>
            </div>
          ) : (
            <>
              {displayMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 sm:gap-3.5 ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-1">
                      <Bot className="w-4 h-4 text-cyan-400" />
                    </div>
                  )}

                  <div
                    className={`max-w-[90%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-3 text-xs sm:text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#1e2430] border border-cyan-500/20 text-white'
                        : 'bg-[#16181d] border border-[#262932] text-[#e3e3e3]'
                    }`}
                  >
                    {msg.attachment && (
                      <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0d0e11] border border-[#2e323d] text-xs text-cyan-300">
                        <FileText className="w-3.5 h-3.5" />
                        <span className="truncate max-w-[180px]">{msg.attachment.name}</span>
                      </div>
                    )}

                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="space-y-2 break-words overflow-hidden">
                        <ReactMarkdown
                          components={{
                            code: ({ className, children }) => (
                              <CodeBlock className={className}>{children}</CodeBlock>
                            ),
                            p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                            ul: ({ children }) => (
                              <ul className="list-disc pl-5 space-y-1 my-2">{children}</ul>
                            ),
                            ol: ({ children }) => (
                              <ol className="list-decimal pl-5 space-y-1 my-2">{children}</ol>
                            ),
                          }}
                        >
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}

                    {msg.meta && (
                      <div className="mt-3 pt-2 border-t border-[#222630] flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-cyan-400 font-medium">{msg.meta.provider}</span>
                          <span>•</span>
                          <span className="font-mono truncate max-w-[140px] sm:max-w-none">
                            {msg.meta.model}
                          </span>
                          <span>•</span>
                          <span>{msg.meta.tokens.toLocaleString()} tok</span>
                          {msg.meta.autoSwitched && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                              <ArrowRightLeft className="w-3 h-3" /> Auto-Switched
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleCopyFullMessage(msg.id, msg.content)}
                          className="text-gray-400 hover:text-white flex items-center gap-1"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#222630] flex items-center justify-center shrink-0 mt-1">
                      <User className="w-4 h-4 text-gray-300" />
                    </div>
                  )}
                </div>
              ))}

              {/* লাইভ স্ট্রিমিং বাবল */}
              {sending && (
                <div className="flex gap-2.5 sm:gap-3.5 justify-start">
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-1">
                    <Bot className="w-4 h-4 text-cyan-400 animate-pulse" />
                  </div>
                  <div className="max-w-[90%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-3 text-xs sm:text-sm leading-relaxed bg-[#16181d] border border-cyan-500/30 text-[#e3e3e3]">
                    {streamingText ? (
                      <div className="space-y-2 break-words overflow-hidden">
                        <ReactMarkdown
                          components={{
                            code: ({ className, children }) => (
                              <CodeBlock className={className}>{children}</CodeBlock>
                            ),
                            p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                            ul: ({ children }) => (
                              <ul className="list-disc pl-5 space-y-1 my-2">{children}</ul>
                            ),
                            ol: ({ children }) => (
                              <ol className="list-decimal pl-5 space-y-1 my-2">{children}</ol>
                            ),
                          }}
                        >
                          {streamingText}
                        </ReactMarkdown>
                        {streamingMeta && (
                          <div className="pt-2 border-t border-[#222630] text-[11px] text-cyan-400 flex items-center gap-1.5">
                            <RefreshCw className="w-3 h-3 animate-spin" />
                            <span>
                              লিখছে: {streamingMeta.provider} ({streamingMeta.model})
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-cyan-400">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>
                          {settings.fastMode
                            ? '⚡ Fast Mode সংযোগ হচ্ছে...'
                            : 'TRICK A4IF AI সংযোগ স্থাপন করছে...'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {errorBanner && (
        <div className="max-w-3xl mx-auto w-full px-3 sm:px-4 mb-2">
          <div className="bg-red-500/15 border border-red-500/30 text-red-300 text-xs rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {errorBanner}
            </span>
            <button onClick={() => setErrorBanner(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="p-2.5 sm:p-4 bg-[#0d0e11] border-t border-[#1c1f26] shrink-0">
        <div className="max-w-3xl mx-auto">
          {uploadingMedia && (
            <div className="mb-2 px-3.5 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-300 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ফাইল/ভিডিও প্রসেস হচ্ছে...
            </div>
          )}

          {attachment && (
            <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#16181d] border border-[#2e323d] text-xs text-white">
              <FileText className="w-4 h-4 text-cyan-400" />
              <span className="max-w-[180px] truncate">{attachment.name}</span>
              <span className="text-gray-400">
                ({(attachment.size / (1024 * 1024)).toFixed(2)} MB)
              </span>
              <button
                onClick={() => setAttachment(null)}
                className="text-gray-400 hover:text-red-400 ml-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => handleSend(e)}
            className="bg-[#16181d] border border-[#2e323d] focus-within:border-cyan-500/60 rounded-2xl p-1.5 sm:p-2 flex items-end gap-1.5 sm:gap-2 transition"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.txt,.js,.ts,.tsx,.py,.html,.css,.json,.csv,.md"
              onChange={handleFileSelect}
              className="hidden"
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              onChange={handleFileSelect}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingMedia || sending}
              title="ফাইল বা ছবি আপলোড"
              className="p-2.5 rounded-xl text-gray-400 hover:text-cyan-300 hover:bg-[#222630] transition disabled:opacity-40 shrink-0"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              disabled={uploadingMedia || sending}
              title="ভিডিও আপলোড"
              className="p-2.5 rounded-xl text-gray-400 hover:text-purple-400 hover:bg-[#222630] transition disabled:opacity-40 shrink-0"
            >
              <Video className="w-5 h-5" />
            </button>

            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend(e);
                }
              }}
              placeholder="TRICK A4IF AI-কে লিখুন..."
              className="flex-1 bg-transparent text-sm text-white placeholder-gray-400 resize-none py-2.5 px-1.5 focus:outline-none max-h-36 min-w-0"
            />

            {sending ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                title="লেখা থামান"
                className="p-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white transition shrink-0"
              >
                <Square className="w-5 h-5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={(!input.trim() && !attachment) || uploadingMedia}
                className="p-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:bg-[#222630] disabled:text-gray-500 text-white transition shrink-0"
              >
                <Send className="w-5 h-5" />
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
