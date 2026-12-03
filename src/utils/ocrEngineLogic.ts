import type {
  EditableTextBlock,
  EditableWordSpan,
  OcrLanguageOption,
  PdfPageAnalysis,
} from '../types/pdf';
import {
  containsUrduOrArabic,
  detectTextDirection,
  normalizeArabicPresentationForms,
} from './pdfLogic';

export interface TextLayerHealthInputItem {
  str: string;
  fontName?: string;
  fontObjName?: string;
  fontFamilyHint?: string;
}

export interface TextLayerHealthReport {
  totalItems: number;
  validItemCount: number;
  corruptItemCount: number;
  corruptItemRatio: number;
  hasCorruptedEncoding: boolean;
  hasValidTextLayer: boolean;
  embeddedFontNames: string[];
}

const URDU_FONT_HINT_RE =
  /jameel|noori|nastaliq|nastaleeq|nafees|alvi|paktype|urdu|arabic|naskh|farsi|tahoma.*arab|arial.*arab/i;

const PUA_OR_CORRUPT_CHAR_RE = /[\uE000-\uF8FF\uFFFD\uFFFE\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

/**
 * Normalizes OCR-recognized Urdu/Arabic text while preserving ZWNJ (\u200C) needed for Urdu compounds.
 */
export function normalizeOcrRecognizedText(
  raw: string,
  languages: OcrLanguageOption = 'eng+urd'
): string {
  // Preserve ZWNJ across NFKC
  const zwnjSentinel = '\uFFF0';
  const withSentinel = raw.replace(/\u200C/g, zwnjSentinel);
  let text = normalizeArabicPresentationForms(withSentinel)
    .replace(new RegExp(zwnjSentinel, 'g'), '\u200C')
    .replace(/[\u200B\u200E\u200F\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  // Normalize Arabic Kaf/Yeh to canonical Urdu Keheh/Farsi Yeh when Urdu script is present
  if ((languages === 'urd' || languages === 'eng+urd') && containsUrduOrArabic(text)) {
    text = text
      .replace(/\u0643/g, '\u06A9') // Arabic Kaf -> Urdu Keheh ک
      .replace(/\u064A/g, '\u06CC') // Arabic Yeh -> Urdu Yeh ی
      .replace(/\u06C0/g, '\u06C1\u0654'); // Normalize if needed, keep standard Urdu heh goal
  }

  return text;
}

/**
 * Inspects raw PDF.js text items to detect PUA glyphs, missing ToUnicode CMaps,
 * or Urdu/Nastaleeq fonts outputting corrupted ASCII symbols.
 */
export function inspectTextLayerHealth(
  items: TextLayerHealthInputItem[]
): TextLayerHealthReport {
  const embeddedFontNames = Array.from(
    new Set(
      items
        .map((i) => i.fontObjName || i.fontName || '')
        .filter((s) => s.trim().length > 0)
    )
  );

  let validItemCount = 0;
  let corruptItemCount = 0;
  let nonEmptyItems = 0;

  for (const item of items) {
    const cleaned = item.str.replace(/\uFEFF/g, '').trim();
    if (!cleaned) continue;
    nonEmptyItems++;

    const corruptMatches = cleaned.match(PUA_OR_CORRUPT_CHAR_RE);
    const corruptChars = corruptMatches ? corruptMatches.length : 0;
    const corruptFrac = corruptChars / Math.max(1, cleaned.length);

    const fontLabel = `${item.fontObjName ?? ''} ${item.fontName ?? ''}`;
    const isUrduFont = URDU_FONT_HINT_RE.test(fontLabel);
    const hasUrdu = containsUrduOrArabic(cleaned);
    const readableChars = (
      cleaned.match(/[A-Za-z0-9\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) ?? []
    ).length;
    const symbolChars = (cleaned.match(/[^\w\s\u0600-\u06FF\u0750-\u077F.,:;!?()[\]{}\-–—/\\$%@#&*+='"]/g) ?? []).length;

    // Urdu/Nastaleeq font emitting zero Arabic/Urdu codepoints + PUA/weird symbol density
    const urduFontGarbage =
      isUrduFont && !hasUrdu && (corruptChars > 0 || symbolChars > 0 || !/^[A-Za-z0-9\s.,:;!?()\-\/]+$/.test(cleaned));

    const mostlyUnreadableSymbols =
      cleaned.length >= 2 &&
      readableChars === 0 &&
      !/^[\d.,:;!?()[\]{}\-–—/\\$%@#&*+='"\u0600-\u06FF]+$/.test(cleaned);

    if (corruptFrac >= 0.15 || urduFontGarbage || mostlyUnreadableSymbols) {
      corruptItemCount++;
    } else {
      validItemCount++;
    }
  }

  const corruptItemRatio = nonEmptyItems > 0 ? corruptItemCount / nonEmptyItems : 0;
  const hasCorruptedEncoding =
    corruptItemCount > 0 && (corruptItemRatio >= 0.25 || validItemCount === 0);
  const hasValidTextLayer = validItemCount > 0 && !hasCorruptedEncoding;

  return {
    totalItems: nonEmptyItems,
    validItemCount,
    corruptItemCount,
    corruptItemRatio,
    hasCorruptedEncoding,
    hasValidTextLayer,
    embeddedFontNames,
  };
}

/**
 * Classifies a PDF page into searchable-text, scanned-image, hybrid, embedded-fonts-corrupt, or empty.
 */
export function classifyPdfPage(input: {
  pageNumber: number;
  textHealth: TextLayerHealthReport;
  imageCount: number;
  imageCoverageRatio: number;
}): PdfPageAnalysis {
  const { pageNumber, textHealth, imageCount, imageCoverageRatio } = input;
  const hasImages = imageCount > 0;
  const coverage = Math.max(0, Math.min(1, imageCoverageRatio));

  if (textHealth.hasCorruptedEncoding && !textHealth.hasValidTextLayer) {
    return {
      pageNumber,
      kind: 'embedded-fonts-corrupt',
      hasValidTextLayer: false,
      hasImages,
      hasCorruptedEncoding: true,
      imageCoverageRatio: coverage,
      textItemCount: textHealth.totalItems,
      corruptItemRatio: textHealth.corruptItemRatio,
      embeddedFontNames: textHealth.embeddedFontNames,
      summary:
        'Embedded font encoding lacks valid Unicode mapping (garbled/PUA glyphs). Use OCR instead of raw text extraction.',
    };
  }

  if (!textHealth.hasValidTextLayer && hasImages) {
    return {
      pageNumber,
      kind: 'scanned-image',
      hasValidTextLayer: false,
      hasImages: true,
      hasCorruptedEncoding: textHealth.hasCorruptedEncoding,
      imageCoverageRatio: coverage,
      textItemCount: textHealth.totalItems,
      corruptItemRatio: textHealth.corruptItemRatio,
      embeddedFontNames: textHealth.embeddedFontNames,
      summary: 'Scanned image page detected (no searchable text layer). Run OCR to recognize editable text.',
    };
  }

  if (textHealth.hasValidTextLayer && hasImages && coverage >= 0.15) {
    return {
      pageNumber,
      kind: 'hybrid',
      hasValidTextLayer: true,
      hasImages: true,
      hasCorruptedEncoding: textHealth.hasCorruptedEncoding,
      imageCoverageRatio: coverage,
      textItemCount: textHealth.totalItems,
      corruptItemRatio: textHealth.corruptItemRatio,
      embeddedFontNames: textHealth.embeddedFontNames,
      summary:
        'Hybrid page detected (searchable text layer + embedded image content). Native text is preserved; OCR can extract remaining image text.',
    };
  }

  if (textHealth.hasValidTextLayer) {
    return {
      pageNumber,
      kind: 'searchable-text',
      hasValidTextLayer: true,
      hasImages,
      hasCorruptedEncoding: false,
      imageCoverageRatio: coverage,
      textItemCount: textHealth.totalItems,
      corruptItemRatio: textHealth.corruptItemRatio,
      embeddedFontNames: textHealth.embeddedFontNames,
      summary: 'Searchable PDF text layer detected. Extracted exact text directly without OCR.',
    };
  }

  return {
    pageNumber,
    kind: 'empty',
    hasValidTextLayer: false,
    hasImages: false,
    hasCorruptedEncoding: false,
    imageCoverageRatio: 0,
    textItemCount: 0,
    corruptItemRatio: 0,
    embeddedFontNames: textHealth.embeddedFontNames,
    summary: 'Page contains no detectable text layer or scanned images.',
  };
}

export interface TesseractWordInput {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface TesseractLineInput {
  text: string;
  confidence?: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  baseline?: { x0: number; y0: number; x1: number; y1: number };
  words?: TesseractWordInput[];
}

export interface TesseractParagraphInput {
  is_ltr?: boolean;
  lines?: TesseractLineInput[];
}

export interface TesseractBlockInput {
  paragraphs?: TesseractParagraphInput[];
}

function isPureNoiseToken(
  word: TesseractWordInput,
  languages: OcrLanguageOption
): boolean {
  const txt = word.text.trim();
  if (!txt) return true;

  const wPx = Math.max(1, word.bbox.x1 - word.bbox.x0);
  const hPx = Math.max(1, word.bbox.y1 - word.bbox.y0);
  const aspect = wPx / hPx;

  // Reject table gridlines / horizontal or vertical scan artifacts misread as | _ - ~
  if (/^[|_~\-=—.·•`'^\\/*]+$/.test(txt)) {
    if (word.confidence < 72 || aspect > 8 || aspect < 0.12) {
      return true;
    }
  }

  // Ultra-low-confidence 1-character ASCII punctuation/symbol speckle
  if (txt.length === 1 && !/[A-Za-z0-9\u0600-\u06FF]/.test(txt) && word.confidence < 58) {
    return true;
  }

  // In pure Urdu mode, reject low-confidence stray Latin noise glyphs unless numeric
  if (
    languages === 'urd' &&
    !/[\u0600-\u06FF]/.test(txt) &&
    !/^\d[\d.,:/\-]*$/.test(txt) &&
    word.confidence < 65
  ) {
    return true;
  }

  return false;
}

/**
 * Checks whether a word contains primarily LTR Latin/digits vs RTL Urdu/Arabic.
 */
function isRtlWord(text: string): boolean {
  const urduCount = (text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) ?? []).length;
  const ltrCount = (text.match(/[A-Za-z0-9]/g) ?? []).length;
  return urduCount > 0 && urduCount >= ltrCount;
}

/**
 * Given OCR words sorted visually left-to-right (bbox.x0 ascending), orders them into
 * natural logical reading order while keeping contiguous LTR runs (English/numbers/dates) left-to-right.
 */
export function orderVisualWordsLogically<
  T extends { text: string; bbox: { x0: number; x1: number } }
>(visualWords: T[], paraIsLtr?: boolean): { ordered: T[]; dir: 'rtl' | 'ltr' } {
  if (visualWords.length === 0) return { ordered: [], dir: 'ltr' };

  const sortedLeftToRight = [...visualWords].sort((a, b) => a.bbox.x0 - b.bbox.x0);
  const allText = sortedLeftToRight.map((w) => w.text).join(' ');
  const urduChars = (allText.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) ?? []).length;
  const latinChars = (allText.match(/[A-Za-z]/g) ?? []).length;
  const isRtlLine = urduChars > 0 && (paraIsLtr === false || urduChars >= latinChars);

  if (!isRtlLine) {
    return { ordered: sortedLeftToRight, dir: 'ltr' };
  }

  // Group contiguous non-RTL (English/number/date) words so they remain LTR inside an RTL line
  const groups: T[][] = [];
  for (const w of sortedLeftToRight) {
    const rtl = isRtlWord(w.text);
    const prevGroup = groups[groups.length - 1];
    if (!rtl && prevGroup && !isRtlWord(prevGroup[0].text)) {
      prevGroup.push(w);
    } else {
      groups.push([w]);
    }
  }

  // Reverse the group sequence for logical RTL reading order (rightmost group first),
  // keeping internal LTR groups left-to-right.
  const ordered = [...groups].reverse().flat();
  return { ordered, dir: 'rtl' };
}

/**
 * Converts structured Tesseract blocks -> paragraphs -> lines -> words into clean,
 * table-column-separated, confidence-scored EditableTextBlocks with word-level coordinates.
 */
export function parseTesseractBlocksToEditableBlocks(opts: {
  blocks: TesseractBlockInput[];
  pageNumber: number;
  pdfWidth: number;
  pdfHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  languages: OcrLanguageOption;
  viewportToPdfPoint?: (vx: number, vy: number) => { x: number; y: number };
}): EditableTextBlock[] {
  const {
    blocks,
    pageNumber,
    pdfWidth,
    pdfHeight,
    canvasWidth,
    canvasHeight,
    languages,
    viewportToPdfPoint,
  } = opts;

  if (canvasWidth <= 0 || canvasHeight <= 0) return [];
  const scaleX = pdfWidth / canvasWidth;
  const scaleY = pdfHeight / canvasHeight;

  const toPdf =
    viewportToPdfPoint ??
    ((vx: number, vy: number) => ({ x: vx, y: pdfHeight - vy }));

  const outBlocks: EditableTextBlock[] = [];
  let counter = 0;

  for (const blk of blocks) {
    for (const para of blk.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        const lineHeightPx = Math.max(8, line.bbox.y1 - line.bbox.y0);
        const rawWords = (line.words ?? [])
          .map((w) => ({
            ...w,
            text: normalizeOcrRecognizedText(w.text, languages),
          }))
          .filter((w) => !isPureNoiseToken(w, languages));

        // Filter stray single low-confidence Latin noise tokens sandwiched inside a predominantly Urdu line
        const lineUrduTokens = rawWords.filter((w) => containsUrduOrArabic(w.text));
        const filteredWords = rawWords.filter((w) => {
          if (
            languages === 'eng+urd' &&
            lineUrduTokens.length >= 2 &&
            !/[\u0600-\u06FF]/.test(w.text) &&
            !/^\d[\d.,:/\-]*$/.test(w.text) &&
            w.text.length <= 2 &&
            w.confidence < 62
          ) {
            return false;
          }
          return true;
        });

        // If Tesseract omitted per-word array, build a single fallback word from line
        const effectiveWords: TesseractWordInput[] =
          filteredWords.length > 0
            ? filteredWords
            : (() => {
                const lineText = normalizeOcrRecognizedText(line.text, languages);
                if (!lineText) return [];
                return [
                  {
                    text: lineText,
                    confidence: typeof line.confidence === 'number' ? line.confidence : 75,
                    bbox: line.bbox,
                  },
                ];
              })();

        if (effectiveWords.length === 0) continue;

        // Sort left-to-right and split wide horizontal gaps (e.g. table columns) into separate blocks
        const sortedX = [...effectiveWords].sort((a, b) => a.bbox.x0 - b.bbox.x0);
        const columnClusters: TesseractWordInput[][] = [];
        for (const w of sortedX) {
          const lastCluster = columnClusters[columnClusters.length - 1];
          if (!lastCluster) {
            columnClusters.push([w]);
            continue;
          }
          const prev = lastCluster[lastCluster.length - 1];
          const gapPx = w.bbox.x0 - prev.bbox.x1;
          const colSplitThresholdPx = Math.max(lineHeightPx * 1.45, 22);
          if (gapPx > colSplitThresholdPx) {
            columnClusters.push([w]);
          } else {
            lastCluster.push(w);
          }
        }

        for (const cluster of columnClusters) {
          const { ordered, dir } = orderVisualWordsLogically(cluster, para.is_ltr);
          if (ordered.length === 0) continue;

          // Build full text and exact character offsets per word
          let fullText = '';
          const wordOffsets: Array<{ start: number; end: number; word: TesseractWordInput }> = [];
          for (const w of ordered) {
            if (fullText.length > 0) fullText += ' ';
            const start = fullText.length;
            fullText += w.text;
            const end = fullText.length;
            wordOffsets.push({ start, end, word: w });
          }

          if (!fullText.trim()) continue;

          const vx0 = Math.min(...cluster.map((w) => w.bbox.x0)) * scaleX;
          const vy0 = Math.min(...cluster.map((w) => w.bbox.y0)) * scaleY;
          const vx1 = Math.max(...cluster.map((w) => w.bbox.x1)) * scaleX;
          const vy1 = Math.max(...cluster.map((w) => w.bbox.y1)) * scaleY;

          const vWidth = Math.max(vx1 - vx0, 12);
          const vHeight = Math.max(vy1 - vy0, 9);

          const baselineY =
            line.baseline && Number.isFinite(line.baseline.y0)
              ? Math.min(vy1, Math.max(vy0 + vHeight * 0.55, ((line.baseline.y0 + line.baseline.y1) / 2) * scaleY))
              : vy1 - vHeight * 0.14;

          const pdfAnchor = toPdf(vx0, baselineY);
          const pdfTopLeft = toPdf(vx0, vy0);
          const pdfBotRight = toPdf(vx1, vy1);

          const pdfBoxW = Math.max(Math.abs(pdfBotRight.x - pdfTopLeft.x), vWidth);
          const pdfBoxH = Math.max(Math.abs(pdfBotRight.y - pdfTopLeft.y), vHeight);

          const avgConf =
            cluster.reduce((sum, w) => sum + (Number.isFinite(w.confidence) ? w.confidence : 75), 0) /
            cluster.length;
          const minConf = Math.min(
            ...cluster.map((w) => (Number.isFinite(w.confidence) ? w.confidence : 75))
          );
          const roundedConf = Math.round(avgConf);
          const lowConfidence = roundedConf < 72 || minConf < 55;

          counter += 1;
          const blockId = `p${pageNumber}-ocr-${counter}`;

          const words: EditableWordSpan[] = wordOffsets.map((wo, idx) => {
            const wVx0 = wo.word.bbox.x0 * scaleX;
            const wVy0 = wo.word.bbox.y0 * scaleY;
            const wVx1 = wo.word.bbox.x1 * scaleX;
            const wVy1 = wo.word.bbox.y1 * scaleY;
            const wVWidth = Math.max(wVx1 - wVx0, 8);
            const wVHeight = Math.max(wVy1 - wVy0, 8);
            const wPdfAnchor = toPdf(wVx0, Math.min(wVy1, baselineY));
            return {
              id: `${blockId}-w${idx + 1}`,
              text: wo.word.text,
              x: wPdfAnchor.x,
              y: wPdfAnchor.y,
              width: wVWidth,
              height: wVHeight,
              vx: wVx0,
              vy: wVy0,
              vWidth: wVWidth,
              vHeight: wVHeight,
              confidence: Math.round(wo.word.confidence),
              startOffset: wo.start,
              endOffset: wo.end,
            };
          });

          const estimatedFontSize = Math.max(7, Math.min(64, Number((vHeight * 0.84).toFixed(1))));

          outBlocks.push({
            id: blockId,
            pageNumber,
            originalText: fullText,
            x: pdfAnchor.x,
            y: pdfAnchor.y,
            width: pdfBoxW,
            height: pdfBoxH,
            vx: vx0,
            vy: vy0,
            vWidth,
            vHeight,
            fontSize: estimatedFontSize,
            fontName: containsUrduOrArabic(fullText) ? 'NotoNastaliqUrdu' : 'Helvetica',
            dir,
            isOcr: true,
            sourceKind: 'ocr',
            confidence: roundedConf,
            lowConfidence,
            words,
          });
        }
      }
    }
  }

  // Sort blocks top-to-bottom visual reading order, right-to-left on RTL rows, left-to-right on LTR rows
  return sortBlocksInReadingOrder(outBlocks);
}

/**
 * Sorts EditableTextBlocks in natural top-to-bottom reading order.
 */
export function sortBlocksInReadingOrder(blocks: EditableTextBlock[]): EditableTextBlock[] {
  return [...blocks].sort((a, b) => {
    const ay = a.vy ?? 0;
    const by = b.vy ?? 0;
    const tol = Math.min(a.vHeight ?? a.height, b.vHeight ?? b.height, 14) * 0.55;
    if (Math.abs(ay - by) <= tol) {
      const ax = a.vx ?? a.x;
      const bx = b.vx ?? b.x;
      // On pure RTL rows without English table columns, preserve left-to-right coordinate order if LTR or RTL naturally
      return ax - bx;
    }
    return ay - by;
  });
}

function rectIntersectionArea(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }
): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

function getVisualRect(blk: EditableTextBlock, pdfHeight?: number) {
  const x = blk.vx ?? blk.x;
  const h = blk.vHeight ?? blk.height;
  const w = blk.vWidth ?? blk.width;
  const y =
    blk.vy !== undefined
      ? blk.vy
      : pdfHeight !== undefined
      ? pdfHeight - blk.y - blk.fontSize * 0.9
      : blk.y;
  return { x, y, w: Math.max(1, w), h: Math.max(1, h) };
}

/**
 * Merges OCR blocks onto a hybrid page without duplicating or overwriting valid native PDF text blocks.
 */
export function mergeNativeAndOcrBlocks(
  nativeBlocks: EditableTextBlock[],
  ocrBlocks: EditableTextBlock[],
  pdfHeight?: number
): EditableTextBlock[] {
  if (nativeBlocks.length === 0) return sortBlocksInReadingOrder(ocrBlocks);
  if (ocrBlocks.length === 0) return sortBlocksInReadingOrder(nativeBlocks);

  const nonOverlappingOcr = ocrBlocks.filter((ocr) => {
    const oRect = getVisualRect(ocr, pdfHeight);
    const oArea = oRect.w * oRect.h;
    const oNorm = ocr.originalText.replace(/\s+/g, '').toLowerCase();

    for (const nat of nativeBlocks) {
      const nRect = getVisualRect(nat, pdfHeight);
      const inter = rectIntersectionArea(oRect, nRect);
      if (inter / Math.max(1, oArea) >= 0.25 || inter / Math.max(1, nRect.w * nRect.h) >= 0.35) {
        return false;
      }
      // Also guard against slightly shifted baseline duplicates with identical text
      const sameBand = Math.abs(oRect.y - nRect.y) <= Math.max(oRect.h, nRect.h) * 0.75;
      const horizClose = Math.abs(oRect.x - nRect.x) <= Math.max(oRect.w, nRect.w) * 0.5;
      const nNorm = nat.originalText.replace(/\s+/g, '').toLowerCase();
      if (sameBand && horizClose && (oNorm === nNorm || nNorm.includes(oNorm) || oNorm.includes(nNorm))) {
        return false;
      }
    }
    return true;
  });

  return sortBlocksInReadingOrder([...nativeBlocks, ...nonOverlappingOcr]);
}

/**
 * Identifies the exact clicked word inside an EditableTextBlock using visual coordinates (scale=1).
 */
export function findWordSpanAtViewportPoint(
  block: EditableTextBlock,
  clickVx: number,
  clickVy: number
): EditableWordSpan | null {
  const words = block.words;
  if (!words || words.length === 0) return null;

  // Direct hit test (with small 2pt vertical/horizontal padding)
  const direct = words.find(
    (w) =>
      clickVx >= w.vx - 2 &&
      clickVx <= w.vx + w.vWidth + 2 &&
      clickVy >= w.vy - 3 &&
      clickVy <= w.vy + w.vHeight + 3
  );
  if (direct) return direct;

  // Nearest horizontal match on the same line
  let best: EditableWordSpan | null = null;
  let bestDist = Infinity;
  for (const w of words) {
    const cx = w.vx + w.vWidth / 2;
    const cy = w.vy + w.vHeight / 2;
    const dist = Math.abs(clickVx - cx) + Math.abs(clickVy - cy) * 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = w;
    }
  }
  return best;
}

/**
 * Replaces only the selected word span inside a line's text, preserving all surrounding words and order.
 */
export function replaceWordSpanInLineText(
  lineText: string,
  wordSpan: EditableWordSpan,
  replacementWord: string
): string {
  const before = lineText.slice(0, wordSpan.startOffset);
  const after = lineText.slice(wordSpan.endOffset);
  const trimmedRep = replacementWord.trim();
  if (!trimmedRep) {
    // Cleanly collapse extra space when deleting one word
    return `${before.replace(/\s+$/, '')}${before.trim() && after.trim() ? ' ' : ''}${after.replace(/^\s+/, '')}`.trim();
  }
  return `${before}${replacementWord}${after}`;
}
