import { KeyEntry, runMultiModelBugAudit, streamChatWithAutoSwitch } from './aiRouter';

export interface PlannedFileItem {
  index: number;
  filePath: string;
  estimatedTokens: string;
  purpose: string;
}

export interface AgentCompletedFile {
  filePath: string;
  code: string;
  language: string;
  hadBugs: boolean;
  bugSummary: string;
  auditorsUsed: string[];
}

export interface AgentProgressUpdate {
  currentFileIndex: number;
  totalFiles: number;
  currentFilePath: string;
  stage: 'coding' | 'auditing' | 'debugging' | 'verified';
  statusTextBn: string;
  completedFiles: AgentCompletedFile[];
  accumulatedWarnings: string[];
}

const MAX_AUTONOMOUS_FILES = 8;

export function parseFilePlanFromText(planText: string): PlannedFileItem[] {
  const blockMatch = planText.match(/\[FILE_PLAN\]([\s\S]*?)\[\/FILE_PLAN\]/i);
  const rawLines = blockMatch && blockMatch[1]
    ? blockMatch[1].split('\n')
    : planText
        .split('\n')
        .filter((line) => /^\s*\d+\.\s+[A-Za-z0-9_./-]+\.[a-zA-Z]{1,6}/.test(line));

  const parsed: PlannedFileItem[] = [];

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const parts = trimmed.split('|').map((p) => p.trim());
    const firstPart = parts[0] || '';
    const fileMatch = firstPart.match(/^(?:\d+\.\s*)?([A-Za-z0-9_./-]+\.[a-zA-Z0-9]{1,8})/);
    if (!fileMatch || !fileMatch[1]) continue;

    parsed.push({
      index: parsed.length + 1,
      filePath: fileMatch[1],
      estimatedTokens: parts[1] || '~2,000 tokens',
      purpose: parts[2] || 'Implementation module',
    });

    if (parsed.length >= MAX_AUTONOMOUS_FILES) break;
  }

  return parsed;
}

function extractCodeFromMarkdown(markdownReply: string, filePath: string): {
  code: string;
  language: string;
} {
  const fenceMatch = markdownReply.match(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/);
  if (fenceMatch && fenceMatch[2]) {
    const ext = filePath.split('.').pop()?.toLowerCase() || 'ts';
    return {
      language: fenceMatch[1]?.trim() || ext,
      code: fenceMatch[2].trim(),
    };
  }
  const fallbackExt = filePath.split('.').pop()?.toLowerCase() || 'ts';
  return {
    language: fallbackExt,
    code: markdownReply.trim(),
  };
}

function summarizeWarningsForNextFile(filePath: string, bugFindings: string): string[] {
  const lines = bugFindings
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('-') || l.toLowerCase().includes('severity'));

  const topPoints = (lines.length > 0 ? lines : [bugFindings])
    .slice(0, 3)
    .map((pt) => `[${filePath} ভুল সতর্কতা]: ${pt.replace(/^-\s*/, '').slice(0, 180)}`);

  return topPoints;
}

export async function executeAutonomousPlanAgent(params: {
  approvedPlanText: string;
  originalUserGoal: string;
  coderKeys: KeyEntry[];
  auditorKeys: KeyEntry[];
  debuggerKeys: KeyEntry[];
  diagnosticContext: string;
  signal?: AbortSignal;
  onProgress: (update: AgentProgressUpdate) => void;
}): Promise<{
  completedFiles: AgentCompletedFile[];
  totalUsage: { promptTokens: number; completionTokens: number; totalTokens: number };
  lastUsedKeyId: string;
  lastUsedProvider: string;
  lastUsedModel: string;
}> {
  const {
    approvedPlanText,
    originalUserGoal,
    coderKeys,
    auditorKeys,
    debuggerKeys,
    diagnosticContext,
    signal,
    onProgress,
  } = params;

  const fileList = parseFilePlanFromText(approvedPlanText);
  if (fileList.length === 0) {
    throw new Error(
      'প্ল্যানের ভেতর [FILE_PLAN] ফাইল তালিকা পাওয়া যায়নি। Planner মোডে আগে প্ল্যান তৈরি করুন।'
    );
  }

  const completedFiles: AgentCompletedFile[] = [];
  const accumulatedWarnings: string[] = [];
  const totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  let lastUsedKeyId = coderKeys[0]?.id || '';
  let lastUsedProvider = coderKeys[0]?.providerName || 'TRICK A4IF';
  let lastUsedModel = coderKeys[0]?.models[0] || 'auto';

  for (let i = 0; i < fileList.length; i++) {
    if (signal?.aborted) break;
    const item = fileList[i];
    if (!item) continue;

    // 1. CODER PHASE (With Guardrail Warning Memory from previous files)
    onProgress({
      currentFileIndex: i + 1,
      totalFiles: fileList.length,
      currentFilePath: item.filePath,
      stage: 'coding',
      statusTextBn: `ধাপ ১/৩ (Coder): ${item.filePath} লেখা হচ্ছে...`,
      completedFiles: [...completedFiles],
      accumulatedWarnings: [...accumulatedWarnings],
    });

    const previousExportsContext =
      completedFiles.length > 0
        ? completedFiles
            .map(
              (cf) =>
                `Already completed file (${cf.filePath}):\n\`\`\`${cf.language}\n${cf.code.slice(
                  0,
                  2500
                )}\n\`\`\``
            )
            .join('\n\n')
        : 'No previous files yet.';

    const warningBannerForCoder =
      accumulatedWarnings.length > 0
        ? `[CODER GUARDRAIL WARNINGS — আগের ফাইলে এই ভুলগুলো হয়েছিল, এই ফাইলে এগুলো কখনোই করবে না]:\n${accumulatedWarnings.join(
            '\n'
          )}`
        : '[CODER GUARDRAIL WARNINGS]: Write strict, error-free, complete TypeScript/React code with zero placeholders.';

    const coderPrompt = [
      `Original Project Goal:\n${originalUserGoal}`,
      `Approved Architecture Plan:\n${approvedPlanText}`,
      previousExportsContext,
      warningBannerForCoder,
      `NOW WRITE ONLY FILE #${item.index} OF ${fileList.length}: "${item.filePath}" (${item.purpose}).`,
      'Provide the complete, production-ready file inside one fenced code block. Do not write other files yet.',
    ].join('\n\n');

    const coderRes = await streamChatWithAutoSwitch({
      messages: [{ role: 'user', content: coderPrompt }],
      candidateKeys: coderKeys,
      diagnosticContext,
      pipelineMode: 'coder',
      autoRotationEnabled: false,
      runDurationMinutes: 90,
      callbacks: {
        onChunk: () => {},
        signal,
      },
    });

    totalUsage.promptTokens += coderRes.usage.promptTokens;
    totalUsage.completionTokens += coderRes.usage.completionTokens;
    totalUsage.totalTokens += coderRes.usage.totalTokens;
    lastUsedKeyId = coderRes.usedKeyId;
    lastUsedProvider = coderRes.usedProvider;
    lastUsedModel = coderRes.usedModel;

    let { code: currentCode, language } = extractCodeFromMarkdown(coderRes.reply, item.filePath);

    if (signal?.aborted) break;

    // 2. MULTI-MODEL BUG FINDER PHASE (2-3 Advanced AI Reviewers)
    onProgress({
      currentFileIndex: i + 1,
      totalFiles: fileList.length,
      currentFilePath: item.filePath,
      stage: 'auditing',
      statusTextBn: `ধাপ ২/৩ (Bug Finder): একাধিক AI দিয়ে ${item.filePath} অডিট হচ্ছে...`,
      completedFiles: [...completedFiles],
      accumulatedWarnings: [...accumulatedWarnings],
    });

    const auditResult = await runMultiModelBugAudit({
      filePath: item.filePath,
      codeContent: currentCode,
      candidateKeys: auditorKeys.length > 0 ? auditorKeys : coderKeys,
      diagnosticContext,
      signal,
    });

    totalUsage.promptTokens += auditResult.usage.promptTokens;
    totalUsage.completionTokens += auditResult.usage.completionTokens;
    totalUsage.totalTokens += auditResult.usage.totalTokens;

    if (signal?.aborted) break;

    // 3. DEBUGGER PHASE (Only if Bug Finder found real bugs) + WARNING EXTRACTION
    if (auditResult.hasBugs) {
      onProgress({
        currentFileIndex: i + 1,
        totalFiles: fileList.length,
        currentFilePath: item.filePath,
        stage: 'debugging',
        statusTextBn: `ধাপ ৩/৩ (Debugger): পাওয়া বাগগুলো ফিক্স করে চূড়ান্ত কোড তৈরি হচ্ছে...`,
        completedFiles: [...completedFiles],
        accumulatedWarnings: [...accumulatedWarnings],
      });

      const debugPrompt = [
        `Target File: ${item.filePath}`,
        'Bug Finder Reports (Fix every single issue listed below):',
        auditResult.combinedFindings,
        'Original Code to Debug:',
        `\`\`\`${language}\n${currentCode}\n\`\`\``,
        'Output ONLY the complete, bug-free, production-ready file inside a single fenced code block.',
      ].join('\n\n');

      const debugRes = await streamChatWithAutoSwitch({
        messages: [{ role: 'user', content: debugPrompt }],
        candidateKeys: debuggerKeys.length > 0 ? debuggerKeys : coderKeys,
        diagnosticContext,
        pipelineMode: 'debugger',
        autoRotationEnabled: false,
        runDurationMinutes: 90,
        callbacks: {
          onChunk: () => {},
          signal,
        },
      });

      totalUsage.promptTokens += debugRes.usage.promptTokens;
      totalUsage.completionTokens += debugRes.usage.completionTokens;
      totalUsage.totalTokens += debugRes.usage.totalTokens;
      lastUsedKeyId = debugRes.usedKeyId;
      lastUsedProvider = debugRes.usedProvider;
      lastUsedModel = debugRes.usedModel;

      const fixedExtracted = extractCodeFromMarkdown(debugRes.reply, item.filePath);
      currentCode = fixedExtracted.code;
      language = fixedExtracted.language;

      const newWarnings = summarizeWarningsForNextFile(
        item.filePath,
        auditResult.combinedFindings
      );
      accumulatedWarnings.push(...newWarnings);
      if (accumulatedWarnings.length > 10) {
        accumulatedWarnings.splice(0, accumulatedWarnings.length - 10);
      }
    }

    completedFiles.push({
      filePath: item.filePath,
      code: currentCode,
      language,
      hadBugs: auditResult.hasBugs,
      bugSummary: auditResult.hasBugs
        ? auditResult.combinedFindings
        : 'কোনো বাগ পাওয়া যায়নি (Verified Clean)',
      auditorsUsed: auditResult.auditorsUsed,
    });

    onProgress({
      currentFileIndex: i + 1,
      totalFiles: fileList.length,
      currentFilePath: item.filePath,
      stage: 'verified',
      statusTextBn: `✓ ${item.filePath} সম্পন্ন ও ভেরিফাইড (${i + 1}/${fileList.length})`,
      completedFiles: [...completedFiles],
      accumulatedWarnings: [...accumulatedWarnings],
    });

    // Brief cooldown pause between files to respect free-tier RPM limits
    if (i < fileList.length - 1 && !signal?.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }

  return {
    completedFiles,
    totalUsage,
    lastUsedKeyId,
    lastUsedProvider,
    lastUsedModel,
  };
}
