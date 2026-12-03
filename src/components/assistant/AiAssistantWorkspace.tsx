import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  PenLine,
  Presentation,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AppSettings,
  AssistantActionPlan,
  AssistantArtifactOutput,
  AssistantAvatarState,
  AssistantChatMessage,
  EditableTextBlock,
  ToolId,
} from '../../types/pdf';
import {
  buildCaptionTimeline,
  evaluateTextEditPlan,
  getCaptionAtProgress,
  type TextMatchResult,
} from '../../utils/assistantLogic';
import {
  canCommitSpeechTurn,
  classifyMicrophoneError,
  computeRmsLevel,
  createInitialVadState,
  DEFAULT_VAD_CONFIG,
  evaluateVadFrame,
  formatAssistantErrorMessage,
  mergeSpeechSegments,
  shouldIgnoreEchoTranscript,
  stripMarkdownForSpeech,
} from '../../utils/voiceConversation';
import { containsUrduOrArabic, formatFileSize, parsePageRanges } from '../../utils/pdfLogic';
import {
  convertImagesToPdf,
  convertPdfPagesToImages,
  createZipFromFiles,
  deletePdfPages,
  downloadBytes,
  extractEditableTextBlocks,
  extractPdfPages,
  getPdfPageCount,
  loadPdfJsDocument,
  mergePdfBuffers,
  organizePdfPages,
  rotatePdfDocument,
  splitPdfByMode,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { getPassportPresetById } from '../../utils/imagePassportLogic';
import { filterTools, getToolById, PDF_TOOLS } from '../../data/toolsCatalog';
import { useAuth } from '../AuthProvider';
import { useShareFile } from '../ShareContext';
import { base64ToUint8Array } from '../tools/ImageBatchWorkspace';

export interface ActiveAssistantFile {
  id: string;
  name: string;
  kind: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'image';
  bytes: Uint8Array;
  mimeType: string;
  pageCount?: number;
  width?: number;
  height?: number;
  isEditedCopy?: boolean;
  originalBytes?: Uint8Array;
  originalName?: string;
  changeLog?: string[];
}

interface AiAssistantWorkspaceProps {
  initialFiles?: File[];
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onReturnToDocument: (activeFile?: File) => void;
  onOpenTool: (toolId: ToolId, files?: File[]) => void;
  onOpenAdmin?: () => void;
  onFileProcessed: (toolId: ToolId, name: string, size: number, pageCount?: number) => void;
}

interface AmbiguityChoiceState {
  searchText: string;
  replacementText: string;
  matches: TextMatchResult[];
}

interface SpeechRecognitionResultAlternative {
  transcript: string;
}

interface SpeechRecognitionResultItem {
  isFinal: boolean;
  0: SpeechRecognitionResultAlternative;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultItem>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SUGGESTED_COMMANDS = [
  'Create a marketing post for my school',
  'Mujhe aik professional post bana kar do',
  'Is PDF ko split kar do',
  'Make a Pakistan 35x45 mm passport photo',
];

function bytesToFile(bytes: Uint8Array, name: string, mimeType: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy.buffer], name, { type: mimeType });
}

function fileKindFromName(
  name: string,
  mime: string
): 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'image' | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
  if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) return 'docx';
  if (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    mime.includes('spreadsheetml') ||
    mime === 'application/vnd.ms-excel'
  ) {
    return 'xlsx';
  }
  if (
    lower.endsWith('.pptx') ||
    lower.endsWith('.ppt') ||
    mime.includes('presentationml') ||
    mime === 'application/vnd.ms-powerpoint'
  ) {
    return 'pptx';
  }
  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    mime.startsWith('image/')
  ) {
    return 'image';
  }
  return null;
}

async function readImageDimensions(bytes: Uint8Array, mimeType: string): Promise<{ width: number; height: number } | null> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy.buffer], { type: mimeType || 'image/png' }));
  try {
    return await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => reject(new Error('Failed to decode image dimensions'));
      img.src = url;
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function AiAssistantWorkspace({
  initialFiles,
  settings,
  onUpdateSettings,
  onReturnToDocument,
  onOpenTool,
  onOpenAdmin,
  onFileProcessed,
}: AiAssistantWorkspaceProps) {
  const { isAdmin, getIdToken } = useAuth();
  const { openShareModal } = useShareFile();

  const [activeFiles, setActiveFiles] = useState<ActiveAssistantFile[]>([]);
  const [selectedPdfId, setSelectedPdfId] = useState<string | null>(null);
  const [activePdfBlocks, setActivePdfBlocks] = useState<EditableTextBlock[]>([]);

  const [messages, setMessages] = useState<AssistantChatMessage[]>([
    {
      id: 'welcome-msg',
      role: 'assistant',
      text: 'Assalam-o-Alaikum! I am ready to chat, write content, or work on your PDF, Word, Excel, PowerPoint, and image files. Type or start Voice Mode anytime in English, Urdu, or Roman Urdu.',
      timestamp: Date.now(),
    },
  ]);

  const [avatarState, setAvatarState] = useState<AssistantAvatarState>('idle');
  const [voiceModeActive, setVoiceModeActive] = useState(false);
  const [speechLang, setSpeechLang] = useState<'en-US' | 'ur-PK'>('en-US');
  const [micLevel, setMicLevel] = useState(0);
  const [captionText, setCaptionText] = useState<string>(
    'Ready for continuous voice or text conversation in English, Urdu, and Roman Urdu.'
  );
  const [fullSpokenText, setFullSpokenText] = useState<string>('');
  const [inputText, setInputText] = useState('');
  const [recognizedInterim, setRecognizedInterim] = useState<string>('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [geminiReady, setGeminiReady] = useState<boolean | null>(null);
  const [pendingAmbiguity, setPendingAmbiguity] = useState<AmbiguityChoiceState | null>(null);
  const [matchedTools, setMatchedTools] = useState<ToolId[]>([]);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const captionRafRef = useRef<number | null>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const latestOutputRef = useRef<AssistantArtifactOutput | null>(null);

  // Refs for race-free continuous voice + interruption + deduplication
  const voiceModeActiveRef = useRef(false);
  const assistantStateRef = useRef<AssistantAvatarState>('idle');
  const speechLangRef = useRef<'en-US' | 'ur-PK'>('en-US');
  const voiceMutedRef = useRef<boolean>(settings.assistantVoiceMuted);
  const micLevelRef = useRef<number>(0);
  const isProcessingTurnRef = useRef(false);
  const isMountedRef = useRef(true);
  const committedSpeechRef = useRef('');
  const interimSpeechRef = useRef('');
  const silenceTimerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef<{ text: string; atMs: number }>({ text: '', atMs: 0 });
  const lastSpokenRef = useRef<{ text: string; endedAtMs: number; startedAtMs: number }>({
    text: '',
    endedAtMs: 0,
    startedAtMs: 0,
  });
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const vadIntervalRef = useRef<number | null>(null);
  const vadStateRef = useRef(createInitialVadState());
  const vadSegmentStartRef = useRef<number>(0);
  const bargeInFramesRef = useRef<number>(0);
  const suppressRecRestartRef = useRef(false);
  const suppressRecorderUploadRef = useRef(false);

  const setSyncedState = (next: AssistantAvatarState) => {
    assistantStateRef.current = next;
    if (isMountedRef.current) {
      setAvatarState(next);
    }
  };

  useEffect(() => {
    speechLangRef.current = speechLang;
  }, [speechLang]);

  useEffect(() => {
    voiceMutedRef.current = settings.assistantVoiceMuted;
  }, [settings.assistantVoiceMuted]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setGeminiReady(Boolean(d?.geminiConfigured)))
      .catch(() => setGeminiReady(null));
  }, []);

  useEffect(() => {
    if (messages.length <= 1 && !pendingAmbiguity) return;
    const container = chatScrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, pendingAmbiguity]);

  // Load initial files if passed from Dashboard and clean up voice/audio on unmount
  useEffect(() => {
    isMountedRef.current = true;
    if (initialFiles && initialFiles.length > 0) {
      void handleAttachFiles(initialFiles);
    }
    return () => {
      isMountedRef.current = false;
      voiceModeActiveRef.current = false;
      stopSpeaking(false);
      stopVoiceHardwareAndTimers();
    };
  }, []);

  const selectedPdf =
    activeFiles.find((f) => f.id === selectedPdfId && f.kind === 'pdf') ??
    activeFiles.find((f) => f.kind === 'pdf') ??
    null;

  // Refresh extracted PDF text blocks whenever the active working PDF changes
  useEffect(() => {
    let cancelled = false;
    const refreshBlocks = async () => {
      if (!selectedPdf) {
        setActivePdfBlocks([]);
        return;
      }
      let pdfDoc: Awaited<ReturnType<typeof loadPdfJsDocument>> | null = null;
      try {
        pdfDoc = await loadPdfJsDocument(selectedPdf.bytes);
        const allBlocks: EditableTextBlock[] = [];
        const maxPages = Math.min(pdfDoc.numPages, 15);
        for (let p = 1; p <= maxPages; p++) {
          const pageBlocks = await extractEditableTextBlocks(pdfDoc, p);
          allBlocks.push(...pageBlocks);
        }
        if (!cancelled) {
          setActivePdfBlocks(allBlocks);
        }
      } catch {
        if (!cancelled) setActivePdfBlocks([]);
      } finally {
        if (pdfDoc) {
          await pdfDoc.cleanup().catch(() => undefined);
        }
      }
    };
    void refreshBlocks();
    return () => {
      cancelled = true;
    };
  }, [selectedPdf?.id, selectedPdf?.bytes]);

  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const activeFilesRef = useRef(activeFiles);
  activeFilesRef.current = activeFiles;
  const activePdfBlocksRef = useRef(activePdfBlocks);
  activePdfBlocksRef.current = activePdfBlocks;
  const selectedPdfRef = useRef(selectedPdf);
  selectedPdfRef.current = selectedPdf;

  const clearSilenceTimer = () => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  };

  const stopActiveCaptureOnly = () => {
    clearSilenceTimer();
    committedSpeechRef.current = '';
    interimSpeechRef.current = '';
    if (isMountedRef.current) {
      setRecognizedInterim('');
    }
    if (speechRecRef.current) {
      suppressRecRestartRef.current = true;
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      suppressRecorderUploadRef.current = true;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
      mediaRecorderRef.current = null;
    }
  };

  const stopVoiceHardwareAndTimers = () => {
    stopActiveCaptureOnly();
    if (vadIntervalRef.current !== null) {
      window.clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
      analyserRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    vadStateRef.current = createInitialVadState();
    bargeInFramesRef.current = 0;
    micLevelRef.current = 0;
    if (isMountedRef.current) {
      setMicLevel(0);
    }
  };

  const stopVoiceConversation = () => {
    voiceModeActiveRef.current = false;
    if (isMountedRef.current) {
      setVoiceModeActive(false);
    }
    stopVoiceHardwareAndTimers();
    if (assistantStateRef.current === 'listening') {
      setSyncedState('idle');
    }
  };

  const stopSpeaking = (allowAutoResume = false) => {
    if (captionRafRef.current !== null) {
      cancelAnimationFrame(captionRafRef.current);
      captionRafRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (assistantStateRef.current === 'speaking') {
      lastSpokenRef.current.endedAtMs = Date.now();
      setSyncedState('idle');
    }
    if (fullSpokenText && isMountedRef.current) {
      setCaptionText(fullSpokenText);
    }
    if (allowAutoResume && voiceModeActiveRef.current && !isProcessingTurnRef.current) {
      void beginListeningTurn();
    }
  };

  const handleAfterAssistantSpeech = (finalCaption: string) => {
    lastSpokenRef.current.endedAtMs = Date.now();
    if (isMountedRef.current) {
      setCaptionText(finalCaption);
    }
    setSyncedState('idle');
    if (voiceModeActiveRef.current && !isProcessingTurnRef.current && isMountedRef.current) {
      window.setTimeout(() => {
        if (
          voiceModeActiveRef.current &&
          !isProcessingTurnRef.current &&
          assistantStateRef.current === 'idle' &&
          isMountedRef.current
        ) {
          void beginListeningTurn();
        }
      }, 240);
    }
  };

  const speakAndCaption = async (
    displayText: string,
    replyLanguage: 'ur' | 'en' | 'roman-ur' = 'en',
    spokenOverride?: string
  ) => {
    stopSpeaking(false);
    const spokenSource = stripMarkdownForSpeech(spokenOverride?.trim() || displayText);
    const captionPreview = spokenSource || displayText;

    if (isMountedRef.current) {
      setFullSpokenText(captionPreview);
      setCaptionText(captionPreview);
    }

    if (voiceMutedRef.current || !spokenSource) {
      handleAfterAssistantSpeech(captionPreview);
      return;
    }

    const chunks = buildCaptionTimeline(spokenSource);
    lastSpokenRef.current = {
      text: spokenSource,
      startedAtMs: Date.now(),
      endedAtMs: 0,
    };
    bargeInFramesRef.current = 0;
    setSyncedState('speaking');
    if (isMountedRef.current) {
      setCaptionText(chunks[0]?.text ?? captionPreview);
    }

    // 1. Try server-side Gemini TTS audio for consistent Urdu/English/Roman Urdu playback
    try {
      const res = await fetch('/api/assistant/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenSource, replyLanguage }),
      });

      if (res.ok) {
        if (assistantStateRef.current !== 'speaking') {
          return;
        }
        const { audioBase64, mimeType } = (await res.json()) as {
          audioBase64: string;
          mimeType: string;
        };
        const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
        audioElRef.current = audio;

        const syncLoop = () => {
          if (!audioElRef.current || audio.paused || audio.ended) return;
          if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
            const ratio = Math.min(1, audio.currentTime / audio.duration);
            if (isMountedRef.current) {
              setCaptionText(getCaptionAtProgress(chunks, ratio));
            }
          }
          captionRafRef.current = requestAnimationFrame(syncLoop);
        };

        audio.onplay = () => {
          captionRafRef.current = requestAnimationFrame(syncLoop);
        };
        audio.onended = () => {
          if (captionRafRef.current !== null) cancelAnimationFrame(captionRafRef.current);
          audioElRef.current = null;
          handleAfterAssistantSpeech(captionPreview);
        };
        audio.onerror = () => {
          if (captionRafRef.current !== null) cancelAnimationFrame(captionRafRef.current);
          audioElRef.current = null;
          handleAfterAssistantSpeech(captionPreview);
        };

        await audio.play();
        return;
      }
    } catch {
      // Fall back to browser speechSynthesis cleanly if audio playback or TTS fails
    }

    if (assistantStateRef.current !== 'speaking') {
      return;
    }

    // 2. Fallback: Browser Web Speech API with boundary caption sync
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(spokenSource);
      utterance.lang = replyLanguage === 'ur' ? 'ur-PK' : 'en-US';
      utterance.onboundary = (event) => {
        if (
          typeof event.charIndex === 'number' &&
          spokenSource.length > 0 &&
          assistantStateRef.current === 'speaking'
        ) {
          const upTo = spokenSource.slice(0, event.charIndex + (event.charLength || 8)).trim();
          if (upTo && isMountedRef.current) setCaptionText(upTo);
        }
      };
      utterance.onend = () => {
        handleAfterAssistantSpeech(captionPreview);
      };
      utterance.onerror = () => {
        handleAfterAssistantSpeech(captionPreview);
      };
      window.speechSynthesis.speak(utterance);
    } else {
      handleAfterAssistantSpeech(captionPreview);
    }
  };

  const handleAttachFiles = async (fileList: File[]) => {
    setErrorBanner(null);
    const added: ActiveAssistantFile[] = [];

    for (const f of fileList) {
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.xls')) {
        setErrorBanner(`"${f.name}" is a legacy binary .xls file. Please re-save as .xlsx first.`);
        continue;
      }
      if (lower.endsWith('.ppt')) {
        setErrorBanner(`"${f.name}" is a legacy binary .ppt file. Please re-save as .pptx first.`);
        continue;
      }

      const kind = fileKindFromName(f.name, f.type);
      if (!kind) continue;
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await f.arrayBuffer());
      } catch {
        setErrorBanner(`Could not read "${f.name}" from disk.`);
        continue;
      }
      let pageCount: number | undefined;
      let width: number | undefined;
      let height: number | undefined;

      if (kind === 'pdf') {
        try {
          pageCount = await getPdfPageCount(bytes);
        } catch (err) {
          setErrorBanner(
            err instanceof Error ? err.message : `Could not parse "${f.name}" as a valid PDF.`
          );
          continue;
        }
      }

      const defaultMime =
        kind === 'pdf'
          ? 'application/pdf'
          : kind === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : kind === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : kind === 'pptx'
          ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
          : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
          ? 'image/jpeg'
          : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/png';

      if (kind === 'image') {
        const dims = await readImageDimensions(bytes, f.type || defaultMime);
        if (!dims) {
          setErrorBanner(`Could not decode "${f.name}" as a valid image.`);
          continue;
        }
        width = dims.width;
        height = dims.height;
      }

      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: f.name,
        kind,
        bytes,
        mimeType: f.type || defaultMime,
        pageCount,
        width,
        height,
        isEditedCopy: false,
      });
    }

    if (added.length > 0) {
      setActiveFiles((prev) => [...prev, ...added]);
      const firstPdf = added.find((a) => a.kind === 'pdf');
      if (firstPdf) {
        setSelectedPdfId(firstPdf.id);
      }
      const names = added
        .map((a) => {
          if (a.pageCount) return `${a.name} (${a.pageCount}p)`;
          if (a.width && a.height) return `${a.name} (${a.width}×${a.height})`;
          return a.name;
        })
        .join(', ');
      setMessages((prev) => [
        ...prev,
        {
          id: `attach-${Date.now()}`,
          role: 'assistant',
          text: `Loaded ${names}. Tell me what you want to do next.`,
          timestamp: Date.now(),
        },
      ]);
    }
  };

  const ensureMicAnalyserMonitor = async (): Promise<boolean> => {
    if (micStreamRef.current && audioCtxRef.current && analyserRef.current) {
      return true;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;

        const floatBuf = new Float32Array(analyser.fftSize);
        if (vadIntervalRef.current !== null) {
          window.clearInterval(vadIntervalRef.current);
        }
        vadIntervalRef.current = window.setInterval(() => {
          if (!analyserRef.current || !voiceModeActiveRef.current) return;
          analyserRef.current.getFloatTimeDomainData(floatBuf);
          const rms = computeRmsLevel(floatBuf);

          if (assistantStateRef.current === 'listening' && isMountedRef.current) {
            const nextLevel = Math.min(1, rms * 8);
            micLevelRef.current = nextLevel;
            setMicLevel(nextLevel);
          } else if (isMountedRef.current && micLevelRef.current > 0) {
            micLevelRef.current = 0;
            setMicLevel(0);
          }

          // Hands-free interruption (barge-in) while assistant is speaking
          if (
            assistantStateRef.current === 'speaking' &&
            Date.now() - lastSpokenRef.current.startedAtMs > 550
          ) {
            if (rms >= 0.06) {
              bargeInFramesRef.current += 1;
              if (bargeInFramesRef.current >= 3) {
                bargeInFramesRef.current = 0;
                stopSpeaking(true);
              }
            } else {
              bargeInFramesRef.current = Math.max(0, bargeInFramesRef.current - 1);
            }
          }

          // VAD segmentation when running MediaRecorder fallback (no SpeechRecognition)
          if (
            !speechRecRef.current &&
            mediaRecorderRef.current &&
            mediaRecorderRef.current.state === 'recording' &&
            assistantStateRef.current === 'listening'
          ) {
            const decision = evaluateVadFrame(
              vadStateRef.current,
              rms,
              Date.now(),
              vadSegmentStartRef.current,
              DEFAULT_VAD_CONFIG
            );
            vadStateRef.current = decision.nextState;
            if (decision.action === 'commit') {
              suppressRecorderUploadRef.current = false;
              try {
                mediaRecorderRef.current.stop();
              } catch {
                // ignore
              }
            } else if (decision.action === 'discard_empty') {
              suppressRecorderUploadRef.current = true;
              try {
                mediaRecorderRef.current.stop();
              } catch {
                // ignore
              }
            }
          }
        }, 80);
      }
      return true;
    } catch (err) {
      const errName = err instanceof Error ? err.name || err.message : String(err);
      const classified = classifyMicrophoneError(errName);
      if (isMountedRef.current) {
        setVoiceNotice(classified.userMessage);
      }
      return false;
    }
  };

  const commitCapturedSpeech = (rawSpeech: string) => {
    const clean = rawSpeech.replace(/\s+/g, ' ').trim();
    const now = Date.now();
    if (
      !canCommitSpeechTurn({
        transcript: clean,
        isProcessing: isProcessingTurnRef.current,
        lastCommittedText: lastCommittedRef.current.text,
        lastCommittedAtMs: lastCommittedRef.current.atMs,
        nowMs: now,
      })
    ) {
      return;
    }
    if (
      shouldIgnoreEchoTranscript(
        clean,
        lastSpokenRef.current.text,
        now - lastSpokenRef.current.endedAtMs
      )
    ) {
      committedSpeechRef.current = '';
      interimSpeechRef.current = '';
      if (isMountedRef.current) setRecognizedInterim('');
      return;
    }

    lastCommittedRef.current = { text: clean, atMs: now };
    stopActiveCaptureOnly();
    void submitUserMessage(clean);
  };

  const startMediaRecorderSegment = async () => {
    if (!voiceModeActiveRef.current || isProcessingTurnRef.current) return;
    if (!micStreamRef.current || typeof MediaRecorder === 'undefined') {
      setVoiceNotice(classifyMicrophoneError('unsupported').userMessage);
      stopVoiceConversation();
      return;
    }
    try {
      const recorder = new MediaRecorder(micStreamRef.current);
      recordedChunksRef.current = [];
      vadStateRef.current = createInitialVadState();
      vadSegmentStartRef.current = Date.now();
      suppressRecorderUploadRef.current = false;
      mediaRecorderRef.current = recorder;
      setSyncedState('listening');

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        mediaRecorderRef.current = null;
        const shouldSkip = suppressRecorderUploadRef.current || !voiceModeActiveRef.current;
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        recordedChunksRef.current = [];

        if (shouldSkip || blob.size === 0) {
          if (voiceModeActiveRef.current && !isProcessingTurnRef.current && assistantStateRef.current !== 'speaking') {
            void startMediaRecorderSegment();
          }
          return;
        }

        setSyncedState('thinking');
        try {
          const fd = new FormData();
          fd.append('audio', blob, 'speech.webm');
          const res = await fetch('/api/assistant/transcribe', { method: 'POST', body: fd });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Voice transcription failed.');
          const transcript = String(data.transcript || '').trim();
          const now = Date.now();
          if (
            transcript &&
            !shouldIgnoreEchoTranscript(
              transcript,
              lastSpokenRef.current.text,
              now - lastSpokenRef.current.endedAtMs
            ) &&
            canCommitSpeechTurn({
              transcript,
              isProcessing: isProcessingTurnRef.current,
              lastCommittedText: lastCommittedRef.current.text,
              lastCommittedAtMs: lastCommittedRef.current.atMs,
              nowMs: now,
            })
          ) {
            lastCommittedRef.current = { text: transcript, atMs: now };
            await submitUserMessage(transcript);
          } else {
            setSyncedState('idle');
            if (voiceModeActiveRef.current) {
              void startMediaRecorderSegment();
            }
          }
        } catch (err) {
          setErrorBanner(formatAssistantErrorMessage(err));
          setSyncedState('idle');
          if (voiceModeActiveRef.current) {
            window.setTimeout(() => {
              if (voiceModeActiveRef.current && !isProcessingTurnRef.current) {
                void startMediaRecorderSegment();
              }
            }, 800);
          }
        }
      };

      recorder.start(250);
    } catch (err) {
      setVoiceNotice(classifyMicrophoneError(err instanceof Error ? err.name : 'unknown').userMessage);
      stopVoiceConversation();
    }
  };

  const beginListeningTurn = async () => {
    if (!voiceModeActiveRef.current || isProcessingTurnRef.current || !isMountedRef.current) return;
    stopActiveCaptureOnly();

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = speechLangRef.current;
        suppressRecRestartRef.current = false;
        committedSpeechRef.current = '';
        interimSpeechRef.current = '';
        speechRecRef.current = rec;
        setSyncedState('listening');
        setRecognizedInterim('');

        rec.onresult = (event) => {
          let newFinals = '';
          let liveInterim = '';
          const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
          for (let i = startIdx; i < event.results.length; i++) {
            const item = event.results[i];
            const textChunk = item[0]?.transcript || '';
            if (item.isFinal) {
              newFinals = mergeSpeechSegments(newFinals, textChunk);
            } else {
              liveInterim = mergeSpeechSegments(liveInterim, textChunk);
            }
          }
          if (newFinals) {
            committedSpeechRef.current = mergeSpeechSegments(committedSpeechRef.current, newFinals);
          }
          interimSpeechRef.current = liveInterim;
          const combined = mergeSpeechSegments(committedSpeechRef.current, interimSpeechRef.current);

          if (!combined) return;
          if (
            shouldIgnoreEchoTranscript(
              combined,
              lastSpokenRef.current.text,
              Date.now() - lastSpokenRef.current.endedAtMs
            )
          ) {
            return;
          }

          if (isMountedRef.current) {
            setRecognizedInterim(combined);
          }

          clearSilenceTimer();
          silenceTimerRef.current = window.setTimeout(() => {
            const toCommit = mergeSpeechSegments(
              committedSpeechRef.current,
              interimSpeechRef.current
            );
            if (toCommit && voiceModeActiveRef.current) {
              commitCapturedSpeech(toCommit);
            }
          }, 1450);
        };

        rec.onerror = (ev) => {
          if (ev.error === 'aborted') return;
          if (ev.error === 'no-speech') {
            return;
          }
          const classified = classifyMicrophoneError(ev.error);
          if (classified.code === 'permission-denied' || classified.code === 'no-device') {
            if (isMountedRef.current) setVoiceNotice(classified.userMessage);
            stopVoiceConversation();
            return;
          }
          if (isMountedRef.current) setVoiceNotice(classified.userMessage);
        };

        rec.onend = () => {
          const wasSuppressed = suppressRecRestartRef.current;
          speechRecRef.current = null;
          clearSilenceTimer();

          const remaining = mergeSpeechSegments(
            committedSpeechRef.current,
            interimSpeechRef.current
          );
          if (!wasSuppressed && remaining && voiceModeActiveRef.current && !isProcessingTurnRef.current) {
            commitCapturedSpeech(remaining);
            return;
          }

          if (
            !wasSuppressed &&
            voiceModeActiveRef.current &&
            !isProcessingTurnRef.current &&
            assistantStateRef.current !== 'speaking' &&
            isMountedRef.current
          ) {
            window.setTimeout(() => {
              if (
                voiceModeActiveRef.current &&
                !isProcessingTurnRef.current &&
                assistantStateRef.current !== 'speaking'
              ) {
                void beginListeningTurn();
              }
            }, 220);
          } else if (!voiceModeActiveRef.current && assistantStateRef.current === 'listening') {
            setSyncedState('idle');
          }
        };

        rec.start();
        return;
      } catch {
        // Fall through cleanly to MediaRecorder + VAD fallback
      }
    }

    await startMediaRecorderSegment();
  };

  const toggleVoiceMode = async () => {
    setErrorBanner(null);
    setVoiceNotice(null);

    if (voiceModeActiveRef.current) {
      stopVoiceConversation();
      return;
    }

    if (assistantStateRef.current === 'speaking') {
      stopSpeaking(false);
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const hasSpeechRec = Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
    const hasGetUserMedia = typeof navigator.mediaDevices?.getUserMedia === 'function';
    const micReady = await ensureMicAnalyserMonitor();

    if (!micReady && !hasSpeechRec) {
      if (!hasGetUserMedia) {
        setVoiceNotice(classifyMicrophoneError('unsupported').userMessage);
      }
      voiceModeActiveRef.current = false;
      setVoiceModeActive(false);
      setSyncedState('idle');
      return;
    }

    if (!micReady && hasSpeechRec && hasGetUserMedia) {
      // Permission was explicitly denied or no microphone device is available
      voiceModeActiveRef.current = false;
      setVoiceModeActive(false);
      setSyncedState('idle');
      return;
    }

    voiceModeActiveRef.current = true;
    setVoiceModeActive(true);
    await beginListeningTurn();
  };

  const updateWorkingPdf = (
    targetId: string,
    newBytes: Uint8Array,
    newName: string,
    pageCount: number,
    changeNote: string
  ) => {
    setActiveFiles((prev) =>
      prev.map((f) => {
        if (f.id !== targetId) return f;
        return {
          ...f,
          originalBytes: f.originalBytes ?? f.bytes,
          originalName: f.originalName ?? f.name,
          bytes: newBytes,
          name: newName,
          pageCount,
          isEditedCopy: true,
          changeLog: [...(f.changeLog ?? []), changeNote],
        };
      })
    );
  };

  const updateWorkingImage = (
    targetId: string,
    newBytes: Uint8Array,
    newName: string,
    mimeType: string,
    width: number,
    height: number,
    changeNote: string
  ) => {
    setActiveFiles((prev) =>
      prev.map((f) => {
        if (f.id !== targetId) return f;
        return {
          ...f,
          originalBytes: f.originalBytes ?? f.bytes,
          originalName: f.originalName ?? f.name,
          bytes: newBytes,
          name: newName,
          mimeType,
          width,
          height,
          isEditedCopy: true,
          changeLog: [...(f.changeLog ?? []), changeNote],
        };
      })
    );
  };

  const resolveTargetPdf = (plan: AssistantActionPlan): ActiveAssistantFile | null => {
    const pdfs = activeFiles.filter((f) => f.kind === 'pdf');
    if (pdfs.length === 0) return null;
    if (plan.targetFileNames && plan.targetFileNames.length > 0) {
      const wanted = plan.targetFileNames[0].toLowerCase();
      const matched = pdfs.find((p) => p.name.toLowerCase().includes(wanted));
      if (matched) return matched;
    }
    return selectedPdf ?? pdfs[0];
  };

  const resolveTargetByKind = (
    kind: 'docx' | 'xlsx' | 'pptx' | 'image',
    plan: AssistantActionPlan
  ): ActiveAssistantFile | null => {
    const matching = activeFiles.filter((f) => f.kind === kind);
    if (matching.length === 0) return null;
    if (plan.targetFileNames && plan.targetFileNames.length > 0) {
      const wanted = plan.targetFileNames[0].toLowerCase();
      const matched = matching.find((item) => item.name.toLowerCase().includes(wanted));
      if (matched) return matched;
    }
    return matching[matching.length - 1];
  };

  const executeEditBlocks = async (
    targetPdf: ActiveAssistantFile,
    edits: ReturnType<typeof evaluateTextEditPlan>['edits'],
    summaryLines: string[],
    replyLang: 'ur' | 'en' | 'roman-ur'
  ): Promise<{ replyText: string; outputs: AssistantArtifactOutput[]; changeSummary: string[] }> => {
    const formData = new FormData();
    const copy = new Uint8Array(targetPdf.bytes.byteLength);
    copy.set(targetPdf.bytes);
    formData.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), targetPdf.name);
    formData.append('edits', JSON.stringify(edits));
    formData.append('additions', JSON.stringify([]));
    if (settings.customNastaleeqFontBase64) {
      formData.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
    }

    const res = await fetch('/api/edit-pdf', { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to apply text edit to PDF.');
    }

    const editedBytes = new Uint8Array(await res.arrayBuffer());
    const pages = await getPdfPageCount(editedBytes);
    const editedName = targetPdf.name.endsWith('-edited.pdf')
      ? targetPdf.name
      : targetPdf.name.replace(/\.pdf$/i, '') + '-edited.pdf';

    updateWorkingPdf(targetPdf.id, editedBytes, editedName, pages, summaryLines.join(' | '));
    onFileProcessed('edit-pdf', editedName, editedBytes.length, pages);

    const artifact: AssistantArtifactOutput = {
      id: `out-${Date.now()}`,
      filename: editedName,
      mimeType: 'application/pdf',
      bytes: editedBytes,
      size: editedBytes.length,
      label: `Download Edited PDF (${editedName})`,
      kind: 'pdf',
    };

    const replyText =
      replyLang === 'ur'
        ? `تبدیلی مکمل ہو گئی ہے اور ایک نئی ترمیم شدہ کاپی محفوظ کر لی گئی ہے۔ آپ اب اسے پی ڈی ایف، ورڈ یا ایکسل میں ڈاؤن لوڈ کر سکتے ہیں۔`
        : replyLang === 'roman-ur'
        ? `Tabdeeli mukammal ho gayi hai aur asli file mehfooz rakh kar nayi edited copy bana di gayi hai. Ab aap isay PDF, Word, ya Excel mein download kar sakte hain.`
        : `Done! I updated the text directly in an edited copy while keeping your original file unchanged. You can download it now or export it to Word or Excel.`;

    return { replyText, outputs: [artifact], changeSummary: summaryLines };
  };

  const executeAssistantPlan = async (
    plan: AssistantActionPlan,
    confirmedDestructive = false
  ): Promise<{
    replyText: string;
    outputs?: AssistantArtifactOutput[];
    changeSummary?: string[];
    pendingConfirmation?: AssistantChatMessage['pendingConfirmation'];
  }> => {
    setPendingAmbiguity(null);

    if (plan.action === 'none' || plan.action === 'clarify' || plan.needsClarification) {
      return {
        replyText: plan.clarificationQuestion || plan.assistantReply,
      };
    }

    if (
      (plan.action === 'confirm_destructive' || plan.requiresDestructiveConfirmation) &&
      !confirmedDestructive
    ) {
      return {
        replyText: plan.assistantReply,
        pendingConfirmation: {
          summary:
            plan.destructiveSummary ||
            `Permanently modify/delete pages (${plan.pageSpec || 'selected'}) from the active document`,
          plan: { ...plan, action: 'delete_pages', requiresDestructiveConfirmation: false },
          resolved: false,
        },
      };
    }

    const pdfTarget = resolveTargetPdf(plan);
    const docxTarget = resolveTargetByKind('docx', plan);
    const xlsxTarget = resolveTargetByKind('xlsx', plan);
    const pptxTarget = resolveTargetByKind('pptx', plan);
    const imageTarget = resolveTargetByKind('image', plan);

    switch (plan.action) {
      case 'edit_text': {
        if (!pdfTarget) {
          return {
            replyText: 'Please upload a PDF file first so I can edit text inside it.',
          };
        }
        if (!plan.editInstruction?.searchText || plan.editInstruction.replacementText === undefined) {
          return {
            replyText: 'Please tell me the exact existing text and the new replacement text.',
          };
        }

        const evalRes = evaluateTextEditPlan(activePdfBlocks, plan.editInstruction, settings);
        if (evalRes.status === 'not_found') {
          return {
            replyText: evalRes.clarificationQuestion || `Could not find "${plan.editInstruction.searchText}".`,
          };
        }
        if (evalRes.status === 'ambiguous') {
          setPendingAmbiguity({
            searchText: plan.editInstruction.searchText,
            replacementText: plan.editInstruction.replacementText,
            matches: evalRes.matches,
          });
          return {
            replyText: evalRes.clarificationQuestion || 'Multiple matches found. Please choose which one to update.',
          };
        }

        const summaryLines = evalRes.edits.map(
          (e) => `Page ${e.pageNumber}: "${e.originalText}" → "${e.newText}"`
        );
        return await executeEditBlocks(pdfTarget, evalRes.edits, summaryLines, plan.replyLanguage);
      }

      case 'export_edited_pdf': {
        if (!pdfTarget) {
          return { replyText: 'No active PDF document is loaded yet.' };
        }
        const outName = pdfTarget.name.endsWith('.pdf') ? pdfTarget.name : `${pdfTarget.name}.pdf`;
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: pdfTarget.bytes,
              size: pdfTarget.bytes.length,
              label: `Download ${pdfTarget.isEditedCopy ? 'Edited PDF' : 'PDF'}`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'pdf_to_word': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to convert to Word.' };
        }
        const fd = new FormData();
        const copy = new Uint8Array(pdfTarget.bytes.byteLength);
        copy.set(pdfTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), pdfTarget.name);
        fd.append('urduFont', settings.urduFont);

        const res = await fetch('/api/pdf-to-word', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'PDF to Word conversion failed.');
        }
        const docxBytes = new Uint8Array(await res.arrayBuffer());
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '.docx';
        onFileProcessed('pdf-to-word', outName, docxBytes.length, pdfTarget.pageCount);
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              bytes: docxBytes,
              size: docxBytes.length,
              label: `Download Word (${outName})`,
              kind: 'docx',
            },
          ],
        };
      }

      case 'word_to_pdf': {
        if (!docxTarget) {
          return { replyText: 'Please upload a .docx Word file first to convert to PDF.' };
        }
        const fd = new FormData();
        const copy = new Uint8Array(docxTarget.bytes.byteLength);
        copy.set(docxTarget.bytes);
        fd.append(
          'file',
          new Blob([copy.buffer], {
            type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          }),
          docxTarget.name
        );
        fd.append('urduFont', settings.urduFont);
        if (settings.customNastaleeqFontBase64) {
          fd.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
        }

        const res = await fetch('/api/word-to-pdf', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Word to PDF conversion failed.');
        }
        const pdfBytes = new Uint8Array(await res.arrayBuffer());
        const pages = await getPdfPageCount(pdfBytes);
        const outName = docxTarget.name.replace(/\.docx$/i, '') + '.pdf';
        onFileProcessed('word-to-pdf', outName, pdfBytes.length, pages);

        // Also register converted PDF as active working PDF for continuity!
        const newPdfId = `conv-${Date.now()}`;
        setActiveFiles((prev) => [
          ...prev,
          {
            id: newPdfId,
            name: outName,
            kind: 'pdf',
            bytes: pdfBytes,
            mimeType: 'application/pdf',
            pageCount: pages,
          },
        ]);
        setSelectedPdfId(newPdfId);

        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: pdfBytes,
              size: pdfBytes.length,
              label: `Download PDF (${outName})`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'pdf_to_excel': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to export to Excel.' };
        }
        const fd = new FormData();
        const copy = new Uint8Array(pdfTarget.bytes.byteLength);
        copy.set(pdfTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), pdfTarget.name);
        fd.append('sheetMode', plan.excelSheetMode || 'separate');
        const res = await fetch('/api/pdf-to-excel', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'PDF to Excel conversion failed.');
        }
        const xlsxBytes = new Uint8Array(await res.arrayBuffer());
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '.xlsx';
        onFileProcessed('pdf-to-excel', outName, xlsxBytes.length, pdfTarget.pageCount);
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              bytes: xlsxBytes,
              size: xlsxBytes.length,
              label: `Download Excel (${outName})`,
              kind: 'xlsx',
            },
          ],
        };
      }

      case 'excel_to_pdf': {
        if (!xlsxTarget) {
          return { replyText: 'Please upload an Excel (.xlsx) workbook first to convert to PDF.' };
        }
        const fd = new FormData();
        const copy = new Uint8Array(xlsxTarget.bytes.byteLength);
        copy.set(xlsxTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: xlsxTarget.mimeType }), xlsxTarget.name);
        fd.append('urduFont', settings.urduFont);
        if (settings.customNastaleeqFontBase64) {
          fd.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
        }

        const res = await fetch('/api/excel-to-pdf', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Excel to PDF conversion failed.');
        }
        const pdfBytes = new Uint8Array(await res.arrayBuffer());
        const pages = await getPdfPageCount(pdfBytes);
        const outName = xlsxTarget.name.replace(/\.xlsx?$/i, '') + '.pdf';
        onFileProcessed('excel-to-pdf', outName, pdfBytes.length, pages);

        const newPdfId = `conv-xlsx-${Date.now()}`;
        setActiveFiles((prev) => [
          ...prev,
          {
            id: newPdfId,
            name: outName,
            kind: 'pdf',
            bytes: pdfBytes,
            mimeType: 'application/pdf',
            pageCount: pages,
          },
        ]);
        setSelectedPdfId(newPdfId);

        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: pdfBytes,
              size: pdfBytes.length,
              label: `Download PDF (${pages} page${pages === 1 ? '' : 's'})`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'pdf_to_pptx': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to convert to PowerPoint.' };
        }
        const mode = plan.pptxMode || 'editable';
        const fd = new FormData();
        const copy = new Uint8Array(pdfTarget.bytes.byteLength);
        copy.set(pdfTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), pdfTarget.name);
        fd.append('mode', mode);

        if (mode === 'image-based') {
          const total = pdfTarget.pageCount ?? (await getPdfPageCount(pdfTarget.bytes));
          const pageNums = Array.from({ length: total }, (_, idx) => idx + 1);
          const doc = await loadPdfJsDocument(pdfTarget.bytes);
          const pageDims: Array<{ widthPts: number; heightPts: number }> = [];
          try {
            for (const p of pageNums) {
              const page = await doc.getPage(p);
              const vp = page.getViewport({ scale: 1 });
              pageDims.push({ widthPts: vp.width, heightPts: vp.height });
            }
          } finally {
            await doc.cleanup().catch(() => undefined);
          }

          const images = await convertPdfPagesToImages(pdfTarget.bytes, pdfTarget.name, {
            pages: pageNums,
            format: 'jpg',
            scale: total > 10 ? 1.35 : 1.75,
            quality: 0.85,
          });
          const renderedSlides = images.map((img, idx) => ({
            pageNumber: img.pageNumber,
            dataBase64: img.dataUrl,
            widthPts: pageDims[idx]?.widthPts ?? 960,
            heightPts: pageDims[idx]?.heightPts ?? 540,
          }));
          fd.append('renderedSlides', JSON.stringify(renderedSlides));
        }

        const res = await fetch('/api/pdf-to-pptx', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'PDF to PowerPoint conversion failed.');
        }
        const pptxBytes = new Uint8Array(await res.arrayBuffer());
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '.pptx';
        onFileProcessed('pdf-to-pptx', outName, pptxBytes.length, pdfTarget.pageCount);
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              bytes: pptxBytes,
              size: pptxBytes.length,
              label: `Download PowerPoint (${outName})`,
              kind: 'pptx',
            },
          ],
        };
      }

      case 'pptx_to_pdf': {
        if (!pptxTarget) {
          return {
            replyText: 'Please upload a PowerPoint (.pptx) file first to convert to PDF.',
          };
        }
        const fd = new FormData();
        const copy = new Uint8Array(pptxTarget.bytes.byteLength);
        copy.set(pptxTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: pptxTarget.mimeType }), pptxTarget.name);
        fd.append('urduFont', settings.urduFont);
        if (settings.customNastaleeqFontBase64) {
          fd.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
        }

        const res = await fetch('/api/pptx-to-pdf', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'PowerPoint to PDF conversion failed.');
        }
        const pdfBytes = new Uint8Array(await res.arrayBuffer());
        const pages = await getPdfPageCount(pdfBytes);
        const outName = pptxTarget.name.replace(/\.pptx?$/i, '') + '.pdf';
        onFileProcessed('pptx-to-pdf', outName, pdfBytes.length, pages);

        const newPdfId = `conv-pptx-${Date.now()}`;
        setActiveFiles((prev) => [
          ...prev,
          {
            id: newPdfId,
            name: outName,
            kind: 'pdf',
            bytes: pdfBytes,
            mimeType: 'application/pdf',
            pageCount: pages,
          },
        ]);
        setSelectedPdfId(newPdfId);

        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: pdfBytes,
              size: pdfBytes.length,
              label: `Download PDF (${pages} slide${pages === 1 ? '' : 's'})`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'merge_pdfs': {
        const pdfs = activeFiles.filter((f) => f.kind === 'pdf');
        if (pdfs.length < 2) {
          return {
            replyText: 'Please upload at least two PDF files so I can merge them together.',
          };
        }
        const merged = await mergePdfBuffers(pdfs.map((p) => ({ name: p.name, bytes: p.bytes })));
        const pages = await getPdfPageCount(merged);
        const outName = 'sanvix-merged.pdf';
        onFileProcessed('merge-pdf', outName, merged.length, pages);
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: merged,
              size: merged.length,
              label: `Download Merged PDF (${pages} pages)`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'split_pdf': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to split.' };
        }
        const total = pdfTarget.pageCount ?? (await getPdfPageCount(pdfTarget.bytes));
        const mode = plan.splitMode || 'ranges';
        const rangeStr = plan.pageSpec || '';
        if (mode !== 'every-page' && !rangeStr) {
          return {
            replyText:
              'Which pages would you like to split? For example, say "1-3" or "split every page".',
          };
        }
        const parsed = mode === 'every-page' ? { pages: [], error: undefined } : parsePageRanges(rangeStr, total);
        if (parsed.error) {
          return { replyText: parsed.error };
        }
        const splitOutputs = await splitPdfByMode(
          pdfTarget.bytes,
          pdfTarget.name,
          mode,
          rangeStr,
          parsed.pages
        );
        onFileProcessed('split-pdf', pdfTarget.name, pdfTarget.bytes.length, total);

        if (splitOutputs.length === 1) {
          const single = splitOutputs[0];
          return {
            replyText: plan.assistantReply,
            outputs: [
              {
                id: `out-${Date.now()}`,
                filename: single.filename,
                mimeType: 'application/pdf',
                bytes: single.bytes,
                size: single.bytes.length,
                label: `Download ${single.pageLabel} (${single.filename})`,
                kind: 'pdf',
              },
            ],
          };
        }

        const zipBytes = await createZipFromFiles(splitOutputs);
        const zipName = `${pdfTarget.name.replace(/\.pdf$/i, '')}-split.zip`;
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: zipName,
              mimeType: 'application/zip',
              bytes: zipBytes,
              size: zipBytes.length,
              label: `Download ${splitOutputs.length} Split PDFs (.zip)`,
              kind: 'zip',
            },
          ],
        };
      }

      case 'compress_pdf': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to compress.' };
        }
        const fd = new FormData();
        const copy = new Uint8Array(pdfTarget.bytes.byteLength);
        copy.set(pdfTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), pdfTarget.name);
        fd.append('level', plan.compressionLevel || settings.defaultCompression);
        const res = await fetch('/api/compress-pdf', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'PDF compression failed.');
        }
        const compressedBytes = new Uint8Array(await res.arrayBuffer());
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '-compressed.pdf';
        onFileProcessed('compress-pdf', outName, compressedBytes.length, pdfTarget.pageCount);
        return {
          replyText: `${plan.assistantReply} (${formatFileSize(pdfTarget.bytes.length)} → ${formatFileSize(compressedBytes.length)})`,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: compressedBytes,
              size: compressedBytes.length,
              label: `Download Compressed PDF (${formatFileSize(compressedBytes.length)})`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'rotate_pdf': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to rotate pages.' };
        }
        const total = pdfTarget.pageCount ?? (await getPdfPageCount(pdfTarget.bytes));
        const angle = plan.rotationAngle || 90;
        const spec = (plan.pageSpec || 'all').trim().toLowerCase();
        const targetPages =
          spec === 'all'
            ? Array.from({ length: total }, (_, idx) => idx + 1)
            : parsePageRanges(spec, total).pages;
        if (targetPages.length === 0) {
          return { replyText: `Please specify valid page numbers between 1 and ${total}, or say "all pages".` };
        }
        const rotations: Record<number, number> = {};
        for (const p of targetPages) rotations[p] = angle;
        const rotatedBytes = await rotatePdfDocument(pdfTarget.bytes, rotations);
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '-rotated.pdf';
        updateWorkingPdf(pdfTarget.id, rotatedBytes, outName, total, `Rotated pages ${targetPages.join(', ')} by ${angle}°`);
        onFileProcessed('rotate-pdf', outName, rotatedBytes.length, total);
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: rotatedBytes,
              size: rotatedBytes.length,
              label: `Download Rotated PDF`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'extract_pages': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to extract pages.' };
        }
        const total = pdfTarget.pageCount ?? (await getPdfPageCount(pdfTarget.bytes));
        const parsed = parsePageRanges(plan.pageSpec || '', total);
        if (parsed.error || parsed.pages.length === 0) {
          return { replyText: parsed.error || `Tell me which pages (1–${total}) to extract.` };
        }
        const outBytes = await extractPdfPages(pdfTarget.bytes, parsed.pages);
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '-extracted.pdf';
        onFileProcessed('extract-pages', outName, outBytes.length, parsed.pages.length);
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: outBytes,
              size: outBytes.length,
              label: `Download Extracted PDF (${parsed.pages.length} pages)`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'delete_pages': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first.' };
        }
        if (!confirmedDestructive) {
          return {
            replyText:
              plan.assistantReply ||
              `Are you sure you want to delete pages ${plan.pageSpec || ''} from ${pdfTarget.name}?`,
            pendingConfirmation: {
              summary: `Delete pages ${plan.pageSpec || 'selected'} from ${pdfTarget.name}`,
              plan: { ...plan, action: 'delete_pages', requiresDestructiveConfirmation: false },
              resolved: false,
            },
          };
        }
        const total = pdfTarget.pageCount ?? (await getPdfPageCount(pdfTarget.bytes));
        const parsed = parsePageRanges(plan.pageSpec || '', total);
        if (parsed.error || parsed.pages.length === 0) {
          return { replyText: parsed.error || `Please specify valid pages between 1 and ${total} to delete.` };
        }
        const updatedBytes = await deletePdfPages(pdfTarget.bytes, parsed.pages);
        const newTotal = await getPdfPageCount(updatedBytes);
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '-trimmed.pdf';
        updateWorkingPdf(pdfTarget.id, updatedBytes, outName, newTotal, `Deleted pages ${parsed.pages.join(', ')}`);
        onFileProcessed('delete-pages', outName, updatedBytes.length, newTotal);
        return {
          replyText: `Deleted page(s) ${parsed.pages.join(', ')} and created updated copy "${outName}" (${newTotal} pages remaining).`,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: updatedBytes,
              size: updatedBytes.length,
              label: `Download Updated PDF (${newTotal} pages)`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'organize_pages': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to organize pages.' };
        }
        const total = pdfTarget.pageCount ?? (await getPdfPageCount(pdfTarget.bytes));
        const order = (plan.pageOrder || []).filter((p) => Number.isInteger(p) && p >= 1 && p <= total);
        if (order.length === 0) {
          return { replyText: `Tell me the desired page sequence using pages 1–${total} (e.g., "3, 1, 2").` };
        }
        const outBytes = await organizePdfPages(
          pdfTarget.bytes,
          order.map((p) => ({ sourcePage: p, rotationDelta: 0 }))
        );
        const outName = pdfTarget.name.replace(/\.pdf$/i, '') + '-organized.pdf';
        updateWorkingPdf(pdfTarget.id, outBytes, outName, order.length, `Reordered pages: ${order.join(', ')}`);
        onFileProcessed('organize-pages', outName, outBytes.length, order.length);
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType: 'application/pdf',
              bytes: outBytes,
              size: outBytes.length,
              label: `Download Reorganized PDF`,
              kind: 'pdf',
            },
          ],
        };
      }

      case 'pdf_to_images': {
        if (!pdfTarget) {
          return { replyText: 'Please upload a PDF file first to export images.' };
        }
        const total = pdfTarget.pageCount ?? (await getPdfPageCount(pdfTarget.bytes));
        const spec = (plan.pageSpec || 'all').trim().toLowerCase();
        const pages =
          spec === 'all'
            ? Array.from({ length: total }, (_, idx) => idx + 1)
            : parsePageRanges(spec, total).pages;
        if (pages.length === 0) {
          return { replyText: `Specify pages (1–${total}) or say "all" to export as images.` };
        }
        const format = plan.imageFormat || settings.defaultImageFormat;
        const imgs = await convertPdfPagesToImages(pdfTarget.bytes, pdfTarget.name, {
          pages,
          format,
          scale: 2,
          quality: 0.92,
        });
        onFileProcessed('pdf-to-images', pdfTarget.name, pdfTarget.bytes.length, pages.length);
        if (imgs.length === 1) {
          const single = imgs[0];
          return {
            replyText: plan.assistantReply,
            outputs: [
              {
                id: `out-${Date.now()}`,
                filename: single.filename,
                mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
                bytes: single.bytes,
                size: single.bytes.length,
                label: `Download ${single.filename}`,
                kind: format,
              },
            ],
          };
        }
        const zipBytes = await createZipFromFiles(imgs);
        const zipName = `${pdfTarget.name.replace(/\.pdf$/i, '')}-images.zip`;
        return {
          replyText: plan.assistantReply,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: zipName,
              mimeType: 'application/zip',
              bytes: zipBytes,
              size: zipBytes.length,
              label: `Download ${imgs.length} Images (.zip)`,
              kind: 'zip',
            },
          ],
        };
      }

      case 'png_to_jpg':
      case 'jpg_to_png': {
        if (!imageTarget) {
          return {
            replyText: 'Please upload an image file (PNG or JPG) first so I can convert it.',
          };
        }
        const targetFormat = plan.action === 'png_to_jpg' ? 'jpg' : 'png';
        const fd = new FormData();
        const copy = new Uint8Array(imageTarget.bytes.byteLength);
        copy.set(imageTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: imageTarget.mimeType }), imageTarget.name);
        fd.append('targetFormat', targetFormat);
        fd.append('quality', String(plan.quality ?? 90));
        fd.append('backgroundColor', plan.backgroundColor || '#ffffff');

        const res = await fetch('/api/image/process', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Image conversion failed.');
        }
        const outBytes = base64ToUint8Array(data.outputBase64);
        const outName = String(data.outputName || `converted.${targetFormat}`);
        const mimeType = String(
          data.mimeType || (targetFormat === 'jpg' ? 'image/jpeg' : 'image/png')
        );
        updateWorkingImage(
          imageTarget.id,
          outBytes,
          outName,
          mimeType,
          Number(data.outputWidth || imageTarget.width || 0),
          Number(data.outputHeight || imageTarget.height || 0),
          `Converted to ${targetFormat.toUpperCase()}`
        );
        onFileProcessed(plan.action === 'png_to_jpg' ? 'png-to-jpg' : 'jpg-to-png', outName, outBytes.length);
        return {
          replyText: `${plan.assistantReply} (${data.outputWidth}×${data.outputHeight}, ${formatFileSize(outBytes.length)})`,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType,
              bytes: outBytes,
              size: outBytes.length,
              label: `Download ${targetFormat.toUpperCase()} (${outName})`,
              kind: targetFormat,
            },
          ],
        };
      }

      case 'image_resize':
      case 'image_upscale':
      case 'image_downscale': {
        if (!imageTarget) {
          return { replyText: 'Please upload an image file first so I can resize or scale it.' };
        }
        let targetW = plan.targetWidth;
        let targetH = plan.targetHeight;

        if (!targetW && !targetH) {
          const pct =
            plan.scalePercent ||
            (plan.action === 'image_upscale' ? 200 : plan.action === 'image_downscale' ? 50 : 0);
          if (!pct || pct <= 0) {
            return {
              replyText:
                'What width, height (in pixels), or scale percentage would you like for this image?',
            };
          }
          const dims =
            imageTarget.width && imageTarget.height
              ? { width: imageTarget.width, height: imageTarget.height }
              : await readImageDimensions(imageTarget.bytes, imageTarget.mimeType);
          if (!dims) {
            throw new Error('Could not read source image dimensions.');
          }
          targetW = Math.max(16, Math.round((dims.width * pct) / 100));
          targetH = Math.max(16, Math.round((dims.height * pct) / 100));
        }

        const fd = new FormData();
        const copy = new Uint8Array(imageTarget.bytes.byteLength);
        copy.set(imageTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: imageTarget.mimeType }), imageTarget.name);
        fd.append('targetFormat', 'preserve');
        if (targetW) fd.append('width', String(targetW));
        if (targetH) fd.append('height', String(targetH));
        fd.append('quality', String(plan.quality ?? 92));
        fd.append('kernel', 'lanczos3');

        const res = await fetch('/api/image/process', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Image resizing failed.');
        }
        const outBytes = base64ToUint8Array(data.outputBase64);
        const outExt = (data.extension === 'png' || data.extension === 'webp' ? data.extension : 'jpg') as
          | 'png'
          | 'jpg'
          | 'webp';
        const suffix =
          plan.action === 'image_upscale'
            ? '-upscaled'
            : plan.action === 'image_downscale'
            ? '-downscaled'
            : '-resized';
        const baseNoExt = imageTarget.name.replace(/\.[^.]+$/, '');
        const outName = `${baseNoExt}${suffix}.${outExt}`;
        const mimeType = String(data.mimeType || imageTarget.mimeType);
        const toolId: ToolId =
          plan.action === 'image_upscale'
            ? 'image-upscale'
            : plan.action === 'image_downscale'
            ? 'image-downscale'
            : 'image-resize';

        updateWorkingImage(
          imageTarget.id,
          outBytes,
          outName,
          mimeType,
          Number(data.outputWidth || targetW || 0),
          Number(data.outputHeight || targetH || 0),
          `${data.originalWidth}×${data.originalHeight} → ${data.outputWidth}×${data.outputHeight}`
        );
        onFileProcessed(toolId, outName, outBytes.length);

        return {
          replyText: `${plan.assistantReply} (${data.originalWidth}×${data.originalHeight} → ${data.outputWidth}×${data.outputHeight})`,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType,
              bytes: outBytes,
              size: outBytes.length,
              label: `Download ${data.outputWidth}×${data.outputHeight} (${formatFileSize(outBytes.length)})`,
              kind: outExt,
            },
          ],
        };
      }

      case 'image_compress': {
        if (!imageTarget) {
          return { replyText: 'Please upload an image file first so I can compress it.' };
        }
        const quality =
          plan.quality ??
          (plan.compressionLevel === 'low' ? 86 : plan.compressionLevel === 'high' ? 48 : 70);
        const fd = new FormData();
        const copy = new Uint8Array(imageTarget.bytes.byteLength);
        copy.set(imageTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: imageTarget.mimeType }), imageTarget.name);
        fd.append('targetFormat', 'preserve');
        fd.append('quality', String(quality));
        if (plan.targetSizeKb && plan.targetSizeKb > 0) {
          fd.append('targetSizeKb', String(plan.targetSizeKb));
        }
        if (plan.targetWidth) fd.append('width', String(plan.targetWidth));
        if (plan.targetHeight) fd.append('height', String(plan.targetHeight));

        const res = await fetch('/api/image/compress', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Image compression failed.');
        }
        const outBytes = base64ToUint8Array(data.outputBase64);
        const outName = String(data.outputName || imageTarget.name);
        const outExt = (data.extension === 'png' || data.extension === 'webp' ? data.extension : 'jpg') as
          | 'png'
          | 'jpg'
          | 'webp';
        const mimeType = String(data.mimeType || imageTarget.mimeType);

        updateWorkingImage(
          imageTarget.id,
          outBytes,
          outName,
          mimeType,
          Number(data.outputWidth || imageTarget.width || 0),
          Number(data.outputHeight || imageTarget.height || 0),
          `Compressed ${formatFileSize(imageTarget.bytes.length)} → ${formatFileSize(outBytes.length)}`
        );
        onFileProcessed('image-compress', outName, outBytes.length);

        return {
          replyText: `${plan.assistantReply} (${formatFileSize(imageTarget.bytes.length)} → ${formatFileSize(outBytes.length)})`,
          outputs: [
            {
              id: `out-${Date.now()}`,
              filename: outName,
              mimeType,
              bytes: outBytes,
              size: outBytes.length,
              label: `Download Compressed (${formatFileSize(outBytes.length)})`,
              kind: outExt,
            },
          ],
        };
      }

      case 'passport_photo': {
        if (!imageTarget) {
          return {
            replyText: 'Please upload a portrait photo first so I can prepare your passport photo.',
          };
        }
        if (!plan.passportPreset && !(plan.targetWidth && plan.targetHeight)) {
          return {
            replyText:
              'Which country or passport size do you need? For example: Pakistan/UK/Schengen (35×45 mm), US/India (2×2 in), Canada (50×70 mm), UAE/Saudi (40×60 mm), or China (33×48 mm).',
          };
        }

        const preset = getPassportPresetById(plan.passportPreset || 'pk-uk-eu-35x45');
        const widthVal = plan.passportPreset === 'custom' && plan.targetWidth ? plan.targetWidth : preset.width;
        const heightVal = plan.passportPreset === 'custom' && plan.targetHeight ? plan.targetHeight : preset.height;
        const unitVal = preset.unit;
        const dpiVal = plan.passportDpi || 300;
        const formatVal = plan.imageFormat || 'jpg';

        const fd = new FormData();
        const copy = new Uint8Array(imageTarget.bytes.byteLength);
        copy.set(imageTarget.bytes);
        fd.append('file', new Blob([copy.buffer], { type: imageTarget.mimeType }), imageTarget.name);
        fd.append('width', String(widthVal));
        fd.append('height', String(heightVal));
        fd.append('unit', unitVal);
        fd.append('dpi', String(dpiVal));
        fd.append('format', formatVal);
        fd.append('backgroundColor', plan.backgroundColor || '#ffffff');
        fd.append(
          'sheet',
          JSON.stringify({ enabled: true, paper: '4x6', copies: 8, spacingMm: 2 })
        );

        const res = await fetch('/api/image/passport', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Passport photo generation failed.');
        }

        const singleBytes = base64ToUint8Array(data.singlePhoto.outputBase64);
        const outputs: AssistantArtifactOutput[] = [
          {
            id: `out-single-${Date.now()}`,
            filename: data.singlePhoto.outputName,
            mimeType: data.singlePhoto.mimeType,
            bytes: singleBytes,
            size: singleBytes.length,
            label: `Download Passport Photo (${data.singlePhoto.outputWidth}×${data.singlePhoto.outputHeight} px)`,
            kind: formatVal,
          },
        ];

        if (data.printSheet?.outputBase64) {
          const sheetBytes = base64ToUint8Array(data.printSheet.outputBase64);
          outputs.push({
            id: `out-sheet-${Date.now() + 1}`,
            filename: data.printSheet.outputName,
            mimeType: data.printSheet.mimeType,
            bytes: sheetBytes,
            size: sheetBytes.length,
            label: `Download 4×6 Print Sheet (${data.printSheet.placedCount} photos)`,
            kind: formatVal,
          });
        }

        onFileProcessed('passport-photo', data.singlePhoto.outputName, singleBytes.length);
        return {
          replyText: `${plan.assistantReply} (${preset.label} at ${dpiVal} DPI)`,
          outputs,
        };
      }

      case 'share_file': {
        const shareCandidate = latestOutputRef.current
          ? {
              filename: latestOutputRef.current.filename,
              mimeType: latestOutputRef.current.mimeType,
              bytes: latestOutputRef.current.bytes,
              sourceLabel: 'Generated Output',
            }
          : selectedPdf
          ? {
              filename: selectedPdf.name,
              mimeType: selectedPdf.mimeType,
              bytes: selectedPdf.bytes,
              sourceLabel: 'Active PDF',
            }
          : activeFiles[0]
          ? {
              filename: activeFiles[0].name,
              mimeType: activeFiles[0].mimeType,
              bytes: activeFiles[0].bytes,
              sourceLabel: 'Active File',
            }
          : null;

        if (!shareCandidate) {
          return {
            replyText:
              'Please upload or generate a file first so I can open the Share dialog for it.',
          };
        }

        openShareModal(shareCandidate);
        return {
          replyText: `I opened the Share dialog for "${shareCandidate.filename}". Confirm the recipient details and choose WhatsApp or another app from your share options.`,
        };
      }

      case 'search_tools': {
        const query = (plan.searchQuery || '').trim();
        const found = filterTools(PDF_TOOLS, 'all', query).slice(0, 6);
        setMatchedTools(found.map((t) => t.id));
        if (found.length === 0) {
          return {
            replyText: `No tools found matching "${query}". Try searching for Word, Excel, PowerPoint, Merge, Split, Compress, or Image Resize.`,
          };
        }
        return {
          replyText: `Found ${found.length} tool(s)${query ? ` for "${query}"` : ''}: ${found
            .map((t) => t.title)
            .join(', ')}. Click any tool chip below to open it.`,
        };
      }

      case 'open_tool': {
        if (!plan.targetToolId) {
          return { replyText: 'Which Sanvix PDF tool would you like me to open?' };
        }
        const toolMeta = getToolById(plan.targetToolId);
        const passFile = selectedPdf
          ? [bytesToFile(selectedPdf.bytes, selectedPdf.name, selectedPdf.mimeType)]
          : activeFiles[0]
          ? [bytesToFile(activeFiles[0].bytes, activeFiles[0].name, activeFiles[0].mimeType)]
          : undefined;
        onOpenTool(plan.targetToolId, passFile);
        return {
          replyText: `Opening ${toolMeta?.title || plan.targetToolId} now.`,
        };
      }

      case 'open_admin_analytics': {
        if (!isAdmin) {
          return {
            replyText:
              'Access denied. Admin Analytics is strictly restricted to the authorized administrator Gmail account.',
          };
        }
        const token = await getIdToken();
        if (!token) {
          return {
            replyText:
              'Please sign in with the authorized administrator Gmail account before opening Admin Analytics.',
          };
        }
        const check = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const me = (await check.json().catch(() => ({}))) as { isAdmin?: boolean };
        if (!check.ok || !me.isAdmin) {
          return {
            replyText:
              'Access denied by the server. Only authorized administrators can view Admin Analytics.',
          };
        }
        onOpenAdmin?.();
        return {
          replyText: 'Opening the Admin Analytics Dashboard.',
        };
      }

      default:
        return { replyText: plan.assistantReply };
    }
  };

  const submitUserMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isProcessingTurnRef.current) return;

    isProcessingTurnRef.current = true;
    stopSpeaking(false);
    stopActiveCaptureOnly();
    setErrorBanner(null);
    setInputText('');

    const userMsg: AssistantChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };
    const nextHistory = [...messagesRef.current, userMsg];
    messagesRef.current = nextHistory;
    setMessages(nextHistory);
    setSyncedState('thinking');

    try {
      const filesSnapshot = activeFilesRef.current;
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          activeFiles: filesSnapshot.map((f) => ({
            name: f.name,
            kind: f.kind,
            pageCount: f.pageCount,
            isEditedCopy: f.isEditedCopy,
          })),
          activePdfBlocks: activePdfBlocksRef.current,
          activePdfName: selectedPdfRef.current?.name,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to reach AI Assistant.');
      }

      const plan = data.plan as AssistantActionPlan;
      const execution = await executeAssistantPlan(plan, false);
      if (execution.outputs && execution.outputs.length > 0) {
        latestOutputRef.current = execution.outputs[0];
      }

      const assistantMsg: AssistantChatMessage = {
        id: `asst-${Date.now()}`,
        role: 'assistant',
        text: execution.replyText,
        timestamp: Date.now(),
        changeSummary: execution.changeSummary,
        outputs: execution.outputs,
        pendingConfirmation: execution.pendingConfirmation,
      };
      setMessages((prev) => {
        const updated = [...prev, assistantMsg];
        messagesRef.current = updated;
        return updated;
      });
      isProcessingTurnRef.current = false;
      await speakAndCaption(execution.replyText, plan.replyLanguage, plan.spokenReply);
    } catch (err) {
      isProcessingTurnRef.current = false;
      setErrorBanner(formatAssistantErrorMessage(err));
      setSyncedState('idle');
      if (voiceModeActiveRef.current && isMountedRef.current) {
        window.setTimeout(() => {
          if (voiceModeActiveRef.current && !isProcessingTurnRef.current) {
            void beginListeningTurn();
          }
        }, 600);
      }
    }
  };

  const handleConfirmDestructive = async (msgId: string, plan: AssistantActionPlan) => {
    setErrorBanner(null);
    isProcessingTurnRef.current = true;
    stopActiveCaptureOnly();
    setSyncedState('thinking');
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.pendingConfirmation
          ? { ...m, pendingConfirmation: { ...m.pendingConfirmation, resolved: true } }
          : m
      )
    );

    try {
      const execution = await executeAssistantPlan(plan, true);
      const replyMsg: AssistantChatMessage = {
        id: `asst-${Date.now()}`,
        role: 'assistant',
        text: execution.replyText,
        timestamp: Date.now(),
        outputs: execution.outputs,
      };
      setMessages((prev) => [...prev, replyMsg]);
      isProcessingTurnRef.current = false;
      await speakAndCaption(execution.replyText, plan.replyLanguage, plan.spokenReply);
    } catch (err) {
      isProcessingTurnRef.current = false;
      setErrorBanner(err instanceof Error ? err.message : 'Action failed.');
      setSyncedState('idle');
    }
  };

  const handleResolveAmbiguity = async (choice: 'all' | string) => {
    if (!pendingAmbiguity || !selectedPdf) return;
    isProcessingTurnRef.current = true;
    stopActiveCaptureOnly();
    setSyncedState('thinking');
    try {
      const evalRes = evaluateTextEditPlan(
        activePdfBlocks,
        {
          searchText: pendingAmbiguity.searchText,
          replacementText: pendingAmbiguity.replacementText,
          applyToAllMatches: choice === 'all',
          targetBlockIds: choice === 'all' ? undefined : [choice],
        },
        settings
      );
      if (evalRes.status !== 'ready') {
        isProcessingTurnRef.current = false;
        setSyncedState('idle');
        return;
      }
      const summaryLines = evalRes.edits.map(
        (e) => `Page ${e.pageNumber}: "${e.originalText}" → "${e.newText}"`
      );
      const execution = await executeEditBlocks(selectedPdf, evalRes.edits, summaryLines, 'en');
      setPendingAmbiguity(null);
      setMessages((prev) => [
        ...prev,
        {
          id: `asst-${Date.now()}`,
          role: 'assistant',
          text: execution.replyText,
          timestamp: Date.now(),
          changeSummary: execution.changeSummary,
          outputs: execution.outputs,
        },
      ]);
      isProcessingTurnRef.current = false;
      await speakAndCaption(execution.replyText, 'en');
    } catch (err) {
      isProcessingTurnRef.current = false;
      setErrorBanner(err instanceof Error ? err.message : 'Failed to apply edit.');
      setSyncedState('idle');
    }
  };

  const handleRestoreOriginal = async (fileId: string) => {
    const target = activeFiles.find((f) => f.id === fileId);
    if (!target || !target.originalBytes || !target.originalName) return;
    try {
      const pages =
        target.kind === 'pdf' ? await getPdfPageCount(target.originalBytes) : target.pageCount;
      setActiveFiles((prev) =>
        prev.map((f) =>
          f.id === fileId
            ? {
                ...f,
                bytes: target.originalBytes!,
                name: target.originalName!,
                pageCount: pages,
                isEditedCopy: false,
                changeLog: [],
              }
            : f
        )
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not restore original file.');
    }
  };

  const handleConvertImagesShortcut = async () => {
    const imgs = activeFiles.filter((f) => f.kind === 'image');
    if (imgs.length === 0) return;
    setSyncedState('thinking');
    try {
      const pdfBytes = await convertImagesToPdf(
        imgs.map((i) => ({ name: i.name, bytes: i.bytes, mimeType: i.mimeType })),
        { pageSize: 'a4', orientation: 'portrait', marginPts: 24 }
      );
      const pages = await getPdfPageCount(pdfBytes);
      const newId = `imgpdf-${Date.now()}`;
      setActiveFiles((prev) => [
        ...prev,
        {
          id: newId,
          name: 'images-combined.pdf',
          kind: 'pdf',
          bytes: pdfBytes,
          mimeType: 'application/pdf',
          pageCount: pages,
        },
      ]);
      setSelectedPdfId(newId);
      setSyncedState('idle');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Image conversion failed.');
      setSyncedState('idle');
    }
  };

  const stateBadge =
    avatarState === 'listening'
      ? { label: 'Listening...', cls: 'bg-rose-100 text-rose-800 border-rose-200' }
      : avatarState === 'thinking'
      ? { label: 'Processing...', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
      : avatarState === 'speaking'
      ? { label: 'Speaking', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' }
      : { label: 'Ready', cls: 'bg-slate-100 text-slate-700 border-slate-200' };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Top workspace bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 border-b border-slate-200 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              stopSpeaking(false);
              stopVoiceConversation();
              onReturnToDocument(
                selectedPdf ? bytesToFile(selectedPdf.bytes, selectedPdf.name, 'application/pdf') : undefined
              );
            }}
            className="self-start sm:self-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>{selectedPdf ? 'Return to Document' : 'Back to Tools'}</span>
          </button>

          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
              AI Assistant
            </h1>
            <p className="text-xs text-slate-600">
              Natural continuous voice &amp; text assistant for writing, documents, and PDF tools in English, Urdu, and Roman Urdu.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {voiceModeActive && (
            <span
              data-testid="voice-mode-indicator"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800"
            >
              <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping" />
              <span>Voice Mode Live</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              const nextMuted = !settings.assistantVoiceMuted;
              if (nextMuted) stopSpeaking(true);
              onUpdateSettings({ ...settings, assistantVoiceMuted: nextMuted });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
          >
            {settings.assistantVoiceMuted ? (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                <span>Voice Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-700" />
                <span>Voice On</span>
              </>
            )}
          </button>

          {avatarState === 'speaking' && (
            <button
              type="button"
              onClick={() => stopSpeaking(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>{voiceModeActive ? 'Interrupt & Speak' : 'Stop Speaking'}</span>
            </button>
          )}
        </div>
      </div>

      {geminiReady === false && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-amber-900"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            GEMINI_API_KEY is not configured in environment Secrets. Add GEMINI_API_KEY to enable AI conversation and voice processing.
          </span>
        </div>
      )}

      {voiceNotice && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-amber-950"
        >
          <div className="flex items-center gap-2">
            <MicOff className="w-4 h-4 shrink-0 text-amber-700" />
            <span>{voiceNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setVoiceNotice(null)}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-3 text-sm text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Two-Column Voice AI Stage + Unified Conversation & Document Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Built-in AI Assistant Voice Orb & Live Captions */}
        <section
          aria-label="AI Assistant Voice Stage"
          className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4 sm:space-y-5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              data-testid="assistant-state-badge"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${stateBadge.cls}`}
            >
              {avatarState === 'thinking' && <Loader2 className="w-3 h-3 animate-spin" />}
              {avatarState === 'listening' && <Mic className="w-3 h-3 animate-pulse" />}
              {avatarState === 'speaking' && <Volume2 className="w-3 h-3 animate-pulse" />}
              <span>{stateBadge.label}</span>
            </span>

            <div className="flex items-center gap-2">
              <label htmlFor="assistant-speech-lang" className="sr-only">
                Speech recognition language
              </label>
              <select
                id="assistant-speech-lang"
                value={speechLang}
                onChange={(e) => {
                  const nextLang = e.target.value === 'ur-PK' ? 'ur-PK' : 'en-US';
                  setSpeechLang(nextLang);
                  speechLangRef.current = nextLang;
                  if (voiceModeActiveRef.current && assistantStateRef.current === 'listening') {
                    void beginListeningTurn();
                  }
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <option value="en-US">Auto (EN / Roman Urdu)</option>
                <option value="ur-PK">Urdu (اردو Voice)</option>
              </select>
            </div>
          </div>

          {/* Built-in AI Assistant Visual Core — zero avatar image upload needed */}
          <div className="relative mx-auto w-36 h-36 sm:w-48 sm:h-48 flex items-center justify-center">
            <div
              className={`absolute inset-0 rounded-full transition-all duration-300 ${
                avatarState === 'speaking'
                  ? 'ring-4 ring-emerald-500/35 bg-emerald-50/70 animate-pulse'
                  : avatarState === 'listening'
                  ? 'ring-4 ring-rose-500/35 bg-rose-50/70'
                  : avatarState === 'thinking'
                  ? 'ring-4 ring-amber-400/35 bg-amber-50/50 animate-pulse'
                  : 'ring-1 ring-slate-200 bg-slate-50'
              }`}
              style={
                avatarState === 'listening'
                  ? { transform: `scale(${1 + Math.min(0.14, micLevel * 0.14)})` }
                  : undefined
              }
            />

            <div
              className={`relative w-28 h-28 sm:w-36 sm:h-36 rounded-full border flex flex-col items-center justify-center shadow-xs transition-colors ${
                avatarState === 'speaking'
                  ? 'bg-emerald-950 border-emerald-700 text-white'
                  : avatarState === 'listening'
                  ? 'bg-rose-950 border-rose-700 text-white'
                  : avatarState === 'thinking'
                  ? 'bg-slate-900 border-amber-500 text-white'
                  : 'bg-slate-900 border-slate-700 text-white'
              }`}
            >
              {avatarState === 'thinking' ? (
                <Loader2 className="w-8 h-8 sm:w-10 sm:h-10 text-amber-300 animate-spin" />
              ) : avatarState === 'listening' ? (
                <Mic className="w-8 h-8 sm:w-10 sm:h-10 text-rose-300 animate-pulse" />
              ) : avatarState === 'speaking' ? (
                <Volume2 className="w-8 h-8 sm:w-10 sm:h-10 text-emerald-300 animate-pulse" />
              ) : (
                <Sparkles className="w-8 h-8 sm:w-10 sm:h-10 text-rose-300" />
              )}

              <span className="mt-1.5 text-[11px] font-semibold tracking-wide text-slate-200">
                Sanvix AI
              </span>

              {(avatarState === 'speaking' || avatarState === 'listening') && (
                <div
                  aria-hidden="true"
                  className="mt-2 flex items-center justify-center gap-1 h-4"
                >
                  {[0, 1, 2, 3, 4].map((bar) => (
                    <span
                      key={bar}
                      className={`w-1 rounded-full animate-pulse ${
                        avatarState === 'speaking' ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                      style={{
                        height:
                          avatarState === 'listening'
                            ? `${Math.max(5, Math.min(16, 6 + micLevel * 18 + (bar % 3) * 2))}px`
                            : `${7 + ((bar * 5) % 10)}px`,
                        animationDelay: `${bar * 85}ms`,
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Live Synchronized Captions & Transcript Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <span>{recognizedInterim ? 'Listening (Live Speech)' : 'Live Captions'}</span>
              {avatarState === 'speaking' && (
                <span className="text-emerald-700">Synced with voice</span>
              )}
              {voiceModeActive && avatarState === 'listening' && (
                <span className="text-rose-700">Auto-detecting speech</span>
              )}
            </div>
            <p
              data-testid="assistant-live-captions"
              dir="auto"
              className={`text-sm sm:text-base text-slate-900 leading-relaxed min-h-[3rem] ${
                containsUrduOrArabic(recognizedInterim || captionText) ? 'font-urdu text-right' : ''
              }`}
            >
              {recognizedInterim ? `You: "${recognizedInterim}"` : captionText}
            </p>
          </div>

          {/* Primary Continuous Voice Conversation Controls */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void toggleVoiceMode()}
              className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                voiceModeActive
                  ? 'bg-rose-700 hover:bg-rose-800 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              {voiceModeActive ? (
                <>
                  <MicOff className="w-4 h-4 shrink-0" />
                  <span>Stop Voice Conversation</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 shrink-0" />
                  <span>Start Voice Mode</span>
                </>
              )}
            </button>

            {avatarState === 'speaking' && (
              <button
                type="button"
                onClick={() => stopSpeaking(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Interrupt</span>
              </button>
            )}
          </div>
        </section>

        {/* Right: Active Document Continuity + Conversation & Executed Actions */}
        <section className="lg:col-span-7 space-y-5">
          {/* Active File Continuity Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Active Workspace Files
                </h2>
                <p className="text-xs text-slate-500">
                  Your uploaded files stay active across follow-up commands. Original files remain untouched when creating edited copies.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.xlsx,.xls,.pptx,.ppt,.png,.jpg,.jpeg,.webp"
                  tabIndex={-1}
                  aria-hidden="true"
                  className="sr-only"
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    if (list.length > 0) void handleAttachFiles(list);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={async () => {
                    const s = await createSampleEnglishPdf();
                    await handleAttachFiles([bytesToFile(s.bytes, s.name, 'application/pdf')]);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Load Sample PDF
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Add File</span>
                </button>
              </div>
            </div>

            {activeFiles.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-600">
                No file attached yet. Click <strong>Add File</strong> (PDF, Word, Excel, PowerPoint, or Photo) or <strong>Load Sample PDF</strong> to start issuing automatic commands.
              </div>
            ) : (
              <div className="space-y-2">
                {activeFiles.map((f) => {
                  const isActivePdf = f.kind === 'pdf' && selectedPdf?.id === f.id;
                  return (
                    <div
                      key={f.id}
                      className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                        isActivePdf
                          ? 'border-rose-300 bg-rose-50/40'
                          : 'border-slate-200 bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {f.kind === 'xlsx' ? (
                          <FileSpreadsheet className="w-4 h-4 shrink-0 text-emerald-700" />
                        ) : f.kind === 'pptx' ? (
                          <Presentation className="w-4 h-4 shrink-0 text-amber-700" />
                        ) : f.kind === 'image' ? (
                          <ImageIcon className="w-4 h-4 shrink-0 text-indigo-700" />
                        ) : (
                          <FileText
                            className={`w-4 h-4 shrink-0 ${
                              f.kind === 'pdf' ? 'text-rose-700' : 'text-blue-700'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-slate-900 truncate max-w-[220px]">
                              {f.name}
                            </span>
                            {f.isEditedCopy && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                                Edited Copy
                              </span>
                            )}
                            {isActivePdf && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-semibold">
                                Active Target
                              </span>
                            )}
                          </div>
                          <p className="font-mono-tabular text-[11px] text-slate-500">
                            {formatFileSize(f.bytes.length)}
                            {f.pageCount ? ` · ${f.pageCount} page(s)` : ''}
                            {f.width && f.height ? ` · ${f.width}×${f.height} px` : ''}
                            {isActivePdf ? ` · ${activePdfBlocks.length} text block(s) indexed` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {f.kind === 'pdf' && !isActivePdf && (
                          <button
                            type="button"
                            onClick={() => setSelectedPdfId(f.id)}
                            className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                          >
                            Set Active
                          </button>
                        )}
                        {f.isEditedCopy && f.originalBytes && (
                          <button
                            type="button"
                            onClick={() => void handleRestoreOriginal(f.id)}
                            className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                          >
                            Revert to Original
                          </button>
                        )}
                        {f.kind === 'pdf' && (
                          <button
                            type="button"
                            onClick={() =>
                              onReturnToDocument(bytesToFile(f.bytes, f.name, 'application/pdf'))
                            }
                            aria-label={`Open ${f.name} in PDF Editor`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                          >
                            <PenLine className="w-3 h-3" />
                            <span>Editor</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openShareModal({
                              filename: f.name,
                              mimeType: f.mimeType,
                              bytes: f.bytes,
                              sourceLabel: f.isEditedCopy ? 'Edited Copy' : 'Workspace File',
                            })
                          }
                          aria-label={`Share ${f.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                        >
                          <Share2 className="w-3 h-3 text-rose-700" />
                          <span>Share</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveFiles((prev) => prev.filter((item) => item.id !== f.id))
                          }
                          aria-label={`Remove ${f.name}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {activeFiles.some((f) => f.kind === 'image') && (
                  <button
                    type="button"
                    onClick={() => void handleConvertImagesShortcut()}
                    className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                  >
                    + Convert attached images into an active PDF now
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Conversation Thread */}
          <div className="rounded-2xl border border-slate-200 bg-white flex flex-col h-[410px] sm:h-[430px]">
            <div
              ref={chatScrollContainerRef}
              className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4"
            >
              {messages.map((m) => {
                const isUser = m.role === 'user';
                const isRtl = containsUrduOrArabic(m.text);
                return (
                  <div
                    key={m.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-3 space-y-2.5 ${
                        isUser
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-900 border border-slate-200'
                      }`}
                    >
                      <p
                        dir="auto"
                        className={`text-sm leading-relaxed whitespace-pre-wrap ${
                          isRtl ? 'font-urdu text-right' : ''
                        }`}
                      >
                        {m.text}
                      </p>

                      {!isUser && m.id !== 'welcome-msg' && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(m.text);
                                setCopiedMsgId(m.id);
                                window.setTimeout(() => setCopiedMsgId(null), 1600);
                              } catch {
                                // ignore clipboard restrictions cleanly
                              }
                            }}
                            aria-label="Copy response"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                          >
                            {copiedMsgId === m.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      {m.changeSummary && m.changeSummary.length > 0 && (
                        <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                            Change Summary
                          </p>
                          {m.changeSummary.map((line, i) => (
                            <p
                              key={i}
                              dir="auto"
                              className="text-xs text-slate-800 font-mono-tabular"
                            >
                              {line}
                            </p>
                          ))}
                        </div>
                      )}

                      {m.pendingConfirmation && !m.pendingConfirmation.resolved && (
                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2.5">
                          <div className="flex items-start gap-2 text-xs text-amber-900">
                            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                            <span>{m.pendingConfirmation.summary}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void handleConfirmDestructive(m.id, m.pendingConfirmation!.plan)
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Confirm Action</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMessages((prev) =>
                                  prev.map((item) =>
                                    item.id === m.id && item.pendingConfirmation
                                      ? {
                                          ...item,
                                          pendingConfirmation: {
                                            ...item.pendingConfirmation,
                                            resolved: true,
                                          },
                                        }
                                      : item
                                  )
                                )
                              }
                              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {m.outputs && m.outputs.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {m.outputs.map((out) => (
                            <div key={out.id} className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => downloadBytes(out.bytes, out.filename, out.mimeType)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                              >
                                {out.kind === 'xlsx' ? (
                                  <FileSpreadsheet className="w-3.5 h-3.5" />
                                ) : out.kind === 'pptx' ? (
                                  <Presentation className="w-3.5 h-3.5" />
                                ) : out.kind === 'png' || out.kind === 'jpg' || out.kind === 'webp' ? (
                                  <ImageIcon className="w-3.5 h-3.5" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                <span>{out.label}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openShareModal({
                                    filename: out.filename,
                                    mimeType: out.mimeType,
                                    bytes: out.bytes,
                                    sourceLabel: 'AI Assistant Output',
                                  })
                                }
                                aria-label={`Share ${out.filename}`}
                                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5 text-rose-700" />
                                <span>Share</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Interactive match picker if multiple matches need disambiguation */}
              {pendingAmbiguity && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-rose-950">
                    Choose which occurrence of &ldquo;{pendingAmbiguity.searchText}&rdquo; to update:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleResolveAmbiguity('all')}
                      className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      Replace All ({pendingAmbiguity.matches.length})
                    </button>
                    {pendingAmbiguity.matches.slice(0, 4).map((match) => (
                      <button
                        key={match.block.id}
                        type="button"
                        onClick={() => void handleResolveAmbiguity(match.block.id)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs text-slate-800 cursor-pointer truncate max-w-full"
                      >
                        Page {match.block.pageNumber}: {match.block.originalText}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedTools.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-500">
                    Matching Tools:
                  </span>
                  {matchedTools.map((tid) => {
                    const meta = getToolById(tid);
                    if (!meta) return null;
                    return (
                      <button
                        key={tid}
                        type="button"
                        onClick={() =>
                          onOpenTool(
                            tid,
                            selectedPdf
                              ? [bytesToFile(selectedPdf.bytes, selectedPdf.name, selectedPdf.mimeType)]
                              : undefined
                          )
                        }
                        className="px-2.5 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-800 cursor-pointer"
                      >
                        Open {meta.title}
                      </button>
                    );
                  })}
                </div>
              )}

              {avatarState === 'thinking' && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-700" />
                  <span>Processing your request...</span>
                </div>
              )}
            </div>

            {/* Suggested Quick Prompts */}
            {messages.length <= 2 && (
              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-rose-700 shrink-0" aria-hidden="true" />
                {SUGGESTED_COMMANDS.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => setInputText(cmd)}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:border-rose-300 text-xs text-slate-700 cursor-pointer"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            )}

            {/* Dual Input Composer: Text + Inline Mic Voice Toggle + Send */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitUserMessage(inputText);
              }}
              className="p-3 sm:p-4 border-t border-slate-200 flex items-center gap-2"
            >
              <label htmlFor="assistant-command-input" className="sr-only">
                Type your message or document instruction
              </label>
              <input
                id="assistant-command-input"
                type="text"
                dir="auto"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  voiceModeActive
                    ? 'Voice mode active — speak or type here anytime...'
                    : 'Type in Urdu, Roman Urdu, or English...'
                }
                disabled={avatarState === 'thinking'}
                className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 bg-white focus:border-rose-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void toggleVoiceMode()}
                aria-label={voiceModeActive ? 'End voice conversation' : 'Start voice conversation'}
                title={voiceModeActive ? 'End voice conversation' : 'Start voice conversation'}
                className={`inline-flex items-center justify-center p-2.5 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                  voiceModeActive
                    ? 'bg-rose-700 border-rose-700 text-white hover:bg-rose-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {voiceModeActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="submit"
                disabled={!inputText.trim() || avatarState === 'thinking'}
                aria-label="Send instruction"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
