import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Send,
  Paperclip,
  Video,
  X,
  Sparkles,
  Bot,
  User,
  RefreshCw,
  AlertTriangle,
  FileText,
  ArrowRightLeft,
  Copy,
  Check,
} from 'lucide-react';
import { ApiKeyRecord, AppSettings, ChatMessage, MediaAttachment } from '../types';
import { prepareMediaForChat } from '../utils/mediaUploader';
import { getOrderedCandidateKeys } from '../utils/rotationManager';

interface ChatAreaProps {
  messages: ChatMessage[];
  apiKeys: ApiKeyRecord[];
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onMarkKeysCooldown: (failedKeyIds: string[]) => Promise<void>;
  onSendMessageComplete: (
    userMsg: ChatMessage,
    assistantMsg: ChatMessage,
    usedKeyId: string,
    usage: { promptTokens: number; completionTokens: number; totalTokens: number },
    didRotateByTime: boolean,
    failedKeyIds: string[]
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
      <code className="bg-[#2a2b2e] text-blue-300 px-1.5 py-0.5 rounded font-mono text-xs">
        {children}
      </code>
    );
  }

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-[#333537] bg-[#131314]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#1e1f20] border-b border-[#2e2f32] text-xs text-gray-400">
        <span className="font-mono uppercase">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-gray-300 hover:text-white transition"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'কপি হয়েছে' : 'Copy'}</span>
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

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const activeKeys = apiKeys.filter((k) => k.isActive);
  const allAvailableModels = Array.from(new Set(activeKeys.flatMap((k) => k.models)));

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingMedia(true);
    setErrorBanner(null);

    try {
      const geminiKeyObj = activeKeys.find((k) => k.providerId === 'gemini');
      const prepared = await prepareMediaForChat(file, geminiKeyObj?.apiKey);
      setAttachment(prepared);
    } catch (err: any) {
      setErrorBanner(err.message || 'ফাইল প্রসেস করা যায়নি।');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && !attachment) || sending || uploadingMedia) return;

    if (activeKeys.length === 0) {
      setErrorBanner('চ্যাট শুরু করার আগে ড্যাশবোর্ডে গিয়ে অন্তত একটি ফ্রি API Key যুক্ত করুন।');
      return;
    }

    setErrorBanner(null);
    setSending(true);

    const currentInput = input.trim();
    const currentAttachment = attachment;

    setInput('');
    setAttachment(null);

    const userMessage: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content:
        currentInput ||
        (currentAttachment ? `ফাইলটি বিশ্লেষণ করো: ${currentAttachment.name}` : ''),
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

    try {
      const requireMedia = Boolean(currentAttachment);
      const { orderedKeys, didRotateByTime } = getOrderedCandidateKeys(
        apiKeys,
        settings,
        requireMedia
      );

      if (orderedKeys.length === 0) {
        throw new Error(
          requireMedia
            ? 'ভিডিও বা ফাইল বিশ্লেষণের জন্য ড্যাশবোর্ডে সক্রিয় Google Gemini API Key প্রয়োজন।'
            : 'কোনো সক্রিয় API Key পাওয়া যায়নি (সবগুলো হয়তো সাময়িক Cooldown-এ আছে)।'
        );
      }

      const apiMessages = [...messages.slice(-10), userMessage].map((m, idx, arr) => {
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

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          candidateKeys: orderedKeys.map((k) => ({
            id: k.id,
            apiKey: k.apiKey,
            providerId: k.providerId,
            providerName: k.providerName,
            models: k.models,
            supportsMedia: k.supportsMedia,
          })),
          preferredModel: settings.selectedModel === 'auto' ? undefined : settings.selectedModel,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.failedKeyIds?.length > 0) {
          await onMarkKeysCooldown(data.failedKeyIds);
        }
        throw new Error(data.error || 'AI থেকে উত্তর পাওয়া যায়নি।');
      }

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

      await onSendMessageComplete(
        userMessage,
        assistantMessage,
        data.usedKeyId,
        data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        didRotateByTime,
        data.failedKeyIds || []
      );
    } catch (err: any) {
      setErrorBanner(err.message || 'সমস্যা হয়েছে, আবার চেষ্টা করুন।');
      setInput(currentInput);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* টপ মডেল সিলেক্টর বার */}
      <div className="h-14 border-b border-[#28292c] px-4 flex items-center justify-between bg-[#131314] shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-gray-300 hidden sm:inline">মডেল:</span>
          <select
            value={settings.selectedModel}
            onChange={(e) => onUpdateSettings({ selectedModel: e.target.value })}
            className="bg-[#1e1f20] border border-[#333537] text-white text-xs sm:text-sm rounded-xl px-3 py-1.5 focus:outline-none focus:border-blue-500 max-w-[230px] sm:max-w-xs"
          >
            <option value="auto">✨ Auto Smart Router (সর্বোত্তম ফ্রি মডেল)</option>
            {allAvailableModels.map((modelName) => (
              <option key={modelName} value={modelName}>
                {modelName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 text-xs text-gray-400">
          <span
            className={`inline-block w-2 h-2 rounded-full ${
              settings.autoRotation1Hr ? 'bg-emerald-400 animate-pulse' : 'bg-blue-400'
            }`}
          />
          <span className="hidden md:inline">
            {settings.autoRotation1Hr ? '১-ঘণ্টা অটো-রোটেশন চালু' : 'লিমিট অটো-সুইচ চালু'}
          </span>
        </div>
      </div>

      {/* মেসেজ লিস্ট এরিয়া */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {messages.length === 0 ? (
            <div className="text-center py-16 space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 to-purple-600 mx-auto flex items-center justify-center shadow-lg">
                <Sparkles className="w-7 h-7 text-white" />
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold bg-gradient-to-r from-blue-400 via-purple-400 to-pink-400 bg-clip-text text-transparent">
                আপনার পার্সোনাল Gemini AI স্টুডিও
              </h1>
              <p className="text-sm text-gray-400 max-w-md mx-auto">
                যেকোনো প্রশ্ন করুন, কোড লিখুন, অথবা নিচের বাটন থেকে ফাইল ও ভিডিও আপলোড করে বিশ্লেষণ করুন।
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-8 h-8 rounded-full bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0 mt-1">
                    <Bot className="w-4 h-4 text-blue-400" />
                  </div>
                )}

                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#282a2d] text-white'
                      : 'bg-[#1e1f20] border border-[#2e2f32] text-[#e3e3e3]'
                  }`}
                >
                  {msg.attachment && (
                    <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#131314] border border-[#333537] text-xs text-blue-300">
                      <FileText className="w-3.5 h-3.5" />
                      <span>{msg.attachment.name}</span>
                    </div>
                  )}

                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <div className="space-y-2 break-words">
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
                    <div className="mt-3 pt-2 border-t border-[#2e2f32] flex flex-wrap items-center gap-2 text-[11px] text-gray-400">
                      <span className="text-blue-400 font-medium">{msg.meta.provider}</span>
                      <span>•</span>
                      <span className="font-mono">{msg.meta.model}</span>
                      <span>•</span>
                      <span>{msg.meta.tokens.toLocaleString()} tokens</span>
                      {msg.meta.autoSwitched && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          <ArrowRightLeft className="w-3 h-3" /> Auto-Switched
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="w-8 h-8 rounded-full bg-[#2e2f32] flex items-center justify-center shrink-0 mt-1">
                    <User className="w-4 h-4 text-gray-300" />
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-3 text-sm text-gray-400">
              <RefreshCw className="w-4 h-4 animate-spin text-blue-400" />
              <span>AI চিন্তা করছে ও উত্তর তৈরি করছে...</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* এরর ব্যানার */}
      {errorBanner && (
        <div className="max-w-3xl mx-auto w-full px-4 mb-2">
          <div className="bg-red-500/15 border border-red-500/30 text-red-300 text-xs rounded-xl px-4 py-2.5 flex items-center justify-between gap-2">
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

      {/* ইনপুট বক্স ও ফাইল/ভিডিও আপলোডার */}
      <div className="p-4 bg-[#131314] shrink-0">
        <div className="max-w-3xl mx-auto">
          {uploadingMedia && (
            <div className="mb-2 px-4 py-2 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-300 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ফাইল/ভিডিও Google AI সার্ভারে আপলোড ও প্রসেস হচ্ছে...
            </div>
          )}

          {attachment && (
            <div className="mb-2 inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#1e1f20] border border-[#333537] text-xs text-white">
              <FileText className="w-4 h-4 text-blue-400" />
              <span className="max-w-[200px] truncate">{attachment.name}</span>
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
            onSubmit={handleSend}
            className="bg-[#1e1f20] border border-[#333537] focus-within:border-blue-500/60 rounded-2xl p-2 flex items-end gap-2 transition"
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
              title="ছবি, PDF বা কোড ফাইল আপলোড করুন"
              className="p-2.5 rounded-xl text-gray-400 hover:text-white hover:bg-[#2a2b2e] transition disabled:opacity-40"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              disabled={uploadingMedia || sending}
              title="ভিডিও আপলোড করুন"
              className="p-2.5 rounded-xl text-gray-400 hover:text-purple-400 hover:bg-[#2a2b2e] transition disabled:opacity-40"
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
              placeholder="Gemini AI-কে কিছু জিজ্ঞাসা করুন বা কোড লিখতে বলুন..."
              className="flex-1 bg-transparent text-sm text-white placeholder-gray-400 resize-none py-2.5 px-2 focus:outline-none max-h-40"
            />

            <button
              type="submit"
              disabled={(!input.trim() && !attachment) || sending || uploadingMedia}
              className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:bg-[#2a2b2e] disabled:text-gray-500 text-white transition"
            >
              <Send className="w-5 h-5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
