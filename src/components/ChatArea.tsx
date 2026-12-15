import React, { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Send,
  Paperclip,
  Video,
  X,
  Bot,
  User,
  AlertTriangle,
  FileText,
  ArrowRightLeft,
  Copy,
  Check,
  Code2,
  Zap,
  Square,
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
  ArrowDown,
  Sparkles,
  ShieldCheck,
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
import { KeyFailureInfo, streamChatWithAutoSwitch } from '../utils/aiRouter';
import {
  AgentProgressUpdate,
  executeAutonomousPlanAgent,
  parseFilePlanFromText,
} from '../utils/autonomousAgent';
import {
  buildLiveBackendDiagnosticContext,
  initGlobalErrorCapture,
  recordRuntimeIssue,
} from '../utils/systemDiagnostics';
import {
  copyTextSafe,
  downloadTextFileSafe,
  validateSelectedFile,
  normalizeStreamingMarkdown,
  extractErrorMessage,
} from '../utils/browserHelpers';
import { useVoiceRecognition } from '../hooks/useVoiceRecognition';
import { useScreenCapture } from '../hooks/useScreenCapture';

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
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'auto', label: 'Auto', icon: Zap },
  { id: 'planner', label: 'Planner', icon: Layers },
  { id: 'coder', label: 'Coder', icon: Code2 },
  { id: 'auditor', label: 'Bug Finder', icon: Bug },
  { id: 'debugger', label: 'Debugger', icon: Wrench },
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
  onNotifyError?: (msg: string) => void;
}> = ({ children, className, onPreviewHtml, onNotifyError }) => {
  const [copied, setCopied] = useState(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const codeText = String(children).replace(/\n$/, '');
  const language = className ? className.replace('language-', '').toLowerCase() : 'code';

  if (!className && !codeText.includes('\n')) {
    return (
      <code className="bg-[#222630] text-cyan-300 px-1.5 py-0.5 rounded font-mono text-xs">
        {children}
      </code>
    );
  }

  const lines = codeText.split('\n');
  const trimmedCode = codeText.trim();
  const isHtmlPreviewable =
    language === 'html' ||
    trimmedCode.startsWith('<!DOCTYPE html') ||
    trimmedCode.startsWith('<html');

  const handleCopy = async () => {
    const success = await copyTextSafe(codeText);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      onNotifyError?.('ক্লিপবোর্ডে কপি করা যায়নি।');
    }
  };

  const handleDownloadCode = () => {
    const ext = LANG_EXTENSION_MAP[language] || 'txt';
    const success = downloadTextFileSafe(codeText, `code.${ext}`);
    if (!success) {
      onNotifyError?.('ফাইল ডাউনলোড করা যায়নি।');
    }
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
            title="Word Wrap"
            className={`p-1.5 rounded-lg transition ${
              wordWrap
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'bg-[#1e222d] text-gray-400 hover:text-white'
            }`}
          >
            <WrapText className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadCode}
            title="Save File"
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
              className="p-1.5 rounded-lg bg-[#1e222d] text-gray-400 hover:text-white"
            >
              {collapsed ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="max-h-[560px] overflow-auto">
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
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const [pendingUserMsg, setPendingUserMsg] = useState<ChatMessage | null>(null);
  const [streamingText, setStreamingText] = useState<string>('');
  const [liveSwitchNotice, setLiveSwitchNotice] = useState<string | null>(null);
  const [agentProgress, setAgentProgress] = useState<AgentProgressUpdate | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);
  const isMountedRef = useRef(true);

  const currentPipelineMode: AiPipelineMode = settings.pipelineMode || 'auto';
  const activeModeIndex = Math.max(
    0,
    PIPELINE_MODES.findIndex((m) => m.id === currentPipelineMode)
  );

  useEffect(() => {
    isMountedRef.current = true;
    initGlobalErrorCapture();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleAppendVoiceText = useCallback((finalChunk: string) => {
    setInput((prev) => {
      const base = prev.trim();
      if (!base) return finalChunk;
      if (base.endsWith(finalChunk)) return base;
      return `${base} ${finalChunk}`;
    });
  }, []);

  const handleReportError = useCallback((msg: string) => {
    if (isMountedRef.current) {
      setErrorBanner(msg);
    }
  }, []);

  const voice = useVoiceRecognition({
    onFinalTranscript: handleAppendVoiceText,
    onError: handleReportError,
  });

  const screen = useScreenCapture(handleReportError);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const scrollToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    userScrolledUpRef.current = false;
    setShowScrollBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isUp = distanceFromBottom > 140;
    userScrolledUpRef.current = isUp;
    setShowScrollBottom(isUp);
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, sending, streamingText, pendingUserMsg, agentProgress]);

  const now = Date.now();
  const readyKeys = apiKeys.filter(
    (k) =>
      k.isActive &&
      k.sleepReason !== 'exhausted-no-renew' &&
      (!k.cooldownUntil || k.cooldownUntil <= now)
  );
  const activeSlot = readyKeys.find((k) => k.id === settings.activeKeyId) || readyKeys[0] || null;
  const standbyOrSleepCount = Math.max(0, apiKeys.length - (activeSlot ? 1 : 0));
  const allAvailableModels = Array.from(new Set(readyKeys.flatMap((k) => k.models)));

  const handleSelectPipelineMode = async (newMode: AiPipelineMode) => {
    if (sending) return;
    const { nextActiveKeyId } = getOrderedCandidateKeys(apiKeys, settings, false, newMode);
    await onUpdateSettings({
      pipelineMode: newMode,
      ...(nextActiveKeyId ? { activeKeyId: nextActiveKeyId } : {}),
    });
  };

  const handleCopyFullMessage = async (id: string, text: string) => {
    const success = await copyTextSafe(text);
    if (success) {
      setCopiedMsgId(id);
      setTimeout(() => {
        if (isMountedRef.current) setCopiedMsgId(null);
      }, 2000);
    } else {
      setErrorBanner('ক্লিপবোর্ডে কপি করা যায়নি। আবার চেষ্টা করুন।');
    }
  };

  const handleStopGenerating = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const handleApprovePlanAndRunAgent = async (planMessageContent: string) => {
    if (sending || uploadingMedia) return;
    if (readyKeys.length === 0) {
      setErrorBanner('অটোনোমাস এজেন্ট চালানোর জন্য ড্যাশবোর্ডে অন্তত একটি সক্রিয় API Key যুক্ত করুন।');
      return;
    }

    const plannedFiles = parseFilePlanFromText(planMessageContent);
    if (plannedFiles.length === 0) {
      setErrorBanner('এই উত্তরে [FILE_PLAN] ফাইল তালিকা পাওয়া যায়নি। আগে Planner মোডে প্ল্যান তৈরি করুন।');
      return;
    }

    const lastUserPrompt =
      [...messages].reverse().find((m) => m.role === 'user')?.content ||
      'Build the approved project plan cleanly.';

    userScrolledUpRef.current = false;
    setErrorBanner(null);
    setSending(true);
    setStreamingText('');

    const approveUserMsg: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: `প্ল্যান অনুমোদন দিলাম (${plannedFiles.length}টি ফাইল)। অটোনোমাস এজেন্ট শুরু করো।`,
      timestamp: Date.now(),
    };
    setPendingUserMsg(approveUserMsg);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const toKeyEntry = (k: ApiKeyRecord) => ({
        id: k.id,
        apiKey: k.apiKey,
        providerId: k.providerId,
        providerName: k.providerName,
        ...(k.customBaseUrl !== undefined ? { customBaseUrl: k.customBaseUrl } : {}),
        models: k.models,
        supportsMedia: k.supportsMedia,
        lastRotatedAt: k.lastRotatedAt,
        addedAt: k.addedAt,
        isRenewable: k.isRenewable,
        resetIntervalHours: k.resetIntervalHours,
      });

      const coderKeys = getOrderedCandidateKeys(apiKeys, settings, false, 'coder').orderedKeys.map(
        toKeyEntry
      );
      const auditorKeys = getOrderedCandidateKeys(
        apiKeys,
        settings,
        false,
        'auditor'
      ).orderedKeys.map(toKeyEntry);
      const debuggerKeys = getOrderedCandidateKeys(
        apiKeys,
        settings,
        false,
        'debugger'
      ).orderedKeys.map(toKeyEntry);

      const liveDiagnostics = buildLiveBackendDiagnosticContext(apiKeys, settings);

      const agentResult = await executeAutonomousPlanAgent({
        approvedPlanText: planMessageContent,
        originalUserGoal: lastUserPrompt,
        coderKeys,
        auditorKeys,
        debuggerKeys,
        diagnosticContext: liveDiagnostics,
        signal: controller.signal,
        onProgress: (prog) => {
          if (isMountedRef.current) {
            setAgentProgress(prog);
          }
        },
      });

      const formattedFilesOutput = agentResult.completedFiles
        .map(
          (f, idx) =>
            `### ${idx + 1}. \`${f.filePath}\` ${
              f.hadBugs ? '(Bug Audited & Debugged ✓)' : '(Verified Clean ✓)'
            }\n\`\`\`${f.language}\n${f.code}\n\`\`\``
        )
        .join('\n\n---\n\n');

      const summaryHeader = `**Autonomous Agent সম্পন্ন হয়েছে (${agentResult.completedFiles.length}/${plannedFiles.length} ফাইল ভেরিফাইড)**\n\n`;

      const assistantMsg: ChatMessage = {
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        content: summaryHeader + formattedFilesOutput,
        timestamp: Date.now(),
        meta: {
          provider: `${agentResult.lastUsedProvider} (Auto-Agent)`,
          model: agentResult.lastUsedModel,
          tokens: agentResult.totalUsage.totalTokens,
          autoSwitched: true,
          pipelineMode: 'coder',
        },
      };

      if (isMountedRef.current) {
        setSending(false);
        setPendingUserMsg(null);
        setAgentProgress(null);
      }

      await onSendMessageComplete(
        approveUserMsg,
        assistantMsg,
        agentResult.lastUsedKeyId,
        agentResult.totalUsage,
        false,
        null,
        []
      );
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setSending(false);
        setPendingUserMsg(null);
        setAgentProgress(null);
        if (!(err instanceof Error && err.name === 'AbortError')) {
          setErrorBanner(extractErrorMessage(err, 'অটোনোমাস এজেন্ট চলাকালীন ত্রুটি হয়েছে।'));
        }
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleFileSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
    fallbackCategory: 'document' | 'video'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const expectedCategory =
      file.type.startsWith('video/') || fallbackCategory === 'video' ? 'video' : 'document';

    const validationError = validateSelectedFile(file, expectedCategory);
    if (validationError) {
      setErrorBanner(validationError);
      e.target.value = '';
      return;
    }

    e.target.value = '';
    setUploadingMedia(true);
    setErrorBanner(null);

    try {
      const geminiKeyObj = readyKeys.find((k) => k.providerId === 'gemini');
      const prepared = await prepareMediaForChat(file, geminiKeyObj?.apiKey);
      if (isMountedRef.current) {
        setAttachment(prepared);
      }
    } catch (err: unknown) {
      const msg = extractErrorMessage(err, 'ফাইল প্রসেস করা যায়নি।');
      recordRuntimeIssue('MediaUpload', msg);
      if (isMountedRef.current) setErrorBanner(msg);
    } finally {
      if (isMountedRef.current) setUploadingMedia(false);
    }
  };

  const handleSend = async (
    e?: React.FormEvent,
    overridePrompt?: string,
    overrideMode?: AiPipelineMode
  ) => {
    if (e) e.preventDefault();
    if (sending || uploadingMedia) return;

    if (voice.isListening) {
      voice.stopListening();
    }

    const activeMode = overrideMode || currentPipelineMode;
    const effectiveSettings: AppSettings = {
      ...settings,
      pipelineMode: activeMode,
    };

    if (overrideMode && overrideMode !== currentPipelineMode) {
      onUpdateSettings({ pipelineMode: overrideMode }).catch(() => {});
    }

    const promptText = (overridePrompt !== undefined ? overridePrompt : input).trim();

    if (screen.isScreenSharing && !screen.isFrameReady) {
      setErrorBanner('স্ক্রিন শেয়ার ফ্রেম লোড হচ্ছে, ১ সেকেন্ড অপেক্ষা করে আবার পাঠান।');
      return;
    }

    const liveScreenCapture = screen.captureFrame();
    const effectiveAttachment = attachment || liveScreenCapture;

    if (!promptText && !effectiveAttachment) return;

    if (readyKeys.length === 0) {
      setErrorBanner('API ড্যাশবোর্ডে অন্তত একটি সক্রিয় API Key যুক্ত করুন।');
      return;
    }

    const finalUserText =
      promptText ||
      (liveScreenCapture
        ? 'শেয়ার করা স্ক্রিনটি বিশ্লেষণ করে সমাধান দাও।'
        : `ফাইলটি বিশ্লেষণ করো: ${effectiveAttachment?.name}`);

    userScrolledUpRef.current = false;
    setShowScrollBottom(false);
    setInput('');
    setAttachment(null);
    setErrorBanner(null);
    setLiveSwitchNotice(null);
    setSending(true);
    setStreamingText('');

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

    let latestStreamedText = '';
    let latestProvider = '';
    let latestModel = '';

    try {
      const requireVideoOrPdf = Boolean(
        effectiveAttachment && !effectiveAttachment.mimeType.startsWith('image/')
      );

      const { orderedKeys, didRotateByTime, sleptKeyId } = getOrderedCandidateKeys(
        apiKeys,
        effectiveSettings,
        requireVideoOrPdf,
        activeMode
      );

      if (orderedKeys.length === 0) {
        throw new Error(
          requireVideoOrPdf
            ? 'ভিডিও বা PDF-এর জন্য ড্যাশবোর্ডে সক্রিয় Gemini API Key প্রয়োজন।'
            : 'সবগুলো API Key বর্তমানে Sleep মোডে আছে। ড্যাশবোর্ড থেকে একটি Wake করুন।'
        );
      }

      const candidateEntries = orderedKeys.map((k) => ({
        id: k.id,
        apiKey: k.apiKey,
        providerId: k.providerId,
        providerName: k.providerName,
        ...(k.customBaseUrl !== undefined ? { customBaseUrl: k.customBaseUrl } : {}),
        models: k.models,
        supportsMedia: k.supportsMedia,
        lastRotatedAt: k.lastRotatedAt,
        addedAt: k.addedAt,
        isRenewable: k.isRenewable,
        resetIntervalHours: k.resetIntervalHours,
      }));

      const liveDiagnostics = buildLiveBackendDiagnosticContext(apiKeys, effectiveSettings);

      const contextSlice = effectiveSettings.fastMode ? -8 : -16;
      const apiMessages = [...messages.slice(contextSlice), userMessage].map((m, idx, arr) => {
        const isLast = idx === arr.length - 1;
        return {
          role: m.role,
          content: m.content,
          ...(isLast && effectiveAttachment
            ? {
                mediaData: {
                  mimeType: effectiveAttachment.mimeType,
                  ...(effectiveAttachment.base64 !== undefined
                    ? { base64: effectiveAttachment.base64 }
                    : {}),
                  ...(effectiveAttachment.fileUri !== undefined
                    ? { fileUri: effectiveAttachment.fileUri }
                    : {}),
                },
              }
            : {}),
        };
      });

      const data = await streamChatWithAutoSwitch({
        messages: apiMessages,
        candidateKeys: candidateEntries,
        preferredModel:
          effectiveSettings.selectedModel === 'auto' ? undefined : effectiveSettings.selectedModel,
        systemPrompt: effectiveSettings.systemPrompt,
        diagnosticContext: liveDiagnostics,
        pipelineMode: activeMode,
        autoRotationEnabled: effectiveSettings.autoRotation1Hr,
        runDurationMinutes: effectiveSettings.runDurationMinutes || 90,
        callbacks: {
          signal: controller.signal,
          onChunk: (fullText, provider, model) => {
            latestStreamedText = fullText;
            latestProvider = provider;
            latestModel = model;
            if (isMountedRef.current) {
              setStreamingText(fullText);
            }
          },
          onSwitch: (fromProv, toProv, toMod, reason) => {
            if (isMountedRef.current) {
              setLiveSwitchNotice(`স্লট পরিবর্তন (${reason}): ${fromProv} ➔ ${toProv} (${toMod})`);
            }
          },
        },
      });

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

      const firstFailureId =
        data.sleptKeyIds && data.sleptKeyIds[0] ? data.sleptKeyIds[0] : null;
      const primarySleptId: string | null = sleptKeyId ?? firstFailureId;

      if (isMountedRef.current) {
        setSending(false);
        setPendingUserMsg(null);
        setStreamingText('');
      }

      await onSendMessageComplete(
        userMessage,
        assistantMessage,
        data.usedKeyId,
        data.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        didRotateByTime || Boolean(data.sleptKeyIds?.length),
        primarySleptId,
        data.failures || []
      );
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';

      if (isMountedRef.current) {
        setSending(false);
        setPendingUserMsg(null);
        setStreamingText('');
      }

      if (isAbort) {
        if (latestStreamedText.trim().length > 0) {
          const stoppedAssistantMsg: ChatMessage = {
            id: `msg_${Date.now()}_a`,
            role: 'assistant',
            content: latestStreamedText,
            timestamp: Date.now(),
            meta: {
              provider: latestProvider || 'TRICK A4IF',
              model: latestModel || 'stream',
              tokens: Math.ceil(latestStreamedText.length / 4),
              autoSwitched: false,
              pipelineMode: activeMode,
            },
          };
          const fallbackKeyId = activeSlot?.id || apiKeys[0]?.id || '';
          await onSendMessageComplete(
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
          );
        } else if (isMountedRef.current) {
          setInput(promptText);
        }
      } else {
        const msg = extractErrorMessage(err, 'সমস্যা হয়েছে, আবার চেষ্টা করুন।');
        recordRuntimeIssue('ChatRequest', msg);
        const failures =
          err && typeof err === 'object' && 'failures' in err
            ? (err as { failures?: KeyFailureInfo[] }).failures
            : undefined;
        if (failures && failures.length > 0) {
          await onMarkKeysCooldown(failures);
        }
        if (isMountedRef.current) {
          setErrorBanner(msg);
          setInput(promptText);
        }
      }
    } finally {
      if (isMountedRef.current) {
        setSending(false);
      }
      abortControllerRef.current = null;
    }
  };

  const displayMessages = pendingUserMsg ? [...messages, pendingUserMsg] : messages;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#0d0e11] relative">
      {previewHtmlCode && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-6">
          <div className="bg-[#16181d] border border-cyan-500/40 rounded-2xl w-full max-w-6xl h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#12141a] border-b border-[#222630] flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Play className="w-4 h-4 text-emerald-400" />
                <span>Live Preview</span>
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
              title="Live Preview"
              srcDoc={previewHtmlCode}
              sandbox="allow-scripts"
              className="flex-1 w-full bg-white"
            />
          </div>
        </div>
      )}

      <div className="border-b border-[#1e222b] px-4 sm:px-6 py-2.5 bg-[#0f1116] shrink-0">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <select
              value={settings.selectedModel}
              disabled={sending}
              onChange={(e) => onUpdateSettings({ selectedModel: e.target.value })}
              className="bg-[#171a21] hover:bg-[#1d212a] disabled:opacity-50 border border-[#2a2f3c] text-white text-xs sm:text-sm rounded-full px-3.5 py-1.5 focus:outline-none focus:border-cyan-500 max-w-[175px] sm:max-w-[230px] truncate transition cursor-pointer"
            >
              <option value="auto">Auto Router</option>
              {allAvailableModels.map((modelName) => (
                <option key={modelName} value={modelName}>
                  {modelName}
                </option>
              ))}
            </select>

            <label
              className={`inline-flex items-center gap-2 select-none px-2.5 py-1 rounded-full bg-[#171a21] border border-[#2a2f3c] ${
                sending ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                disabled={sending}
                checked={settings.fastMode}
                onChange={(e) => onUpdateSettings({ fastMode: e.target.checked })}
                className="sr-only peer"
              />
              <div className="relative w-8 h-4 bg-[#2a2f3c] rounded-full peer peer-checked:bg-cyan-500 transition-colors duration-300 ease-out after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-transform after:duration-300 after:ease-out peer-checked:after:translate-x-4" />
              <span className="text-[11px] font-medium text-gray-300">Fast</span>
            </label>

            <button
              type="button"
              disabled={sending}
              onClick={screen.toggleScreenShare}
              className={`px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 border transition-all duration-200 disabled:opacity-50 ${
                screen.isScreenSharing
                  ? 'bg-purple-600/25 border-purple-400/50 text-purple-200'
                  : 'bg-[#171a21] border-[#2a2f3c] text-gray-300 hover:border-purple-400/40'
              }`}
            >
              {screen.isScreenSharing ? (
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

          <div className="relative inline-grid grid-cols-5 items-center bg-[#161920] p-1 rounded-full border border-[#262b36] w-full sm:w-auto">
            <div
              className="absolute top-1 bottom-1 left-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 transition-transform duration-300 ease-out pointer-events-none"
              style={{
                width: 'calc((100% - 8px) / 5)',
                transform: `translateX(${activeModeIndex * 100}%)`,
              }}
            />
            {PIPELINE_MODES.map((m) => {
              const Icon = m.icon;
              const active = currentPipelineMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSelectPipelineMode(m.id)}
                  className={`relative z-10 px-2 sm:px-3 py-1 rounded-full text-[10px] sm:text-[11px] font-medium flex items-center justify-center gap-1 transition-colors duration-200 whitespace-nowrap disabled:opacity-60 ${
                    active ? 'text-cyan-200' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          <div className="hidden lg:flex items-center gap-2 text-xs text-gray-400 shrink-0">
            <span
              className={`w-2 h-2 rounded-full ${
                activeSlot ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span>
              Active:{' '}
              <strong className="text-gray-200">
                {activeSlot ? activeSlot.providerName : 'None'}
              </strong>{' '}
              ({standbyOrSleepCount} Sleep)
            </span>
          </div>
        </div>
      </div>

      {screen.isScreenSharing && (
        <div className="bg-purple-950/25 border-b border-purple-500/30 px-4 py-1.5 flex items-center justify-between gap-3">
          <div className="max-w-5xl mx-auto w-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <video
                ref={screen.videoRef}
                muted
                playsInline
                className="w-20 h-12 sm:w-28 sm:h-16 object-cover rounded-lg border border-purple-400/40 bg-black shrink-0"
              />
              <div className="text-xs min-w-0">
                <div className="text-purple-200 font-semibold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                  {screen.isFrameReady ? 'লাইভ স্ক্রিন শেয়ার রেডি' : 'ফ্রেম লোড হচ্ছে...'}
                </div>
                <p className="text-[11px] text-purple-300/80 truncate hidden sm:block">
                  মেসেজ পাঠালেই বর্তমান স্ক্রিন দেখে সমাধান দেওয়া হবে।
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={screen.stopScreenShare}
              className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-medium shrink-0"
            >
              বন্ধ করুন
            </button>
          </div>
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
        className="flex-1 overflow-y-auto px-4 sm:px-8 py-6"
      >
        <div className="max-w-5xl mx-auto space-y-6">
          {displayMessages.length === 0 && !sending ? (
            <div className="flex flex-col items-center justify-center min-h-[55vh] text-center space-y-4">
              <img
                src="/logo.png"
                alt="Logo"
                className="w-20 h-20 rounded-2xl object-cover border border-cyan-400/30 shadow-xl shadow-cyan-500/10"
              />
              <h1 className="text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                আজ কী তৈরি বা সমাধান করবো?
              </h1>
              <p className="text-xs sm:text-sm text-gray-400 max-w-md">
                প্রশ্ন লিখুন, ভয়েসে বলুন, অথবা Planner মোডে মাস্টার প্রম্পট দিলে বাংলায় ডায়াগ্রাম, টোকেন হিসাব ও ঝুঁকি যাচাই করে অটোনোমাস এজেন্ট কোড লিখবে।
              </p>
            </div>
          ) : (
            <>
              {displayMessages.map((msg, index) => {
                const isLastAssistantMsg =
                  msg.role === 'assistant' && index === displayMessages.length - 1 && !sending;
                const detectedPlanFiles =
                  msg.role === 'assistant' ? parseFilePlanFromText(msg.content) : [];
                const hasApprovablePlan = isLastAssistantMsg && detectedPlanFiles.length > 0;

                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 sm:gap-4 ${
                      msg.role === 'user' ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {msg.role === 'assistant' && (
                      <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-1">
                        <Bot className="w-4 h-4 text-cyan-400" />
                      </div>
                    )}

                    <div
                      className={`${
                        msg.role === 'user'
                          ? 'max-w-[85%] sm:max-w-[75%] bg-[#1d222d] border border-cyan-500/20 text-white'
                          : 'w-full max-w-[95%] bg-[#14171d] border border-[#242833] text-[#e6e6e6]'
                      } rounded-2xl px-4 sm:px-5 py-3.5 text-sm leading-relaxed`}
                    >
                      {msg.attachment && (
                        <div className="mb-2.5 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0d0e11] border border-[#2e323d] text-xs text-cyan-300">
                          <FileText className="w-3.5 h-3.5" />
                          <span className="truncate max-w-[220px]">{msg.attachment.name}</span>
                        </div>
                      )}

                      {msg.role === 'user' ? (
                        <div className="space-y-2">
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleCopyFullMessage(msg.id, msg.content)}
                              className="text-[11px] text-gray-400 hover:text-white flex items-center gap-1"
                            >
                              {copiedMsgId === msg.id ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2 break-words overflow-hidden">
                          <ReactMarkdown
                            components={{
                              code: ({ className, children }) => (
                                <CodeBlock
                                  className={className}
                                  onPreviewHtml={(html) => setPreviewHtmlCode(html)}
                                  onNotifyError={handleReportError}
                                >
                                  {children}
                                </CodeBlock>
                              ),
                              p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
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

                      {hasApprovablePlan && (
                        <div className="mt-4 p-3.5 rounded-xl bg-gradient-to-r from-cyan-950/40 to-emerald-950/30 border border-cyan-500/40 flex flex-wrap items-center justify-between gap-3">
                          <div className="text-xs text-cyan-200">
                            <strong>{detectedPlanFiles.length}টি ফাইল</strong> অটোনোমাস এজেন্টের জন্য প্রস্তুত (Coder ➔ Multi-AI Bug Finder ➔ Debugger)।
                          </div>
                          <button
                            type="button"
                            onClick={() => handleApprovePlanAndRunAgent(msg.content)}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg transition"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Approve Plan & Run Auto-Agent
                          </button>
                        </div>
                      )}

                      {isLastAssistantMsg && !hasApprovablePlan && (
                        <div className="mt-3.5 pt-2.5 border-t border-[#222630] flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleSend(
                                undefined,
                                'উপরের রিকোয়ারমেন্ট অনুযায়ী সম্পূর্ণ ও লেটেস্ট প্রোডাকশন কোড লিখে দাও।',
                                'coder'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-medium flex items-center gap-1 transition"
                          >
                            <Code2 className="w-3.5 h-3.5" /> Write Code
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleSend(
                                undefined,
                                'উপরের কোডের সব বাগ ও নিরাপত্তা ঝুঁকি খুঁজে বের করো।',
                                'auditor'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-medium flex items-center gap-1 transition"
                          >
                            <Bug className="w-3.5 h-3.5" /> Find Bugs
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleSend(
                                undefined,
                                'সব বাগ ফিক্স করে ফাইনাল প্রোডাকশন কোডটি দাও।',
                                'debugger'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium flex items-center gap-1 transition"
                          >
                            <Wrench className="w-3.5 h-3.5" /> Debug
                          </button>
                        </div>
                      )}

                      {msg.meta && (
                        <div className="mt-2.5 pt-2 border-t border-[#222630] flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-gray-300 font-medium">{msg.meta.provider}</span>
                            <span>•</span>
                            <span className="font-mono">{msg.meta.model}</span>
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
                      <div className="w-8 h-8 rounded-xl bg-[#222630] flex items-center justify-center shrink-0 mt-1">
                        <User className="w-4 h-4 text-gray-300" />
                      </div>
                    )}
                  </div>
                );
              })}

              {sending && (
                <div className="flex gap-3 sm:gap-4 justify-start">
                  <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-1">
                    <Bot className="w-4 h-4 text-cyan-400" />
                  </div>
                  <div className="w-full max-w-[95%] rounded-2xl px-4 sm:px-5 py-3.5 text-sm leading-relaxed bg-[#14171d] border border-cyan-500/30 text-[#e6e6e6]">
                    {agentProgress ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-cyan-300 font-semibold text-xs flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-emerald-400 animate-pulse" />
                            {agentProgress.statusTextBn}
                          </span>
                          <span className="text-[11px] font-mono text-gray-400">
                            File {agentProgress.currentFileIndex}/{agentProgress.totalFiles}
                          </span>
                        </div>
                        <div className="w-full h-2 bg-[#0d0e11] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-300"
                            style={{
                              width: `${Math.round(
                                (agentProgress.currentFileIndex / agentProgress.totalFiles) * 100
                              )}%`,
                            }}
                          />
                        </div>
                        {agentProgress.accumulatedWarnings.length > 0 && (
                          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 space-y-1">
                            <div className="font-semibold">
                              Coder Guardrail Warnings (পরের ফাইলে এই ভুলগুলো এড়ানো হচ্ছে):
                            </div>
                            {agentProgress.accumulatedWarnings.slice(-3).map((w, idx) => (
                              <div key={idx} className="truncate">
                                • {w}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : streamingText ? (
                      <div className="space-y-2 break-words overflow-hidden">
                        <ReactMarkdown
                          components={{
                            code: ({ className, children }) => (
                              <CodeBlock
                                className={className}
                                onPreviewHtml={(html) => setPreviewHtmlCode(html)}
                                onNotifyError={handleReportError}
                              >
                                {children}
                              </CodeBlock>
                            ),
                            p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
                            ul: ({ children }) => (
                              <ul className="list-disc pl-5 space-y-1 my-2">{children}</ul>
                            ),
                            ol: ({ children }) => (
                              <ol className="list-decimal pl-5 space-y-1 my-2">{children}</ol>
                            ),
                          }}
                        >
                          {normalizeStreamingMarkdown(streamingText)}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-cyan-400 text-xs">
                        <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
                        <span>উত্তর তৈরি হচ্ছে...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          title="নিচে স্ক্রল করুন"
          className="absolute bottom-28 right-6 z-20 p-2.5 rounded-full bg-[#1a1f29] hover:bg-cyan-600 text-cyan-300 hover:text-white border border-cyan-500/40 shadow-xl transition"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}

      {errorBanner && (
        <div className="max-w-5xl mx-auto w-full px-4 sm:px-8 mb-2">
          <div className="bg-red-500/15 border border-red-500/30 text-red-300 text-xs rounded-xl px-4 py-2.5 flex items-start justify-between gap-2">
            <span className="flex items-start gap-2 break-words min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{errorBanner}</span>
            </span>
            <button onClick={() => setErrorBanner(null)} className="shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="p-3 sm:p-5 bg-[#0d0e11] border-t border-[#1c1f26] shrink-0">
        <div className="max-w-5xl mx-auto">
          {voice.isListening && (
            <div className="mb-2 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 truncate">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />
                <span>
                  ভয়েস শুনছি ({voice.voiceLang === 'bn-BD' ? 'বাংলা' : 'English'}):{' '}
                  {voice.interimTranscript && (
                    <em className="text-white">"{voice.interimTranscript}"</em>
                  )}
                </span>
              </span>
              <button
                type="button"
                onClick={voice.stopListening}
                className="text-[11px] underline text-rose-300 shrink-0"
              >
                থামান
              </button>
            </div>
          )}

          {attachment && (
            <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#16181d] border border-[#2e323d] text-xs text-white">
              <FileText className="w-4 h-4 text-cyan-400" />
              <span className="max-w-[220px] truncate">{attachment.name}</span>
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
            className="bg-[#161920] border border-[#2c313d] focus-within:border-cyan-500/60 rounded-2xl p-2 sm:p-2.5 flex items-end gap-1.5 sm:gap-2 transition shadow-lg"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.txt,.js,.ts,.tsx,.py,.html,.css,.json,.csv,.md"
              onChange={(e) => handleFileSelect(e, 'document')}
              className="hidden"
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              onChange={(e) => handleFileSelect(e, 'video')}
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

            <div
              className={`flex items-center bg-[#1e222b] rounded-xl p-0.5 border border-[#2c313d] shrink-0 ${
                !voice.isSupported ? 'opacity-40' : ''
              }`}
            >
              <button
                type="button"
                onClick={voice.toggleListening}
                disabled={sending || !voice.isSupported}
                title={
                  voice.isSupported
                    ? 'Voice-to-Text চালু/বন্ধ'
                    : 'এই ব্রাউজারে ভয়েস সাপোর্ট নেই'
                }
                className={`p-2 rounded-lg transition ${
                  voice.isListening
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'text-gray-300 hover:text-emerald-300'
                }`}
              >
                {voice.isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={voice.toggleLanguage}
                disabled={sending || !voice.isSupported}
                title="ভয়েস ভাষা পরিবর্তন করুন (বাংলা / English)"
                className="px-1.5 py-1 text-[10px] font-bold text-cyan-300 hover:text-white transition"
              >
                {voice.voiceLang === 'bn-BD' ? 'BN' : 'EN'}
              </button>
            </div>

            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend(e);
                }
              }}
              placeholder="আপনার প্রম্পট বা আইডিয়া লিখুন (Planner মোডে আগে বাংলায় প্ল্যান ও টোকেন হিসাব দিবে)..."
              className="flex-1 bg-transparent text-sm sm:text-[15px] text-white placeholder-gray-400 resize-none py-2 px-2 focus:outline-none min-h-[48px] max-h-[180px] min-w-0"
            />

            {sending ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                title="থামান"
                className="p-3 rounded-xl bg-red-600 hover:bg-red-500 text-white transition shrink-0"
              >
                <Square className="w-5 h-5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={(!input.trim() && !attachment && !screen.isScreenSharing) || uploadingMedia}
                className="p-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:bg-[#222630] disabled:text-gray-500 text-white transition shrink-0"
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
