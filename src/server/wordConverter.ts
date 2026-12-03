import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { PDFDocument, rgb } from 'pdf-lib';
import { PNG } from 'pngjs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  containsUrduOrArabic,
  detectTextDirection,
  groupPdfTextItemsIntoLines,
  normalizeArabicPresentationForms,
} from '../utils/pdfLogic';
import type {
  EditableTextBlock,
  EditorFontFamily,
  RawPdfTextItem,
  UrduFontPreference,
} from '../types/pdf';
import {
  drawShapedTextLine,
  measureShapedLineWidth,
  PdfFontBundle,
} from './urduPdfShaper';

import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
// Ensure pdfjs worker resolves cleanly in Node server environment
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;
const STANDARD_FONTS_URL = pathToFileURL(
  path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep
).href;

export interface PdfToWordStats {
  pages: number;
  paragraphs: number;
  tables: number;
  images: number;
  rtlBlocks: number;
}

function encodeRawImageToPng(imgData: {
  width: number;
  height: number;
  kind?: number;
  data: Uint8ClampedArray | Uint8Array;
}): Buffer | null {
  const { width, height, data } = imgData;
  if (!width || !height || !data || data.length === 0) return null;

  const png = new PNG({ width, height });
  const pixelCount = width * height;

  if (data.length >= pixelCount * 4) {
    // RGBA
    for (let i = 0; i < pixelCount * 4; i++) {
      png.data[i] = data[i];
    }
  } else if (data.length >= pixelCount * 3) {
    // RGB -> RGBA
    for (let i = 0, j = 0; i < pixelCount; i++, j += 3) {
      const dst = i * 4;
      png.data[dst] = data[j];
      png.data[dst + 1] = data[j + 1];
      png.data[dst + 2] = data[j + 2];
      png.data[dst + 3] = 255;
    }
  } else if (data.length >= pixelCount) {
    // Grayscale -> RGBA
    for (let i = 0; i < pixelCount; i++) {
      const v = data[i];
      const dst = i * 4;
      png.data[dst] = v;
      png.data[dst + 1] = v;
      png.data[dst + 2] = v;
      png.data[dst + 3] = 255;
    }
  } else {
    return null;
  }

  return PNG.sync.write(png);
}

/**
 * Groups blocks on a page into logical rows and detects multi-column tabular rows.
 */
function buildDocxChildrenFromPageBlocks(
  blocks: EditableTextBlock[],
  pageWidth: number,
  urduFontName: string
): { children: Array<Paragraph | Table>; paragraphsCount: number; tablesCount: number; rtlCount: number } {
  const children: Array<Paragraph | Table> = [];
  let paragraphsCount = 0;
  let tablesCount = 0;
  let rtlCount = 0;

  if (blocks.length === 0) {
    return { children, paragraphsCount, tablesCount, rtlCount };
  }

  // Group blocks into horizontal bands (rows) by Y
  const rowBands: EditableTextBlock[][] = [];
  const sorted = [...blocks].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const blk of sorted) {
    const lastBand = rowBands[rowBands.length - 1];
    if (!lastBand) {
      rowBands.push([blk]);
      continue;
    }
    const tol = Math.max(lastBand[0].fontSize, blk.fontSize, 10) * 0.55;
    if (Math.abs(blk.y - lastBand[0].y) <= tol) {
      lastBand.push(blk);
    } else {
      rowBands.push([blk]);
    }
  }

  // Compute median font size for heading detection
  const sizes = blocks.map((b) => b.fontSize).sort((a, b) => a - b);
  const medianSize = sizes[Math.floor(sizes.length / 2)] || 12;

  let i = 0;
  while (i < rowBands.length) {
    const band = rowBands[i].sort((a, b) => a.x - b.x);

    // Check if consecutive bands form a table (>= 2 columns each across >= 2 consecutive rows)
    if (band.length >= 2 && i + 1 < rowBands.length && rowBands[i + 1].length >= 2) {
      const tableRowsData: EditableTextBlock[][] = [band];
      let j = i + 1;
      while (j < rowBands.length && rowBands[j].length >= 2) {
        tableRowsData.push(rowBands[j].sort((a, b) => a.x - b.x));
        j++;
      }

      const maxCols = Math.max(...tableRowsData.map((r) => r.length));
      const tableRows = tableRowsData.map((rowBlks) => {
        const cells: TableCell[] = [];
        for (let c = 0; c < maxCols; c++) {
          const cellBlk = rowBlks[c];
          const text = cellBlk?.originalText ?? '';
          const isRtl = cellBlk ? cellBlk.dir === 'rtl' || containsUrduOrArabic(text) : false;
          if (isRtl) rtlCount++;
          cells.push(
            new TableCell({
              width: { size: Math.floor(100 / maxCols), type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  bidirectional: isRtl,
                  alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text,
                      rightToLeft: isRtl,
                      font: isRtl ? urduFontName : 'Calibri',
                      size: Math.round((cellBlk?.fontSize || 11) * 2),
                    }),
                  ],
                }),
              ],
            })
          );
        }
        return new TableRow({ children: cells });
      });

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: tableRows,
        })
      );
      tablesCount++;
      i = j;
      continue;
    }

    // Standard single-column or full-line paragraph
    const combinedText = band.map((b) => b.originalText).join('   ');
    const primary = band[0];
    const isRtl = primary.dir === 'rtl' || containsUrduOrArabic(combinedText);
    if (isRtl) rtlCount++;

    const isHeading = primary.fontSize >= medianSize * 1.32 && combinedText.length < 160;
    const centered =
      band.length === 1 &&
      Math.abs(primary.x + primary.width / 2 - pageWidth / 2) < pageWidth * 0.08 &&
      primary.width < pageWidth * 0.65;

    const alignment = centered
      ? AlignmentType.CENTER
      : isRtl
      ? AlignmentType.RIGHT
      : AlignmentType.LEFT;

    children.push(
      new Paragraph({
        heading: isHeading
          ? primary.fontSize >= medianSize * 1.6
            ? HeadingLevel.HEADING_1
            : HeadingLevel.HEADING_2
          : undefined,
        bidirectional: isRtl,
        alignment,
        spacing: { after: 140, line: isRtl ? 360 : 276 },
        children: [
          new TextRun({
            text: combinedText,
            rightToLeft: isRtl,
            bold: isHeading,
            font: isRtl ? urduFontName : 'Calibri',
            size: Math.max(16, Math.min(56, Math.round(primary.fontSize * 2))),
          }),
        ],
      })
    );
    paragraphsCount++;
    i++;
  }

  return { children, paragraphsCount, tablesCount, rtlCount };
}

export async function pdfBufferToDocx(
  pdfBytes: Uint8Array,
  urduPreference: UrduFontPreference = 'jameel-noori-nastaleeq'
): Promise<{ docxBytes: Uint8Array; stats: PdfToWordStats }> {
  const urduFontName =
    urduPreference === 'noto-naskh-arabic'
      ? 'Noto Naskh Arabic'
      : urduPreference === 'noto-nastaliq-urdu'
      ? 'Noto Nastaliq Urdu'
      : 'Jameel Noori Nastaleeq';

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

    const allChildren: Array<Paragraph | Table> = [];
    const stats: PdfToWordStats = {
      pages: numPages,
      paragraphs: 0,
      tables: 0,
      images: 0,
      rtlBlocks: 0,
    };

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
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

    const blocks = groupPdfTextItemsIntoLines(rawItems, pageNum);
    const built = buildDocxChildrenFromPageBlocks(blocks, viewport.width, urduFontName);

    stats.paragraphs += built.paragraphsCount;
    stats.tables += built.tablesCount;
    stats.rtlBlocks += built.rtlCount;
    allChildren.push(...built.children);

    // Extract embedded images on this page
    try {
      const opList = await page.getOperatorList();
      const seenImgNames = new Set<string>();
      for (let k = 0; k < opList.fnArray.length; k++) {
        const fn = opList.fnArray[k];
        if (fn === pdfjsLib.OPS.paintImageXObject) {
          const imgName = opList.argsArray[k]?.[0];
          if (typeof imgName === 'string' && !seenImgNames.has(imgName)) {
            seenImgNames.add(imgName);
            const imgObj = await new Promise<{
              width: number;
              height: number;
              data: Uint8ClampedArray | Uint8Array;
            } | null>((resolve) => {
              try {
                if (page.objs.has(imgName)) {
                  resolve(page.objs.get(imgName));
                } else {
                  page.objs.get(imgName, (val: unknown) => {
                    resolve((val as { width: number; height: number; data: Uint8Array }) ?? null);
                  });
                }
              } catch {
                resolve(null);
              }
            });

            if (imgObj && imgObj.width > 8 && imgObj.height > 8 && imgObj.data) {
              const pngBuf = encodeRawImageToPng(imgObj);
              if (pngBuf) {
                const maxDisplayW = 460;
                const ratio = imgObj.height / imgObj.width;
                const w = Math.min(maxDisplayW, imgObj.width);
                const h = Math.max(24, Math.round(w * ratio));
                allChildren.push(
                  new Paragraph({
                    spacing: { before: 120, after: 120 },
                    children: [
                      new ImageRun({
                        data: pngBuf,
                        transformation: { width: w, height: h },
                        type: 'png',
                      }),
                    ],
                  })
                );
                stats.images++;
              }
            }
          }
        }
      }
    } catch {
      // Ignore non-critical image extraction errors on exotic XObjects
    }

    if (pageNum < numPages) {
      allChildren.push(
        new Paragraph({
          children: [new PageBreak()],
        })
      );
    }
  }

  if (allChildren.length === 0) {
    allChildren.push(
      new Paragraph({
        children: [
          new TextRun({
            text: 'No selectable text or embedded images were found in this PDF (the document may consist of scanned pages).',
          }),
        ],
      })
    );
  }

  const docxDoc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
          },
        },
        children: allChildren,
      },
    ],
  });

    const buffer = await Packer.toBuffer(docxDoc);
    return { docxBytes: new Uint8Array(buffer), stats };
  } finally {
    await loadingTask.destroy();
  }
}

// ============================================================================
// WORD (.DOCX) TO PDF CONVERTER
// ============================================================================

type OrderedXmlNode = Record<string, unknown> & {
  ':@'?: Record<string, string>;
};

function getTagName(node: OrderedXmlNode): string | null {
  for (const key of Object.keys(node)) {
    if (key !== ':@' && key !== '#text') return key;
  }
  return null;
}

function getChildren(node: OrderedXmlNode, tag: string): OrderedXmlNode[] {
  const val = node[tag];
  return Array.isArray(val) ? (val as OrderedXmlNode[]) : [];
}

function findFirstChild(nodes: OrderedXmlNode[], tag: string): OrderedXmlNode | undefined {
  return nodes.find((n) => getTagName(n) === tag);
}

function extractNodeText(nodes: OrderedXmlNode[]): string {
  let out = '';
  for (const n of nodes) {
    const tag = getTagName(n);
    if (tag === '#text' || '#text' in n) {
      out += String(n['#text'] ?? '');
    } else if (tag === 'w:tab') {
      out += '    ';
    } else if (tag === 'w:br') {
      out += '\n';
    } else if (tag) {
      out += extractNodeText(getChildren(n, tag));
    }
  }
  return out;
}

interface ParsedRun {
  text: string;
  bold: boolean;
  italic: boolean;
  rtl: boolean;
  fontSizePts: number;
  imageRelId?: string;
}

interface ParsedParagraphBlock {
  kind: 'paragraph';
  text: string;
  runs: ParsedRun[];
  alignment: 'left' | 'center' | 'right';
  rtl: boolean;
  fontSizePts: number;
  bold: boolean;
  spaceAfterPts: number;
  pageBreakBefore: boolean;
}

interface ParsedTableBlock {
  kind: 'table';
  rows: ParsedParagraphBlock[][][]; // rows -> cells -> paragraphs
}

type DocBlock = ParsedParagraphBlock | ParsedTableBlock;

function parseParagraphNode(
  pChildren: OrderedXmlNode[],
  defaultFontSize: number
): ParsedParagraphBlock {
  const pPrNode = findFirstChild(pChildren, 'w:pPr');
  const pPrChildren = pPrNode ? getChildren(pPrNode, 'w:pPr') : [];

  let pRtl = Boolean(findFirstChild(pPrChildren, 'w:bidi'));
  let alignment: 'left' | 'center' | 'right' = pRtl ? 'right' : 'left';
  let fontSizePts = defaultFontSize;
  let bold = false;
  let spaceAfterPts = 8;
  let pageBreakBefore = Boolean(findFirstChild(pPrChildren, 'w:pageBreakBefore'));

  const pStyleNode = findFirstChild(pPrChildren, 'w:pStyle');
  const styleVal = pStyleNode?.[':@']?.['@_w:val'] || '';
  if (/Heading1|Title/i.test(styleVal)) {
    fontSizePts = 20;
    bold = true;
    spaceAfterPts = 12;
  } else if (/Heading2/i.test(styleVal)) {
    fontSizePts = 16;
    bold = true;
    spaceAfterPts = 10;
  } else if (/Heading3/i.test(styleVal)) {
    fontSizePts = 13.5;
    bold = true;
    spaceAfterPts = 8;
  }

  const jcNode = findFirstChild(pPrChildren, 'w:jc');
  const jcVal = jcNode?.[':@']?.['@_w:val'];
  if (jcVal === 'center') alignment = 'center';
  else if (jcVal === 'right' || jcVal === 'end') alignment = 'right';
  else if (jcVal === 'left' || jcVal === 'start') alignment = 'left';

  const spacingNode = findFirstChild(pPrChildren, 'w:spacing');
  const afterAttr = spacingNode?.[':@']?.['@_w:after'];
  if (afterAttr && !Number.isNaN(Number(afterAttr))) {
    spaceAfterPts = Math.min(36, Math.max(4, Number(afterAttr) / 20));
  }

  const runs: ParsedRun[] = [];
  let fullText = '';

  for (const child of pChildren) {
    const tag = getTagName(child);
    if (tag === 'w:r') {
      const rChildren = getChildren(child, 'w:r');
      const rPrNode = findFirstChild(rChildren, 'w:rPr');
      const rPrChildren = rPrNode ? getChildren(rPrNode, 'w:rPr') : [];

      const runBold = bold || Boolean(findFirstChild(rPrChildren, 'w:b'));
      const runItalic = Boolean(findFirstChild(rPrChildren, 'w:i'));
      const runRtl = pRtl || Boolean(findFirstChild(rPrChildren, 'w:rtl'));
      let runSize = fontSizePts;

      const szNode = findFirstChild(rPrChildren, 'w:sz');
      const szVal = szNode?.[':@']?.['@_w:val'];
      if (szVal && !Number.isNaN(Number(szVal))) {
        runSize = Math.max(8, Math.min(48, Number(szVal) / 2));
      }

      if (findFirstChild(rChildren, 'w:br')?.[':@']?.['@_w:type'] === 'page') {
        pageBreakBefore = true;
      }

      // Check embedded drawing / blip
      let imageRelId: string | undefined;
      const drawingNode = findFirstChild(rChildren, 'w:drawing');
      if (drawingNode) {
        const xmlStr = JSON.stringify(drawingNode);
        const embedMatch = xmlStr.match(/"@_r:embed":"(rId\d+)"/);
        if (embedMatch) imageRelId = embedMatch[1];
      }

      const textParts: string[] = [];
      for (const rc of rChildren) {
        const rcTag = getTagName(rc);
        if (rcTag === 'w:t') {
          textParts.push(extractNodeText(getChildren(rc, 'w:t')));
        } else if (rcTag === 'w:tab') {
          textParts.push('    ');
        } else if (rcTag === 'w:br' && rc[':@']?.['@_w:type'] !== 'page') {
          textParts.push('\n');
        }
      }

      const txt = normalizeArabicPresentationForms(textParts.join(''));
      if (txt || imageRelId) {
        runs.push({
          text: txt,
          bold: runBold,
          italic: runItalic,
          rtl: runRtl || containsUrduOrArabic(txt),
          fontSizePts: runSize,
          imageRelId,
        });
        fullText += txt;
      }
    } else if (tag === 'w:hyperlink') {
      const hText = normalizeArabicPresentationForms(extractNodeText(getChildren(child, 'w:hyperlink')));
      if (hText) {
        runs.push({
          text: hText,
          bold,
          italic: false,
          rtl: pRtl || containsUrduOrArabic(hText),
          fontSizePts,
        });
        fullText += hText;
      }
    }
  }

  const detectedRtl = pRtl || detectTextDirection(fullText) === 'rtl';
  if (detectedRtl && !jcVal) {
    alignment = 'right';
  }
  const maxRunSize = runs.length > 0 ? Math.max(...runs.map((r) => r.fontSizePts)) : fontSizePts;

  return {
    kind: 'paragraph',
    text: fullText,
    runs,
    alignment,
    rtl: detectedRtl,
    fontSizePts: maxRunSize,
    bold: bold || (runs.length > 0 && runs.every((r) => r.bold)),
    spaceAfterPts,
    pageBreakBefore,
  };
}

function wrapWordsToLines(
  text: string,
  maxCharsApprox: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (candidate.length > maxCharsApprox && current) {
        lines.push(current);
        current = w;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export interface WordToPdfStats {
  pages: number;
  paragraphs: number;
  tables: number;
  images: number;
  rtlParagraphs: number;
}

export async function docxBufferToPdf(
  docxBytes: Uint8Array,
  urduPreference: UrduFontPreference = 'jameel-noori-nastaleeq',
  customNastaleeqBase64?: string | null
): Promise<{ pdfBytes: Uint8Array; stats: WordToPdfStats }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(docxBytes);
  } catch {
    throw new Error('Invalid or corrupted .docx archive. Please re-save your Word document as .docx.');
  }
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Invalid DOCX archive: missing word/document.xml.');
  }

  const docXmlStr = await docXmlFile.async('string');
  const parser = new XMLParser({
    ignoreAttributes: false,
    preserveOrder: true,
    trimValues: false,
  });
  const parsedXml = parser.parse(docXmlStr) as OrderedXmlNode[];

  // Parse relationships for embedded images
  const relMap = new Map<string, string>();
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    const relsStr = await relsFile.async('string');
    const relParser = new XMLParser({ ignoreAttributes: false });
    const relsJson = relParser.parse(relsStr) as {
      Relationships?: { Relationship?: Array<Record<string, string>> | Record<string, string> };
    };
    const relList = relsJson.Relationships?.Relationship;
    const arr = Array.isArray(relList) ? relList : relList ? [relList] : [];
    for (const r of arr) {
      if (r['@_Id'] && r['@_Target']) {
        relMap.set(r['@_Id'], r['@_Target'].replace(/^\//, ''));
      }
    }
  }

  // Locate w:body
  const docRoot = findFirstChild(parsedXml, 'w:document');
  const docChildren = docRoot ? getChildren(docRoot, 'w:document') : [];
  const bodyNode = findFirstChild(docChildren, 'w:body');
  const bodyChildren = bodyNode ? getChildren(bodyNode, 'w:body') : [];

  // Default A4/Letter dimensions (twips -> points: 1 pt = 20 twips)
  let pageWidthPts = 595.28;
  let pageHeightPts = 841.89;
  let marginTop = 64;
  let marginBottom = 64;
  let marginLeft = 64;
  let marginRight = 64;

  const sectPrNode = findFirstChild(bodyChildren, 'w:sectPr');
  if (sectPrNode) {
    const sectChildren = getChildren(sectPrNode, 'w:sectPr');
    const pgSz = findFirstChild(sectChildren, 'w:pgSz');
    if (pgSz?.[':@']) {
      const w = Number(pgSz[':@']['@_w:w']);
      const h = Number(pgSz[':@']['@_w:h']);
      if (w > 1000 && h > 1000) {
        pageWidthPts = w / 20;
        pageHeightPts = h / 20;
      }
    }
    const pgMar = findFirstChild(sectChildren, 'w:pgMar');
    if (pgMar?.[':@']) {
      const attrs = pgMar[':@'];
      if (attrs['@_w:top']) marginTop = Math.max(24, Number(attrs['@_w:top']) / 20);
      if (attrs['@_w:bottom']) marginBottom = Math.max(24, Number(attrs['@_w:bottom']) / 20);
      if (attrs['@_w:left']) marginLeft = Math.max(24, Number(attrs['@_w:left']) / 20);
      if (attrs['@_w:right']) marginRight = Math.max(24, Number(attrs['@_w:right']) / 20);
    }
  }

  const blocks: DocBlock[] = [];
  for (const node of bodyChildren) {
    const tag = getTagName(node);
    if (tag === 'w:p') {
      blocks.push(parseParagraphNode(getChildren(node, 'w:p'), 11.5));
    } else if (tag === 'w:tbl') {
      const tblChildren = getChildren(node, 'w:tbl');
      const rows: ParsedParagraphBlock[][][] = [];
      for (const tr of tblChildren) {
        if (getTagName(tr) !== 'w:tr') continue;
        const rowCells: ParsedParagraphBlock[][] = [];
        for (const tc of getChildren(tr, 'w:tr')) {
          if (getTagName(tc) !== 'w:tc') continue;
          const cellParas: ParsedParagraphBlock[] = [];
          for (const cp of getChildren(tc, 'w:tc')) {
            if (getTagName(cp) === 'w:p') {
              cellParas.push(parseParagraphNode(getChildren(cp, 'w:p'), 10.5));
            }
          }
          rowCells.push(cellParas);
        }
        if (rowCells.length > 0) rows.push(rowCells);
      }
      if (rows.length > 0) blocks.push({ kind: 'table', rows });
    }
  }

  const pdfDoc = await PDFDocument.create();
  const bundle = new PdfFontBundle(pdfDoc, customNastaleeqBase64);
  const contentWidth = Math.max(120, pageWidthPts - marginLeft - marginRight);
  const urduFontFamily: EditorFontFamily = urduPreference;

  let page = pdfDoc.addPage([pageWidthPts, pageHeightPts]);
  let cursorY = pageHeightPts - marginTop;

  const stats: WordToPdfStats = {
    pages: 1,
    paragraphs: 0,
    tables: 0,
    images: 0,
    rtlParagraphs: 0,
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < marginBottom) {
      page = pdfDoc.addPage([pageWidthPts, pageHeightPts]);
      cursorY = pageHeightPts - marginTop;
      stats.pages++;
    }
  };

  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      if (block.pageBreakBefore && cursorY < pageHeightPts - marginTop - 10) {
        page = pdfDoc.addPage([pageWidthPts, pageHeightPts]);
        cursorY = pageHeightPts - marginTop;
        stats.pages++;
      }

      // Draw any inline images in this paragraph
      for (const run of block.runs) {
        if (!run.imageRelId) continue;
        const relTarget = relMap.get(run.imageRelId);
        if (!relTarget) continue;
        const mediaPath = relTarget.startsWith('word/') ? relTarget : `word/${relTarget}`;
        const mediaFile = zip.file(mediaPath);
        if (!mediaFile) continue;
        try {
          const imgBytes = await mediaFile.async('uint8array');
          const lower = mediaPath.toLowerCase();
          const embedded = lower.endsWith('.png')
            ? await pdfDoc.embedPng(imgBytes)
            : await pdfDoc.embedJpg(imgBytes);
          const scale = Math.min(1, contentWidth / embedded.width, 320 / embedded.height);
          const drawW = embedded.width * scale;
          const drawH = embedded.height * scale;
          ensureSpace(drawH + 12);
          const imgX =
            block.alignment === 'center'
              ? marginLeft + (contentWidth - drawW) / 2
              : block.alignment === 'right'
              ? marginLeft + contentWidth - drawW
              : marginLeft;
          page.drawImage(embedded, {
            x: imgX,
            y: cursorY - drawH,
            width: drawW,
            height: drawH,
          });
          cursorY -= drawH + 10;
          stats.images++;
        } catch {
          // Skip unsupported image formats gracefully
        }
      }

      if (!block.text.trim()) {
        cursorY -= 8;
        continue;
      }

      stats.paragraphs++;
      if (block.rtl) stats.rtlParagraphs++;

      const isUrdu = block.rtl || containsUrduOrArabic(block.text);
      const fontFamily: EditorFontFamily = isUrdu ? urduFontFamily : 'helvetica';
      const fontSize = block.fontSizePts;
      const lineHeight = fontSize * (isUrdu ? 1.85 : 1.4);

      // Wrap line cleanly using real shaped width check
      const words = block.text.trim().split(/\s+/);
      const wrappedLines: string[] = [];
      let current = '';
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        const width = await measureShapedLineWidth(
          bundle,
          candidate,
          fontSize,
          fontFamily,
          block.rtl ? 'rtl' : 'ltr',
          block.bold
        );
        if (width > contentWidth && current) {
          wrappedLines.push(current);
          current = word;
        } else {
          current = candidate;
        }
      }
      if (current) wrappedLines.push(current);

      for (const line of wrappedLines) {
        ensureSpace(lineHeight);
        const baselineY = cursorY - fontSize;
        await drawShapedTextLine({
          page,
          bundle,
          text: line,
          x: marginLeft,
          y: baselineY,
          maxWidth: contentWidth,
          fontSize,
          fontFamily,
          alignment: block.alignment,
          direction: block.rtl ? 'rtl' : 'ltr',
          colorHex: '#0f172a',
          bold: block.bold,
        });
        cursorY -= lineHeight;
      }

      cursorY -= block.spaceAfterPts;
    } else if (block.kind === 'table') {
      stats.tables++;
      for (const row of block.rows) {
        const colCount = Math.max(1, row.length);
        const colWidth = contentWidth / colCount;

        // Calculate row height based on wrapped lines in each cell
        const cellLinesList: Array<{ lines: string[]; rtl: boolean; fontSize: number; bold: boolean }> = [];
        let maxRowHeight = 24;

        for (const cellParas of row) {
          const text = cellParas.map((p) => p.text).join('\n').trim();
          const rtl = cellParas.some((p) => p.rtl) || containsUrduOrArabic(text);
          const fontSize = cellParas[0]?.fontSizePts || 10.5;
          const bold = cellParas.some((p) => p.bold);
          const approxChars = Math.max(8, Math.floor((colWidth - 12) / (fontSize * 0.52)));
          const lines = text ? wrapWordsToLines(text, approxChars) : [''];
          const lh = fontSize * (rtl ? 1.8 : 1.35);
          maxRowHeight = Math.max(maxRowHeight, lines.length * lh + 10);
          cellLinesList.push({ lines, rtl, fontSize, bold });
        }

        ensureSpace(maxRowHeight + 4);
        const rowTop = cursorY;

        for (let c = 0; c < colCount; c++) {
          const cellX = marginLeft + c * colWidth;
          page.drawRectangle({
            x: cellX,
            y: rowTop - maxRowHeight,
            width: colWidth,
            height: maxRowHeight,
            borderColor: rgb(0.8, 0.84, 0.88),
            borderWidth: 0.75,
          });

          const cellInfo = cellLinesList[c];
          if (!cellInfo) continue;
          const lh = cellInfo.fontSize * (cellInfo.rtl ? 1.8 : 1.35);
          let lineY = rowTop - 6 - cellInfo.fontSize;
          for (const line of cellInfo.lines) {
            if (line.trim()) {
              await drawShapedTextLine({
                page,
                bundle,
                text: line,
                x: cellX + 6,
                y: lineY,
                maxWidth: colWidth - 12,
                fontSize: cellInfo.fontSize,
                fontFamily: cellInfo.rtl ? urduFontFamily : 'helvetica',
                alignment: cellInfo.rtl ? 'right' : 'left',
                direction: cellInfo.rtl ? 'rtl' : 'ltr',
                colorHex: '#0f172a',
                bold: cellInfo.bold,
              });
            }
            lineY -= lh;
          }
        }

        cursorY -= maxRowHeight;
      }
      cursorY -= 12;
    }
  }

  const outBytes = await pdfDoc.save();
  return { pdfBytes: outBytes, stats };
}
