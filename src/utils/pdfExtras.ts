import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { EditableTextBlock } from '../types/pdf';
import { containsUrduOrArabic, parsePageRanges } from './pdfLogic';
import { embedRasterImageInPdf } from './pdfImageEmbed';

async function loadUnencryptedPdf(pdfBytes: Uint8Array): Promise<PDFDocument> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  } catch {
    throw new Error('Could not read PDF file. It may be corrupted or unsupported.');
  }
  if (doc.isEncrypted) {
    throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool first.');
  }
  return doc;
}

function parseHexColorRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16) / 255,
      g: parseInt(clean.slice(2, 4), 16) / 255,
      b: parseInt(clean.slice(4, 6), 16) / 255,
    };
  }
  return { r: 0.06, g: 0.09, b: 0.16 };
}

function stripNonWinAnsi(text: string): string {
  // Standard pdf-lib built-in fonts support WinAnsi (Latin-1 / common punctuation)
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 32;
    if ((cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255)) {
      out += ch;
    } else if (ch === '—' || ch === '–') {
      out += '-';
    } else {
      out += ' ';
    }
  }
  return out;
}

export type PageNumberPosition =
  | 'bottom-center'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-center'
  | 'top-right'
  | 'top-left';

export interface AddPageNumbersOptions {
  position: PageNumberPosition;
  format: 'n' | 'page-n' | 'page-n-of-total' | 'n-slash-total';
  fontFamily: 'helvetica' | 'times' | 'courier';
  fontSize: number;
  startNumber: number;
  marginPts: number;
  colorHex: string;
  pageRangeStr?: string; // blank = all pages
}

export async function addPageNumbersToPdf(
  pdfBytes: Uint8Array,
  options: AddPageNumbersOptions
): Promise<{ bytes: Uint8Array; numberedPages: number[] }> {
  const doc = await loadUnencryptedPdf(pdfBytes);
  const totalPages = doc.getPageCount();
  if (totalPages === 0) {
    throw new Error('PDF contains no pages.');
  }

  let targetPages: number[];
  if (options.pageRangeStr && options.pageRangeStr.trim()) {
    const parsed = parsePageRanges(options.pageRangeStr, totalPages);
    if (parsed.error) throw new Error(parsed.error);
    targetPages = parsed.pages;
  } else {
    targetPages = Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const fontEnum =
    options.fontFamily === 'times'
      ? StandardFonts.TimesRoman
      : options.fontFamily === 'courier'
      ? StandardFonts.Courier
      : StandardFonts.Helvetica;
  const font = await doc.embedFont(fontEnum);
  const { r, g, b } = parseHexColorRgb(options.colorHex);
  const size = Math.max(7, Math.min(48, options.fontSize));
  const margin = Math.max(8, Math.min(120, options.marginPts));
  const pages = doc.getPages();

  for (let i = 0; i < targetPages.length; i++) {
    const pageNum = targetPages[i];
    const page = pages[pageNum - 1];
    if (!page) continue;

    const displayNum = options.startNumber + i;
    const totalDisplay = options.startNumber + targetPages.length - 1;
    let label: string;
    switch (options.format) {
      case 'page-n':
        label = `Page ${displayNum}`;
        break;
      case 'page-n-of-total':
        label = `Page ${displayNum} of ${totalDisplay}`;
        break;
      case 'n-slash-total':
        label = `${displayNum} / ${totalDisplay}`;
        break;
      default:
        label = `${displayNum}`;
    }

    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(label, size);

    let x: number;
    if (options.position.endsWith('left')) {
      x = margin;
    } else if (options.position.endsWith('right')) {
      x = Math.max(margin, width - margin - textWidth);
    } else {
      x = Math.max(margin, (width - textWidth) / 2);
    }

    const y = options.position.startsWith('top')
      ? Math.max(margin, height - margin - size * 0.8)
      : margin;

    page.drawText(label, {
      x,
      y,
      size,
      font,
      color: rgb(r, g, b),
    });
  }

  return {
    bytes: await doc.save(),
    numberedPages: targetPages,
  };
}

export type WatermarkPosition =
  | 'center'
  | 'tile'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export interface AddWatermarkOptions {
  kind: 'text' | 'image';
  text?: string;
  fontSize?: number;
  colorHex?: string;
  imageBytes?: Uint8Array;
  imageMimeType?: string;
  imageScalePct?: number;
  opacity: number; // 0.05..1
  rotationDeg: number; // -90..90
  position: WatermarkPosition;
  pageRangeStr?: string;
}

export async function addWatermarkToPdf(
  pdfBytes: Uint8Array,
  options: AddWatermarkOptions
): Promise<{ bytes: Uint8Array; watermarkedPages: number[] }> {
  const doc = await loadUnencryptedPdf(pdfBytes);
  const totalPages = doc.getPageCount();
  if (totalPages === 0) throw new Error('PDF contains no pages.');

  let targetPages: number[];
  if (options.pageRangeStr && options.pageRangeStr.trim()) {
    const parsed = parsePageRanges(options.pageRangeStr, totalPages);
    if (parsed.error) throw new Error(parsed.error);
    targetPages = parsed.pages;
  } else {
    targetPages = Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const opacity = Math.max(0.05, Math.min(1, options.opacity));
  const pages = doc.getPages();

  if (options.kind === 'image') {
    if (!options.imageBytes || options.imageBytes.length === 0) {
      throw new Error('Upload a PNG, JPG, or WEBP image for the watermark.');
    }
    const embedded = await embedRasterImageInPdf(doc, options.imageBytes, options.imageMimeType);
    const scalePct = Math.max(5, Math.min(100, options.imageScalePct ?? 35)) / 100;

    for (const pNum of targetPages) {
      const page = pages[pNum - 1];
      if (!page) continue;
      const { width, height } = page.getSize();
      const targetW = width * scalePct;
      const targetH = (embedded.height / Math.max(1, embedded.width)) * targetW;

      const drawAt = (cx: number, cy: number) => {
        page.drawImage(embedded, {
          x: cx - targetW / 2,
          y: cy - targetH / 2,
          width: targetW,
          height: targetH,
          opacity,
          rotate: degrees(options.rotationDeg),
        });
      };

      if (options.position === 'tile') {
        for (const rx of [0.25, 0.75]) {
          for (const ry of [0.25, 0.55, 0.85]) {
            drawAt(width * rx, height * ry);
          }
        }
      } else if (options.position === 'top-left') {
        drawAt(36 + targetW / 2, height - 36 - targetH / 2);
      } else if (options.position === 'top-right') {
        drawAt(width - 36 - targetW / 2, height - 36 - targetH / 2);
      } else if (options.position === 'bottom-left') {
        drawAt(36 + targetW / 2, 36 + targetH / 2);
      } else if (options.position === 'bottom-right') {
        drawAt(width - 36 - targetW / 2, 36 + targetH / 2);
      } else {
        drawAt(width / 2, height / 2);
      }
    }

    return { bytes: await doc.save(), watermarkedPages: targetPages };
  }

  const rawText = (options.text ?? '').trim();
  if (!rawText) {
    throw new Error('Enter watermark text.');
  }
  const safeText = stripNonWinAnsi(rawText);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const size = Math.max(12, Math.min(120, options.fontSize ?? 42));
  const { r, g, b } = parseHexColorRgb(options.colorHex ?? '#be123c');
  const textWidth = font.widthOfTextAtSize(safeText, size);

  for (const pNum of targetPages) {
    const page = pages[pNum - 1];
    if (!page) continue;
    const { width, height } = page.getSize();

    const stamp = (cx: number, cy: number) => {
      const rad = (options.rotationDeg * Math.PI) / 180;
      const offsetX = (textWidth / 2) * Math.cos(rad) - (size * 0.35) * Math.sin(rad);
      const offsetY = (textWidth / 2) * Math.sin(rad) + (size * 0.35) * Math.cos(rad);
      page.drawText(safeText, {
        x: cx - offsetX,
        y: cy - offsetY,
        size,
        font,
        color: rgb(r, g, b),
        opacity,
        rotate: degrees(options.rotationDeg),
      });
    };

    if (options.position === 'tile') {
      for (const rx of [0.25, 0.72]) {
        for (const ry of [0.22, 0.52, 0.82]) {
          stamp(width * rx, height * ry);
        }
      }
    } else if (options.position === 'top-left') {
      page.drawText(safeText, {
        x: 36,
        y: height - 36 - size,
        size,
        font,
        color: rgb(r, g, b),
        opacity,
        rotate: degrees(options.rotationDeg),
      });
    } else if (options.position === 'top-right') {
      page.drawText(safeText, {
        x: Math.max(36, width - 36 - textWidth),
        y: height - 36 - size,
        size,
        font,
        color: rgb(r, g, b),
        opacity,
        rotate: degrees(options.rotationDeg),
      });
    } else if (options.position === 'bottom-left') {
      page.drawText(safeText, {
        x: 36,
        y: 36,
        size,
        font,
        color: rgb(r, g, b),
        opacity,
        rotate: degrees(options.rotationDeg),
      });
    } else if (options.position === 'bottom-right') {
      page.drawText(safeText, {
        x: Math.max(36, width - 36 - textWidth),
        y: 36,
        size,
        font,
        color: rgb(r, g, b),
        opacity,
        rotate: degrees(options.rotationDeg),
      });
    } else {
      stamp(width / 2, height / 2);
    }
  }

  return { bytes: await doc.save(), watermarkedPages: targetPages };
}

export interface CropMarginInsets {
  topPts: number;
  rightPts: number;
  bottomPts: number;
  leftPts: number;
}

export async function cropPdfPages(
  pdfBytes: Uint8Array,
  insets: CropMarginInsets,
  pageRangeStr?: string
): Promise<{ bytes: Uint8Array; croppedPages: number[]; newDimensions: Array<{ page: number; width: number; height: number }> }> {
  const doc = await loadUnencryptedPdf(pdfBytes);
  const totalPages = doc.getPageCount();
  if (totalPages === 0) throw new Error('PDF contains no pages.');

  let targetPages: number[];
  if (pageRangeStr && pageRangeStr.trim()) {
    const parsed = parsePageRanges(pageRangeStr, totalPages);
    if (parsed.error) throw new Error(parsed.error);
    targetPages = parsed.pages;
  } else {
    targetPages = Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages = doc.getPages();
  const newDimensions: Array<{ page: number; width: number; height: number }> = [];

  for (const pNum of targetPages) {
    const page = pages[pNum - 1];
    if (!page) continue;

    const currentBox = page.getCropBox() || page.getMediaBox();
    const curW = currentBox.width;
    const curH = currentBox.height;

    const left = Math.max(0, insets.leftPts);
    const right = Math.max(0, insets.rightPts);
    const top = Math.max(0, insets.topPts);
    const bottom = Math.max(0, insets.bottomPts);

    const newW = curW - left - right;
    const newH = curH - top - bottom;
    if (newW < 24 || newH < 24) {
      throw new Error(
        `Crop margins leave less than 24 pt on page ${pNum} (${Math.round(curW)}×${Math.round(curH)} pt). Reduce crop insets.`
      );
    }

    const newX = currentBox.x + left;
    const newY = currentBox.y + bottom;
    page.setCropBox(newX, newY, newW, newH);
    page.setMediaBox(newX, newY, newW, newH);
    newDimensions.push({
      page: pNum,
      width: Math.round(newW * 10) / 10,
      height: Math.round(newH * 10) / 10,
    });
  }

  return {
    bytes: await doc.save(),
    croppedPages: targetPages,
    newDimensions,
  };
}

export interface PdfFormFieldDescriptor {
  name: string;
  type: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'optionlist' | 'readonly';
  value: string | boolean | string[];
  options?: string[];
  readOnly: boolean;
}

export async function inspectPdfFormFields(
  pdfBytes: Uint8Array
): Promise<{ fields: PdfFormFieldDescriptor[]; pageCount: number }> {
  const doc = await loadUnencryptedPdf(pdfBytes);
  const form = doc.getForm();
  const rawFields = form.getFields();
  const fields: PdfFormFieldDescriptor[] = [];

  for (const field of rawFields) {
    const name = field.getName();
    const readOnly = field.isReadOnly();

    if (field instanceof PDFTextField) {
      fields.push({
        name,
        type: 'text',
        value: field.getText() ?? '',
        readOnly,
      });
    } else if (field instanceof PDFCheckBox) {
      fields.push({
        name,
        type: 'checkbox',
        value: field.isChecked(),
        readOnly,
      });
    } else if (field instanceof PDFRadioGroup) {
      fields.push({
        name,
        type: 'radio',
        value: field.getSelected() ?? '',
        options: field.getOptions(),
        readOnly,
      });
    } else if (field instanceof PDFDropdown) {
      const selected = field.getSelected();
      fields.push({
        name,
        type: 'dropdown',
        value: selected[0] ?? '',
        options: field.getOptions(),
        readOnly,
      });
    } else if (field instanceof PDFOptionList) {
      fields.push({
        name,
        type: 'optionlist',
        value: field.getSelected(),
        options: field.getOptions(),
        readOnly,
      });
    } else {
      fields.push({
        name,
        type: 'readonly',
        value: '',
        readOnly: true,
      });
    }
  }

  return { fields, pageCount: doc.getPageCount() };
}

export async function fillPdfFormFields(
  pdfBytes: Uint8Array,
  values: Record<string, string | boolean | string[]>,
  flatten = false
): Promise<{ bytes: Uint8Array; updatedCount: number; flattened: boolean }> {
  const doc = await loadUnencryptedPdf(pdfBytes);
  const form = doc.getForm();
  const fields = form.getFields();
  if (fields.length === 0) {
    throw new Error('This PDF does not contain interactive AcroForm fields.');
  }

  let updatedCount = 0;
  for (const field of fields) {
    const name = field.getName();
    if (!(name in values) || field.isReadOnly()) continue;
    const val = values[name];

    if (field instanceof PDFTextField) {
      field.setText(typeof val === 'string' ? val : String(val ?? ''));
      updatedCount++;
    } else if (field instanceof PDFCheckBox) {
      if (Boolean(val)) field.check();
      else field.uncheck();
      updatedCount++;
    } else if (field instanceof PDFRadioGroup) {
      if (typeof val === 'string' && val) {
        field.select(val);
        updatedCount++;
      } else if (val === '') {
        field.clear();
        updatedCount++;
      }
    } else if (field instanceof PDFDropdown) {
      if (typeof val === 'string' && val) {
        field.select(val);
        updatedCount++;
      } else {
        field.clear();
        updatedCount++;
      }
    } else if (field instanceof PDFOptionList) {
      if (Array.isArray(val) && val.length > 0) {
        field.select(val);
        updatedCount++;
      } else if (typeof val === 'string' && val) {
        field.select(val);
        updatedCount++;
      }
    }
  }

  if (flatten) {
    form.flatten();
  }

  return {
    bytes: await doc.save(),
    updatedCount,
    flattened: flatten,
  };
}

export interface SignaturePlacement {
  pageNumber: number; // 1-indexed
  xPct: number; // 0..1 from left
  yPctFromTop: number; // 0..1 from top
  widthPct: number; // 0.05..0.8 relative to page width
}

export async function applySignatureImageToPdf(
  pdfBytes: Uint8Array,
  signatureBytes: Uint8Array,
  signatureMimeType: string,
  placements: SignaturePlacement[]
): Promise<{ bytes: Uint8Array; signaturesPlaced: number }> {
  if (!signatureBytes || signatureBytes.length === 0) {
    throw new Error('Draw or upload a signature image before applying.');
  }
  if (!placements || placements.length === 0) {
    throw new Error('Place the signature on at least one page.');
  }

  const doc = await loadUnencryptedPdf(pdfBytes);
  const embedded = await embedRasterImageInPdf(doc, signatureBytes, signatureMimeType);
  const aspect = embedded.height / Math.max(1, embedded.width);
  const pages = doc.getPages();

  let placed = 0;
  for (const pos of placements) {
    const page = pages[pos.pageNumber - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const drawW = Math.max(30, Math.min(width * 0.85, width * pos.widthPct));
    const drawH = drawW * aspect;
    const x = Math.max(0, Math.min(width - drawW, width * pos.xPct));
    const topY = height * pos.yPctFromTop;
    const y = Math.max(0, Math.min(height - drawH, height - topY - drawH));

    page.drawImage(embedded, {
      x,
      y,
      width: drawW,
      height: drawH,
    });
    placed++;
  }

  return {
    bytes: await doc.save(),
    signaturesPlaced: placed,
  };
}

export interface DiffLineItem {
  status: 'equal' | 'added' | 'removed';
  text: string;
}

export interface PageComparisonResult {
  pageNumber: number;
  identical: boolean;
  addedCount: number;
  removedCount: number;
  equalCount: number;
  similarityPercent: number;
  lines: DiffLineItem[];
}

export function comparePdfTextLines(
  pagesA: string[][],
  pagesB: string[][]
): {
  pages: PageComparisonResult[];
  totalAdded: number;
  totalRemoved: number;
  identicalPages: number;
} {
  const maxPages = Math.max(pagesA.length, pagesB.length);
  const results: PageComparisonResult[] = [];
  let totalAdded = 0;
  let totalRemoved = 0;
  let identicalPages = 0;

  for (let idx = 0; idx < maxPages; idx++) {
    const a = (pagesA[idx] ?? []).map((l) => l.trim()).filter(Boolean);
    const b = (pagesB[idx] ?? []).map((l) => l.trim()).filter(Boolean);

    // Compute LCS DP table (capped cleanly per page to avoid O(N^2) blowups)
    const m = Math.min(a.length, 400);
    const n = Math.min(b.length, 400);
    const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i][j] = 1 + dp[i + 1][j + 1];
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    const lines: DiffLineItem[] = [];
    let i = 0;
    let j = 0;
    let equalCount = 0;
    let addedCount = 0;
    let removedCount = 0;

    while (i < m && j < n) {
      if (a[i] === b[j]) {
        lines.push({ status: 'equal', text: a[i] });
        equalCount++;
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        lines.push({ status: 'removed', text: a[i] });
        removedCount++;
        i++;
      } else {
        lines.push({ status: 'added', text: b[j] });
        addedCount++;
        j++;
      }
    }
    while (i < m) {
      lines.push({ status: 'removed', text: a[i++] });
      removedCount++;
    }
    while (j < n) {
      lines.push({ status: 'added', text: b[j++] });
      addedCount++;
    }

    const denom = Math.max(1, equalCount + addedCount + removedCount);
    const similarityPercent = Math.round((equalCount / denom) * 100);
    const identical = addedCount === 0 && removedCount === 0 && a.length === b.length;
    if (identical) identicalPages++;
    totalAdded += addedCount;
    totalRemoved += removedCount;

    results.push({
      pageNumber: idx + 1,
      identical,
      addedCount,
      removedCount,
      equalCount,
      similarityPercent,
      lines,
    });
  }

  return { pages: results, totalAdded, totalRemoved, identicalPages };
}

export interface PageMarkdownInput {
  pageNumber: number;
  blocks: EditableTextBlock[];
  links?: Array<{ text?: string; url: string }>;
}

export function extractPdfMarkdownFromPages(pages: PageMarkdownInput[]): {
  markdown: string;
  headingCount: number;
  tableCount: number;
  linkCount: number;
} {
  const sections: string[] = [];
  let headingCount = 0;
  let tableCount = 0;
  let linkCount = 0;

  for (const page of pages) {
    const blocks = page.blocks;
    if (blocks.length === 0 && (!page.links || page.links.length === 0)) continue;

    const sizes = blocks.map((b) => b.fontSize).sort((a, b) => a - b);
    const medianSize = sizes[Math.floor(sizes.length / 2)] || 12;

    // Group into Y bands top-to-bottom
    const bands: EditableTextBlock[][] = [];
    const sorted = [...blocks].sort((a, b) => b.y - a.y || a.x - b.x);
    for (const blk of sorted) {
      const last = bands[bands.length - 1];
      if (!last) {
        bands.push([blk]);
        continue;
      }
      const tol = Math.max(last[0].fontSize, blk.fontSize, 10) * 0.55;
      if (Math.abs(blk.y - last[0].y) <= tol) {
        last.push(blk);
      } else {
        bands.push([blk]);
      }
    }

    const mdLines: string[] = [];
    if (pages.length > 1) {
      mdLines.push(`<!-- Page ${page.pageNumber} -->`);
    }

    let i = 0;
    while (i < bands.length) {
      const band = [...bands[i]].sort((a, b) => a.x - b.x);
      // Detect table (>= 2 consecutive rows with >= 2 columns)
      if (band.length >= 2 && i + 1 < bands.length && bands[i + 1].length >= 2) {
        const rows: EditableTextBlock[][] = [band];
        let j = i + 1;
        while (j < bands.length && bands[j].length >= 2) {
          rows.push([...bands[j]].sort((a, b) => a.x - b.x));
          j++;
        }
        const cols = Math.max(...rows.map((r) => r.length));
        const formatRow = (r: EditableTextBlock[]) =>
          `| ${Array.from({ length: cols }, (_, c) =>
            (r[c]?.originalText ?? '').replace(/\|/g, '\\|').trim()
          ).join(' | ')} |`;

        mdLines.push(formatRow(rows[0]));
        mdLines.push(`| ${Array.from({ length: cols }, () => '---').join(' | ')} |`);
        for (let r = 1; r < rows.length; r++) {
          mdLines.push(formatRow(rows[r]));
        }
        mdLines.push('');
        tableCount++;
        i = j;
        continue;
      }

      const text = band.map((b) => b.originalText.trim()).filter(Boolean).join(' ');
      if (!text) {
        i++;
        continue;
      }
      const maxFs = Math.max(...band.map((b) => b.fontSize));
      const anyBold = band.some((b) => b.bold);

      if (maxFs >= medianSize * 1.45 && text.length <= 160) {
        mdLines.push(`# ${text}`, '');
        headingCount++;
      } else if (maxFs >= medianSize * 1.2 && text.length <= 160) {
        mdLines.push(`## ${text}`, '');
        headingCount++;
      } else if (anyBold && maxFs >= medianSize && text.length <= 100 && !text.endsWith('.')) {
        mdLines.push(`### ${text}`, '');
        headingCount++;
      } else if (/^[•●▪▫\-*]\s+/.test(text)) {
        mdLines.push(`- ${text.replace(/^[•●▪▫\-*]\s+/, '')}`);
      } else if (/^\d+[.)]\s+/.test(text)) {
        mdLines.push(text.replace(/^(\d+)\)\s+/, '$1. '));
      } else {
        mdLines.push(text, '');
      }
      i++;
    }

    if (page.links && page.links.length > 0) {
      const seen = new Set<string>();
      const linkBullets: string[] = [];
      for (const lnk of page.links) {
        if (!lnk.url || seen.has(lnk.url)) continue;
        seen.add(lnk.url);
        linkBullets.push(`- [${lnk.text || lnk.url}](${lnk.url})`);
        linkCount++;
      }
      if (linkBullets.length > 0) {
        mdLines.push('#### Links', ...linkBullets, '');
      }
    }

    sections.push(mdLines.join('\n').trim());
  }

  return {
    markdown: sections.filter(Boolean).join('\n\n---\n\n').trim(),
    headingCount,
    tableCount,
    linkCount,
  };
}

export async function buildSearchableOcrPdf(
  pages: Array<{
    imageBytes: Uint8Array;
    imageMimeType: 'image/png' | 'image/jpeg';
    pdfWidth: number;
    pdfHeight: number;
    blocks: EditableTextBlock[];
  }>,
  options?: {
    unicodeFontBytes?: Uint8Array | null;
  }
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('At least one page is required to build a searchable OCR PDF.');
  }
  const doc = await PDFDocument.create();
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  let unicodeFont: Awaited<ReturnType<PDFDocument['embedFont']>> | null = null;
  if (options?.unicodeFontBytes && options.unicodeFontBytes.length > 0) {
    try {
      doc.registerFontkit(fontkit);
      unicodeFont = await doc.embedFont(options.unicodeFontBytes, { subset: true });
    } catch {
      unicodeFont = null;
    }
  }

  for (const p of pages) {
    const page = doc.addPage([p.pdfWidth, p.pdfHeight]);
    const embedded =
      p.imageMimeType === 'image/png'
        ? await doc.embedPng(p.imageBytes)
        : await doc.embedJpg(p.imageBytes);

    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: p.pdfWidth,
      height: p.pdfHeight,
    });

    // Embed invisible (opacity: 0) searchable text layer at OCR block coordinates
    for (const blk of p.blocks) {
      const text = blk.originalText.trim();
      if (!text) continue;
      const x = Math.max(0, Math.min(p.pdfWidth - 10, blk.x));
      const y = Math.max(0, Math.min(p.pdfHeight - 8, blk.y));
      const size = Math.max(8, Math.min(48, blk.fontSize));

      if (unicodeFont && containsUrduOrArabic(text)) {
        try {
          page.drawText(text, { x, y, size, font: unicodeFont, opacity: 0 });
          continue;
        } catch {
          // Fall back cleanly if a glyph is missing in the embedded subset
        }
      }

      const safe = stripNonWinAnsi(text).trim();
      if (!safe) continue;
      page.drawText(safe, {
        x,
        y,
        size,
        font: helvetica,
        opacity: 0,
      });
    }
  }

  return await doc.save();
}
