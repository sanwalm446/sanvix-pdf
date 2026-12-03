import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import { GoogleGenAI } from '@google/genai';
import {
  calculateSizeReductionPercent,
  clampCropRect,
  computeCenteredAspectCrop,
  computePassportSheetLayout,
  passportSizeToPixels,
} from '../utils/imagePassportLogic';
import type {
  ImageCropRect,
  ImageOutputFormat,
  ImageResamplingKernel,
  PassportSheetOptions,
  PassportUnit,
} from '../types/pdf';

const MAX_IMAGE_DIM = 12000;

export function assertValidRasterImageMagic(buf: Uint8Array): void {
  if (buf.length < 12) {
    throw new Error('Uploaded file is too small to be a valid PNG, JPG, or WEBP image.');
  }
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50;

  if (!isPng && !isJpg && !isWebp) {
    throw new Error('Unsupported image format. Please upload a valid PNG, JPG/JPEG, or WEBP image.');
  }
}

function mapKernel(
  kernel: ImageResamplingKernel | undefined
): 'lanczos3' | 'mitchell' | 'cubic' | 'nearest' {
  if (kernel === 'mitchell' || kernel === 'cubic' || kernel === 'nearest') {
    return kernel;
  }
  return 'lanczos3';
}

function parseHexBackground(hex?: string): { r: number; g: number; b: number } {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return { r: 255, g: 255, b: 255 };
}

export interface ProcessImageOptions {
  targetFormat?: ImageOutputFormat | 'preserve';
  width?: number;
  height?: number;
  quality?: number;
  backgroundColor?: string;
  kernel?: ImageResamplingKernel;
  targetSizeKb?: number;
}

export interface ProcessImageResult {
  bytes: Uint8Array;
  mimeType: string;
  extension: 'jpg' | 'png' | 'webp';
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  originalSize: number;
  outputSize: number;
  reductionPercent: number;
}

function resolveExtension(
  requested: ProcessImageOptions['targetFormat'],
  sharpFormat?: string
): 'jpg' | 'png' | 'webp' {
  if (requested === 'jpg' || requested === 'png' || requested === 'webp') {
    return requested;
  }
  if (sharpFormat === 'png') return 'png';
  if (sharpFormat === 'webp') return 'webp';
  return 'jpg';
}

function mimeForExt(ext: 'jpg' | 'png' | 'webp'): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

async function encodeWithQuality(
  pipeline: Sharp,
  ext: 'jpg' | 'png' | 'webp',
  quality: number,
  backgroundColor?: string
): Promise<Buffer> {
  const q = Math.max(8, Math.min(100, Math.round(quality)));
  if (ext === 'jpg') {
    return await pipeline
      .clone()
      .flatten({ background: parseHexBackground(backgroundColor) })
      .jpeg({ quality: q, mozjpeg: true })
      .toBuffer();
  }
  if (ext === 'webp') {
    return await pipeline.clone().webp({ quality: q }).toBuffer();
  }
  // For PNG compression when quality < 92, use palette quantization for real size savings
  if (q < 92) {
    const colors = Math.max(16, Math.min(256, Math.round((q / 100) * 256)));
    return await pipeline
      .clone()
      .png({ compressionLevel: 9, palette: true, quality: q, colors })
      .toBuffer();
  }
  return await pipeline.clone().png({ compressionLevel: 9 }).toBuffer();
}

export async function processRasterImage(
  inputBytes: Uint8Array,
  opts: ProcessImageOptions
): Promise<ProcessImageResult> {
  assertValidRasterImageMagic(inputBytes);

  const meta = await sharp(Buffer.from(inputBytes), { failOn: 'error' })
    .rotate()
    .metadata();

  const origW = meta.width || 1;
  const origH = meta.height || 1;
  const ext = resolveExtension(opts.targetFormat, meta.format);

  let pipeline = sharp(Buffer.from(inputBytes), { failOn: 'error' }).rotate();

  const targetW =
    typeof opts.width === 'number' && opts.width > 0
      ? Math.max(1, Math.min(MAX_IMAGE_DIM, Math.round(opts.width)))
      : undefined;
  const targetH =
    typeof opts.height === 'number' && opts.height > 0
      ? Math.max(1, Math.min(MAX_IMAGE_DIM, Math.round(opts.height)))
      : undefined;

  if (targetW || targetH) {
    pipeline = pipeline.resize({
      width: targetW,
      height: targetH,
      fit: targetW && targetH ? 'fill' : 'inside',
      kernel: mapKernel(opts.kernel),
    });
  }

  let outBuffer: Buffer;
  const initialQuality = opts.quality ?? 85;

  if (typeof opts.targetSizeKb === 'number' && opts.targetSizeKb >= 5) {
    const targetBytes = Math.round(opts.targetSizeKb * 1024);
    let low = 10;
    let high = 96;
    let bestBuf = await encodeWithQuality(pipeline, ext, 60, opts.backgroundColor);

    for (let iter = 0; iter < 6; iter++) {
      const mid = Math.round((low + high) / 2);
      const trial = await encodeWithQuality(pipeline, ext, mid, opts.backgroundColor);
      if (trial.length <= targetBytes) {
        bestBuf = trial;
        low = mid + 1;
      } else {
        bestBuf = trial.length < bestBuf.length ? trial : bestBuf;
        high = mid - 1;
      }
    }
    outBuffer = bestBuf;
  } else {
    outBuffer = await encodeWithQuality(pipeline, ext, initialQuality, opts.backgroundColor);
  }

  const outMeta = await sharp(outBuffer).metadata();

  return {
    bytes: new Uint8Array(outBuffer),
    mimeType: mimeForExt(ext),
    extension: ext,
    originalWidth: origW,
    originalHeight: origH,
    outputWidth: outMeta.width || targetW || origW,
    outputHeight: outMeta.height || targetH || origH,
    originalSize: inputBytes.length,
    outputSize: outBuffer.length,
    reductionPercent: calculateSizeReductionPercent(inputBytes.length, outBuffer.length),
  };
}

export interface PassportPhotoBuildOptions {
  width: number;
  height: number;
  unit: PassportUnit;
  dpi: number;
  format: 'jpg' | 'png';
  backgroundColor?: string;
  crop?: ImageCropRect;
  sheet?: PassportSheetOptions;
}

export async function buildPassportPhoto(
  inputBytes: Uint8Array,
  opts: PassportPhotoBuildOptions
): Promise<{
  singlePhoto: ProcessImageResult;
  printSheet?: ProcessImageResult & { maxCapacity: number; placedCount: number };
}> {
  assertValidRasterImageMagic(inputBytes);

  const rotatedInput = await sharp(Buffer.from(inputBytes), { failOn: 'error' })
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const imgW = rotatedInput.info.width;
  const imgH = rotatedInput.info.height;
  const dims = passportSizeToPixels(opts.width, opts.height, opts.unit, opts.dpi);

  const targetRatio = dims.widthPx / dims.heightPx;
  const cropRect = opts.crop
    ? clampCropRect(opts.crop, imgW, imgH)
    : computeCenteredAspectCrop(imgW, imgH, targetRatio, 1);

  const bgRgb = parseHexBackground(opts.backgroundColor);

  let photoPipeline = sharp(rotatedInput.data)
    .extract({
      left: cropRect.left,
      top: cropRect.top,
      width: cropRect.width,
      height: cropRect.height,
    })
    .flatten({ background: bgRgb })
    .resize(dims.widthPx, dims.heightPx, { fit: 'cover', kernel: 'lanczos3' })
    .withMetadata({ density: Math.max(72, Math.min(600, Math.round(opts.dpi))) });

  const singleBuf =
    opts.format === 'png'
      ? await photoPipeline.png({ compressionLevel: 9 }).toBuffer()
      : await photoPipeline.jpeg({ quality: 94, mozjpeg: true }).toBuffer();

  const singlePhoto: ProcessImageResult = {
    bytes: new Uint8Array(singleBuf),
    mimeType: opts.format === 'png' ? 'image/png' : 'image/jpeg',
    extension: opts.format,
    originalWidth: imgW,
    originalHeight: imgH,
    outputWidth: dims.widthPx,
    outputHeight: dims.heightPx,
    originalSize: inputBytes.length,
    outputSize: singleBuf.length,
    reductionPercent: calculateSizeReductionPercent(inputBytes.length, singleBuf.length),
  };

  if (!opts.sheet?.enabled) {
    return { singlePhoto };
  }

  const layout = computePassportSheetLayout({
    paper: opts.sheet.paper,
    photoWidthMm: dims.widthMm,
    photoHeightMm: dims.heightMm,
    dpi: opts.dpi,
    spacingMm: opts.sheet.spacingMm,
    requestedCopies: opts.sheet.copies,
  });

  // Add thin 1px cut-guide border frame around each copy for clean studio trimming
  const framedCopyBuf = await sharp(singleBuf)
    .resize(Math.max(8, layout.photoWidthPx - 2), Math.max(8, layout.photoHeightPx - 2))
    .extend({
      top: 1,
      bottom: 1,
      left: 1,
      right: 1,
      background: { r: 203, g: 213, b: 225, alpha: 1 },
    })
    .png()
    .toBuffer();

  const composites: OverlayOptions[] = layout.positions.map((pos) => ({
    input: framedCopyBuf,
    left: pos.x,
    top: pos.y,
  }));

  let sheetPipeline = sharp({
    create: {
      width: layout.sheetWidthPx,
      height: layout.sheetHeightPx,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .composite(composites)
    .withMetadata({ density: Math.max(72, Math.min(600, Math.round(opts.dpi))) });

  const sheetBuf =
    opts.format === 'png'
      ? await sheetPipeline.png({ compressionLevel: 9 }).toBuffer()
      : await sheetPipeline.jpeg({ quality: 94, mozjpeg: true }).toBuffer();

  return {
    singlePhoto,
    printSheet: {
      bytes: new Uint8Array(sheetBuf),
      mimeType: opts.format === 'png' ? 'image/png' : 'image/jpeg',
      extension: opts.format,
      originalWidth: imgW,
      originalHeight: imgH,
      outputWidth: layout.sheetWidthPx,
      outputHeight: layout.sheetHeightPx,
      originalSize: inputBytes.length,
      outputSize: sheetBuf.length,
      reductionPercent: calculateSizeReductionPercent(inputBytes.length, sheetBuf.length),
      maxCapacity: layout.maxCapacity,
      placedCount: layout.placedCount,
    },
  };
}

/**
 * Optional separate AI Super-Resolution enhancement powered by gemini-3.1-flash-lite-image.
 * Requires a paid Gemini API key; surfaces clear error if billing/quota is unavailable.
 */
export async function enhanceImageWithGemini(
  inputBytes: Uint8Array,
  targetScale: number,
  targetFormat: ImageOutputFormat = 'png'
): Promise<ProcessImageResult> {
  assertValidRasterImageMagic(inputBytes);

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add a paid Gemini API key in Settings -> Secrets to run AI enhancement.'
    );
  }

  const meta = await sharp(Buffer.from(inputBytes), { failOn: 'error' })
    .rotate()
    .metadata();
  const origW = meta.width || 1;
  const origH = meta.height || 1;
  const safeScale = Math.max(1.25, Math.min(4, targetScale || 2));
  const desiredW = Math.min(MAX_IMAGE_DIM, Math.round(origW * safeScale));
  const desiredH = Math.min(MAX_IMAGE_DIM, Math.round(origH * safeScale));

  const pngInput = await sharp(Buffer.from(inputBytes), { failOn: 'error' })
    .rotate()
    .resize({ width: Math.min(2048, origW), height: Math.min(2048, origH), fit: 'inside' })
    .png()
    .toBuffer();

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const aspectRatioNum = origW / origH;
  const aspectStr =
    Math.abs(aspectRatioNum - 1) < 0.08
      ? '1:1'
      : Math.abs(aspectRatioNum - 16 / 9) < 0.15
      ? '16:9'
      : Math.abs(aspectRatioNum - 9 / 16) < 0.15
      ? '9:16'
      : aspectRatioNum > 1
      ? '4:3'
      : '3:4';

  let response;
  try {
    response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: [
        {
          inlineData: {
            mimeType: 'image/png',
            data: pngInput.toString('base64'),
          },
        },
        'Perform clean photo super-resolution enhancement on this exact image. Sharpen natural edges, reduce compression artifacts, and improve clarity while faithfully preserving the exact subject, text, facial features, composition, and colors without inventing unrelated elements.',
      ],
      config: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio: aspectStr,
          imageSize: '2K',
        },
      },
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err ?? 'AI enhancement failed.');
    let code = 500;
    let parsedMsg = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string } };
      if (typeof parsed?.error?.code === 'number') code = parsed.error.code;
      if (parsed?.error?.message) parsedMsg = parsed.error.message;
    } catch {
      // not raw JSON
    }
    if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) code = 429;
    else if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) code = 403;
    else if (raw.includes('UNAVAILABLE') || raw.includes('503')) code = 503;

    const cleanMessage =
      code === 429 || code === 403
        ? 'AI Super-Resolution (gemini-3.1-flash-lite-image) requires a paid Gemini API key with active billing/quota. Standard Sharp Upscale (2x/4x) remains available without billing.'
        : parsedMsg;
    const apiErr = new Error(cleanMessage) as Error & { statusCode?: number };
    apiErr.statusCode = code >= 400 && code < 600 ? code : 500;
    throw apiErr;
  }

  let generatedBytes: Buffer | null = null;
  for (const part of response.candidates?.[0]?.content?.parts || []) {
    if (part.inlineData?.data) {
      generatedBytes = Buffer.from(part.inlineData.data, 'base64');
      break;
    }
  }

  if (!generatedBytes) {
    const emptyErr = new Error(
      'AI enhancement model did not return an image. Ensure your Gemini API key has paid image-generation access enabled.'
    ) as Error & { statusCode?: number };
    emptyErr.statusCode = 502;
    throw emptyErr;
  }

  return await processRasterImage(new Uint8Array(generatedBytes), {
    targetFormat,
    width: desiredW,
    height: desiredH,
    quality: 94,
    kernel: 'lanczos3',
  });
}
