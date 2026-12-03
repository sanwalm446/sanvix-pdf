import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  getFontAvailabilitySummary,
  resolveFontPath,
  type ServerFontKey,
} from './src/server/fontRegistry';
import { applyPdfEdits } from './src/server/pdfStreamEditor';
import { compressPdfBuffer } from './src/server/pdfCompressor';
import { docxBufferToPdf, pdfBufferToDocx } from './src/server/wordConverter';
import { pdfBufferToXlsx } from './src/server/excelConverter';
import { inspectXlsxBuffer, xlsxBufferToPdf } from './src/server/excelToPdfConverter';
import {
  pdfBufferToPptx,
  pptxBufferToPdf,
  type PdfToPptxRenderedSlideInput,
} from './src/server/pptxConverter';
import {
  buildPassportPhoto,
  enhanceImageWithGemini,
  processRasterImage,
} from './src/server/imageProcessor';
import {
  isGeminiConfigured,
  runAssistantChat,
  synthesizeAssistantSpeech,
  transcribeAssistantAudio,
} from './src/server/assistantOrchestrator';
import { AnalyticsStore, isValidToolId } from './src/server/analyticsStore';
import {
  authenticateOptionalCaller,
  createFirebaseTokenVerifier,
} from './src/server/firebaseAuthMiddleware';
import { createAnalyticsRouter } from './src/server/analyticsRoutes';
import {
  convertToPdfABuffer,
  protectPdfBuffer,
  redactPdfRegions,
  repairPdfBuffer,
  unlockPdfBuffer,
  type PdfAConformance,
  type RedactionRegion,
} from './src/server/pdfSecurityAndRepair';
import { convertHtmlToPdfBuffer } from './src/server/htmlToPdfConverter';
import {
  generateTranslatedPdfBytes,
  summarizePdfContent,
  translatePdfPagesContent,
} from './src/server/pdfIntelligence';
import type {
  AddedTextElement,
  CompressionLevel,
  EditableTextBlock,
  ExcelMarginPreset,
  ExcelOrientation,
  ExcelPaperSize,
  ExcelScalingMode,
  ExistingTextEdit,
  ImageCropRect,
  ImageOutputFormat,
  ImageResamplingKernel,
  PassportSheetOptions,
  PassportUnit,
  PdfToExcelSheetMode,
  PdfToPptxMode,
  UrduFontPreference,
} from './src/types/pdf';

const PORT = 3000;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    fieldSize: 45 * 1024 * 1024, // allow multi-page renderedSlides & custom TTF base64
  },
});

class BadRequestError extends Error {
  statusCode = 400;
}

function parseJsonField<T>(raw: unknown, fieldName: string): T | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new BadRequestError(`Malformed JSON payload in "${fieldName}".`);
  }
}

function getHttpErrorStatus(err: unknown, fallbackStatus = 500): number {
  const errObj = err as { statusCode?: unknown; status?: unknown } | null;
  if (typeof errObj?.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode < 600) {
    return errObj.statusCode;
  }
  if (typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600) {
    return errObj.status;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (
    /password-protected|already encrypted|corrupt|invalid|legacy binary|valid \.|empty|malformed|unsupported|too small|missing word\/|no slides were found|no matching worksheets|please upload|select at least/i.test(
      msg
    )
  ) {
    return 400;
  }
  if (/resource_exhausted|quota|rate limit|429/i.test(msg)) return 429;
  if (/not configured|unavailable|503/i.test(msg)) return 503;
  return fallbackStatus;
}

function isPdfBuffer(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-';
}

function isZipDocxBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
}

function safeDownloadName(rawName: string, fallbackExt: string): string {
  const base = path.basename(rawName, path.extname(rawName)).replace(/[^a-zA-Z0-9_\-. ]/g, '_').trim();
  return `${base || 'sanvix-document'}${fallbackExt}`;
}

const FONT_ROUTE_MAP: Record<string, ServerFontKey> = {
  'noto-nastaliq-regular.ttf': 'noto-nastaliq-regular',
  'noto-nastaliq-bold.ttf': 'noto-nastaliq-bold',
  'noto-naskh-regular.ttf': 'noto-naskh-regular',
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  const analyticsStore = new AnalyticsStore();
  const tokenVerifier = createFirebaseTokenVerifier();
  app.use('/api', createAnalyticsRouter(analyticsStore, tokenVerifier));

  const ROUTE_TOOL_MAP: Record<string, string> = {
    '/api/pdf-to-word': 'pdf-to-word',
    '/api/word-to-pdf': 'word-to-pdf',
    '/api/compress-pdf': 'compress-pdf',
    '/api/edit-pdf': 'edit-pdf',
    '/api/pdf-to-excel': 'pdf-to-excel',
    '/api/excel-to-pdf': 'excel-to-pdf',
    '/api/pdf-to-pptx': 'pdf-to-pptx',
    '/api/pptx-to-pdf': 'pptx-to-pdf',
    '/api/image/compress': 'image-compress',
    '/api/image/passport': 'passport-photo',
    '/api/image/ai-upscale': 'image-upscale',
    '/api/repair-pdf': 'repair-pdf',
    '/api/pdf-to-pdfa': 'pdf-to-pdfa',
    '/api/protect-pdf': 'protect-pdf',
    '/api/unlock-pdf': 'unlock-pdf',
    '/api/redact-pdf': 'redact-pdf',
    '/api/html-to-pdf': 'html-to-pdf',
    '/api/ai/summarize': 'ai-summarizer',
    '/api/ai/translate': 'translate-pdf',
  };

  app.use((req, res, next) => {
    if (req.method !== 'POST') {
      next();
      return;
    }
    const routePath = req.path;
    const mapped = ROUTE_TOOL_MAP[routePath];
    const isImageProcess = routePath === '/api/image/process';
    if (!mapped && !isImageProcess) {
      next();
      return;
    }

    res.on('finish', () => {
      let resolvedToolId = mapped;
      if (isImageProcess) {
        const hdrTool = typeof req.headers['x-sanvix-tool-id'] === 'string'
          ? req.headers['x-sanvix-tool-id']
          : '';
        if (isValidToolId(hdrTool)) {
          resolvedToolId = hdrTool;
        } else {
          const fmt = typeof req.body?.targetFormat === 'string' ? req.body.targetFormat : '';
          resolvedToolId = fmt === 'jpg' ? 'png-to-jpg' : fmt === 'png' ? 'jpg-to-png' : 'image-resize';
        }
      }
      if (!resolvedToolId || !isValidToolId(resolvedToolId)) return;

      const sessionId =
        typeof req.headers['x-sanvix-session-id'] === 'string'
          ? req.headers['x-sanvix-session-id'].slice(0, 128)
          : null;

      void authenticateOptionalCaller(req, tokenVerifier).then((caller) => {
        analyticsStore.recordToolOperation({
          toolId: resolvedToolId as import('./src/types/pdf').ToolId,
          success: res.statusCode < 400,
          uid: caller && caller.emailVerified ? caller.uid : null,
          sessionId,
        });
      });
    });

    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      fonts: getFontAvailabilitySummary(),
      geminiConfigured: isGeminiConfigured(),
    });
  });

  app.get('/api/fonts/:name', (req, res) => {
    const key = FONT_ROUTE_MAP[req.params.name];
    if (!key) {
      res.status(404).json({ error: 'Font not found.' });
      return;
    }
    const fontPath = resolveFontPath(key);
    if (!fontPath || !fs.existsSync(fontPath)) {
      res.status(404).json({ error: 'Font asset unavailable on host.' });
      return;
    }
    res.setHeader('Content-Type', 'font/ttf');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(fontPath);
  });

  app.post('/api/pdf-to-word', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !isPdfBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Please upload a valid PDF file.' });
        return;
      }

      const urduPrefRaw = String(req.body?.urduFont || 'jameel-noori-nastaleeq');
      const urduPref: UrduFontPreference =
        urduPrefRaw === 'noto-naskh-arabic' || urduPrefRaw === 'noto-nastaliq-urdu'
          ? urduPrefRaw
          : 'jameel-noori-nastaleeq';

      const result = await pdfBufferToDocx(new Uint8Array(req.file.buffer), urduPref);
      const outName = safeDownloadName(req.file.originalname, '.docx');

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader('X-Sanvix-Stats', JSON.stringify(result.stats));
      res.send(Buffer.from(result.docxBytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF to Word conversion failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/word-to-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !isZipDocxBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Please upload a valid .docx Word document.' });
        return;
      }

      const urduPrefRaw = String(req.body?.urduFont || 'jameel-noori-nastaleeq');
      const urduPref: UrduFontPreference =
        urduPrefRaw === 'noto-naskh-arabic' || urduPrefRaw === 'noto-nastaliq-urdu'
          ? urduPrefRaw
          : 'jameel-noori-nastaleeq';
      const customFontBase64 =
        typeof req.body?.customNastaleeqFontBase64 === 'string'
          ? req.body.customNastaleeqFontBase64
          : null;

      const result = await docxBufferToPdf(
        new Uint8Array(req.file.buffer),
        urduPref,
        customFontBase64
      );
      const outName = safeDownloadName(req.file.originalname, '.pdf');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader('X-Sanvix-Stats', JSON.stringify(result.stats));
      res.send(Buffer.from(result.pdfBytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Word to PDF conversion failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/compress-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !isPdfBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Please upload a valid PDF file.' });
        return;
      }

      const levelRaw = String(req.body?.level || 'medium');
      const level: CompressionLevel =
        levelRaw === 'low' || levelRaw === 'high' ? levelRaw : 'medium';

      const result = await compressPdfBuffer(new Uint8Array(req.file.buffer), level);
      const outName = safeDownloadName(req.file.originalname, '-compressed.pdf');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader('X-Sanvix-Original-Size', String(result.originalSize));
      res.setHeader('X-Sanvix-Compressed-Size', String(result.compressedSize));
      res.setHeader('X-Sanvix-Engine', result.engine);
      res.send(Buffer.from(result.bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF compression failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/edit-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !isPdfBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Please upload a valid PDF file.' });
        return;
      }

      let edits: ExistingTextEdit[] = [];
      let additions: AddedTextElement[] = [];

      const parsedEdits = parseJsonField<unknown>(req.body?.edits, 'edits');
      if (Array.isArray(parsedEdits)) edits = parsedEdits as ExistingTextEdit[];

      const parsedAdditions = parseJsonField<unknown>(req.body?.additions, 'additions');
      if (Array.isArray(parsedAdditions)) additions = parsedAdditions as AddedTextElement[];

      const customFontBase64 =
        typeof req.body?.customNastaleeqFontBase64 === 'string'
          ? req.body.customNastaleeqFontBase64
          : null;

      const result = await applyPdfEdits(
        new Uint8Array(req.file.buffer),
        edits,
        additions,
        customFontBase64
      );
      const outName = safeDownloadName(req.file.originalname, '-edited.pdf');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader(
        'X-Sanvix-Diagnostics',
        encodeURIComponent(JSON.stringify(result.diagnostics))
      );
      res.send(Buffer.from(result.pdfBytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF text editing failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/pdf-to-excel', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !isPdfBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Please upload a valid PDF file.' });
        return;
      }

      const sheetMode: PdfToExcelSheetMode =
        String(req.body?.sheetMode || 'separate') === 'combined' ? 'combined' : 'separate';

      const result = await pdfBufferToXlsx(new Uint8Array(req.file.buffer), sheetMode);
      const outName = safeDownloadName(req.file.originalname, '.xlsx');

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader('X-Sanvix-Stats', JSON.stringify(result.stats));
      res.send(Buffer.from(result.xlsxBytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF to Excel conversion failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/excel-inspect', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload an Excel (.xlsx) workbook.' });
        return;
      }
      const result = await inspectXlsxBuffer(new Uint8Array(req.file.buffer));
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to inspect Excel file.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/excel-to-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload an Excel (.xlsx) workbook.' });
        return;
      }

      const paperRaw = String(req.body?.paperSize || 'a4');
      const paperSize: ExcelPaperSize =
        paperRaw === 'letter' || paperRaw === 'legal' ? paperRaw : 'a4';
      const orientation: ExcelOrientation =
        String(req.body?.orientation || 'portrait') === 'landscape' ? 'landscape' : 'portrait';
      const marginsRaw = String(req.body?.margins || 'normal');
      const margins: ExcelMarginPreset =
        marginsRaw === 'narrow' || marginsRaw === 'wide' ? marginsRaw : 'normal';
      const scalingRaw = String(req.body?.scaling || 'fit-width');
      const scaling: ExcelScalingMode =
        scalingRaw === 'actual' || scalingRaw === 'fit-page' ? scalingRaw : 'fit-width';

      let selectedSheets: string[] | undefined;
      const parsedSheets = parseJsonField<unknown>(req.body?.selectedSheets, 'selectedSheets');
      if (Array.isArray(parsedSheets)) {
        selectedSheets = parsedSheets.filter((s): s is string => typeof s === 'string');
      }

      const urduPrefRaw = String(req.body?.urduFont || 'jameel-noori-nastaleeq');
      const urduPref: UrduFontPreference =
        urduPrefRaw === 'noto-naskh-arabic' || urduPrefRaw === 'noto-nastaliq-urdu'
          ? urduPrefRaw
          : 'jameel-noori-nastaleeq';
      const customFontBase64 =
        typeof req.body?.customNastaleeqFontBase64 === 'string'
          ? req.body.customNastaleeqFontBase64
          : null;

      const result = await xlsxBufferToPdf(
        new Uint8Array(req.file.buffer),
        { selectedSheets, paperSize, orientation, margins, scaling },
        urduPref,
        customFontBase64
      );
      const outName = safeDownloadName(req.file.originalname, '.pdf');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader('X-Sanvix-Stats', JSON.stringify(result.stats));
      res.send(Buffer.from(result.pdfBytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel to PDF conversion failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/pdf-to-pptx', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !isPdfBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Please upload a valid PDF file.' });
        return;
      }

      const mode: PdfToPptxMode =
        String(req.body?.mode || 'editable') === 'image-based' ? 'image-based' : 'editable';

      let renderedSlides: PdfToPptxRenderedSlideInput[] | undefined;
      const parsedSlides = parseJsonField<unknown>(req.body?.renderedSlides, 'renderedSlides');
      if (Array.isArray(parsedSlides)) {
        renderedSlides = parsedSlides as PdfToPptxRenderedSlideInput[];
      }

      const result = await pdfBufferToPptx(new Uint8Array(req.file.buffer), mode, renderedSlides);
      const outName = safeDownloadName(req.file.originalname, '.pptx');

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader('X-Sanvix-Stats', JSON.stringify(result.stats));
      res.send(Buffer.from(result.pptxBytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF to PowerPoint conversion failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/pptx-to-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a PowerPoint (.pptx) presentation.' });
        return;
      }

      const urduPrefRaw = String(req.body?.urduFont || 'jameel-noori-nastaleeq');
      const urduPref: UrduFontPreference =
        urduPrefRaw === 'noto-naskh-arabic' || urduPrefRaw === 'noto-nastaliq-urdu'
          ? urduPrefRaw
          : 'jameel-noori-nastaleeq';
      const customFontBase64 =
        typeof req.body?.customNastaleeqFontBase64 === 'string'
          ? req.body.customNastaleeqFontBase64
          : null;

      const result = await pptxBufferToPdf(
        new Uint8Array(req.file.buffer),
        urduPref,
        customFontBase64
      );
      const outName = safeDownloadName(req.file.originalname, '.pdf');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.setHeader('X-Sanvix-Stats', JSON.stringify(result.stats));
      res.send(Buffer.from(result.pdfBytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PowerPoint to PDF conversion failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/image/process', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a valid PNG, JPG, or WEBP image.' });
        return;
      }
      const fmtRaw = String(req.body?.targetFormat || 'preserve');
      const targetFormat: ImageOutputFormat | 'preserve' =
        fmtRaw === 'jpg' || fmtRaw === 'png' || fmtRaw === 'webp' ? fmtRaw : 'preserve';
      const width = req.body?.width ? Number(req.body.width) : undefined;
      const height = req.body?.height ? Number(req.body.height) : undefined;
      const quality = req.body?.quality ? Number(req.body.quality) : 88;
      const backgroundColor =
        typeof req.body?.backgroundColor === 'string' ? req.body.backgroundColor : '#ffffff';
      const kernelRaw = String(req.body?.kernel || 'lanczos3');
      const kernel: ImageResamplingKernel =
        kernelRaw === 'mitchell' || kernelRaw === 'cubic' || kernelRaw === 'nearest'
          ? kernelRaw
          : 'lanczos3';

      const result = await processRasterImage(new Uint8Array(req.file.buffer), {
        targetFormat,
        width,
        height,
        quality,
        backgroundColor,
        kernel,
      });

      const outName = safeDownloadName(req.file.originalname, `.${result.extension}`);
      res.json({
        outputName: outName,
        mimeType: result.mimeType,
        extension: result.extension,
        outputBase64: Buffer.from(result.bytes).toString('base64'),
        originalWidth: result.originalWidth,
        originalHeight: result.originalHeight,
        outputWidth: result.outputWidth,
        outputHeight: result.outputHeight,
        originalSize: result.originalSize,
        outputSize: result.outputSize,
        reductionPercent: result.reductionPercent,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image processing failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/image/compress', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a valid PNG, JPG, or WEBP image.' });
        return;
      }
      const fmtRaw = String(req.body?.targetFormat || 'preserve');
      const targetFormat: ImageOutputFormat | 'preserve' =
        fmtRaw === 'jpg' || fmtRaw === 'png' || fmtRaw === 'webp' ? fmtRaw : 'preserve';
      const width = req.body?.width ? Number(req.body.width) : undefined;
      const height = req.body?.height ? Number(req.body.height) : undefined;
      const quality = req.body?.quality ? Number(req.body.quality) : 72;
      const targetSizeKb = req.body?.targetSizeKb ? Number(req.body.targetSizeKb) : undefined;

      const result = await processRasterImage(new Uint8Array(req.file.buffer), {
        targetFormat,
        width,
        height,
        quality,
        targetSizeKb,
      });

      const outName = safeDownloadName(req.file.originalname, `-compressed.${result.extension}`);
      res.json({
        outputName: outName,
        mimeType: result.mimeType,
        extension: result.extension,
        outputBase64: Buffer.from(result.bytes).toString('base64'),
        originalWidth: result.originalWidth,
        originalHeight: result.originalHeight,
        outputWidth: result.outputWidth,
        outputHeight: result.outputHeight,
        originalSize: result.originalSize,
        outputSize: result.outputSize,
        reductionPercent: result.reductionPercent,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image compression failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/image/passport', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a portrait photo first.' });
        return;
      }

      const width = Number(req.body?.width || 35);
      const height = Number(req.body?.height || 45);
      const unitRaw = String(req.body?.unit || 'mm');
      const unit: PassportUnit = unitRaw === 'cm' || unitRaw === 'in' ? unitRaw : 'mm';
      const dpi = Number(req.body?.dpi || 300);
      const format = String(req.body?.format || 'jpg') === 'png' ? 'png' : 'jpg';
      const backgroundColor =
        typeof req.body?.backgroundColor === 'string' ? req.body.backgroundColor : '#ffffff';

      let crop: ImageCropRect | undefined;
      const parsedCrop = parseJsonField<unknown>(req.body?.crop, 'crop');
      if (parsedCrop && typeof parsedCrop === 'object') crop = parsedCrop as ImageCropRect;

      let sheet: PassportSheetOptions | undefined;
      const parsedSheet = parseJsonField<unknown>(req.body?.sheet, 'sheet');
      if (parsedSheet && typeof parsedSheet === 'object') sheet = parsedSheet as PassportSheetOptions;

      const result = await buildPassportPhoto(new Uint8Array(req.file.buffer), {
        width,
        height,
        unit,
        dpi,
        format,
        backgroundColor,
        crop,
        sheet,
      });

      const singleName = safeDownloadName(req.file.originalname, `-passport.${result.singlePhoto.extension}`);
      const sheetName = safeDownloadName(req.file.originalname, `-passport-sheet.${result.singlePhoto.extension}`);

      res.json({
        singlePhoto: {
          outputName: singleName,
          mimeType: result.singlePhoto.mimeType,
          extension: result.singlePhoto.extension,
          outputBase64: Buffer.from(result.singlePhoto.bytes).toString('base64'),
          originalWidth: result.singlePhoto.originalWidth,
          originalHeight: result.singlePhoto.originalHeight,
          outputWidth: result.singlePhoto.outputWidth,
          outputHeight: result.singlePhoto.outputHeight,
          originalSize: result.singlePhoto.originalSize,
          outputSize: result.singlePhoto.outputSize,
        },
        printSheet: result.printSheet
          ? {
              outputName: sheetName,
              mimeType: result.printSheet.mimeType,
              extension: result.printSheet.extension,
              outputBase64: Buffer.from(result.printSheet.bytes).toString('base64'),
              outputWidth: result.printSheet.outputWidth,
              outputHeight: result.printSheet.outputHeight,
              outputSize: result.printSheet.outputSize,
              maxCapacity: result.printSheet.maxCapacity,
              placedCount: result.printSheet.placedCount,
            }
          : null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Passport photo processing failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/image/ai-upscale', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a valid PNG, JPG, or WEBP image.' });
        return;
      }
      const targetScale = Number(req.body?.targetScale || 2);
      const fmtRaw = String(req.body?.targetFormat || 'png');
      const targetFormat: ImageOutputFormat =
        fmtRaw === 'jpg' || fmtRaw === 'webp' ? fmtRaw : 'png';

      const result = await enhanceImageWithGemini(
        new Uint8Array(req.file.buffer),
        targetScale,
        targetFormat
      );

      const outName = safeDownloadName(req.file.originalname, `-ai-enhanced.${result.extension}`);
      res.json({
        outputName: outName,
        mimeType: result.mimeType,
        extension: result.extension,
        outputBase64: Buffer.from(result.bytes).toString('base64'),
        originalWidth: result.originalWidth,
        originalHeight: result.originalHeight,
        outputWidth: result.outputWidth,
        outputHeight: result.outputHeight,
        originalSize: result.originalSize,
        outputSize: result.outputSize,
        reductionPercent: result.reductionPercent,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI image enhancement failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/assistant/chat', async (req, res) => {
    try {
      if (!isGeminiConfigured()) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured. Add it in Settings -> Secrets to enable the AI Assistant.',
        });
        return;
      }

      const body = req.body as {
        messages?: unknown;
        activeFiles?: unknown;
        activePdfBlocks?: unknown;
        activePdfName?: unknown;
      };

      if (!Array.isArray(body?.messages) || body.messages.length === 0) {
        res.status(400).json({ error: 'Conversation messages are required.' });
        return;
      }

      const sanitizedMessages = body.messages
        .slice(-20)
        .filter(
          (m): m is { role: 'user' | 'assistant'; text: string } =>
            Boolean(m) &&
            typeof m === 'object' &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.text === 'string' &&
            m.text.trim().length > 0
        )
        .map((m) => ({
          role: m.role,
          text: m.text.slice(0, 4000),
        }));

      if (sanitizedMessages.length === 0) {
        res.status(400).json({ error: 'At least one non-empty message is required.' });
        return;
      }

      const activeFiles = Array.isArray(body.activeFiles)
        ? body.activeFiles
            .slice(0, 20)
            .filter(
              (f): f is {
                name: string;
                kind: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'image';
                pageCount?: number;
                isEditedCopy?: boolean;
              } =>
                Boolean(f) &&
                typeof f === 'object' &&
                typeof f.name === 'string' &&
                (f.kind === 'pdf' ||
                  f.kind === 'docx' ||
                  f.kind === 'xlsx' ||
                  f.kind === 'pptx' ||
                  f.kind === 'image')
            )
        : [];

      const activePdfBlocks = Array.isArray(body.activePdfBlocks)
        ? (body.activePdfBlocks.slice(0, 150) as EditableTextBlock[])
        : [];

      const activePdfName =
        typeof body.activePdfName === 'string' ? body.activePdfName.slice(0, 255) : undefined;

      const plan = await runAssistantChat({
        messages: sanitizedMessages,
        activeFiles,
        activePdfBlocks,
        activePdfName,
      });

      res.json({ plan });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant request failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/assistant/tts', async (req, res) => {
    try {
      if (!isGeminiConfigured()) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured for AI speech generation.',
        });
        return;
      }

      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const langRaw = req.body?.replyLanguage;
      const replyLanguage: 'ur' | 'en' | 'roman-ur' =
        langRaw === 'ur' || langRaw === 'roman-ur' ? langRaw : 'en';

      if (!text) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const audio = await synthesizeAssistantSpeech(text, replyLanguage);
      res.json(audio);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Speech synthesis failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/assistant/transcribe', upload.single('audio'), async (req, res) => {
    try {
      if (!isGeminiConfigured()) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured for voice transcription.',
        });
        return;
      }

      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        res.status(400).json({ error: 'Audio recording file is required.' });
        return;
      }

      const result = await transcribeAssistantAudio(
        req.file.buffer,
        req.file.mimetype || 'audio/webm'
      );
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Audio transcription failed.';
      res.status(getHttpErrorStatus(err)).json({ error: msg });
    }
  });

  app.post('/api/repair-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'PDF file is required.' });
        return;
      }
      const result = await repairPdfBuffer(new Uint8Array(req.file.buffer));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sanvix-repaired.pdf"');
      res.setHeader(
        'X-Sanvix-Repair-Meta',
        Buffer.from(
          JSON.stringify({
            engine: result.engine,
            pageCount: result.pageCount,
            notes: result.notes,
          }),
          'utf8'
        ).toString('base64')
      );
      res.send(Buffer.from(result.bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to repair PDF.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/pdf-to-pdfa', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'PDF file is required.' });
        return;
      }
      const rawConf = typeof req.body?.conformance === 'string' ? req.body.conformance : '2b';
      const conformance: PdfAConformance =
        rawConf === '1b' || rawConf === '3b' ? rawConf : '2b';
      const baseTitle = req.file.originalname.replace(/\.pdf$/i, '') || 'Sanvix PDF/A';

      const result = await convertToPdfABuffer(
        new Uint8Array(req.file.buffer),
        conformance,
        baseTitle
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sanvix-archival-pdfa.pdf"');
      res.setHeader(
        'X-Sanvix-PDFA-Meta',
        Buffer.from(
          JSON.stringify({
            conformance: result.conformance,
            valid: result.valid,
            pageCount: result.pageCount,
            checks: result.checks,
          }),
          'utf8'
        ).toString('base64')
      );
      res.send(Buffer.from(result.bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to convert PDF to PDF/A.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/protect-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'PDF file is required.' });
        return;
      }
      const userPassword = typeof req.body?.userPassword === 'string' ? req.body.userPassword : '';
      const ownerPassword = typeof req.body?.ownerPassword === 'string' ? req.body.ownerPassword : '';
      const allowPrint = req.body?.allowPrint !== 'false' && req.body?.allowPrint !== false;
      const allowCopy = req.body?.allowCopy === 'true' || req.body?.allowCopy === true;
      const allowModify = req.body?.allowModify === 'true' || req.body?.allowModify === true;

      const result = await protectPdfBuffer(new Uint8Array(req.file.buffer), {
        userPassword,
        ownerPassword,
        allowPrint,
        allowCopy,
        allowModify,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sanvix-protected.pdf"');
      res.setHeader(
        'X-Sanvix-Protect-Meta',
        Buffer.from(
          JSON.stringify({
            pageCount: result.pageCount,
            permissionsApplied: result.permissionsApplied,
          }),
          'utf8'
        ).toString('base64')
      );
      res.send(Buffer.from(result.bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to protect PDF.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/unlock-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'PDF file is required.' });
        return;
      }
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const authorized = req.body?.authorized === 'true' || req.body?.authorized === true;

      const result = await unlockPdfBuffer(
        new Uint8Array(req.file.buffer),
        password,
        authorized
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sanvix-unlocked.pdf"');
      res.setHeader(
        'X-Sanvix-Unlock-Meta',
        Buffer.from(
          JSON.stringify({
            pageCount: result.pageCount,
            hadEncryption: result.hadEncryption,
          }),
          'utf8'
        ).toString('base64')
      );
      res.send(Buffer.from(result.bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to unlock PDF.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/redact-pdf', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'PDF file is required.' });
        return;
      }
      const parsedRegions = parseJsonField<unknown>(req.body?.regions, 'regions');
      const regionsRaw = Array.isArray(parsedRegions)
        ? (parsedRegions as RedactionRegion[])
        : Array.isArray(req.body?.regions)
        ? (req.body.regions as RedactionRegion[])
        : [];
      const fillColorHex =
        typeof req.body?.fillColorHex === 'string' ? req.body.fillColorHex : '#0f172a';

      const result = await redactPdfRegions(
        new Uint8Array(req.file.buffer),
        regionsRaw,
        fillColorHex
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sanvix-redacted.pdf"');
      res.setHeader(
        'X-Sanvix-Redact-Meta',
        Buffer.from(
          JSON.stringify({
            operatorsRemoved: result.operatorsRemoved,
            regionsApplied: result.regionsApplied,
          }),
          'utf8'
        ).toString('base64')
      );
      res.send(Buffer.from(result.bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to redact PDF.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/html-to-pdf', upload.single('file'), async (req, res) => {
    try {
      let htmlContent = '';
      if (req.file && req.file.buffer) {
        htmlContent = req.file.buffer.toString('utf8');
      } else if (typeof req.body?.html === 'string') {
        htmlContent = req.body.html;
      }
      if (!htmlContent.trim()) {
        res.status(400).json({ error: 'Upload an HTML file or paste HTML markup.' });
        return;
      }

      const paperSizeRaw = req.body?.paperSize;
      const paperSize =
        paperSizeRaw === 'letter' || paperSizeRaw === 'legal' ? paperSizeRaw : 'a4';
      const orientation = req.body?.orientation === 'landscape' ? 'landscape' : 'portrait';
      const marginMm = Number.isFinite(Number(req.body?.marginMm))
        ? Number(req.body.marginMm)
        : 14;

      const result = await convertHtmlToPdfBuffer(htmlContent, {
        paperSize,
        orientation,
        marginMm,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sanvix-html.pdf"');
      res.setHeader(
        'X-Sanvix-Html-Meta',
        Buffer.from(
          JSON.stringify({
            pageCount: result.pageCount,
            strippedDangerousElements: result.strippedDangerousElements,
          }),
          'utf8'
        ).toString('base64')
      );
      res.send(Buffer.from(result.bytes));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to convert HTML to PDF.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/ai/summarize', async (req, res) => {
    try {
      if (!isGeminiConfigured()) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings -> Secrets to enable AI Summarizer.',
        });
        return;
      }
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      const filename =
        typeof req.body?.filename === 'string' ? req.body.filename.slice(0, 200) : 'document.pdf';
      const styleRaw = req.body?.style;
      const style: 'concise' | 'detailed' | 'bullets' =
        styleRaw === 'detailed' || styleRaw === 'bullets' ? styleRaw : 'concise';
      const outputLanguage =
        typeof req.body?.outputLanguage === 'string' ? req.body.outputLanguage : '';

      const summary = await summarizePdfContent({
        text,
        filename,
        style,
        outputLanguage,
      });
      res.json({ summary });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to summarize PDF.';
      res.status(getHttpErrorStatus(err, 500)).json({ error: msg });
    }
  });

  app.post('/api/ai/translate', async (req, res) => {
    try {
      if (!isGeminiConfigured()) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings -> Secrets to enable Translate PDF.',
        });
        return;
      }
      const pages = Array.isArray(req.body?.pages)
        ? (req.body.pages as Array<{ pageNumber: number; text: string }>)
        : [];
      const targetLanguage =
        typeof req.body?.targetLanguage === 'string' && req.body.targetLanguage.trim()
          ? req.body.targetLanguage.trim().slice(0, 60)
          : 'Urdu';
      const urduFont = (req.body?.urduFont as UrduFontPreference | undefined) ?? 'jameel-noori-nastaleeq';
      const customNastaleeqBase64 =
        typeof req.body?.customNastaleeqFontBase64 === 'string'
          ? req.body.customNastaleeqFontBase64
          : null;

      const translatedPages = await translatePdfPagesContent({ pages, targetLanguage });
      const pdfBytes = await generateTranslatedPdfBytes({
        translatedPages,
        targetLanguage,
        urduFont,
        customNastaleeqBase64,
      });

      res.json({
        translatedPages,
        targetLanguage,
        pdfBase64: Buffer.from(pdfBytes).toString('base64'),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to translate PDF.';
      res.status(getHttpErrorStatus(err, 500)).json({ error: msg });
    }
  });

  // Error handler for multer file size limits & malformed JSON bodies
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'File exceeds the 50 MB upload limit.' });
          return;
        }
        if (err.code === 'LIMIT_FIELD_VALUE') {
          res.status(413).json({ error: 'Form field payload exceeds the server limit.' });
          return;
        }
        res.status(400).json({ error: err.message });
        return;
      }
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sanvix PDF server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sanvix PDF server:', err);
  process.exit(1);
});
