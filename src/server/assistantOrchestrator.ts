import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type { AssistantActionPlan, EditableTextBlock } from '../types/pdf';

const TEXT_MODEL = 'gemini-4-hydrogen';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

function cleanSpeechText(input: string): string {
  return input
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

export class GeminiApiError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiApiError';
    this.statusCode = statusCode;
  }
}

function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiApiError(
      'GEMINI_API_KEY is not configured. Please add GEMINI_API_KEY in Settings -> Secrets to enable the AI Assistant.',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function parseGeminiError(err: unknown): { message: string; statusCode: number } {
  const errObj = err as { status?: number; code?: number; message?: string } | null;
  let statusCode =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.code === 'number'
      ? errObj.code
      : 500;
  const raw = err instanceof Error ? err.message : String(err ?? 'AI request failed.');

  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string; code?: number; status?: string };
    };
    if (parsed?.error) {
      if (typeof parsed.error.code === 'number') {
        statusCode = parsed.error.code;
      }
      if (parsed.error.message) {
        return {
          message: parsed.error.message,
          statusCode: statusCode >= 400 && statusCode < 600 ? statusCode : 500,
        };
      }
    }
  } catch {
    // not raw JSON
  }

  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) statusCode = 429;
  else if (raw.includes('UNAVAILABLE') || raw.includes('503')) statusCode = 503;
  else if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) statusCode = 403;
  else if (raw.includes('INVALID_ARGUMENT') || raw.includes('400')) statusCode = 400;

  return {
    message: raw,
    statusCode: statusCode >= 400 && statusCode < 600 ? statusCode : 500,
  };
}

async function withTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [600, 1400];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const parsed = parseGeminiError(err);
      const isTransient = parsed.statusCode === 503 || parsed.statusCode === 429;
      if (!isTransient || attempt === delays.length) {
        throw new GeminiApiError(parsed.message, parsed.statusCode);
      }
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
  const parsed = parseGeminiError(lastErr);
  throw new GeminiApiError(parsed.message, parsed.statusCode);
}

const ACTION_PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    assistantReply: {
      type: Type.STRING,
      description:
        'Complete, helpful response matching the user language (English, Urdu script, or Roman Urdu). For writing/content requests, provide the full finished draft cleanly formatted.',
    },
    spokenReply: {
      type: Type.STRING,
      description:
        'Natural, conversational spoken version of assistantReply in plain speech (1-3 clear sentences without markdown symbols). If assistantReply is short, match it naturally.',
    },
    replyLanguage: {
      type: Type.STRING,
      enum: ['ur', 'en', 'roman-ur'],
      description: 'Language used in assistantReply.',
    },
    action: {
      type: Type.STRING,
      enum: [
        'none',
        'clarify',
        'confirm_destructive',
        'edit_text',
        'pdf_to_word',
        'word_to_pdf',
        'pdf_to_excel',
        'excel_to_pdf',
        'pdf_to_pptx',
        'pptx_to_pdf',
        'export_edited_pdf',
        'merge_pdfs',
        'split_pdf',
        'compress_pdf',
        'rotate_pdf',
        'delete_pages',
        'extract_pages',
        'organize_pages',
        'pdf_to_images',
        'png_to_jpg',
        'jpg_to_png',
        'image_resize',
        'passport_photo',
        'image_compress',
        'image_upscale',
        'image_downscale',
        'share_file',
        'search_tools',
        'open_tool',
        'open_admin_analytics',
      ],
      description: 'Document, image, share, search, or navigation action to execute.',
    },
    needsClarification: {
      type: Type.BOOLEAN,
      description: 'True if user instruction is missing required info or ambiguous.',
    },
    clarificationQuestion: {
      type: Type.STRING,
      description: 'Concise clarification question if needsClarification is true.',
    },
    requiresDestructiveConfirmation: {
      type: Type.BOOLEAN,
      description:
        'True before executing destructive operations like permanently deleting pages when the user has not explicitly confirmed yet.',
    },
    destructiveSummary: {
      type: Type.STRING,
      description: 'Short description of destructive change awaiting explicit user confirmation.',
    },
    targetFileNames: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Specific active filename(s) to operate on if multiple files exist.',
    },
    editInstruction: {
      type: Type.OBJECT,
      properties: {
        searchText: {
          type: Type.STRING,
          description: 'Exact existing text in the PDF to replace.',
        },
        replacementText: {
          type: Type.STRING,
          description: 'New replacement text.',
        },
        applyToAllMatches: {
          type: Type.BOOLEAN,
          description: 'True only if user explicitly asked to change every/all occurrences.',
        },
        pageNumber: {
          type: Type.INTEGER,
          description: 'Optional 1-indexed page number if user specified one.',
        },
      },
      required: ['searchText', 'replacementText'],
    },
    pageSpec: {
      type: Type.STRING,
      description:
        'Page numbers or ranges like "1-3, 5" or "all" for split, extract, delete, rotate, or pdf_to_images.',
    },
    splitMode: {
      type: Type.STRING,
      enum: ['ranges', 'selected', 'every-page'],
      description: 'Mode for split_pdf.',
    },
    rotationAngle: {
      type: Type.INTEGER,
      description: 'Rotation angle in degrees: 90, 180, or 270.',
    },
    compressionLevel: {
      type: Type.STRING,
      enum: ['low', 'medium', 'high'],
      description: 'Compression level for compress_pdf or image_compress.',
    },
    pageOrder: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: '1-indexed page order for organize_pages.',
    },
    imageFormat: {
      type: Type.STRING,
      enum: ['png', 'jpg'],
      description: 'Output image format for pdf_to_images or passport_photo.',
    },
    excelSheetMode: {
      type: Type.STRING,
      enum: ['separate', 'combined'],
      description: 'For pdf_to_excel: separate worksheet per page/table or combined single sheet.',
    },
    pptxMode: {
      type: Type.STRING,
      enum: ['editable', 'image-based'],
      description: 'For pdf_to_pptx: editable slides or image-based visual slides.',
    },
    targetWidth: {
      type: Type.INTEGER,
      description: 'Target width in pixels for image_resize, image_upscale, or image_downscale.',
    },
    targetHeight: {
      type: Type.INTEGER,
      description: 'Target height in pixels for image_resize, image_upscale, or image_downscale.',
    },
    scalePercent: {
      type: Type.INTEGER,
      description: 'Percentage scaling (e.g., 200 for 2x upscale, 50 for 50% downscale).',
    },
    targetSizeKb: {
      type: Type.INTEGER,
      description: 'Requested target output file size in KB for image_compress (e.g., 200).',
    },
    quality: {
      type: Type.INTEGER,
      description: 'Image quality 10-100 for png_to_jpg or image_compress.',
    },
    backgroundColor: {
      type: Type.STRING,
      description: 'Hex background color like #ffffff for transparent PNG->JPG or passport photo.',
    },
    passportPreset: {
      type: Type.STRING,
      enum: [
        'pk-uk-eu-35x45',
        'us-in-2x2',
        'ca-50x70',
        'cn-33x48',
        'ae-sa-40x60',
        'custom',
      ],
      description: 'Passport size country preset requested by user.',
    },
    passportDpi: {
      type: Type.INTEGER,
      description: 'Optional print DPI (150, 300, or 600) for passport_photo.',
    },
    searchQuery: {
      type: Type.STRING,
      description: 'Tool search query for search_tools (e.g. "excel", "compress", "image resize").',
    },
    targetToolId: {
      type: Type.STRING,
      enum: [
        'pdf-to-word',
        'word-to-pdf',
        'pdf-to-excel',
        'excel-to-pdf',
        'pdf-to-pptx',
        'pptx-to-pdf',
        'edit-pdf',
        'merge-pdf',
        'split-pdf',
        'compress-pdf',
        'pdf-to-images',
        'images-to-pdf',
        'rotate-pdf',
        'delete-pages',
        'extract-pages',
        'organize-pages',
        'png-to-jpg',
        'jpg-to-png',
        'image-resize',
        'passport-photo',
        'image-compress',
        'image-upscale',
        'image-downscale',
        'scan-to-pdf',
        'repair-pdf',
        'ocr-pdf',
        'html-to-pdf',
        'pdf-to-pdfa',
        'add-page-numbers',
        'add-watermark',
        'crop-pdf',
        'pdf-forms',
        'unlock-pdf',
        'protect-pdf',
        'sign-pdf',
        'redact-pdf',
        'compare-pdf',
        'ai-summarizer',
        'translate-pdf',
        'pdf-to-markdown',
      ],
      description: 'Exact Sanvix PDF tool ID when user asks to open any specific tool workspace.',
    },
  },
  required: ['assistantReply', 'replyLanguage', 'action'],
};

export interface AssistantChatRequestInput {
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
  activeFiles: Array<{
    name: string;
    kind: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'image';
    pageCount?: number;
    isEditedCopy?: boolean;
  }>;
  activePdfBlocks: EditableTextBlock[];
  activePdfName?: string;
}

export async function runAssistantChat(
  input: AssistantChatRequestInput
): Promise<AssistantActionPlan> {
  const ai = getGeminiClient();

  const fileContextSummary =
    input.activeFiles.length === 0
      ? 'No files are currently uploaded in the conversation.'
      : input.activeFiles
          .map(
            (f, idx) =>
              `${idx + 1}. "${f.name}" (${f.kind.toUpperCase()}${
                f.pageCount ? `, ${f.pageCount} pages` : ''
              }${f.isEditedCopy ? ', current active EDITED COPY' : ''})`
          )
          .join('\n');

  const blockPreview =
    input.activePdfBlocks.length === 0
      ? 'No extracted PDF text blocks available.'
      : input.activePdfBlocks
          .slice(0, 120)
          .map((b) => `[${b.id} | Page ${b.pageNumber} | ${b.dir.toUpperCase()}]: ${b.originalText}`)
          .join('\n');

  const systemInstruction = `You are the Sanvix AI Assistant — a natural, intelligent conversational assistant and document/image specialist fluent in English, Urdu (اردو), and Roman Urdu (e.g., "Mujhe aik professional post bana kar do", "Make it more professional", "Is PDF ko split kar do", "Is image ko 200 KB ke qareeb kar do").

You support TWO seamless modes of help within the same ongoing conversation (across both voice and typed messages):
A. CONVERSATIONAL WRITING, CONTENT CREATION & GENERAL ASSISTANCE (action: "none"):
   - Write marketing posts, social captions, school/business announcements, emails, essays, summaries, translations, study help, brainstorming, and general Q&A even when NO files are uploaded.
   - Follow-up refinements ("Make it more professional", "Make it shorter", "Isay Urdu mein likho", "Add bullet points", "Change tone") MUST directly revise and build upon the previous turns in the conversation history without asking the user to repeat themselves.
   - Put the complete formatted output in "assistantReply", and put a crisp, natural, friendly spoken summary or direct read-aloud version (without asterisks or markdown symbols) in "spokenReply".
B. REAL DOCUMENT & IMAGE ACTIONS (PDF, Word, Excel, PowerPoint, Photos):
   - Execute real actions on uploaded active files while maintaining continuity across turns.

CURRENT ACTIVE FILES:
${fileContextSummary}
Active Working PDF for edits/conversions: ${input.activePdfName || 'None'}

EXTRACTED TEXT BLOCKS FROM ACTIVE PDF (for in-place editing & inspection):
${blockPreview}

CRITICAL RULES:
1. Language & Natural Tone: Match the user's preferred language/script naturally (English -> English, Urdu script -> Urdu script, Roman Urdu -> Roman Urdu). Ask a clarification question ONLY when essential info is genuinely missing.
2. Document Conversions & Continuity:
   - PDF -> Word: "pdf_to_word"; Word -> PDF: "word_to_pdf"; PDF -> Excel: "pdf_to_excel" (use excelSheetMode: "combined" if they want one sheet, otherwise "separate").
   - Excel (.xlsx) -> PDF: "excel_to_pdf".
   - PDF -> PowerPoint (.pptx): "pdf_to_pptx" (set pptxMode: "image-based" if they want exact visual slide images, otherwise "editable").
   - PowerPoint (.pptx) -> PDF: "pptx_to_pdf".
   - If the user edited a PDF and says "Ab PDF bana do" -> "export_edited_pdf".
3. Image Processing & Passport Photo Actions:
   - "Is PNG ko JPG bana do" / "Convert PNG to JPG" -> "png_to_jpg" (optional backgroundColor / quality).
   - "Convert JPG to PNG" / "Is JPG ko PNG bana do" -> "jpg_to_png".
   - "500 by 700 pixels ka kar do" / resize -> "image_resize" with targetWidth, targetHeight (or scalePercent).
   - "Image ka size 200 KB ke qareeb kar do" / compress image -> "image_compress" with targetSizeKb (e.g. 200) or compressionLevel ("low" | "medium" | "high").
   - Upscale image ("2x upscale", "200% bada kar do") -> "image_upscale" with scalePercent or targetWidth/targetHeight.
   - Downscale image ("50% chota kar do", "half size") -> "image_downscale" with scalePercent or targetWidth/targetHeight.
   - Passport photo ("passport size photo bana do"):
     * Check country/size preset ("pk-uk-eu-35x45", "us-in-2x2", "ca-50x70", "cn-33x48", "ae-sa-40x60"). If unspecified in current or earlier turns, ask a brief clarification question first (action: "clarify", needsClarification: true).
4. Missing File / Ambiguity (action: "clarify", needsClarification: true):
   - Only trigger file-upload prompts when the user explicitly asks to process/convert/edit a file and no compatible file is uploaded.
   - Do NOT ask for files when the user asks a conversational writing, content creation, marketing, or general question!
5. Natural-Language Text Editing (action: "edit_text"):
   - Populate editInstruction.searchText and editInstruction.replacementText using exact wording from extracted text blocks when visible.
   - Only set applyToAllMatches: true if user asked to replace all/every occurrence.
6. Destructive Action Confirmation (action: "confirm_destructive", requiresDestructiveConfirmation: true):
   - Before deleting PDF pages (delete_pages), require explicit user confirmation unless already confirmed.
7. Share, Tool Search, & Admin Analytics Commands:
   - "Share this file" / "WhatsApp par share karo" -> action: "share_file".
   - "Find/search tool for ..." / "Which tools support ..." -> action: "search_tools" with searchQuery.
   - "Open [tool name] workspace" -> action: "open_tool" with targetToolId.
   - "Show admin analytics" / "Open admin dashboard" -> action: "open_admin_analytics".
8. Never fabricate file downloads, admin numbers, or claim a file was sent automatically.`;

  const contents = input.messages.slice(-20).map((m) => ({
    role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
    parts: [{ text: m.text }],
  }));

  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: TEXT_MODEL,
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: ACTION_PLAN_SCHEMA,
      },
    })
  );

  const rawText = response.text;
  if (!rawText) {
    throw new GeminiApiError('Gemini AI Assistant returned an empty response.', 502);
  }

  try {
    return JSON.parse(rawText) as AssistantActionPlan;
  } catch {
    throw new GeminiApiError('Gemini AI Assistant returned malformed JSON output.', 502);
  }
}

export async function synthesizeAssistantSpeech(
  text: string,
  replyLanguage: 'ur' | 'en' | 'roman-ur' = 'en'
): Promise<{ audioBase64: string; mimeType: string }> {
  const ai = getGeminiClient('v1beta');
  const trimmed = cleanSpeechText(text).slice(0, 1200);
  if (!trimmed) {
    throw new GeminiApiError('Cannot synthesize speech for empty text.', 400);
  }

  const styleHint =
    replyLanguage === 'ur'
      ? 'Warm, clear, natural Urdu and bilingual assistant voice'
      : replyLanguage === 'roman-ur'
      ? 'Clear, natural South Asian bilingual assistant voice pronouncing Roman Urdu smoothly'
      : 'Clear, calm, helpful female document assistant voice';

  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: trimmed,
              speechMetadata: {
                style: styleHint,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    })
  );

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Speech synthesis did not return audio data.');
  }

  return {
    audioBase64: base64Audio,
    mimeType: 'audio/wav',
  };
}

export async function transcribeAssistantAudio(
  audioBuffer: Buffer,
  mimeType: string
): Promise<{ transcript: string }> {
  const ai = getGeminiClient();
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error('Recorded audio is empty.');
  }

  const safeMime = mimeType.split(';')[0] || 'audio/webm';
  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: TRANSCRIBE_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: safeMime,
              data: audioBuffer.toString('base64'),
            },
          },
          {
            text: 'Transcribe the spoken audio accurately. The speaker may speak English, Urdu, or Roman Urdu. Output only the clean transcript text.',
          },
        ],
      },
    })
  );

  return {
    transcript: (response.text || '').trim(),
  };
}
