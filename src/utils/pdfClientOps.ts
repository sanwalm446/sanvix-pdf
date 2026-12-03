import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, PageSizes, degrees } from 'pdf-lib';
import JSZip from 'jszip';
import { createWorker, PSM } from 'tesseract.js';
import type {
  EditableTextBlock,
  EditorFontFamily,
  OcrLanguageOption,
  PdfMetadataInfo,
  PdfPageAnalysis,
  RawPdfTextItem,
} from '../types/pdf';
import {
  containsUrduOrArabic,
  groupPdfTextItemsIntoLines,
  parsePageRanges,
} from './pdfLogic';
import {
  classifyPdfPage,
  inspectTextLayerHealth,
  parseTesseractBlocksToEditableBlocks,
  type TesseractBlockInput,
} from './ocrEngineLogic';
import { embedRasterImageInPdf } from './pdfImageEmbed';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export type PdfJsDocument = pdfjsLib.PDFDocumentProxy;

function formatPdfMetadataDate(raw?: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  const match = trimmed.match(
    /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Z+-].*)?$/
  );
  if (!match) return trimmed;
  const [, yr, mo = '01', da = '01', hh = '00', mm = '00', ss = '00'] = match;
  const iso = `${yr}-${mo}-${da}T${hh}:${mm}:${ss}${trimmed.endsWith('Z') ? 'Z' : ''}`;
  const parsed = new Date(iso);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return `${yr}-${mo}-${da}`;
}

export async function extractPdfMetadata(pdfDoc: PdfJsDocument): Promise<PdfMetadataInfo> {
  try {
    const meta = await pdfDoc.getMetadata();
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const str = (key: string) =>
      typeof info[key] === 'string' && info[key].trim().length > 0 ? info[key].trim() : undefined;
    return {
      title: str('Title'),
      author: str('Author'),
      subject: str('Subject'),
      keywords: str('Keywords'),
      creator: str('Creator'),
      producer: str('Producer'),
      creationDate: formatPdfMetadataDate(info.CreationDate),
      modificationDate: formatPdfMetadataDate(info.ModDate),
      pdfFormatVersion: str('PDFFormatVersion'),
      pageCount: pdfDoc.numPages,
    };
  } catch {
    return { pageCount: pdfDoc.numPages };
  }
}

function translatePdfJsError(err: unknown): Error {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (name === 'PasswordException' || /password/i.test(msg)) {
    return new Error(
      'This PDF is password-protected. Please unlock it using the Unlock PDF tool first.'
    );
  }
  return new Error(msg || 'Invalid or corrupted PDF file.');
}

async function loadUnencryptedPdfDoc(bytes: Uint8Array, label?: string): Promise<PDFDocument> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch {
    throw new Error(
      label
        ? `Could not read "${label}". The file may be corrupted or not a valid PDF.`
        : 'Could not read PDF file. It may be corrupted or unsupported.'
    );
  }
  if (doc.isEncrypted) {
    throw new Error(
      label
        ? `"${label}" is password-protected. Please unlock it using the Unlock PDF tool first.`
        : 'This PDF is password-protected. Please unlock it using the Unlock PDF tool first.'
    );
  }
  return doc;
}

export async function loadPdfJsDocument(bytes: Uint8Array): Promise<PdfJsDocument> {
  const copy = new Uint8Array(bytes);
  const loadingTask = pdfjsLib.getDocument({
    data: copy,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });
  try {
    return await loadingTask.promise;
  } catch (err) {
    await loadingTask.destroy().catch(() => {});
    throw translatePdfJsError(err);
  }
}

export async function getPdfPageCount(bytes: Uint8Array): Promise<number> {
  const copy = new Uint8Array(bytes);
  const loadingTask = pdfjsLib.getDocument({
    data: copy,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });
  try {
    const doc = await loadingTask.promise;
    return doc.numPages;
  } catch (err) {
    throw translatePdfJsError(err);
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

export async function renderPdfPageToCanvas(
  pdfDoc: PdfJsDocument,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.4,
  extraRotationDeg = 0
): Promise<{ width: number; height: number; pdfWidth: number; pdfHeight: number }> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const totalRotation = (page.rotate + extraRotationDeg) % 360;
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  }).promise;

  return {
    width: viewport.width,
    height: viewport.height,
    pdfWidth: baseViewport.width,
    pdfHeight: baseViewport.height,
  };
}

function mulMat2d(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

function normalizeColorArgs(args: unknown[]): string | null {
  if (!args || args.length === 0) return null;
  if (typeof args[0] === 'string' && /^#[0-9a-fA-F]{6}$/.test(args[0])) {
    return args[0].toLowerCase();
  }
  if (args.length >= 3 && args.slice(0, 3).every((v) => typeof v === 'number')) {
    const nums = args.slice(0, 3) as number[];
    const maxVal = Math.max(...nums);
    const toByte = (v: number) =>
      Math.max(0, Math.min(255, Math.round(maxVal <= 1 ? v * 255 : v)));
    return (
      '#' +
      [toByte(nums[0]), toByte(nums[1]), toByte(nums[2])]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    );
  }
  return null;
}

function resolveFontHint(
  text: string,
  styleFamily?: string,
  fontObjName?: string
): EditorFontFamily {
  const combined = `${styleFamily ?? ''} ${fontObjName ?? ''}`.toLowerCase();
  if (containsUrduOrArabic(text)) {
    if (combined.includes('naskh')) return 'noto-naskh-arabic';
    if (combined.includes('noto') && combined.includes('nastaliq')) return 'noto-nastaliq-urdu';
    return 'jameel-noori-nastaleeq';
  }
  if (combined.includes('monospace') || /courier|mono|consolas|menlo|dejavusansmono/.test(combined)) {
    return 'courier';
  }
  if (combined.includes('serif') || /times|georgia|garamond|cambria|dejavuserif/.test(combined)) {
    return 'times';
  }
  return 'helvetica';
}

export async function extractPageCompositionAndText(
  pdfDoc: PdfJsDocument,
  pageNumber: number
): Promise<{
  analysis: PdfPageAnalysis;
  blocks: EditableTextBlock[];
  rawCorruptBlocks: EditableTextBlock[];
}> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();
  const styles = (textContent.styles ?? {}) as Record<
    string,
    { fontFamily?: string; ascent?: number; descent?: number; vertical?: boolean }
  >;

  // Extract fill color per showText operator + detect embedded image coverage from pdfjs operator list
  const colorRuns: Array<{ x: number; y: number; colorHex: string }> = [];
  let imageCount = 0;
  let totalImageArea = 0;

  try {
    const opList = await page.getOperatorList();
    const { OPS } = pdfjsLib;
    let ctm = [1, 0, 0, 1, 0, 0];
    let currentColor = '#0f172a';
    const stateStack: Array<{ ctm: number[]; color: string }> = [];
    let tm = [1, 0, 0, 1, 0, 0];
    let tlm = [1, 0, 0, 1, 0, 0];
    let leading = 14;

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = (opList.argsArray[i] ?? []) as unknown[];

      if (fn === OPS.save) {
        stateStack.push({ ctm: [...ctm], color: currentColor });
      } else if (fn === OPS.restore) {
        const prev = stateStack.pop();
        if (prev) {
          ctm = prev.ctm;
          currentColor = prev.color;
        }
      } else if (fn === OPS.transform && args.length >= 6) {
        ctm = mulMat2d(args.slice(0, 6) as number[], ctm);
      } else if (fn === OPS.setFillRGBColor) {
        const hex = normalizeColorArgs(args);
        if (hex) currentColor = hex;
      } else if (fn === OPS.setFillGray && typeof args[0] === 'number') {
        const g = Math.max(0, Math.min(255, Math.round(args[0] <= 1 ? args[0] * 255 : args[0])));
        const h = g.toString(16).padStart(2, '0');
        currentColor = `#${h}${h}${h}`;
      } else if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageMaskXObject
      ) {
        imageCount += 1;
        const detArea = Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]);
        if (Number.isFinite(detArea) && detArea > 0) {
          totalImageArea += detArea;
        }
      } else if (fn === OPS.beginText) {
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.setTextMatrix && args.length >= 6) {
        const m = args.slice(0, 6) as number[];
        tm = m;
        tlm = [...m];
      } else if (fn === OPS.moveText && args.length >= 2) {
        tlm = mulMat2d([1, 0, 0, 1, Number(args[0]) || 0, Number(args[1]) || 0], tlm);
        tm = [...tlm];
      } else if (fn === OPS.setLeading && typeof args[0] === 'number') {
        leading = args[0];
      } else if (fn === OPS.setLeadingMoveText && args.length >= 2) {
        const ty = Number(args[1]) || 0;
        leading = -ty;
        tlm = mulMat2d([1, 0, 0, 1, Number(args[0]) || 0, ty], tlm);
        tm = [...tlm];
      } else if (fn === OPS.nextLine) {
        tlm = mulMat2d([1, 0, 0, 1, 0, -leading], tlm);
        tm = [...tlm];
      } else if (
        fn === OPS.showText ||
        fn === OPS.showSpacedText ||
        fn === OPS.nextLineShowText ||
        fn === OPS.nextLineSetSpacingShowText
      ) {
        if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
          tlm = mulMat2d([1, 0, 0, 1, 0, -leading], tlm);
          tm = [...tlm];
        }
        const combined = mulMat2d(tm, ctm);
        colorRuns.push({
          x: combined[4],
          y: combined[5],
          colorHex: currentColor,
        });
      }
    }
  } catch {
    // Keep default color/image count if operator list inspection fails
  }

  const pickColorForItem = (ix: number, iy: number, fontSize: number): string | undefined => {
    if (colorRuns.length === 0) return undefined;
    const yTol = Math.max(fontSize, 8) * 0.75;
    const sameLine = colorRuns.filter((r) => Math.abs(r.y - iy) <= yTol);
    if (sameLine.length === 0) return undefined;
    const preceding = sameLine.filter((r) => r.x <= ix + 4);
    if (preceding.length > 0) {
      preceding.sort((a, b) => b.x - a.x);
      return preceding[0].colorHex;
    }
    sameLine.sort((a, b) => Math.abs(a.x - ix) - Math.abs(b.x - ix));
    return sameLine[0].colorHex;
  };

  const rawItems: RawPdfTextItem[] = [];
  const healthItems: Array<{ str: string; fontName?: string; fontObjName?: string }> = [];

  for (const item of textContent.items) {
    if (!('str' in item)) continue;
    const tx = item.transform;
    const fontSize = Math.hypot(tx[0], tx[1]) || item.height || 12;
    const styleInfo = item.fontName ? styles[item.fontName] : undefined;

    let fontObjName: string | undefined;
    let isBold = false;
    let isItalic = false;
    if (item.fontName) {
      try {
        if (page.commonObjs.has(item.fontName)) {
          const fObj = page.commonObjs.get(item.fontName) as
            | { name?: string; bold?: boolean; black?: boolean; italic?: boolean }
            | undefined;
          fontObjName = fObj?.name;
          isBold = Boolean(
            fObj?.bold || fObj?.black || (fontObjName && /bold|black|heavy|semibold/i.test(fontObjName))
          );
          isItalic = Boolean(
            fObj?.italic || (fontObjName && /italic|oblique|slant/i.test(fontObjName))
          );
        }
      } catch {
        // Font object not cached synchronously; styleInfo still covers family
      }
    }

    healthItems.push({
      str: item.str,
      fontName: item.fontName,
      fontObjName,
    });

    // Map PDF user-space bounding quad accurately into scale=1 top-down viewport points
    const baselineLen = Math.hypot(tx[0], tx[1]) || 1;
    const ux = tx[0] / baselineLen;
    const uy = tx[1] / baselineLen;
    const itemW = Math.max(item.width || 0, fontSize * 0.4);
    const itemH = Math.max(item.height || fontSize, fontSize * 1.15);

    const p0 = baseViewport.convertToViewportPoint(tx[4], tx[5]);
    const p1 = baseViewport.convertToViewportPoint(tx[4] + ux * itemW, tx[5] + uy * itemW);
    const p2 = baseViewport.convertToViewportPoint(
      tx[4] + ux * itemW + -uy * itemH * 0.88,
      tx[5] + uy * itemW + ux * itemH * 0.88
    );
    const p3 = baseViewport.convertToViewportPoint(
      tx[4] + -uy * itemH * 0.88,
      tx[5] + ux * itemH * 0.88
    );
    const xs = [p0[0], p1[0], p2[0], p3[0]];
    const ys = [p0[1], p1[1], p2[1], p3[1]];
    const vx = Math.min(...xs);
    const vy = Math.min(...ys);
    const vWidth = Math.max(Math.max(...xs) - vx, itemW);
    const vHeight = Math.max(Math.max(...ys) - vy, itemH);

    rawItems.push({
      str: item.str,
      x: tx[4],
      y: tx[5],
      width: item.width || 0,
      height: item.height || fontSize,
      vx,
      vy,
      vWidth,
      vHeight,
      fontSize,
      fontName: item.fontName || 'Helvetica',
      dir: item.dir === 'rtl' ? 'rtl' : 'ltr',
      fontFamilyHint: resolveFontHint(item.str, styleInfo?.fontFamily, fontObjName),
      bold: isBold,
      italic: isItalic,
      colorHex: pickColorForItem(tx[4], tx[5], fontSize),
    });
  }

  const textHealth = inspectTextLayerHealth(healthItems);
  const pageArea = Math.max(1, baseViewport.width * baseViewport.height);
  const imageCoverageRatio = Math.min(1, totalImageArea / pageArea);

  const analysis = classifyPdfPage({
    pageNumber,
    textHealth,
    imageCount,
    imageCoverageRatio,
  });

  const grouped = groupPdfTextItemsIntoLines(rawItems, pageNumber);
  if (analysis.kind === 'embedded-fonts-corrupt') {
    return {
      analysis,
      blocks: [],
      rawCorruptBlocks: grouped,
    };
  }

  return {
    analysis,
    blocks: grouped,
    rawCorruptBlocks: [],
  };
}

export async function extractEditableTextBlocks(
  pdfDoc: PdfJsDocument,
  pageNumber: number
): Promise<EditableTextBlock[]> {
  const { blocks } = await extractPageCompositionAndText(pdfDoc, pageNumber);
  return blocks;
}

export type OcrWorker = Awaited<ReturnType<typeof createWorker>>;

export async function createOcrWorker(
  languages: OcrLanguageOption = 'eng+urd',
  onProgress?: (pct: number) => void,
  psm: PSM = PSM.AUTO
): Promise<OcrWorker> {
  const worker = await createWorker(languages, 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
        onProgress(Math.round(m.progress * 100));
      }
    },
  });
  await worker
    .setParameters({
      tessedit_pageseg_mode: psm,
      preserve_interword_spaces: '1',
      user_defined_dpi: '300',
    })
    .catch(() => undefined);
  return worker;
}

/**
 * Renders a PDF page onto an offscreen canvas at high OCR resolution (~250-300 DPI)
 * independent of the user's current UI zoom, and applies gentle contrast normalization
 * to sharpen English/Urdu Nastaleeq strokes without losing thin ligature details.
 */
export async function renderPageForHighDpiOcr(
  pdfDoc: PdfJsDocument,
  pageNumber: number
): Promise<{
  canvas: HTMLCanvasElement;
  pdfWidth: number;
  pdfHeight: number;
  viewportToPdfPoint: (vx: number, vy: number) => { x: number; y: number };
}> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const longEdge = Math.max(baseViewport.width, baseViewport.height, 100);
  const ocrScale = Math.min(3.5, Math.max(2.3, 2400 / longEdge));
  const ocrViewport = page.getViewport({ scale: ocrScale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(ocrViewport.width));
  canvas.height = Math.max(1, Math.floor(ocrViewport.height));

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize offscreen OCR canvas.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport: ocrViewport,
    canvas,
  }).promise;

  preprocessCanvasForOcr(canvas);

  return {
    canvas,
    pdfWidth: baseViewport.width,
    pdfHeight: baseViewport.height,
    viewportToPdfPoint: (vx: number, vy: number) => {
      const [px, py] = baseViewport.convertToPdfPoint(vx, vy);
      return { x: px, y: py };
    },
  };
}

/**
 * Applies soft grayscale contrast normalization in-place on an offscreen OCR canvas.
 * Preserves anti-aliased strokes (crucial for Jameel Noori Nastaleeq & small numerals)
 * while removing yellowish paper tint and faint scan noise.
 */
export function preprocessCanvasForOcr(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return;

  const img = ctx.getImageData(0, 0, width, height);
  const d = img.data;

  // Quick histogram sample to find background brightness
  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < d.length; i += 16) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const lowClip = Math.min(80, minLum + 18);
  const highClip = Math.max(185, maxLum - 12);
  const span = Math.max(40, highClip - lowClip);

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let norm: number;
    if (lum >= highClip) {
      norm = 255;
    } else if (lum <= lowClip) {
      norm = 0;
    } else {
      const t = (lum - lowClip) / span;
      // Gentle S-curve contrast boost
      const boosted = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      norm = Math.round(boosted * 255);
    }
    d[i] = norm;
    d[i + 1] = norm;
    d[i + 2] = norm;
    d[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
}

/**
 * Captures a cropped preview image (data URL) from the visible PDF canvas for side-by-side OCR verification.
 */
export function captureViewportCropDataUrl(
  sourceCanvas: HTMLCanvasElement,
  vx: number,
  vy: number,
  vWidth: number,
  vHeight: number,
  zoom: number
): string | null {
  try {
    const dpr = sourceCanvas.width / Math.max(1, parseFloat(sourceCanvas.style.width || '') || sourceCanvas.clientWidth || sourceCanvas.width);
    const padPts = 8;
    const sx = Math.max(0, Math.floor((vx - padPts) * zoom * dpr));
    const sy = Math.max(0, Math.floor((vy - padPts) * zoom * dpr));
    const sw = Math.min(
      sourceCanvas.width - sx,
      Math.max(24, Math.ceil((vWidth + padPts * 2) * zoom * dpr))
    );
    const sh = Math.min(
      sourceCanvas.height - sy,
      Math.max(18, Math.ceil((vHeight + padPts * 2) * zoom * dpr))
    );
    if (sw <= 0 || sh <= 0) return null;

    const crop = document.createElement('canvas');
    crop.width = sw;
    crop.height = sh;
    const ctx = crop.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return crop.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Runs real Tesseract.js OCR on a canvas (preferring high-DPI preprocessed canvases)
 * and maps recognized words & table columns into confidence-scored EditableTextBlocks.
 */
export async function runOcrOnCanvas(
  canvas: HTMLCanvasElement,
  pageNumber: number,
  pdfWidth: number,
  pdfHeight: number,
  languages: OcrLanguageOption = 'eng+urd',
  onProgress?: (pct: number) => void,
  existingWorker?: OcrWorker,
  viewportToPdfPoint?: (vx: number, vy: number) => { x: number; y: number }
): Promise<EditableTextBlock[]> {
  const ownsWorker = !existingWorker;
  const worker = existingWorker ?? (await createOcrWorker(languages, onProgress, PSM.AUTO));

  try {
    const result = await worker.recognize(canvas, {}, { blocks: true });
    const data = result.data as unknown as {
      blocks?: TesseractBlockInput[];
    };

    return parseTesseractBlocksToEditableBlocks({
      blocks: data.blocks ?? [],
      pageNumber,
      pdfWidth,
      pdfHeight,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      languages,
      viewportToPdfPoint,
    });
  } finally {
    if (ownsWorker) {
      await worker.terminate();
    }
  }
}

/**
 * Re-runs OCR specifically on a cropped region of a PDF page using SINGLE_BLOCK segmentation
 * for higher accuracy on individual low-confidence words or Urdu Nastaleeq lines.
 */
export async function runOcrOnPageRegion(
  pdfDoc: PdfJsDocument,
  pageNumber: number,
  region: { vx: number; vy: number; vWidth: number; vHeight: number },
  languages: OcrLanguageOption = 'eng+urd',
  onProgress?: (pct: number) => void
): Promise<{ text: string; confidence: number }> {
  const { canvas: fullCanvas, pdfWidth, pdfHeight } = await renderPageForHighDpiOcr(
    pdfDoc,
    pageNumber
  );
  const scaleX = fullCanvas.width / Math.max(1, pdfWidth);
  const scaleY = fullCanvas.height / Math.max(1, pdfHeight);
  const pad = 10;

  const sx = Math.max(0, Math.floor((region.vx - pad) * scaleX));
  const sy = Math.max(0, Math.floor((region.vy - pad) * scaleY));
  const sw = Math.min(
    fullCanvas.width - sx,
    Math.max(30, Math.ceil((region.vWidth + pad * 2) * scaleX))
  );
  const sh = Math.min(
    fullCanvas.height - sy,
    Math.max(24, Math.ceil((region.vHeight + pad * 2) * scaleY))
  );

  const crop = document.createElement('canvas');
  crop.width = sw;
  crop.height = sh;
  const ctx = crop.getContext('2d');
  if (!ctx) throw new Error('Could not initialize crop canvas.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  const worker = await createOcrWorker(languages, onProgress, PSM.SINGLE_BLOCK);
  try {
    const res = await worker.recognize(crop, {}, { blocks: true });
    const data = res.data as unknown as { blocks?: TesseractBlockInput[] };
    const parsed = parseTesseractBlocksToEditableBlocks({
      blocks: data.blocks ?? [],
      pageNumber,
      pdfWidth: region.vWidth + pad * 2,
      pdfHeight: region.vHeight + pad * 2,
      canvasWidth: crop.width,
      canvasHeight: crop.height,
      languages,
    });
    if (parsed.length === 0) {
      return { text: '', confidence: 0 };
    }
    const text = parsed.map((b) => b.originalText).join(' ').trim();
    const avgConf = Math.round(
      parsed.reduce((s, b) => s + (b.confidence ?? 60), 0) / parsed.length
    );
    return { text, confidence: avgConf };
  } finally {
    await worker.terminate();
  }
}

export async function mergePdfBuffers(
  inputs: Array<{ name: string; bytes: Uint8Array }>
): Promise<Uint8Array> {
  if (inputs.length < 2) {
    throw new Error('Please add at least two PDF files to merge.');
  }
  const merged = await PDFDocument.create();
  for (const item of inputs) {
    const src = await loadUnencryptedPdfDoc(item.bytes, item.name);
    const indices = src.getPageIndices();
    const copied = await merged.copyPages(src, indices);
    for (const page of copied) {
      merged.addPage(page);
    }
  }
  return await merged.save();
}

export async function splitPdfByMode(
  bytes: Uint8Array,
  baseName: string,
  mode: 'ranges' | 'selected' | 'every-page',
  rangeStr: string,
  selectedPages: number[]
): Promise<Array<{ filename: string; bytes: Uint8Array; pageLabel: string }>> {
  const src = await loadUnencryptedPdfDoc(bytes, baseName);
  const total = src.getPageCount();
  const cleanBase = baseName.replace(/\.pdf$/i, '') || 'document';
  const outputs: Array<{ filename: string; bytes: Uint8Array; pageLabel: string }> = [];

  if (mode === 'every-page') {
    for (let i = 0; i < total; i++) {
      const out = await PDFDocument.create();
      const [page] = await out.copyPages(src, [i]);
      out.addPage(page);
      outputs.push({
        filename: `${cleanBase}-page-${i + 1}.pdf`,
        bytes: await out.save(),
        pageLabel: `Page ${i + 1}`,
      });
    }
    return outputs;
  }

  if (mode === 'selected') {
    if (selectedPages.length === 0) {
      throw new Error('Select at least one page to extract.');
    }
    const sorted = [...selectedPages].sort((a, b) => a - b);
    const out = await PDFDocument.create();
    const copied = await out.copyPages(
      src,
      sorted.map((p) => p - 1)
    );
    for (const page of copied) out.addPage(page);
    outputs.push({
      filename: `${cleanBase}-extracted-pages.pdf`,
      bytes: await out.save(),
      pageLabel: `Pages ${sorted.join(', ')}`,
    });
    return outputs;
  }

  const parsed = parsePageRanges(rangeStr, total);
  if (parsed.error) {
    throw new Error(parsed.error);
  }

  for (let idx = 0; idx < parsed.groups.length; idx++) {
    const group = parsed.groups[idx];
    const out = await PDFDocument.create();
    const copied = await out.copyPages(
      src,
      group.map((p) => p - 1)
    );
    for (const page of copied) out.addPage(page);
    const label =
      group.length === 1 ? `Page ${group[0]}` : `Pages ${group[0]}-${group[group.length - 1]}`;
    outputs.push({
      filename: `${cleanBase}-part-${idx + 1}.pdf`,
      bytes: await out.save(),
      pageLabel: label,
    });
  }

  return outputs;
}

export async function createZipFromFiles(
  files: Array<{ filename: string; bytes: Uint8Array }>
): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const f of files) {
    zip.file(f.filename, f.bytes);
  }
  return await zip.generateAsync({ type: 'uint8array' });
}

export async function rotatePdfDocument(
  bytes: Uint8Array,
  rotationsByPage: Record<number, number>
): Promise<Uint8Array> {
  const doc = await loadUnencryptedPdfDoc(bytes);
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const delta = rotationsByPage[i + 1] ?? 0;
    if (delta !== 0) {
      const current = pages[i].getRotation().angle;
      pages[i].setRotation(degrees((current + delta) % 360));
    }
  }
  return await doc.save();
}

export async function deletePdfPages(
  bytes: Uint8Array,
  pagesToDelete: number[]
): Promise<Uint8Array> {
  const src = await loadUnencryptedPdfDoc(bytes);
  const total = src.getPageCount();
  const deleteSet = new Set(pagesToDelete);
  const keepIndices: number[] = [];
  for (let i = 1; i <= total; i++) {
    if (!deleteSet.has(i)) keepIndices.push(i - 1);
  }
  if (keepIndices.length === 0) {
    throw new Error('Cannot delete every page. At least one page must remain.');
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, keepIndices);
  for (const p of copied) out.addPage(p);
  return await out.save();
}

export async function extractPdfPages(
  bytes: Uint8Array,
  pagesToExtract: number[]
): Promise<Uint8Array> {
  if (pagesToExtract.length === 0) {
    throw new Error('Please select at least one page to extract.');
  }
  const src = await loadUnencryptedPdfDoc(bytes);
  const out = await PDFDocument.create();
  const sorted = [...pagesToExtract].sort((a, b) => a - b);
  const copied = await out.copyPages(
    src,
    sorted.map((p) => p - 1)
  );
  for (const p of copied) out.addPage(p);
  return await out.save();
}

export async function organizePdfPages(
  bytes: Uint8Array,
  plan: Array<{ sourcePage: number; rotationDelta: number }>
): Promise<Uint8Array> {
  if (plan.length === 0) {
    throw new Error('At least one page must remain in the organized PDF.');
  }
  const src = await loadUnencryptedPdfDoc(bytes);
  const out = await PDFDocument.create();
  for (const item of plan) {
    const [copiedPage] = await out.copyPages(src, [item.sourcePage - 1]);
    if (item.rotationDelta !== 0) {
      const current = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((current + item.rotationDelta) % 360));
    }
    out.addPage(copiedPage);
  }
  return await out.save();
}

export async function convertPdfPagesToImages(
  bytes: Uint8Array,
  baseName: string,
  options: {
    pages: number[];
    format: 'png' | 'jpg';
    scale: number;
    quality: number;
  },
  onProgress?: (done: number, total: number) => void
): Promise<Array<{ filename: string; bytes: Uint8Array; dataUrl: string; pageNumber: number }>> {
  const pdfDoc = await loadPdfJsDocument(bytes);
  const cleanBase = baseName.replace(/\.pdf$/i, '') || 'page';
  const results: Array<{ filename: string; bytes: Uint8Array; dataUrl: string; pageNumber: number }> = [];
  const mime = options.format === 'png' ? 'image/png' : 'image/jpeg';

  try {
    const canvas = document.createElement('canvas');
    for (let i = 0; i < options.pages.length; i++) {
      const pageNum = options.pages[i];
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: options.scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;

      const dataUrl = canvas.toDataURL(mime, options.quality);
      const base64 = dataUrl.split(',')[1] || '';
      const bin = atob(base64);
      const arr = new Uint8Array(bin.length);
      for (let b = 0; b < bin.length; b++) arr[b] = bin.charCodeAt(b);

      results.push({
        filename: `${cleanBase}-page-${pageNum}.${options.format}`,
        bytes: arr,
        dataUrl,
        pageNumber: pageNum,
      });

      if (onProgress) onProgress(i + 1, options.pages.length);
    }
    return results;
  } finally {
    await pdfDoc.cleanup().catch(() => {});
  }
}

export async function convertImagesToPdf(
  images: Array<{ name: string; bytes: Uint8Array; mimeType: string }>,
  options: {
    pageSize: 'a4' | 'letter' | 'fit';
    orientation: 'portrait' | 'landscape';
    marginPts: number;
  }
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new Error('Please upload at least one JPG or PNG image.');
  }

  const doc = await PDFDocument.create();
  for (const img of images) {
    const embedded = await embedRasterImageInPdf(doc, img.bytes, img.mimeType);

    let pageW: number;
    let pageH: number;

    if (options.pageSize === 'fit') {
      pageW = embedded.width + options.marginPts * 2;
      pageH = embedded.height + options.marginPts * 2;
    } else {
      const base = options.pageSize === 'letter' ? PageSizes.Letter : PageSizes.A4;
      if (options.orientation === 'landscape') {
        pageW = base[1];
        pageH = base[0];
      } else {
        pageW = base[0];
        pageH = base[1];
      }
    }

    const page = doc.addPage([pageW, pageH]);
    const availW = Math.max(10, pageW - options.marginPts * 2);
    const availH = Math.max(10, pageH - options.marginPts * 2);
    const scale = Math.min(availW / embedded.width, availH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;

    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  return await doc.save();
}

export function downloadBytes(bytes: Uint8Array, filename: string, mimeType: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
