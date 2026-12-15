import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Send,
  Paperclip,
  Video,
  X,
  Bot,
  User,
  RefreshCw,
  AlertTriangle,
  FileText,
  ArrowRightLeft,
  Copy,
  Check,
  Code2,
  Zap,
  Square,
  Gauge,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Layers,
  Bug,
  Wrench,
  Download,
  Play,
  WrapText,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  AiPipelineMode,
  ApiKeyRecord,
  AppSettings,
  ChatMessage,
  MediaAttachment,
} from '../types';
import { prepareMediaForChat } from '../utils/mediaUploader';
import { getOrderedCandidateKeys } from '../utils/rotationManager';
import {
  KeyFailureInfo,
  rankKeysForPipeline,
  streamChatWithAutoSwitch,
} from '../utils/aiRouter';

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

const PIPELINE_MODES: {
  id: AiPipelineMode;
  label: string;
  badge: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'auto',
    label: 'Auto Smart',
    badge: 'TRICK A4IF',
    desc: 'ইনস্ট্যান্ট স্মার্ট রাউটার',
    icon: Zap,
  },
  {
    id: 'planner',
    label: '1. Planner',
    badge: 'Gemini / GPT',
    desc: 'কোডের আগে আর্কিটেকচার প্ল্যান',
    icon: Layers,
  },
  {
    id: 'coder',
    label: '2. Coder',
    badge: 'Codestral / Qwen',
    desc: 'লেটেস্ট ফুল প্রোডাকশন কোড',
    icon: Code2,
  },
  {
    id: 'auditor',
    label: '3. Bug Finder',
    badge: 'DeepSeek R1',
    desc: 'কোডের সমস্যা ও এরর শনাক্ত',
    icon: Bug,
  },
  {
    id: 'debugger',
    label: '4. Debugger',
    badge: 'SambaNova / Groq',
    desc: 'সব বাগ ফিক্স ও অপ্টিমাইজ',
    icon: Wrench,
  },
];

const LANG_EXTENSION_MAP: Record<string, string> = {
  typescript: 'ts',
  tsx: 'tsx',
  javascript: 'js',
  jsx: 'jsx',
  python: 'py',
  html: 'html',
  css: 'css',
  json: 'json',
  bash: 'sh',
  shell: 'sh',
  sql: 'sql',
  java: 'java',
  cpp: 'cpp',
  c: 'c',
  php: 'php',
  go: 'go',
  rust: 'rs',
  dart: 'dart',
  kotlin: 'kt',
  swift: 'swift',
  xml: 'xml',
  yaml: 'yml',
  markdown: 'md',
};

const CodeBlock: React.FC<{
  children: React.ReactNode;
  className?: string;
  onPreviewHtml?: (code: string) => void;
}> = ({ children, className, onPreviewHtml }) => {
  const [copied, setCopied] = useState(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const codeText = String(children).replace(/\n$/, '');
  const language = className ? className.replace('language-', '').toLowerCase() : 'text';

  if (!className && !codeText.includes('\n')) {
    return (
      <code className="bg-[#222630] text-cyan-300 px-1.5 py-0.5 rounded font-mono text-xs">
        {children}
      </code>
    );
  }

  const lines = codeText.split('\n');
  const isHtmlPreviewable =
    language === 'html' ||
    codeText.trim().startsWith('<!DOCTYPE html') ||
    codeText.trim().startsWith('<html');

  const handleCopy = () => {
    navigator.clipboard.writeText(codeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadCode = () => {
    const ext = LANG_EXTENSION_MAP[language] || 'txt';
    const blob = new Blob([codeText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trick-a4if-code.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-3.5 rounded-xl overflow-hidden border border-[#2e3442] bg-[#0a0b0e] shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#14171f] border-b border-[#252a36] text-xs text-gray-400">
        <div className="flex items-center gap-2">
          <span className="font-mono uppercase text-[11px] font-bold text-cyan-400">
            {language}
          </span>
          <span className="text-[10px] text-gray-500">({lines.length} lines)</span>
        </div>

        <div className="flex items-center gap-1.5">
          {isHtmlPreviewable && onPreviewHtml && (
            <button
              type="button"
              onClick={() => onPreviewHtml(codeText)}
              className="flex items-center gap-1 text-emerald-300 hover:text-emerald-200 transition py-1 px-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-medium"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Preview</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setWordWrap(!wordWrap)}
            title="Word Wrap চালু/বন্ধ"
            className={`p-1.5 rounded-lg transition ${
              wordWrap ? 'bg-cyan-500/20 text-cyan-300' : 'bg-[#1e222d] text-gray-400 hover:text-white'
            }`}
          >
            <WrapText className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadCode}
            title="ফাইল হিসেবে ডাউনলোড করুন"
            className="flex items-center gap-1 text-gray-300 hover:text-cyan-300 transition py-1 px-2 rounded-lg bg-[#1e222d] text-[11px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 text-gray-200 hover:text-cyan-300 transition py-1 px-2.5 rounded-lg bg-[#1e222d] border border-[#2d3343] text-[11px] font-medium"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          {lines.length > 15 && (
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              title={collapsed ? 'কোড খুলুন' : 'কোড ভাঁজ করুন'}
              className="p-1.5 rounded-lg bg-[#1e222d] text-gray-400 hover:text-white"
            >
              {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="max-h-[520px] overflow-auto">
          <table className="w-full border-collapse font-mono text-[12px] sm:text-[13px] leading-relaxed">
            <tbody>
              {lines.map((line, idx) => (
                <tr key={idx} className="hover:bg-[#141821]">
                  <td className="select-none text-right pr-3 pl-3 py-0.5 text-gray-600 border-r border-[#1c202b] w-10 align-top text-[11px]">
                    {idx + 1}
                  </td>
                  <td
                    className={`pl-3.5 pr-4 py-0.5 text-gray-100 ${
                      wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                    }`}
                  >
                    {line || ' '}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
  const [previewHtmlCode, setPreviewHtmlCode] = useState<string | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const recognitionRef = useRef<any>(null);

  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);

  const [pendingUserMsg, setPendingUserMsg] = useState<ChatMessage | null>(null);
  const [streamingText, setStreamingText] = useState<string>('');
  const [streamingMeta, setStreamingMeta] = useState<{ provider: string; model: string } | null>(
    null
  );
  const [liveSwitchNotice, setLiveSwitchNotice] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);

  const currentPipelineMode: AiPipelineMode = settings.pipelineMode || 'auto';

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUpRef.current = distanceFromBottom > 120;
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, sending, streamingText, pendingUserMsg]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (isScreenSharing && screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
      screenVideoRef.current.play().catch(() => {});
    }
  }, [isScreenSharing]);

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

  const handleToggleVoiceToText = () => {
    if (isListening) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      setIsListening(false);
      setInterimTranscript('');
      return;
    }

    const SpeechRecognitionAPI =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      setErrorBanner(
        'আপনার ব্রাউজারে Voice-to-Text সাপোর্ট করছে না। অনুগ্রহ করে Google Chrome বা Microsoft Edge ব্যবহার করুন।'
      );
      return;
    }

    setErrorBanner(null);
    const recognition = new SpeechRecognitionAPI();
    recognition.lang = 'bn-BD';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setIsListening(true);
      setInterimTranscript('');
    };

    recognition.onresult = (event: any) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalChunk += transcript + ' ';
        } else {
          interimChunk += transcript;
        }
      }
      if (finalChunk) {
        setInput((prev) => (prev ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()));
      }
      setInterimTranscript(interimChunk);
    };

    recognition.onerror = (event: any) => {
      if (event.error !== 'aborted') {
        setErrorBanner(`ভয়েস রিকগনিশন ত্রুটি (${event.error}): মাইক্রোফোন পারমিশন চেক করুন।`);
      }
      setIsListening(false);
      setInterimTranscript('');
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimTranscript('');
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleToggleScreenShare = async () => {
    if (isScreenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((track) => track.stop());
        screenStreamRef.current = null;
      }
      setIsScreenSharing(false);
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setErrorBanner('আপনার ডিভাইস বা ব্রাউজারে লাইভ স্ক্রিন শেয়ারিং API সাপোর্টেড নয়।');
      return;
    }

    try {
      setErrorBanner(null);
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always' } as any,
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          setIsScreenSharing(false);
          screenStreamRef.current = null;
        };
      }

      screenStreamRef.current = stream;
      setIsScreenSharing(true);
    } catch (err: any) {
      if (err.name !== 'NotAllowedError') {
        setErrorBanner('স্ক্রিন শেয়ার চালু করা যায়নি। পারমিশন চেক করুন।');
      }
    }
  };

  const captureLiveScreenFrame = (): MediaAttachment | null => {
    if (!isScreenSharing || !screenVideoRef.current) return null;
    const video = screenVideoRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) return null;

    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;

    return {
      name: `live-screen-${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.jpg`,
      mimeType: 'image/jpeg',
      size: Math.round((base64.length * 3) / 4),
      base64,
    };
  };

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

  const handleSend = async (
    e?: React.FormEvent,
    overridePrompt?: string,
    overrideMode?: AiPipelineMode
  ) => {
    if (e) e.preventDefault();
    if (sending || uploadingMedia) return;

    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      setInterimTranscript('');
    }

    const activeMode = overrideMode || currentPipelineMode;
    if (overrideMode && overrideMode !== currentPipelineMode) {
      onUpdateSettings({ pipelineMode: overrideMode }).catch(() => {});
    }

    const promptText = (overridePrompt !== undefined ? overridePrompt : input).trim();
    const liveScreenCapture = captureLiveScreenFrame();
    const effectiveAttachment = attachment || liveScreenCapture;

    if (!promptText && !effectiveAttachment) return;

    if (apiKeys.filter((k) => k.isActive && k.sleepReason !== 'exhausted-no-renew').length === 0) {
      setErrorBanner('চ্যাট শুরু করার আগে API ড্যাশবোর্ডে গিয়ে অন্তত একটি সক্রিয় API Key যুক্ত করুন।');
      return;
    }

    const finalUserText =
      promptText ||
      (liveScreenCapture
        ? 'আমার শেয়ার করা লাইভ স্ক্রিনটি দেখে সরাসরি সমাধান দাও।'
        : `ফাইলটি বিশ্লেষণ করো: ${effectiveAttachment?.name}`);

    userScrolledUpRef.current = false;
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
      ...(effectiveAttachment
        ? {
            attachment: {
              name: effectiveAttachment.name,
              mimeType: effectiveAttachment.mimeType,
            },
          }
        : {}),
    };

    setPendingUserMsg(userMessage);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const timeoutLimit = settings.fastMode ? 9000 : 20000;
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
      const requireVideoOrPdf = Boolean(
        effectiveAttachment && !effectiveAttachment.mimeType.startsWith('image/')
      );
      const { orderedKeys, didRotateByTime, sleptKeyId } = getOrderedCandidateKeys(
        apiKeys,
        settings,
        requireVideoOrPdf
      );

      if (orderedKeys.length === 0) {
        throw new Error(
          requireVideoOrPdf
            ? 'ভিডিও বা PDF বিশ্লেষণের জন্য ড্যাশবোর্ডে সক্রিয় ও Awake থাকা Gemini API Key প্রয়োজন।'
            : 'সবগুলো API Key বর্তমানে Sleep মোডে আছে বা ক্রেডিট শেষ। ড্যাশবোর্ড থেকে Wake করুন।'
        );
      }

      let candidateEntries = orderedKeys.map((k) => ({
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
      }));

      if (effectiveAttachment?.mimeType.startsWith('image/')) {
        const visionProviders = ['gemini', 'openai', 'openrouter', 'requesty', 'github'];
        candidateEntries.sort(
          (a, b) =>
            (visionProviders.includes(b.providerId) ? 1 : 0) -
            (visionProviders.includes(a.providerId) ? 1 : 0)
        );
      } else {
        candidateEntries = rankKeysForPipeline(candidateEntries, activeMode);
      }

      const contextSlice = settings.fastMode ? -4 : -8;
      const apiMessages = [...messages.slice(contextSlice), userMessage].map((m, idx, arr) => {
        const isLast = idx === arr.length - 1;
        return {
          role: m.role,
          content: m.content,
          ...(isLast && effectiveAttachment
            ? {
                mediaData: {
                  mimeType: effectiveAttachment.mimeType,
                  base64: effectiveAttachment.base64,
                  fileUri: effectiveAttachment.fileUri,
                },
              }
            : {}),
        };
      });

      const data = await streamChatWithAutoSwitch({
        messages: apiMessages,
        candidateKeys: candidateEntries,
        preferredModel: settings.selectedModel === 'auto' ? undefined : settings.selectedModel,
        systemPrompt: settings.systemPrompt,
        pipelineMode: activeMode,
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
            setLiveSwitchNotice(`⚡ ইনস্ট্যান্ট সুইচ (${reason}): ${fromProv} ➔ ${toProv} (${toMod})`);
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
          pipelineMode: activeMode,
        },
      };

      const primarySleptId =
        sleptKeyId || (data.sleptKeyIds && data.sleptKeyIds.length > 0 ? data.sleptKeyIds[0] : null);

      setSending(false);
      setPendingUserMsg(null);
      setStreamingText('');
      setStreamingMeta(null);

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
              pipelineMode: activeMode,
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
            'কানেকশন ধীর হওয়ায় রিকোয়েস্ট রিসেট করা হয়েছে। আবার সেন্ড করুন—পরের ফাস্ট স্লট থেকে ইনস্ট্যান্ট উত্তর আসবে।'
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
      {previewHtmlCode && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-6">
          <div className="bg-[#16181d] border border-cyan-500/40 rounded-2xl w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#12141a] border-b border-[#222630] flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Play className="w-4 h-4 text-emerald-400" />
                <span>TRICK A4IF Live Code Preview</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewHtmlCode(null)}
                className="p-1.5 rounded-lg bg-[#222630] text-gray-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              title="TRICK A4IF Live Preview"
              srcDoc={previewHtmlCode}
              sandbox="allow-scripts"
              className="flex-1 w-full bg-white"
            />
          </div>
        </div>
      )}

      <div className="border-b border-[#222630] px-3 sm:px-5 py-2 bg-[#12141a] shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <select
              value={settings.selectedModel}
              onChange={(e) => onUpdateSettings({ selectedModel: e.target.value })}
              className="bg-[#1a1d24] border border-[#2e323d] text-white text-xs sm:text-sm rounded-xl px-2.5 sm:px-3 py-1.5 focus:outline-none focus:border-cyan-500 w-full max-w-[190px] sm:max-w-xs truncate"
            >
              <option value="auto">⚡ TRICK A4IF Auto Router</option>
              {allAvailableModels.map((modelName) => (
                <option key={modelName} value={modelName}>
                  {modelName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => onUpdateSettings({ fastMode: !settings.fastMode })}
              title="Instant Mode: সর্বনিম্ন টোকেন ও আল্ট্রা-ফাস্ট রেসপন্স"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1 border transition shrink-0 ${
                settings.fastMode
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#1a1d24] border-[#2e323d] text-gray-400 hover:text-white'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {settings.fastMode ? 'Instant: ON' : 'Instant: OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleToggleScreenShare}
              title="লাইভ স্ক্রিন শেয়ার করুন (AI আপনার স্ক্রিন দেখে সমাধান দেবে)"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition shrink-0 ${
                isScreenSharing
                  ? 'bg-purple-600/25 border-purple-400/50 text-purple-200 animate-pulse'
                  : 'bg-[#1a1d24] border-[#2e323d] text-gray-300 hover:text-purple-300'
              }`}
            >
              {isScreenSharing ? (
                <>
                  <MonitorOff className="w-3.5 h-3.5 text-purple-300" />
                  <span>Stop Share</span>
                </>
              ) : (
                <>
                  <Monitor className="w-3.5 h-3.5 text-purple-400" />
                  <span className="hidden sm:inline">Screen Share</span>
                </>
              )}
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

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {PIPELINE_MODES.map((m) => {
            const Icon = m.icon;
            const active = currentPipelineMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdateSettings({ pipelineMode: m.id })}
                title={m.desc}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1.5 border transition shrink-0 ${
                  active
                    ? 'bg-cyan-600/25 border-cyan-400/50 text-cyan-200'
                    : 'bg-[#16181d] border-[#262932] text-gray-400 hover:text-gray-200'
                }`}
              >
                <Icon className="w-3 h-3 text-cyan-400" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {isScreenSharing && (
        <div className="bg-purple-950/30 border-b border-purple-500/30 px-3 sm:px-5 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <video
              ref={screenVideoRef}
              muted
              playsInline
              className="w-24 h-14 object-cover rounded-lg border border-purple-400/40 bg-black shrink-0"
            />
            <div className="text-xs min-w-0">
              <div className="text-purple-200 font-semibold flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                লাইভ স্ক্রিন শেয়ার চালু আছে
              </div>
              <p className="text-[11px] text-purple-300/80 truncate">
                আপনি মেসেজ পাঠালেই TRICK A4IF বর্তমান স্ক্রিনের ফ্রেম দেখে ইনস্ট্যান্ট সমাধান দেবে।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleScreenShare}
            className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-medium shrink-0"
          >
            বন্ধ করুন
          </button>
        </div>
      )}

      {liveSwitchNotice && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-center text-xs text-amber-300 flex items-center justify-center gap-2">
          <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
          <span>{liveSwitchNotice}</span>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3 sm:px-5 py-5"
      >
        <div className="max-w-4xl mx-auto space-y-5">
          {displayMessages.length === 0 && !sending ? (
            <div className="text-center py-8 sm:py-12 space-y-5 px-2">
              <img
                src="/logo.png"
                alt="TRICK A4IF Cyber Team"
                className="w-20 h-20 rounded-2xl object-cover mx-auto border border-cyan-400/40 shadow-xl shadow-cyan-500/20"
              />
              <div>
                <span className="text-[11px] uppercase tracking-widest text-cyan-400 font-semibold">
                  TRICK A4IF CYBER TEAM • PRO CODING & AI STUDIO
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
                  আমি <span className="text-cyan-400">TRICK A4IF</span> — বলুন কী তৈরি করবো?
                </h1>
                <p className="text-xs sm:text-sm text-gray-400 max-w-lg mx-auto mt-2">
                  ভয়েস কমান্ড, লাইভ স্ক্রিন শেয়ারিং এবং Planner → Coder → Bug Finder → Debugger পাইপলাইনে জিরো-প্লেসহোল্ডার প্রোডাকশন কোড পান।
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-2xl mx-auto pt-2 text-left">
                {PIPELINE_MODES.slice(1).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ pipelineMode: item.id })}
                      className={`p-3.5 rounded-2xl border transition space-y-1 ${
                        currentPipelineMode === item.id
                          ? 'bg-cyan-500/10 border-cyan-500/40'
                          : 'bg-[#16181d] hover:bg-[#1d2027] border-[#262932]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                          <Icon className="w-4 h-4 text-cyan-400" />
                          {item.label}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-[#0d0e11] text-cyan-300 font-mono">
                          {item.badge}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-400">{item.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {displayMessages.map((msg, index) => {
                const isLastAssistantMsg =
                  msg.role === 'assistant' && index === displayMessages.length - 1 && !sending;

                return (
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
                      className={`${
                        msg.role === 'user'
                          ? 'max-w-[88%] sm:max-w-[78%] bg-[#1e2430] border border-cyan-500/20 text-white'
                          : 'w-full max-w-[94%] sm:max-w-[92%] bg-[#16181d] border border-[#262932] text-[#e3e3e3]'
                      } rounded-2xl px-3.5 sm:px-4 py-3 text-xs sm:text-sm leading-relaxed`}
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
                                <CodeBlock
                                  className={className}
                                  onPreviewHtml={(html) => setPreviewHtmlCode(html)}
                                >
                                  {children}
                                </CodeBlock>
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

                      {isLastAssistantMsg && (
                        <div className="mt-3 pt-2.5 border-t border-[#222630] flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-gray-500 mr-1">Next Step:</span>
                          <button
                            type="button"
                            onClick={() =>
                              handleSend(
                                undefined,
                                'উপরের প্ল্যান অনুযায়ী সম্পূর্ণ, লেটেস্ট ও জিরো-প্লেসহোল্ডার প্রোডাকশন কোড লিখে দাও।',
                                'coder'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[11px] font-medium flex items-center gap-1 transition"
                          >
                            <Code2 className="w-3 h-3" /> 2. Write Code
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleSend(
                                undefined,
                                'উপরের কোডটি ভালোভাবে অডিট করে এর ভেতরের সব সমস্যা, বাগ বা এরর খুঁজে বের করো।',
                                'auditor'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] font-medium flex items-center gap-1 transition"
                          >
                            <Bug className="w-3 h-3" /> 3. Find Bugs
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleSend(
                                undefined,
                                'সব বাগ ও সমস্যা ডিবাগ করে ফাইনাল ফিক্সড কোডটি লিখে দাও।',
                                'debugger'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium flex items-center gap-1 transition"
                          >
                            <Wrench className="w-3 h-3" /> 4. Auto-Debug
                          </button>
                        </div>
                      )}

                      {msg.meta && (
                        <div className="mt-2.5 pt-2 border-t border-[#222630] flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-cyan-400 font-semibold">TRICK A4IF</span>
                            <span>•</span>
                            <span className="text-gray-300">{msg.meta.provider}</span>
                            <span>•</span>
                            <span className="font-mono truncate max-w-[130px] sm:max-w-none">
                              {msg.meta.model}
                            </span>
                            <span>•</span>
                            <span>{msg.meta.tokens.toLocaleString()} tok</span>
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
                );
              })}

              {sending && (
                <div className="flex gap-2.5 sm:gap-3.5 justify-start">
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-1">
                    <Bot className="w-4 h-4 text-cyan-400 animate-pulse" />
                  </div>
                  <div className="w-full max-w-[94%] sm:max-w-[92%] rounded-2xl px-3.5 sm:px-4 py-3 text-xs sm:text-sm leading-relaxed bg-[#16181d] border border-cyan-500/30 text-[#e3e3e3]">
                    {streamingText ? (
                      <div className="space-y-2 break-words overflow-hidden">
                        <ReactMarkdown
                          components={{
                            code: ({ className, children }) => (
                              <CodeBlock
                                className={className}
                                onPreviewHtml={(html) => setPreviewHtmlCode(html)}
                              >
                                {children}
                              </CodeBlock>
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
                            <span>TRICK A4IF লিখছে ({streamingMeta.model})...</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-cyan-400">
                        <Zap className="w-4 h-4 animate-bounce" />
                        <span>TRICK A4IF ইনস্ট্যান্ট উত্তর তৈরি করছে...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {errorBanner && (
        <div className="max-w-4xl mx-auto w-full px-3 sm:px-5 mb-2">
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
        <div className="max-w-4xl mx-auto">
          {isListening && (
            <div className="mb-2 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 truncate">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />
                <span>
                  ভয়েস শুনছি...{' '}
                  {interimTranscript && <em className="text-white">"{interimTranscript}"</em>}
                </span>
              </span>
              <button
                type="button"
                onClick={handleToggleVoiceToText}
                className="text-[11px] underline text-rose-300 shrink-0"
              >
                থামান
              </button>
            </div>
          )}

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
            className="bg-[#16181d] border border-[#2e323d] focus-within:border-cyan-500/60 rounded-2xl p-1.5 sm:p-2 flex items-end gap-1 sm:gap-1.5 transition"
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
              className="p-2 rounded-xl text-gray-400 hover:text-cyan-300 hover:bg-[#222630] transition disabled:opacity-40 shrink-0"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              disabled={uploadingMedia || sending}
              title="ভিডিও আপলোড"
              className="p-2 rounded-xl text-gray-400 hover:text-purple-400 hover:bg-[#222630] transition disabled:opacity-40 shrink-0"
            >
              <Video className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleToggleVoiceToText}
              disabled={sending}
              title={isListening ? 'ভয়েস টাইপিং বন্ধ করুন' : 'ভয়েসে বলুন (Voice-to-Text)'}
              className={`p-2 rounded-xl transition shrink-0 ${
                isListening
                  ? 'bg-rose-600 text-white animate-pulse'
                  : 'text-gray-400 hover:text-emerald-300 hover:bg-[#222630]'
              }`}
            >
              {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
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
              placeholder={
                isScreenSharing
                  ? 'স্ক্রিন শেয়ার চালু আছে — প্রশ্ন লিখুন বা সেন্ড চাপুন...'
                  : 'TRICK A4IF-কে লিখুন বা মাইকে বলুন...'
              }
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
                disabled={(!input.trim() && !attachment && !isScreenSharing) || uploadingMedia}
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
