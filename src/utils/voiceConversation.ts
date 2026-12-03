export interface SpeechTurnGateParams {
  transcript: string;
  isProcessing: boolean;
  lastCommittedText: string;
  lastCommittedAtMs: number;
  nowMs: number;
  minRepeatWindowMs?: number;
}

export interface VadState {
  speechStarted: boolean;
  speechStartedAtMs: number | null;
  lastSpeechAtMs: number | null;
}

export interface VadConfig {
  speechThreshold: number;
  minSpeechMs: number;
  silenceCommitMs: number;
  maxSegmentMs: number;
}

export type VadDecision =
  | { action: 'idle'; nextState: VadState }
  | { action: 'listening'; nextState: VadState }
  | { action: 'commit'; nextState: VadState }
  | { action: 'discard_empty'; nextState: VadState };

export const DEFAULT_VAD_CONFIG: VadConfig = {
  speechThreshold: 0.028,
  minSpeechMs: 260,
  silenceCommitMs: 1450,
  maxSegmentMs: 28000,
};

export function createInitialVadState(): VadState {
  return {
    speechStarted: false,
    speechStartedAtMs: null,
    lastSpeechAtMs: null,
  };
}

/**
 * Normalizes audio sample amplitudes into an RMS level between 0 and 1.
 */
export function computeRmsLevel(samples: ArrayLike<number>): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.min(1, Math.sqrt(sumSq / samples.length));
}

/**
 * Evaluates a single audio frame for Voice Activity Detection (VAD).
 * Handles brief mid-sentence pauses without cutting off speech, and commits only
 * after sustained speech followed by a clean silence window.
 */
export function evaluateVadFrame(
  state: VadState,
  rms: number,
  nowMs: number,
  segmentStartedAtMs: number,
  config: VadConfig = DEFAULT_VAD_CONFIG
): VadDecision {
  const isActiveVoice = rms >= config.speechThreshold;

  if (isActiveVoice) {
    const nextState: VadState = {
      speechStarted: true,
      speechStartedAtMs: state.speechStartedAtMs ?? nowMs,
      lastSpeechAtMs: nowMs,
    };
    if (nowMs - segmentStartedAtMs >= config.maxSegmentMs) {
      return { action: 'commit', nextState: createInitialVadState() };
    }
    return { action: 'listening', nextState };
  }

  if (!state.speechStarted || state.speechStartedAtMs === null || state.lastSpeechAtMs === null) {
    if (nowMs - segmentStartedAtMs >= config.maxSegmentMs) {
      return { action: 'discard_empty', nextState: createInitialVadState() };
    }
    return { action: 'idle', nextState: state };
  }

  const speechDuration = state.lastSpeechAtMs - state.speechStartedAtMs;
  const trailingSilence = nowMs - state.lastSpeechAtMs;

  if (trailingSilence >= config.silenceCommitMs) {
    if (speechDuration >= config.minSpeechMs) {
      return { action: 'commit', nextState: createInitialVadState() };
    }
    return { action: 'discard_empty', nextState: createInitialVadState() };
  }

  return { action: 'listening', nextState: state };
}

/**
 * Combines finalized speech transcript chunks with current interim hypothesis cleanly.
 */
export function mergeSpeechSegments(committed: string, interim: string): string {
  const cleanCommitted = committed.replace(/\s+/g, ' ').trim();
  const cleanInterim = interim.replace(/\s+/g, ' ').trim();
  if (!cleanCommitted) return cleanInterim;
  if (!cleanInterim) return cleanCommitted;
  return `${cleanCommitted} ${cleanInterim}`.replace(/\s+/g, ' ').trim();
}

/**
 * Prevents duplicate submissions from overlapping SpeechRecognition onend + silence timers.
 */
export function canCommitSpeechTurn({
  transcript,
  isProcessing,
  lastCommittedText,
  lastCommittedAtMs,
  nowMs,
  minRepeatWindowMs = 2200,
}: SpeechTurnGateParams): boolean {
  const clean = transcript.replace(/\s+/g, ' ').trim();
  if (!clean || isProcessing) return false;
  if (
    lastCommittedText.trim().toLowerCase() === clean.toLowerCase() &&
    nowMs - lastCommittedAtMs < minRepeatWindowMs
  ) {
    return false;
  }
  return true;
}

/**
 * Rejects accidental acoustic speaker bleed when speech recognition catches the tail
 * of the assistant's own voice response immediately after playback stops.
 */
export function shouldIgnoreEchoTranscript(
  transcript: string,
  lastAssistantSpokenText: string,
  msSinceSpeechEnded: number
): boolean {
  const clean = transcript.replace(/[^\p{L}\p{N}\s]/gu, '').trim().toLowerCase();
  if (!clean) return true;
  if (msSinceSpeechEnded < 0 || msSinceSpeechEnded > 900) return false;

  const spokenClean = lastAssistantSpokenText
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim()
    .toLowerCase();
  if (!spokenClean) return false;

  // Never block short explicit user interrupt/control words
  if (/^(stop|wait|ruko|bas|cancel|hello|excuse me|suno)\b/i.test(clean)) {
    return false;
  }

  return spokenClean.includes(clean) && clean.length >= 6;
}

/**
 * Strips Markdown syntax so TTS voices read content naturally without spelling punctuation.
 */
export function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1')
    .replace(/[>*_~`#]/g, ' ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function classifyMicrophoneError(errorName?: string): {
  code: 'permission-denied' | 'no-device' | 'network' | 'unsupported' | 'unknown';
  userMessage: string;
} {
  const normalized = (errorName || '').toLowerCase();
  if (
    normalized.includes('not-allowed') ||
    normalized.includes('notallowed') ||
    normalized.includes('permission') ||
    normalized.includes('service-not-allowed')
  ) {
    return {
      code: 'permission-denied',
      userMessage:
        'Microphone access was denied. Voice mode is off, and you can continue your conversation using text chat below.',
    };
  }
  if (
    normalized.includes('audio-capture') ||
    normalized.includes('notfound') ||
    normalized.includes('not-found') ||
    normalized.includes('devicesnotfound')
  ) {
    return {
      code: 'no-device',
      userMessage:
        'No working microphone was detected on this device. You can continue chatting naturally using the text box below.',
    };
  }
  if (normalized.includes('network')) {
    return {
      code: 'network',
      userMessage:
        'Speech recognition encountered a temporary network issue. Switched back safely—you can retry voice mode or type below.',
    };
  }
  if (normalized.includes('unsupported') || normalized.includes('not-supported')) {
    return {
      code: 'unsupported',
      userMessage:
        'Microphone voice capture is unavailable in this browser. You can continue using text chat seamlessly.',
    };
  }
  return {
    code: 'unknown',
    userMessage:
      'Voice capture could not be started. You can retry Voice Mode or continue using text chat below.',
  };
}

export function formatAssistantErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const clean = raw.trim();
  if (!clean) {
    return 'AI Assistant could not complete that request. Please try again.';
  }
  const lower = clean.toLowerCase();
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('429') ||
    lower.includes('rate-limit') ||
    lower.includes('rate limit')
  ) {
    return 'AI request limit reached right now. Please wait a moment or check your Gemini API quota before trying again.';
  }
  if (lower.includes('gemini_api_key')) {
    return 'GEMINI_API_KEY is missing or invalid in environment Secrets.';
  }
  return clean.length > 260 ? `${clean.slice(0, 257)}...` : clean;
}
