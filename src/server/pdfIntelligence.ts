import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { PDFDocument, PageSizes, rgb } from 'pdf-lib';
import { containsUrduOrArabic } from '../utils/pdfLogic';
import type { UrduFontPreference } from '../types/pdf';
import { drawShapedTextLine, measureShapedLineWidth, PdfFontBundle } from './urduPdfShaper';

const TEXT_MODEL = 'gemini-4-hydrogen';

export class PdfIntelligenceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'PdfIntelligenceError';
    this.statusCode = statusCode;
  }
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new PdfIntelligenceError(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings -> Secrets to enable AI Summarizer and Translate PDF.',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseGeminiError(err: unknown): { message: string; statusCode: number } {
  const errObj = err as { status?: number; code?: number } | null;
  let statusCode =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.code === 'number'
      ? errObj.code
      : 500;
  const raw = err instanceof Error ? err.message : String(err ?? 'AI request failed.');

  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string; code?: number };
    };
    if (parsed?.error) {
      if (typeof parsed.error.code === 'number') statusCode = parsed.error.code;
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
        throw new PdfIntelligenceError(parsed.message, parsed.statusCode);
      }
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
  const parsed = parseGeminiError(lastErr);
  throw new PdfIntelligenceError(parsed.message, parsed.statusCode);
}

export interface PdfSummaryOutput {
  title: string;
  executiveSummary: string;
  keyPoints: string[];
  topics: string[];
  actionItems: string[];
  languageDetected: string;
}

const SUMMARY_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    executiveSummary: { type: Type.STRING },
    keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
    topics: { type: Type.ARRAY, items: { type: Type.STRING } },
    actionItems: { type: Type.ARRAY, items: { type: Type.STRING } },
    languageDetected: { type: Type.STRING },
  },
  required: ['title', 'executiveSummary', 'keyPoints', 'topics', 'actionItems', 'languageDetected'],
};

export async function summarizePdfContent(params: {
  text: string;
  filename: string;
  style: 'concise' | 'detailed' | 'bullets';
  outputLanguage?: string;
}): Promise<PdfSummaryOutput> {
  const cleaned = params.text.trim();
  if (!cleaned) {
    throw new PdfIntelligenceError(
      'No extractable text found in this PDF. Run OCR PDF first for scanned documents.',
      400
    );
  }

  const ai = getClient();
  const clipped = cleaned.slice(0, 60000);
  const styleHint =
    params.style === 'detailed'
      ? 'Provide a comprehensive multi-paragraph executive summary and thorough key points.'
      : params.style === 'bullets'
      ? 'Keep the executive summary to 2 crisp sentences and emphasize thorough, specific bullet key points.'
      : 'Keep the executive summary concise (1 short paragraph) with 5-7 high-signal key points.';

  const langHint = params.outputLanguage?.trim()
    ? `Write the summary and all points in ${params.outputLanguage.trim()}.`
    : 'Match the primary language of the document (English or Urdu).';

  const res = await withTransientRetry(() =>
    ai.models.generateContent({
      model: TEXT_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Summarize the actual PDF document "${params.filename}" strictly using its content below. Do not invent facts absent from the text.\n\nStyle instruction: ${styleHint}\nLanguage instruction: ${langHint}\n\nDOCUMENT CONTENT:\n${clipped}`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: SUMMARY_SCHEMA,
      },
    })
  );

  if (!res.text) {
    throw new PdfIntelligenceError('AI Summarizer returned an empty response.', 502);
  }
  try {
    return JSON.parse(res.text) as PdfSummaryOutput;
  } catch {
    throw new PdfIntelligenceError('AI Summarizer returned malformed JSON output.', 502);
  }
}

const TRANSLATE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    pages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pageNumber: { type: Type.INTEGER },
          translatedText: { type: Type.STRING },
        },
        required: ['pageNumber', 'translatedText'],
      },
    },
  },
  required: ['pages'],
};

export async function translatePdfPagesContent(params: {
  pages: Array<{ pageNumber: number; text: string }>;
  targetLanguage: string;
}): Promise<Array<{ pageNumber: number; translatedText: string }>> {
  const nonEmptyPages = [...params.pages]
    .filter((p) => p.text.trim().length > 0)
    .sort((a, b) => a.pageNumber - b.pageNumber);

  if (nonEmptyPages.length === 0) {
    throw new PdfIntelligenceError(
      'No extractable text found in this PDF. Run OCR PDF first on scanned pages.',
      400
    );
  }

  const ai = getClient();
  const BATCH_SIZE = 5;
  const translatedResults: Array<{ pageNumber: number; translatedText: string }> = [];

  for (let start = 0; start < nonEmptyPages.length; start += BATCH_SIZE) {
    const batch = nonEmptyPages.slice(start, start + BATCH_SIZE).map((p) => ({
      pageNumber: p.pageNumber,
      text: p.text.slice(0, 6000),
    }));

    const res = await withTransientRetry(() =>
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Translate each page's text accurately into ${params.targetLanguage}. Preserve paragraph breaks, headings, lists, numbers, and names accurately.\n\nPAGES JSON:\n${JSON.stringify(
                  batch
                )}`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: TRANSLATE_SCHEMA,
        },
      })
    );

    if (!res.text) {
      throw new PdfIntelligenceError('AI Translator returned an empty response.', 502);
    }
    try {
      const parsed = JSON.parse(res.text) as {
        pages: Array<{ pageNumber: number; translatedText: string }>;
      };
      if (Array.isArray(parsed?.pages)) {
        translatedResults.push(...parsed.pages);
      }
    } catch {
      throw new PdfIntelligenceError('AI Translator returned malformed JSON output.', 502);
    }
  }

  return translatedResults.sort((a, b) => a.pageNumber - b.pageNumber);
}

async function wrapTextLines(
  bundle: PdfFontBundle,
  text: string,
  fontSize: number,
  maxWidth: number,
  urduFont: UrduFontPreference
): Promise<string[]> {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  const fontFamily = containsUrduOrArabic(text) ? urduFont : 'helvetica';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    const width = await measureShapedLineWidth(bundle, candidate, fontSize, fontFamily, 'auto', false);
    if (width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateTranslatedPdfBytes(params: {
  translatedPages: Array<{ pageNumber: number; translatedText: string }>;
  targetLanguage: string;
  urduFont?: UrduFontPreference;
  customNastaleeqBase64?: string | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const bundle = new PdfFontBundle(doc, params.customNastaleeqBase64);
  const urduFont = params.urduFont ?? 'jameel-noori-nastaleeq';

  const [pageW, pageH] = PageSizes.A4;
  const marginX = 50;
  const maxWidth = pageW - marginX * 2;
  const bodySize = 11.5;

  for (const entry of params.translatedPages) {
    let page = doc.addPage([pageW, pageH]);
    let cursorY = pageH - 56;

    // Small page header badge
    await drawShapedTextLine({
      page,
      bundle,
      text: `Page ${entry.pageNumber} — ${params.targetLanguage}`,
      x: marginX,
      y: cursorY,
      maxWidth,
      fontSize: 9,
      fontFamily: 'helvetica',
      alignment: 'left',
      direction: 'ltr',
      colorHex: '#64748b',
      bold: true,
    });
    cursorY -= 16;
    page.drawLine({
      start: { x: marginX, y: cursorY },
      end: { x: pageW - marginX, y: cursorY },
      thickness: 0.6,
      color: rgb(0.85, 0.88, 0.92),
    });
    cursorY -= 20;

    const paragraphs = entry.translatedText.split(/\r?\n/);
    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (!trimmed) {
        cursorY -= 10;
        continue;
      }

      const isRtl = containsUrduOrArabic(trimmed);
      const fontFamily = isRtl ? urduFont : 'helvetica';
      const lineHeight = isRtl ? bodySize * 1.9 : bodySize * 1.45;
      const wrapped = await wrapTextLines(bundle, trimmed, bodySize, maxWidth, urduFont);

      for (const line of wrapped) {
        if (cursorY < 56) {
          page = doc.addPage([pageW, pageH]);
          cursorY = pageH - 56;
        }
        await drawShapedTextLine({
          page,
          bundle,
          text: line,
          x: marginX,
          y: cursorY,
          maxWidth,
          fontSize: bodySize,
          fontFamily,
          alignment: isRtl ? 'right' : 'left',
          direction: isRtl ? 'rtl' : 'ltr',
          colorHex: '#0f172a',
          bold: false,
        });
        cursorY -= lineHeight;
      }
      cursorY -= 4;
    }
  }

  return await doc.save();
}
