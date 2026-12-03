import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { pdfBufferToXlsx } from './excelConverter';

test('pdfBufferToXlsx extracts multi-column tabular PDF rows into separate and combined sheets cleanly', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  const p1 = doc.addPage([600, 800]);
  p1.drawText('Item', { x: 50, y: 740, size: 12, font });
  p1.drawText('Qty', { x: 240, y: 740, size: 12, font });
  p1.drawText('Price', { x: 400, y: 740, size: 12, font });

  p1.drawText('Notebook', { x: 50, y: 710, size: 12, font });
  p1.drawText('4', { x: 240, y: 710, size: 12, font });
  p1.drawText('1200', { x: 400, y: 710, size: 12, font });

  // Second table separated cleanly lower on same page
  p1.drawText('Region', { x: 50, y: 500, size: 12, font });
  p1.drawText('Total', { x: 300, y: 500, size: 12, font });
  p1.drawText('Lahore', { x: 50, y: 472, size: 12, font });
  p1.drawText('8800', { x: 300, y: 472, size: 12, font });

  const p2 = doc.addPage([600, 800]); // Empty page simulates scanned page
  void p2;

  const pdfBytes = await doc.save();

  // Separate sheets mode
  const sep = await pdfBufferToXlsx(pdfBytes, 'separate');
  assert.equal(sep.stats.pages, 2);
  assert.ok(sep.stats.tablesDetected >= 2);
  assert.equal(sep.stats.scannedPagesDetected, 1);
  assert.ok(sep.stats.rows >= 4);
  assert.ok(sep.stats.columns >= 3);

  const wbSep = new ExcelJS.Workbook();
  await wbSep.xlsx.load(sep.xlsxBytes.buffer as ArrayBuffer);
  assert.ok(wbSep.worksheets.length >= 2);

  // Combined sheet mode
  const comb = await pdfBufferToXlsx(pdfBytes, 'combined');
  assert.equal(comb.stats.sheetsCreated, 1);
  assert.equal(comb.stats.sheetMode, 'combined');
  const wbComb = new ExcelJS.Workbook();
  await wbComb.xlsx.load(comb.xlsxBytes.buffer as ArrayBuffer);
  assert.equal(wbComb.worksheets.length, 1);
  assert.equal(wbComb.worksheets[0].name, 'Combined Tables');
});
