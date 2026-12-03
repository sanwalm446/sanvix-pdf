import ExcelJS from 'exceljs';
import { PDFDocument, PageSizes, rgb } from 'pdf-lib';
import { containsUrduOrArabic } from '../utils/pdfLogic';
import { PdfFontBundle, drawShapedTextLine, hexToRgbColor } from './urduPdfShaper';
import type {
  ExcelMarginPreset,
  ExcelOrientation,
  ExcelPaperSize,
  ExcelToPdfOptions,
  ExcelWorksheetSummary,
  UrduFontPreference,
} from '../types/pdf';

function isLegacyOleXlsBuffer(buf: Uint8Array): boolean {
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

export function assertSupportedExcelBuffer(buf: Uint8Array): void {
  if (isLegacyOleXlsBuffer(buf)) {
    throw new Error(
      'Legacy binary .xls format (Excel 97–2003) is not natively supported by the server spreadsheet engine. Please save or export your workbook as modern .xlsx and upload again.'
    );
  }
  if (!isZipBuffer(buf)) {
    throw new Error('Please upload a valid .xlsx Excel workbook.');
  }
}

export async function inspectXlsxBuffer(
  xlsxBytes: Uint8Array
): Promise<{ worksheets: ExcelWorksheetSummary[] }> {
  assertSupportedExcelBuffer(xlsxBytes);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(xlsxBytes) as unknown as ArrayBuffer);
  } catch {
    throw new Error('Unable to read this .xlsx workbook. The file may be corrupted or password-protected.');
  }

  const worksheets: ExcelWorksheetSummary[] = workbook.worksheets.map((ws) => {
    let hasRtl = Boolean(ws.views?.some((v) => v.rightToLeft));
    if (!hasRtl) {
      ws.eachRow((row) => {
        if (hasRtl) return;
        row.eachCell((cell) => {
          if (hasRtl) return;
          if (containsUrduOrArabic(extractCellText(cell))) {
            hasRtl = true;
          }
        });
      });
    }
    return {
      name: ws.name,
      rowCount: ws.actualRowCount || ws.rowCount || 0,
      columnCount: ws.actualColumnCount || ws.columnCount || 0,
      hasRtl,
    };
  });

  return { worksheets };
}

function extractCellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) return val.toISOString().split('T')[0];
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text ?? '').join('');
    }
    if ('result' in val && val.result !== undefined) {
      return String(val.result);
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return String(cell.text ?? '');
}

function argbToHex(argb?: string): string | null {
  if (!argb) return null;
  const cleaned = argb.replace(/[^0-9a-fA-F]/g, '');
  if (cleaned.length === 8) {
    return `#${cleaned.slice(2)}`;
  }
  if (cleaned.length === 6) {
    return `#${cleaned}`;
  }
  return null;
}

function getPaperDimensions(
  paperSize: ExcelPaperSize,
  orientation: ExcelOrientation
): [number, number] {
  const base: [number, number] =
    paperSize === 'letter'
      ? PageSizes.Letter
      : paperSize === 'legal'
      ? PageSizes.Legal
      : PageSizes.A4;
  return orientation === 'landscape' ? [base[1], base[0]] : [base[0], base[1]];
}

function getMarginPts(margins: ExcelMarginPreset): number {
  if (margins === 'narrow') return 24;
  if (margins === 'wide') return 56;
  return 38;
}

function wrapTextToWidth(text: string, maxChars: number): string[] {
  const trimmed = text.replace(/\r/g, '');
  if (!trimmed) return [];
  const paragraphs = trimmed.split('\n');
  const lines: string[] = [];
  const limit = Math.max(4, Math.floor(maxChars));

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let cur = '';
    for (const w of words) {
      if (!cur) {
        cur = w;
      } else if (`${cur} ${w}`.length <= limit) {
        cur = `${cur} ${w}`;
      } else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

export interface ExcelToPdfStats {
  sheetsExported: number;
  pagesCreated: number;
  rowsRendered: number;
  rtlSheets: number;
}

export async function xlsxBufferToPdf(
  xlsxBytes: Uint8Array,
  options: ExcelToPdfOptions,
  urduPreference: UrduFontPreference = 'jameel-noori-nastaleeq',
  customNastaleeqFontBase64?: string | null
): Promise<{ pdfBytes: Uint8Array; stats: ExcelToPdfStats }> {
  assertSupportedExcelBuffer(xlsxBytes);

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(xlsxBytes) as unknown as ArrayBuffer);
  } catch {
    throw new Error('Unable to read this .xlsx workbook. The file may be corrupted or password-protected.');
  }

  const selectedSet =
    options.selectedSheets && options.selectedSheets.length > 0
      ? new Set(options.selectedSheets)
      : null;

  const targetSheets = workbook.worksheets.filter(
    (ws) => !selectedSet || selectedSet.has(ws.name)
  );

  if (targetSheets.length === 0) {
    throw new Error('No matching worksheets selected to convert.');
  }

  const pdfDoc = await PDFDocument.create();
  const bundle = new PdfFontBundle(pdfDoc, customNastaleeqFontBase64);
  const [pageW, pageH] = getPaperDimensions(options.paperSize, options.orientation);
  const margin = getMarginPts(options.margins);
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2;
  const headerGap = 24;

  const stats: ExcelToPdfStats = {
    sheetsExported: 0,
    pagesCreated: 0,
    rowsRendered: 0,
    rtlSheets: 0,
  };

  for (const ws of targetSheets) {
    stats.sheetsExported++;
    const colCount = Math.max(
      1,
      Math.min(ws.actualColumnCount || ws.columnCount || 1, Math.max((ws.actualColumnCount || 1) + 10, 64))
    );
    const actualR = ws.actualRowCount || 0;
    const rawR = ws.rowCount || 0;
    const rowCount =
      actualR > 0
        ? Math.min(Math.max(1, rawR || actualR), Math.max(actualR + 50, 2000))
        : Math.min(Math.max(1, rawR), 200);
    const sheetRtl = Boolean(ws.views?.some((v) => v.rightToLeft));
    if (sheetRtl) stats.rtlSheets++;

    // Determine raw column widths in points (~7pt per Excel char unit)
    const rawColWidths: number[] = [];
    for (let c = 1; c <= colCount; c++) {
      const col = ws.getColumn(c);
      const excelWidth = typeof col.width === 'number' && col.width > 0 ? col.width : 14;
      rawColWidths.push(Math.max(46, Math.min(260, excelWidth * 6.5)));
    }
    const totalRawWidth = rawColWidths.reduce((s, w) => s + w, 0);

    // Collect row metadata
    interface CellRenderData {
      text: string;
      bold: boolean;
      fontSize: number;
      fontColor: string;
      fillColor: string | null;
      hasBorder: boolean;
      align: 'left' | 'center' | 'right';
      isRtl: boolean;
    }

    const tableRows: Array<{ cells: CellRenderData[]; rawHeight: number }> = [];
    for (let r = 1; r <= rowCount; r++) {
      const row = ws.getRow(r);
      const cells: CellRenderData[] = [];
      let hasAnyValue = false;
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        const text = extractCellText(cell);
        if (text.trim()) hasAnyValue = true;
        const fillObj = cell.fill as { fgColor?: { argb?: string } } | undefined;
        const fillColor = fillObj?.fgColor?.argb ? argbToHex(fillObj.fgColor.argb) : null;
        const fontObj = cell.font;
        const fontColor = argbToHex(fontObj?.color?.argb) || '#0f172a';
        const fontSize =
          typeof fontObj?.size === 'number' ? Math.max(7, Math.min(18, fontObj.size)) : 10;
        const hasBorder = Boolean(
          cell.border &&
            (cell.border.top || cell.border.bottom || cell.border.left || cell.border.right)
        );
        const isRtl = containsUrduOrArabic(text) || sheetRtl;
        const rawAlign = cell.alignment?.horizontal;
        const align: 'left' | 'center' | 'right' =
          rawAlign === 'center'
            ? 'center'
            : rawAlign === 'right' || (rawAlign !== 'left' && isRtl)
            ? 'right'
            : 'left';

        cells.push({
          text,
          bold: Boolean(fontObj?.bold),
          fontSize,
          fontColor,
          fillColor,
          hasBorder,
          align,
          isRtl,
        });
      }

      if (!hasAnyValue && r > (ws.actualRowCount || 1)) continue;
      const explicitHeight = typeof row.height === 'number' && row.height > 0 ? row.height : 20;
      tableRows.push({ cells, rawHeight: Math.max(18, explicitHeight) });
    }

    if (tableRows.length === 0) {
      tableRows.push({
        cells: [
          {
            text: '(Empty worksheet)',
            bold: false,
            fontSize: 10,
            fontColor: '#64748b',
            fillColor: null,
            hasBorder: false,
            align: 'left',
            isRtl: false,
          },
        ],
        rawHeight: 22,
      });
    }

    // Compute scale factor
    const fitWidthScale = totalRawWidth > availW ? availW / totalRawWidth : 1;
    let scale = 1;
    if (options.scaling === 'fit-width') {
      scale = Math.min(1, fitWidthScale);
    } else if (options.scaling === 'fit-page') {
      const estTotalH = tableRows.reduce((s, row) => s + row.rawHeight + 4, 0);
      const fitHeightScale = estTotalH > availH - headerGap ? (availH - headerGap) / estTotalH : 1;
      scale = Math.min(1, fitWidthScale, fitHeightScale);
    } else {
      scale = totalRawWidth > availW ? Math.max(0.55, fitWidthScale) : 1;
    }

    const colWidths = rawColWidths.map((w) => w * scale);
    const totalTableW = colWidths.reduce((s, w) => s + w, 0);
    const tableStartX = sheetRtl
      ? pageW - margin - totalTableW
      : margin;

    const addSheetPage = (continuation: boolean) => {
      const page = pdfDoc.addPage([pageW, pageH]);
      stats.pagesCreated++;
      return { page, cursorY: pageH - margin, continuation };
    };

    let pageState = addSheetPage(false);

    // Draw worksheet title header
    await drawShapedTextLine({
      page: pageState.page,
      bundle,
      text: ws.name,
      x: margin,
      y: pageState.cursorY - 12,
      maxWidth: availW,
      fontSize: 12,
      fontFamily: containsUrduOrArabic(ws.name) || sheetRtl ? urduPreference : 'helvetica',
      alignment: sheetRtl ? 'right' : 'left',
      direction: sheetRtl ? 'rtl' : 'ltr',
      colorHex: '#0f172a',
      bold: true,
    });
    pageState.cursorY -= headerGap;

    for (const rowData of tableRows) {
      // Compute wrapped lines & row height
      const wrappedByCol = rowData.cells.map((cell, cIdx) => {
        const w = colWidths[cIdx] ?? 50;
        const scaledFont = Math.max(6.5, cell.fontSize * scale);
        const maxChars = Math.max(3, (w - 8 * scale) / (scaledFont * 0.54));
        return wrapTextToWidth(cell.text, maxChars);
      });

      const maxLines = Math.max(1, ...wrappedByCol.map((lines) => lines.length));
      const baseFont = Math.max(6.5, (rowData.cells[0]?.fontSize || 10) * scale);
      const lineStep = baseFont * 1.32;
      const computedRowH = Math.max(
        rowData.rawHeight * scale,
        maxLines * lineStep + 8 * scale
      );

      if (pageState.cursorY - computedRowH < margin && options.scaling !== 'fit-page') {
        pageState = addSheetPage(true);
        await drawShapedTextLine({
          page: pageState.page,
          bundle,
          text: `${ws.name} (continued)`,
          x: margin,
          y: pageState.cursorY - 11,
          maxWidth: availW,
          fontSize: 10,
          fontFamily: 'helvetica',
          alignment: sheetRtl ? 'right' : 'left',
          direction: 'auto',
          colorHex: '#475569',
          bold: true,
        });
        pageState.cursorY -= 20;
      }

      const rowBottomY = pageState.cursorY - computedRowH;
      stats.rowsRendered++;

      for (let c = 0; c < colCount; c++) {
        const cell = rowData.cells[c];
        const cellW = colWidths[c];
        // Position left-to-right OR right-to-left for RTL worksheets
        const cellX = sheetRtl
          ? pageW - margin - colWidths.slice(0, c + 1).reduce((s, v) => s + v, 0)
          : tableStartX + colWidths.slice(0, c).reduce((s, v) => s + v, 0);

        if (cell.fillColor && cell.fillColor.toUpperCase() !== '#FFFFFF') {
          pageState.page.drawRectangle({
            x: cellX,
            y: rowBottomY,
            width: cellW,
            height: computedRowH,
            color: hexToRgbColor(cell.fillColor),
          });
        }

        pageState.page.drawRectangle({
          x: cellX,
          y: rowBottomY,
          width: cellW,
          height: computedRowH,
          borderColor: cell.hasBorder ? rgb(0.55, 0.62, 0.7) : rgb(0.86, 0.89, 0.93),
          borderWidth: cell.hasBorder ? 0.75 : 0.4,
        });

        const lines = wrappedByCol[c];
        const scaledFont = Math.max(6.5, cell.fontSize * scale);
        const padX = 4 * scale;
        let lineY = pageState.cursorY - 4 * scale - scaledFont;

        for (const line of lines) {
          await drawShapedTextLine({
            page: pageState.page,
            bundle,
            text: line,
            x: cellX + padX,
            y: lineY,
            maxWidth: Math.max(8, cellW - padX * 2),
            fontSize: scaledFont,
            fontFamily: cell.isRtl ? urduPreference : 'helvetica',
            alignment: cell.align,
            direction: cell.isRtl ? 'rtl' : 'auto',
            colorHex: cell.fontColor,
            bold: cell.bold,
          });
          lineY -= lineStep;
        }
      }

      pageState.cursorY -= computedRowH;
    }
  }

  const pdfBytes = await pdfDoc.save();
  return { pdfBytes, stats };
}
