import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { inspectXlsxBuffer, xlsxBufferToPdf } from './excelToPdfConverter';

test('inspectXlsxBuffer and xlsxBufferToPdf convert multi-sheet English & Urdu XLSX into PDF cleanly', async () => {
  const wb = new ExcelJS.Workbook();
  const s1 = wb.addWorksheet('Sales');
  s1.addRow(['Item', 'Amount']);
  s1.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  });
  s1.addRow(['Book', '500']);

  const s2 = wb.addWorksheet('UrduSheet', { views: [{ rightToLeft: true }] });
  s2.addRow(['نام', 'قیمت']);
  s2.addRow(['کتاب', '350']);

  const rawBuf = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);

  const inspected = await inspectXlsxBuffer(rawBuf);
  assert.equal(inspected.worksheets.length, 2);
  assert.equal(inspected.worksheets[1].hasRtl, true);

  const res = await xlsxBufferToPdf(rawBuf, {
    selectedSheets: ['Sales', 'UrduSheet'],
    paperSize: 'a4',
    orientation: 'landscape',
    margins: 'narrow',
    scaling: 'fit-width',
  });

  assert.equal(res.stats.sheetsExported, 2);
  assert.equal(res.stats.rtlSheets, 1);
  assert.ok(res.stats.pagesCreated >= 2);

  const loaded = await PDFDocument.load(res.pdfBytes);
  assert.equal(loaded.getPageCount(), res.stats.pagesCreated);

  // Legacy .xls magic bytes should return explicit limitation explanation
  await assert.rejects(
    () => inspectXlsxBuffer(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0x00])),
    /Legacy binary \.xls/
  );
});

test('inspectXlsxBuffer and xlsxBufferToPdf handle offset Uint8Array views and sparse sheets safely', async () => {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('SparseData');
  sheet.getCell('A1').value = 'Header';
  sheet.getCell('B2').value = 'Value';
  // Far-out sparse cell shouldn't explode columns or rows
  sheet.getCell('Z120').value = '';

  const raw = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  const padded = new Uint8Array(raw.length + 16);
  padded.set(raw, 8);
  const slicedView = padded.subarray(8, 8 + raw.length);

  const inspected = await inspectXlsxBuffer(slicedView);
  assert.equal(inspected.worksheets.length, 1);
  assert.ok(inspected.worksheets[0].columnCount <= 26);

  const pdfRes = await xlsxBufferToPdf(slicedView, {
    selectedSheets: ['SparseData'],
    paperSize: 'a4',
    orientation: 'portrait',
    margins: 'normal',
    scaling: 'fit-width',
  });
  assert.ok(pdfRes.pdfBytes.length > 500);
});

