
import { ApiKeyRecord, AppSettings } from '../types';

export interface RuntimeIssueLog {
  timestamp: string;
  source: string;
  message: string;
}

const MAX_LOGS = 25;
const MAX_MESSAGE_LENGTH = 300;
const MAX_SOURCE_LENGTH = 100;

const runtimeIssueBuffer: RuntimeIssueLog[] = [];

let listenersAttached = false;

// ==========================================
// SAFE DATA HANDLING
// ==========================================

function sanitizeMessage(message: string): string {
  return String(message)
    // Hide common API key formats
    .replace(
      /\bAIza[0-9A-Za-z_-]{20,}\b/g,
      '[REDACTED_API_KEY]'
    )
    .replace(
      /\bsk-[A-Za-z0-9_-]{12,}\b/g,
      '[REDACTED_API_KEY]'
    )
    // Hide authorization headers
    .replace(
      /(authorization\s*[:=]\s*)(bearer\s+)?[^\s,;]+/gi,
      '$1[REDACTED]'
    )
    // Hide common secret assignments
    .replace(
      /((?:api[_-]?key|access[_-]?token|secret|password)\s*[:=]\s*)["']?[^"'&\s,;]+/gi,
      '$1[REDACTED]'
    )
    .slice(0, MAX_MESSAGE_LENGTH);
}

function safeSerialize(value: unknown): string {
  try {
    if (value instanceof Error) {
      return value.stack || value.message || 'Unknown Error';
    }

    if (typeof value === 'string') {
      return value;
    }

    const serialized = JSON.stringify(value);

    return serialized ?? String(value ?? 'Unknown Error');
  } catch {
    return '[Unserializable Error Object]';
  }
}

// ==========================================
// RUNTIME ISSUE LOGGER
// ==========================================

export function recordRuntimeIssue(
  source: string,
  message: string
): void {
  const cleanMsg = sanitizeMessage(message || '');

  if (!cleanMsg.trim()) return;

  runtimeIssueBuffer.unshift({
    timestamp: new Date().toLocaleTimeString('en-GB'),
    source: String(source || 'Unknown')
      .slice(0, MAX_SOURCE_LENGTH),
    message: cleanMsg,
  });

  if (runtimeIssueBuffer.length > MAX_LOGS) {
    runtimeIssueBuffer.length = MAX_LOGS;
  }
}

// ==========================================
// GLOBAL ERROR CAPTURE
// ==========================================

export function initGlobalErrorCapture(): void {
  if (
    listenersAttached ||
    typeof window === 'undefined'
  ) {
    return;
  }

  listenersAttached = true;

  window.addEventListener('error', (event: ErrorEvent) => {
    // Ignore errors without useful information
    const message = event.message || 'Unknown Window Error';

    const source = event.filename
      ? event.filename.split('/').pop() || 'Runtime'
      : 'WindowError';

    recordRuntimeIssue(
      source,
      `${message} (Line: ${event.lineno || '?'}, Column: ${event.colno || '?'})`
    );
  });

  window.addEventListener(
    'unhandledrejection',
    (event: PromiseRejectionEvent) => {
      recordRuntimeIssue(
        'AsyncPromise',
        safeSerialize(event.reason)
      );
    }
  );

  window.addEventListener(
    'offline',
    () => {
      recordRuntimeIssue(
        'Network',
        'Browser network connection lost.'
      );
    }
  );

  window.addEventListener(
    'online',
    () => {
      recordRuntimeIssue(
        'Network',
        'Browser network connection restored.'
      );
    }
  );
}

// ==========================================
// RUNTIME LOG ACCESS
// ==========================================

export function getRuntimeIssues(): RuntimeIssueLog[] {
  return runtimeIssueBuffer.map((issue) => ({
    ...issue,
  }));
}

export function clearRuntimeIssues(): void {
  runtimeIssueBuffer.length = 0;
}

// ==========================================
// SLOT STATUS VALIDATION
// ==========================================

function getSlotStatus(
  key: ApiKeyRecord,
  settings: AppSettings,
  now: number
): string {
  if (!key.isActive) {
    return 'DISABLED (Manually Off)';
  }

  if (key.sleepReason === 'exhausted-no-renew') {
    return 'EXHAUSTED / DEAD (No Auto-Renew - Needs Removal)';
  }

  if (
    typeof key.cooldownUntil === 'number' &&
    key.cooldownUntil > now
  ) {
    const minsLeft = Math.ceil(
      (key.cooldownUntil - now) / 60000
    );

    return `SLEEPING (${key.sleepReason || 'cooldown'} - ${minsLeft}m left)`;
  }

  if (key.id === settings.activeKeyId) {
    return 'ACTIVE / RUNNING';
  }

  return 'READY (Standby)';
}

// ==========================================
// LIVE BACKEND DIAGNOSTIC CONTEXT
// ==========================================

export function buildLiveBackendDiagnosticContext(
  apiKeys: ApiKeyRecord[],
  settings: AppSettings
): string {
  const now = Date.now();

  const safeKeys = Array.isArray(apiKeys)
    ? apiKeys
    : [];

  const slotReport = safeKeys.map((key, index) => {
    const slotNum = `Slot #${index + 1}`;

    const label = String(key.label || 'Unnamed')
      .replace(/[\r\n]/g, ' ')
      .slice(0, 80);

    const provider = String(key.providerName || 'Unknown');
    const providerId = String(key.providerId || 'Unknown');

    const models = Array.isArray(key.models)
      ? key.models.slice(0, 3).join(', ')
      : 'No models';

    const requests = Number(key.usage?.requestCount) || 0;
    const tokens = Number(key.usage?.totalTokens) || 0;

    const status = getSlotStatus(key, settings, now);

    return (
      `- ${slotNum} [${label}] | ` +
      `Provider: ${provider} (${providerId}) | ` +
      `Status: ${status} | ` +
      `Models: ${models} | ` +
      `Requests: ${requests} | ` +
      `Tokens: ${tokens}`
    );
  });

  const recentErrorsText =
    runtimeIssueBuffer.length > 0
      ? runtimeIssueBuffer
          .slice(0, 12)
          .map(
            (error) =>
              `[${error.timestamp}] (${error.source}): ${error.message}`
          )
          .join('\n')
      : 'No runtime JS/Network exceptions recorded in current session.';

  const activeSlotCount = safeKeys.filter(
    (key) =>
      key.isActive &&
      key.id === settings.activeKeyId &&
      (!key.cooldownUntil || key.cooldownUntil <= now) &&
      key.sleepReason !== 'exhausted-no-renew'
  ).length;

  const activeSlotWarning =
    activeSlotCount === 0
      ? 'WARNING: No valid active API slot detected.'
      : activeSlotCount > 1
      ? 'WARNING: Multiple active slot references detected.'
      : 'Active slot validation passed.';

  const diagnosticTime = new Date().toISOString();

  return `
[LIVE BACKEND TELEMETRY & CODEBASE SNAPSHOT]
- Diagnostic Generated: ${diagnosticTime}
- Active Pipeline Mode: ${(settings.pipelineMode || 'auto').toUpperCase()}
- Active Key ID: ${settings.activeKeyId || 'None'}
- Instant Fast Mode: ${settings.fastMode ? 'ON' : 'OFF'}
- Auto-Rotation: ${
    settings.autoRotation1Hr
      ? `ON (${settings.runDurationMinutes || 90}m run / ${settings.sleepDurationHours || 12}h sleep)`
      : 'OFF'
  }
- Total Configured Slots: ${safeKeys.length} / 35
- ${activeSlotWarning}

[SLOT-BY-SLOT STATUS REPORT]
${slotReport.length > 0 ? slotReport.join('\n') : 'No API slots configured yet.'}

[RECENT RUNTIME / API ERROR LOGS]
${recentErrorsText}

[PROJECT FILE ARCHITECTURE MAP]
- src/App.tsx: Auth state, Firestore/localStorage sync, background autoFreeHarvester worker, collapsible sidebar.
- src/components/ChatArea.tsx: Web Speech API Voice-to-Text (BN/EN), getDisplayMedia Screen Share frame capture, pipeline slider, CodeBlock viewer & HTML preview.
- src/components/Dashboard.tsx: 35-slot manager, Universal API detector, live countdown reset timers, dead key cleaner, JSON export/import.
- src/utils/aiRouter.ts: Multi-provider SSE streaming (Gemini, Groq, SambaNova, Mistral, DeepSeek, OpenAI, OpenRouter, HuggingFace, Chutes, Cohere, GitHub, DeepInfra, Custom), pipeline-based slot ranking, anti-hallucination core rules.
- src/utils/rotationManager.ts: Single-active slot queue & cooldown/reset filter.
- src/utils/autoFreeHarvester.ts: Live endpoint verification & OpenRouter :free registry.
- src/utils/systemDiagnostics.ts: Live slot telemetry, safe error serialization, sensitive data redaction & global error interceptor.

[DIAGNOSTIC LIMITATIONS]
- This report observes browser-side runtime errors.
- It does not independently verify provider API health.
- Actual API availability must be confirmed through provider requests.
`.trim();
}
