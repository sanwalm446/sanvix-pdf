import ExcelJS from 'exceljs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {
  containsUrduOrArabic,
  groupPdfTextItemsIntoLines,
} from '../utils/pdfLogic';
import type { EditableTextBlock, PdfToExcelSheetMode, RawPdfTextItem } from '../types/pdf';

const require = createRequire(import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;
const STANDARD_FONTS_URL = pathToFileURL(
  path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep
).href;

export interface PdfToExcelStats {
  pages: number;
  sheetsCreated: number;
  tablesDetected: number;
  rows: number;
  columns: number;
  rtlCells: number;
  scannedPagesDetected: number;
  sheetMode: PdfToExcelSheetMode;
}

interface ExtractedTable {
  rows: string[][];
  maxCols: number;
  rtlCells: number;
}

function buildBandTable(bands: EditableTextBlock[][]): ExtractedTable {
  if (bands.length === 0) {
    return { rows: [], maxCols: 0, rtlCells: 0 };
  }

  const xAnchors: number[] = [];
  for (const band of bands) {
    for (const blk of band) {
      const existing = xAnchors.find((ax) => Math.abs(ax - blk.x) <= 28);
      if (existing === undefined) {
        xAnchors.push(blk.x);
      }
    }
  }
  xAnchors.sort((a, b) => a - b);

  const hasMultiColumn = bands.some((b) => b.length >= 2) && xAnchors.length > 1;
  const rows: string[][] = [];
  let rtlCells = 0;

  for (const band of bands) {
    const sortedBand = [...band].sort((a, b) => a.x - b.x);
    if (!hasMultiColumn) {
      const text = sortedBand.map((b) => b.originalText).join(' ').trim();
      if (text) {
        if (containsUrduOrArabic(text)) rtlCells++;
        rows.push([text]);
      }
      continue;
    }

    const rowArr = new Array<string>(xAnchors.length).fill('');
    for (const blk of sortedBand) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < xAnchors.length; i++) {
        const d = Math.abs(blk.x - xAnchors[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      rowArr[bestIdx] = rowArr[bestIdx]
        ? `${rowArr[bestIdx]} ${blk.originalText}`.trim()
        : blk.originalText.trim();
      if (containsUrduOrArabic(blk.originalText)) rtlCells++;
    }

    while (rowArr.length > 1 && rowArr[rowArr.length - 1] === '') {
      rowArr.pop();
    }
    if (rowArr.some((c) => c.length > 0)) {
      rows.push(rowArr);
    }
  }

  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 1);
  return { rows, maxCols, rtlCells };
}

function splitBandsIntoTables(bands: EditableTextBlock[][]): ExtractedTable[] {
  if (bands.length === 0) return [];

  // Group contiguous multi-column vs single-column sections separated by large vertical gaps
  const groups: EditableTextBlock[][][] = [];
  let current: EditableTextBlock[][] = [];

  for (let i = 0; i < bands.length; i++) {
    const band = bands[i];
    if (current.length === 0) {
      current.push(band);
      continue;
    }
    const prevBand = current[current.length - 1];
    const prevY = prevBand[0].y;
    const curY = band[0].y;
    const avgFont = Math.max(prevBand[0].fontSize, band[0].fontSize, 10);
    const verticalGap = Math.abs(prevY - curY);
    const multiChanged = (prevBand.length >= 2) !== (band.length >= 2);

    if (verticalGap > avgFont * 3.2 || (multiChanged && verticalGap > avgFont * 1.9)) {
      groups.push(current);
      current = [band];
    } else {
      current.push(band);
    }
  }
  if (current.length > 0) {
    groups.push(current);
  }

  return groups
    .map((g) => buildBandTable(g))
    .filter((t) => t.rows.length > 0);
}

function buildTablesFromBlocks(blocks: EditableTextBlock[]): ExtractedTable[] {
  if (blocks.length === 0) return [];

  const sorted = [...blocks].sort((a, b) => b.y - a.y || a.x - b.x);
  const bands: EditableTextBlock[][] = [];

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

  return splitBandsIntoTables(bands);
}

function styleTableRows(
  sheet: ExcelJS.Worksheet,
  table: ExtractedTable,
  isFirstHeader: boolean
): void {
  for (let rIdx = 0; rIdx < table.rows.length; rIdx++) {
    const addedRow = sheet.addRow(table.rows[rIdx]);
    addedRow.eachCell((cell) => {
      const val = String(cell.value ?? '');
      const isRtl = containsUrduOrArabic(val);
      cell.alignment = {
        vertical: 'middle',
        horizontal: isRtl ? 'right' : 'left',
        wrapText: true,
      };
      if (isFirstHeader && rIdx === 0 && table.maxCols > 1) {
        cell.font = { bold: true };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' },
        };
      }
    });
  }
}

export async function pdfBufferToXlsx(
  pdfBytes: Uint8Array,
  sheetMode: PdfToExcelSheetMode = 'separate'
): Promise<{ xlsxBytes: Uint8Array; stats: PdfToExcelStats }> {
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

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Sanvix PDF';
  workbook.created = new Date();

  const stats: PdfToExcelStats = {
    pages: numPages,
    sheetsCreated: 0,
    tablesDetected: 0,
    rows: 0,
    columns: 0,
    rtlCells: 0,
    scannedPagesDetected: 0,
    sheetMode,
  };

  let combinedSheet: ExcelJS.Worksheet | null = null;
  let combinedMaxCols = 1;
  const combinedColWidths = new Map<number, number>();
  let totalCombinedRtl = 0;

  if (sheetMode === 'combined') {
    combinedSheet = workbook.addWorksheet('Combined Tables');
  }

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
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
    const tables = buildTablesFromBlocks(blocks);

    if (tables.length === 0) {
      stats.scannedPagesDetected++;
      if (sheetMode === 'separate') {
        const emptySheet = workbook.addWorksheet(`Page ${pageNum}`);
        emptySheet.addRow([
          'No selectable text found on this page (it may be a scanned image).',
        ]);
        emptySheet.getColumn(1).width = 58;
        stats.sheetsCreated++;
      } else if (combinedSheet) {
        const noteRow = combinedSheet.addRow([
          `Page ${pageNum}: No selectable text found (may be scanned image).`,
        ]);
        noteRow.font = { italic: true, color: { argb: 'FF64748B' } };
      }
      continue;
    }

    stats.tablesDetected += tables.length;

    if (sheetMode === 'combined' && combinedSheet) {
      for (let tIdx = 0; tIdx < tables.length; tIdx++) {
        const tbl = tables[tIdx];
        if (combinedSheet.rowCount > 0) {
          combinedSheet.addRow([]);
        }
        if (numPages > 1 || tables.length > 1) {
          const marker = combinedSheet.addRow([
            tables.length > 1 ? `Page ${pageNum} — Table ${tIdx + 1}` : `Page ${pageNum}`,
          ]);
          marker.font = { bold: true, color: { argb: 'FF9F1239' } };
        }
        styleTableRows(combinedSheet, tbl, true);
        combinedMaxCols = Math.max(combinedMaxCols, tbl.maxCols);
        for (let c = 1; c <= tbl.maxCols; c++) {
          let maxLen = combinedColWidths.get(c) ?? 12;
          for (const r of tbl.rows) {
            const cellLen = (r[c - 1] || '').length;
            if (cellLen > maxLen) maxLen = cellLen;
          }
          combinedColWidths.set(c, maxLen);
        }
        stats.rows += tbl.rows.length;
        stats.columns = Math.max(stats.columns, tbl.maxCols);
        stats.rtlCells += tbl.rtlCells;
        totalCombinedRtl += tbl.rtlCells;
      }
    } else {
      for (let tIdx = 0; tIdx < tables.length; tIdx++) {
        const tbl = tables[tIdx];
        const sheetName =
          tables.length === 1 ? `Page ${pageNum}` : `Page ${pageNum} T${tIdx + 1}`;
        const sheetRtl = tbl.rtlCells > 0 && tbl.rtlCells >= tbl.rows.length * 0.4;
        const sheet = workbook.addWorksheet(sheetName, {
          views: [{ rightToLeft: sheetRtl }],
        });

        styleTableRows(sheet, tbl, true);

        for (let c = 1; c <= tbl.maxCols; c++) {
          let maxLen = 12;
          for (const r of tbl.rows) {
            const cellLen = (r[c - 1] || '').length;
            if (cellLen > maxLen) maxLen = cellLen;
          }
          sheet.getColumn(c).width = Math.min(54, Math.max(14, maxLen + 4));
        }

        stats.sheetsCreated++;
        stats.rows += tbl.rows.length;
        stats.columns = Math.max(stats.columns, tbl.maxCols);
        stats.rtlCells += tbl.rtlCells;
      }
    }
  }

  if (sheetMode === 'combined' && combinedSheet) {
    stats.sheetsCreated = 1;
    combinedSheet.views = [
      { rightToLeft: totalCombinedRtl > 0 && totalCombinedRtl >= stats.rows * 0.4 },
    ];
    for (let c = 1; c <= combinedMaxCols; c++) {
      const len = combinedColWidths.get(c) ?? 14;
      combinedSheet.getColumn(c).width = Math.min(54, Math.max(14, len + 4));
    }
  }

    const arrayBuffer = await workbook.xlsx.writeBuffer();

    return {
      xlsxBytes: new Uint8Array(arrayBuffer as ArrayBuffer),
      stats,
    };
  } finally {
    await loadingTask.destroy();
  }
}
