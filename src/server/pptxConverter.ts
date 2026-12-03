import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import sharp from 'sharp';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import {
  containsUrduOrArabic,
  groupPdfTextItemsIntoLines,
} from '../utils/pdfLogic';
import { PdfFontBundle, drawShapedTextLine, hexToRgbColor } from './urduPdfShaper';
import type { PdfToPptxMode, RawPdfTextItem, UrduFontPreference } from '../types/pdf';

const require = createRequire(import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;
const STANDARD_FONTS_URL = pathToFileURL(
  path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep
).href;

const EMU_PER_POINT = 12700;

export interface PdfToPptxRenderedSlideInput {
  pageNumber: number;
  dataBase64: string;
  widthPts?: number;
  heightPts?: number;
}

export interface PdfToPptxStats {
  slides: number;
  textBoxes: number;
  imagesExtracted: number;
  rtlSlides: number;
  scannedPages: number;
  mode: PdfToPptxMode;
}

export interface PptxToPdfStats {
  slides: number;
  textBoxesRendered: number;
  imagesRendered: number;
  tablesRendered: number;
  rtlSlides: number;
}

function isLegacyOlePptBuffer(buf: Uint8Array): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0
  );
}

function isZipBuffer(buf: Uint8Array): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
}

export function assertSupportedPptxBuffer(buf: Uint8Array): void {
  if (isLegacyOlePptBuffer(buf)) {
    throw new Error(
      'Legacy binary .ppt format (PowerPoint 97–2003) is not natively supported by this conversion engine. Please save your presentation as .pptx and upload again.'
    );
  }
  if (!isZipBuffer(buf)) {
    throw new Error('Please upload a valid .pptx PowerPoint presentation.');
  }
}

async function extractPageBitmapImages(
  page: pdfjsLib.PDFPageProxy
): Promise<Array<{ pngBase64: string; width: number; height: number }>> {
  const results: Array<{ pngBase64: string; width: number; height: number }> = [];
  try {
    const ops = await page.getOperatorList();
    const seenNames = new Set<string>();
    const paintInlineOp = pdfjsLib.OPS.paintImageXObject;

    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] !== paintInlineOp) continue;
      const objName = ops.argsArray[i]?.[0];
      if (typeof objName !== 'string' || seenNames.has(objName)) continue;
      seenNames.add(objName);

      const imgData = await new Promise<{
        width?: number;
        height?: number;
        data?: Uint8ClampedArray | Uint8Array;
        kind?: number;
      } | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 400);
        try {
          page.objs.get(objName, (obj: unknown) => {
            clearTimeout(timer);
            resolve((obj as { width?: number; height?: number; data?: Uint8Array; kind?: number }) ?? null);
          });
        } catch {
          clearTimeout(timer);
          resolve(null);
        }
      });

      if (!imgData?.data || !imgData.width || !imgData.height) continue;
      if (imgData.width < 12 || imgData.height < 12) continue;

      const pixelCount = imgData.width * imgData.height;
      let channels: 1 | 3 | 4 = 3;
      if (imgData.data.length === pixelCount * 4) channels = 4;
      else if (imgData.data.length === pixelCount) channels = 1;
      else if (imgData.data.length !== pixelCount * 3) continue;

      const pngBuf = await sharp(Buffer.from(imgData.data), {
        raw: {
          width: imgData.width,
          height: imgData.height,
          channels,
        },
      })
        .png()
        .toBuffer();

      results.push({
        pngBase64: `image/png;base64,${pngBuf.toString('base64')}`,
        width: imgData.width,
        height: imgData.height,
      });
      if (results.length >= 6) break;
    }
  } catch {
    // non-fatal image extraction fallback
  }
  return results;
}

export async function pdfBufferToPptx(
  pdfBytes: Uint8Array,
  mode: PdfToPptxMode = 'editable',
  renderedSlides?: PdfToPptxRenderedSlideInput[]
): Promise<{ pptxBytes: Uint8Array; stats: PdfToPptxStats }> {
  const pptx = new PptxGenJS();
  pptx.author = 'Sanvix PDF';
  pptx.company = 'Sanvix PDF';

  const stats: PdfToPptxStats = {
    slides: 0,
    textBoxes: 0,
    imagesExtracted: 0,
    rtlSlides: 0,
    scannedPages: 0,
    mode,
  };

  if (mode === 'image-based' && renderedSlides && renderedSlides.length > 0) {
    const first = renderedSlides[0];
    const layoutWIn = Math.max(4, Math.min(20, (first.widthPts || 960) / 72));
    const layoutHIn = Math.max(3, Math.min(20, (first.heightPts || 540) / 72));
    pptx.defineLayout({ name: 'SANVIX_PDF_PAGE', width: layoutWIn, height: layoutHIn });
    pptx.layout = 'SANVIX_PDF_PAGE';

    for (const s of renderedSlides) {
      const slide = pptx.addSlide();
      const base64Clean = s.dataBase64.startsWith('data:')
        ? s.dataBase64.replace(/^data:/, '')
        : `image/png;base64,${s.dataBase64}`;
      slide.addImage({
        data: base64Clean,
        x: 0,
        y: 0,
        w: layoutWIn,
        h: layoutHIn,
      });
      stats.slides++;
      stats.imagesExtracted++;
    }

    const outBuf = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
    return { pptxBytes: new Uint8Array(outBuf), stats };
  }

  // Editable slides mode (or image-based fallback reading PDF geometry cleanly)
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBytes),
    useSystemFonts: true,
    disableFontFace: true,
    standardFontDataUrl: STANDARD_FONTS_URL,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });

  try {
    let pdfDoc: pdfjsLib.PDFDocumentProxy;
    try {
      pdfDoc = await loadingTask.promise;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : '';
      if (name === 'PasswordException' || /password/i.test(msg)) {
        throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool first.');
      }
      throw new Error('Invalid or corrupted PDF file.');
    }
    const numPages = pdfDoc.numPages;

    const firstPage = await pdfDoc.getPage(1);
  const firstVp = firstPage.getViewport({ scale: 1 });
  const slideWIn = Math.max(5, Math.min(18, firstVp.width / 72));
  const slideHIn = Math.max(4, Math.min(18, firstVp.height / 72));
  pptx.defineLayout({ name: 'SANVIX_PDF_EDITABLE', width: slideWIn, height: slideHIn });
  pptx.layout = 'SANVIX_PDF_EDITABLE';

  for (let p = 1; p <= numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const rawItems: RawPdfTextItem[] = [];
    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const tx = item.transform;
      const fontSize = Math.hypot(tx[0], tx[1]) || item.height || 12;
      rawItems.push({
        str: item.str,
        x: tx[4],
        y: tx[5],
        width: item.width || 0,
        height: item.height || fontSize,
        fontSize,
        fontName: item.fontName || 'Helvetica',
        dir: item.dir === 'rtl' ? 'rtl' : 'ltr',
      });
    }

    const blocks = groupPdfTextItemsIntoLines(rawItems, p);
    const extractedImages = await extractPageBitmapImages(page);
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };
    stats.slides++;

    // Add extracted images first behind text
    if (extractedImages.length > 0) {
      const img = extractedImages[0];
      const maxImgW = slideWIn * 0.42;
      const aspect = img.height / Math.max(1, img.width);
      const drawW = maxImgW;
      const drawH = Math.min(slideHIn * 0.45, drawW * aspect);
      slide.addImage({
        data: img.pngBase64,
        x: slideWIn - drawW - 0.4,
        y: 0.45,
        w: drawW,
        h: drawH,
      });
      stats.imagesExtracted += 1;
    }

    if (blocks.length === 0) {
      stats.scannedPages++;
      slide.addText(
        'No selectable text found on this PDF page (likely a scanned page). Use Image-based Slides mode or run OCR first.',
        {
          x: 0.6,
          y: slideHIn / 2 - 0.5,
          w: slideWIn - 1.2,
          h: 1,
          fontSize: 13,
          color: '64748B',
          align: 'center',
        }
      );
      stats.textBoxes++;
      continue;
    }

    const pageHasRtl = blocks.some(
      (b) => b.dir === 'rtl' || containsUrduOrArabic(b.originalText)
    );
    if (pageHasRtl) stats.rtlSlides++;

    // Cluster nearby lines into clean editable textbox groups
    const sorted = [...blocks].sort((a, b) => b.y - a.y || a.x - b.x);
    for (const blk of sorted) {
      const topPts = Math.max(8, vp.height - blk.y - blk.fontSize * 0.9);
      const xIn = Math.max(0.25, Math.min(slideWIn - 1.2, (blk.x / vp.width) * slideWIn));
      const yIn = Math.max(0.2, Math.min(slideHIn - 0.45, (topPts / vp.height) * slideHIn));
      const estWIn = Math.max(
        1.6,
        Math.min(slideWIn - xIn - 0.25, (Math.max(blk.width, blk.originalText.length * blk.fontSize * 0.55) / vp.width) * slideWIn + 0.35)
      );
      const estHIn = Math.max(0.32, (blk.fontSize * 1.6) / 72);
      const isRtl = blk.dir === 'rtl' || containsUrduOrArabic(blk.originalText);

      slide.addText(blk.originalText, {
        x: isRtl ? Math.max(0.25, xIn - 0.4) : xIn,
        y: yIn,
        w: estWIn,
        h: estHIn,
        fontSize: Math.max(8, Math.min(36, Math.round(blk.fontSize))),
        fontFace: isRtl ? 'Noto Nastaliq Urdu' : 'Arial',
        color: '0F172A',
        rtlMode: isRtl,
        align: isRtl ? 'right' : 'left',
        margin: 0.02,
      });
      stats.textBoxes++;
    }
  }

    const outBuf = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
    return { pptxBytes: new Uint8Array(outBuf), stats };
  } finally {
    await loadingTask.destroy();
  }
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function parseColorFromFillNode(fillNode: Record<string, unknown> | undefined): string | null {
  if (!fillNode) return null;
  const solid = (fillNode['a:solidFill'] as Record<string, unknown> | undefined) || fillNode;
  const srgb = solid?.['a:srgbClr'] as { '@_val'?: string } | undefined;
  if (srgb?.['@_val'] && /^[0-9a-fA-F]{6}$/.test(srgb['@_val'])) {
    return `#${srgb['@_val']}`;
  }
  const scheme = solid?.['a:schemeClr'] as { '@_val'?: string } | undefined;
  if (scheme?.['@_val']) {
    switch (scheme['@_val']) {
      case 'bg1':
      case 'lt1':
        return '#FFFFFF';
      case 'tx1':
      case 'dk1':
        return '#0F172A';
      case 'accent1':
        return '#BE123C';
      case 'accent2':
        return '#1D4ED8';
      default:
        return '#334155';
    }
  }
  return null;
}

function resolveZipRelativePath(baseDir: string, target: string): string {
  const clean = target.replace(/^\/+/, '');
  if (clean.startsWith('ppt/')) return clean;
  const normalized = path.posix.normalize(path.posix.join(baseDir, target));
  return normalized.replace(/^\/+/, '');
}

function wrapSlideLine(text: string, maxWidthPts: number, fontSize: number): string[] {
  const clean = text.replace(/\r/g, '').trim();
  if (!clean) return [];
  const maxChars = Math.max(6, Math.floor(maxWidthPts / (fontSize * 0.52)));
  const words = clean.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (`${cur} ${w}`.length <= maxChars) cur = `${cur} ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export async function pptxBufferToPdf(
  pptxBytes: Uint8Array,
  urduPreference: UrduFontPreference = 'jameel-noori-nastaleeq',
  customNastaleeqFontBase64?: string | null
): Promise<{ pdfBytes: Uint8Array; stats: PptxToPdfStats }> {
  assertSupportedPptxBuffer(pptxBytes);

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(pptxBytes);
  } catch {
    throw new Error('Invalid or corrupted .pptx presentation archive.');
  }
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    preserveOrder: false,
  });

  // Read presentation dimensions & ordered slide targets
  let slideWidthPts = 960;
  let slideHeightPts = 540;
  let slidePaths: string[] = [];

  const presXmlText = await zip.file('ppt/presentation.xml')?.async('string');
  if (presXmlText) {
    const presDoc = parser.parse(presXmlText) as Record<string, unknown>;
    const pres = presDoc['p:presentation'] as Record<string, unknown> | undefined;
    const sldSz = pres?.['p:sldSz'] as { '@_cx'?: string; '@_cy'?: string } | undefined;
    if (sldSz?.['@_cx'] && sldSz?.['@_cy']) {
      const cx = Number(sldSz['@_cx']);
      const cy = Number(sldSz['@_cy']);
      if (Number.isFinite(cx) && cx > 0 && Number.isFinite(cy) && cy > 0) {
        slideWidthPts = Math.round(cx / EMU_PER_POINT);
        slideHeightPts = Math.round(cy / EMU_PER_POINT);
      }
    }

    const presRelsText = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string');
    if (presRelsText && pres?.['p:sldIdLst']) {
      const relsParsed = parser.parse(presRelsText) as {
        Relationships?: { Relationship?: Array<{ '@_Id': string; '@_Target': string }> | { '@_Id': string; '@_Target': string } };
      };
      const relMap = new Map<string, string>();
      for (const r of asArray(relsParsed.Relationships?.Relationship)) {
        relMap.set(r['@_Id'], resolveZipRelativePath('ppt', r['@_Target']));
      }
      const sldIds = asArray(
        (pres['p:sldIdLst'] as Record<string, unknown>)['p:sldId'] as Array<{ '@_r:id'?: string }>
      );
      for (const sld of sldIds) {
        const rid = sld['@_r:id'];
        const target = rid ? relMap.get(rid) : undefined;
        if (target && zip.file(target)) {
          slidePaths.push(target);
        }
      }
    }
  }

  if (slidePaths.length === 0) {
    slidePaths = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)/i)?.[1] || '0', 10);
        const nb = parseInt(b.match(/slide(\d+)/i)?.[1] || '0', 10);
        return na - nb;
      });
  }

  if (slidePaths.length === 0) {
    throw new Error('No slides were found inside the uploaded .pptx presentation.');
  }

  const pdfDoc = await PDFDocument.create();
  const bundle = new PdfFontBundle(pdfDoc, customNastaleeqFontBase64);
  const stats: PptxToPdfStats = {
    slides: 0,
    textBoxesRendered: 0,
    imagesRendered: 0,
    tablesRendered: 0,
    rtlSlides: 0,
  };

  for (const slidePath of slidePaths) {
    const slideXml = await zip.file(slidePath)?.async('string');
    if (!slideXml) continue;

    const slideParsed = parser.parse(slideXml) as Record<string, unknown>;
    const sld = slideParsed['p:sld'] as Record<string, unknown> | undefined;
    const cSld = sld?.['p:cSld'] as Record<string, unknown> | undefined;
    const spTree = cSld?.['p:spTree'] as Record<string, unknown> | undefined;

    const page = pdfDoc.addPage([slideWidthPts, slideHeightPts]);
    stats.slides++;

    // Background fill
    const bg = cSld?.['p:bg'] as Record<string, unknown> | undefined;
    const bgPr = bg?.['p:bgPr'] as Record<string, unknown> | undefined;
    const bgHex = parseColorFromFillNode(bgPr);
    if (bgHex) {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: slideWidthPts,
        height: slideHeightPts,
        color: hexToRgbColor(bgHex),
      });
    }

    // Load slide relationships for images
    const slideName = path.posix.basename(slidePath);
    const relPath = `ppt/slides/_rels/${slideName}.rels`;
    const slideRelMap = new Map<string, string>();
    const slideRelXml = await zip.file(relPath)?.async('string');
    if (slideRelXml) {
      const relParsed = parser.parse(slideRelXml) as {
        Relationships?: { Relationship?: Array<{ '@_Id': string; '@_Target': string }> | { '@_Id': string; '@_Target': string } };
      };
      for (const r of asArray(relParsed.Relationships?.Relationship)) {
        slideRelMap.set(r['@_Id'], resolveZipRelativePath('ppt/slides', r['@_Target']));
      }
    }

    let slideHasRtl = false;

    let placeholderOffsetPts = 48;

    const drawXfrmBox = (xfrm: Record<string, unknown> | undefined, allowZeroExtent = false) => {
      if (!xfrm) return null;
      const off = xfrm['a:off'] as { '@_x'?: string; '@_y'?: string } | undefined;
      const ext = xfrm['a:ext'] as { '@_cx'?: string; '@_cy'?: string } | undefined;
      const x = (Number(off?.['@_x'] ?? 0) || 0) / EMU_PER_POINT;
      const yTop = (Number(off?.['@_y'] ?? 0) || 0) / EMU_PER_POINT;
      const w = (Number(ext?.['@_cx'] ?? 0) || 0) / EMU_PER_POINT;
      const h = (Number(ext?.['@_cy'] ?? 0) || 0) / EMU_PER_POINT;
      if (allowZeroExtent) {
        if (w <= 0 && h <= 0) return null;
        const resolvedW = w > 0 ? w : Math.max(120, slideWidthPts - x - 36);
        const resolvedH = h > 0 ? h : 0;
        return { x, yBottom: slideHeightPts - yTop - resolvedH, yTop, w: resolvedW, h: resolvedH };
      }
      if (w <= 0 || h <= 0) return null;
      return { x, yBottom: slideHeightPts - yTop - h, yTop, w, h };
    };

    // 1. Pictures (p:pic)
    for (const pic of asArray(spTree?.['p:pic'] as Record<string, unknown> | Record<string, unknown>[])) {
      const blip = (pic['p:blipFill'] as Record<string, unknown> | undefined)?.['a:blip'] as
        | { '@_r:embed'?: string }
        | undefined;
      const rid = blip?.['@_r:embed'];
      const mediaPath = rid ? slideRelMap.get(rid) : undefined;
      const spPr = pic['p:spPr'] as Record<string, unknown> | undefined;
      const box = drawXfrmBox(spPr?.['a:xfrm'] as Record<string, unknown> | undefined);
      if (!mediaPath || !box) continue;

      const mediaFile = zip.file(mediaPath);
      if (!mediaFile) continue;
      const rawImg = new Uint8Array(await mediaFile.async('uint8array'));

      try {
        const lowerMedia = mediaPath.toLowerCase();
        const embedded = lowerMedia.endsWith('.png')
          ? await pdfDoc.embedPng(rawImg)
          : lowerMedia.endsWith('.jpg') || lowerMedia.endsWith('.jpeg')
          ? await pdfDoc.embedJpg(rawImg)
          : await pdfDoc.embedPng(new Uint8Array(await sharp(Buffer.from(rawImg)).png().toBuffer()));

        page.drawImage(embedded, {
          x: box.x,
          y: box.yBottom,
          width: box.w,
          height: box.h,
        });
        stats.imagesRendered++;
      } catch {
        // skip unsupported vector EMF/WMF media cleanly
      }
    }

    // 2. Shapes & TextBoxes (p:sp)
    for (const sp of asArray(spTree?.['p:sp'] as Record<string, unknown> | Record<string, unknown>[])) {
      const spPr = sp['p:spPr'] as Record<string, unknown> | undefined;
      const txBody = sp['p:txBody'] as Record<string, unknown> | undefined;
      let box = drawXfrmBox(spPr?.['a:xfrm'] as Record<string, unknown> | undefined, Boolean(txBody));
      if (!box) {
        if (!txBody) continue;
        // Fallback coordinates for inherited slide-master/layout placeholders that omit a:xfrm
        const yTop = Math.min(slideHeightPts - 48, placeholderOffsetPts);
        placeholderOffsetPts += 72;
        box = {
          x: 48,
          yTop,
          yBottom: slideHeightPts - yTop,
          w: Math.max(120, slideWidthPts - 96),
          h: 0,
        };
      }

      const fillHex = parseColorFromFillNode(spPr);
      const ln = spPr?.['a:ln'] as Record<string, unknown> | undefined;
      const strokeHex = parseColorFromFillNode(ln);

      if (box.h > 0 && (fillHex || strokeHex)) {
        page.drawRectangle({
          x: box.x,
          y: box.yBottom,
          width: box.w,
          height: box.h,
          color: fillHex ? hexToRgbColor(fillHex) : undefined,
          borderColor: strokeHex ? hexToRgbColor(strokeHex) : undefined,
          borderWidth: strokeHex ? 0.8 : undefined,
        });
      }

      if (!txBody) continue;
      const paragraphs = asArray(txBody['a:p'] as Record<string, unknown> | Record<string, unknown>[]);
      let cursorY = box.yBottom + box.h - 16;

      for (const pNode of paragraphs) {
        const pPr = pNode['a:pPr'] as { '@_algn'?: string; '@_rtl'?: string } | undefined;
        const runs = asArray(pNode['a:r'] as Record<string, unknown> | Record<string, unknown>[]);
        let fullText = '';
        let fontSize = 14;
        let bold = false;
        let colorHex = '#0f172a';

        for (const r of runs) {
          const tVal = r['a:t'];
          if (typeof tVal === 'string' || typeof tVal === 'number') {
            fullText += String(tVal);
          }
          const rPr = r['a:rPr'] as Record<string, unknown> | undefined;
          if (rPr) {
            if (typeof rPr['@_sz'] === 'string' || typeof rPr['@_sz'] === 'number') {
              fontSize = Math.max(8, Math.min(48, Number(rPr['@_sz']) / 100));
            }
            if (rPr['@_b'] === '1' || rPr['@_b'] === true) bold = true;
            const rc = parseColorFromFillNode(rPr);
            if (rc) colorHex = rc;
          }
        }

        if (!fullText.trim()) {
          cursorY -= fontSize * 0.9;
          continue;
        }

        const isRtl =
          pPr?.['@_rtl'] === '1' ||
          pPr?.['@_rtl'] === 'true' ||
          containsUrduOrArabic(fullText);
        if (isRtl) slideHasRtl = true;

        const align =
          pPr?.['@_algn'] === 'ctr'
            ? 'center'
            : pPr?.['@_algn'] === 'r' || (pPr?.['@_algn'] !== 'l' && isRtl)
            ? 'right'
            : 'left';

        const wrappedLines = wrapSlideLine(fullText, Math.max(20, box.w - 8), fontSize);
        for (const line of wrappedLines) {
          if (cursorY < 8) break;
          await drawShapedTextLine({
            page,
            bundle,
            text: line,
            x: box.x + 4,
            y: cursorY,
            maxWidth: Math.max(16, box.w - 8),
            fontSize,
            fontFamily: isRtl ? urduPreference : 'helvetica',
            alignment: align,
            direction: isRtl ? 'rtl' : 'auto',
            colorHex,
            bold,
          });
          cursorY -= fontSize * 1.28;
        }
        stats.textBoxesRendered++;
      }
    }

    // 3. Graphic Frames / Native Tables (p:graphicFrame -> a:tbl)
    for (const gf of asArray(spTree?.['p:graphicFrame'] as Record<string, unknown> | Record<string, unknown>[])) {
      const box = drawXfrmBox(gf['p:xfrm'] as Record<string, unknown> | undefined);
      const graphic = gf['a:graphic'] as Record<string, unknown> | undefined;
      const gData = graphic?.['a:graphicData'] as Record<string, unknown> | undefined;
      const tbl = gData?.['a:tbl'] as Record<string, unknown> | undefined;
      if (!box || !tbl) continue;

      const rows = asArray(tbl['a:tr'] as Record<string, unknown> | Record<string, unknown>[]);
      if (rows.length === 0) continue;
      stats.tablesRendered++;

      const rowH = box.h / rows.length;
      let rowTop = box.yBottom + box.h;

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const cells = asArray(rows[rIdx]['a:tc'] as Record<string, unknown> | Record<string, unknown>[]);
        const cellW = box.w / Math.max(1, cells.length);
        const rowBottom = rowTop - rowH;

        for (let cIdx = 0; cIdx < cells.length; cIdx++) {
          const cell = cells[cIdx];
          const cellX = box.x + cIdx * cellW;
          const tcPr = cell['a:tcPr'] as Record<string, unknown> | undefined;
          const fillHex = parseColorFromFillNode(tcPr);

          page.drawRectangle({
            x: cellX,
            y: rowBottom,
            width: cellW,
            height: rowH,
            color: fillHex ? hexToRgbColor(fillHex) : rIdx === 0 ? rgb(0.95, 0.96, 0.98) : undefined,
            borderColor: rgb(0.75, 0.8, 0.86),
            borderWidth: 0.6,
          });

          const txBody = cell['a:txBody'] as Record<string, unknown> | undefined;
          const pNodes = asArray(txBody?.['a:p'] as Record<string, unknown> | Record<string, unknown>[]);
          const cellText = pNodes
            .flatMap((pn) => asArray(pn['a:r'] as Array<{ 'a:t'?: string }>))
            .map((rn) => String(rn['a:t'] ?? ''))
            .join(' ')
            .trim();

          if (cellText) {
            const isRtl = containsUrduOrArabic(cellText);
            if (isRtl) slideHasRtl = true;
            await drawShapedTextLine({
              page,
              bundle,
              text: cellText,
              x: cellX + 4,
              y: rowBottom + Math.max(4, rowH / 2 - 4),
              maxWidth: Math.max(8, cellW - 8),
              fontSize: 10,
              fontFamily: isRtl ? urduPreference : 'helvetica',
              alignment: isRtl ? 'right' : 'left',
              direction: isRtl ? 'rtl' : 'auto',
              colorHex: '#0f172a',
              bold: rIdx === 0,
            });
          }
        }
        rowTop = rowBottom;
      }
    }

    if (slideHasRtl) stats.rtlSlides++;
  }

  const pdfBytes = await pdfDoc.save();
  return { pdfBytes, stats };
}
