import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { PNG } from 'pngjs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {
  addPageNumbersToPdf,
  addWatermarkToPdf,
  applySignatureImageToPdf,
  buildSearchableOcrPdf,
  comparePdfTextLines,
  cropPdfPages,
  extractPdfMarkdownFromPages,
  fillPdfFormFields,
  inspectPdfFormFields,
} from './pdfExtras';

const require = createRequire(import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;

async function extractTextPerPage(bytes: Uint8Array): Promise<string[]> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await loadingTask.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const tc = await p.getTextContent();
    pages.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  await loadingTask.destroy();
  return pages;
}

function makeTinyPng(): Uint8Array {
  const png = new PNG({ width: 24, height: 12 });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 15;
    png.data[i + 1] = 23;
    png.data[i + 2] = 42;
    png.data[i + 3] = 255;
  }
  return new Uint8Array(PNG.sync.write(png));
}

test('addPageNumbersToPdf stamps formatted page numbers onto selected range', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([500, 700]);
  doc.addPage([500, 700]);
  doc.addPage([500, 700]);
  const bytes = await doc.save();

  const res = await addPageNumbersToPdf(bytes, {
    position: 'bottom-center',
    format: 'page-n-of-total',
    fontFamily: 'helvetica',
    fontSize: 11,
    startNumber: 10,
    marginPts: 24,
    colorHex: '#0f172a',
    pageRangeStr: '2-3',
  });

  assert.deepEqual(res.numberedPages, [2, 3]);
  const extracted = await extractTextPerPage(res.bytes);
  assert.equal(extracted[0].trim(), '');
  assert.ok(extracted[1].includes('Page 10 of 11'));
  assert.ok(extracted[2].includes('Page 11 of 11'));
});

test('addWatermarkToPdf stamps text watermark and image watermark cleanly', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([500, 700]);
  const bytes = await doc.save();

  const textRes = await addWatermarkToPdf(bytes, {
    kind: 'text',
    text: 'CONFIDENTIAL',
    fontSize: 36,
    colorHex: '#be123c',
    opacity: 0.35,
    rotationDeg: 45,
    position: 'center',
  });
  const extracted = await extractTextPerPage(textRes.bytes);
  assert.ok(extracted[0].includes('CONFIDENTIAL'));

  const imgRes = await addWatermarkToPdf(bytes, {
    kind: 'image',
    imageBytes: makeTinyPng(),
    imageMimeType: 'image/png',
    imageScalePct: 30,
    opacity: 0.5,
    rotationDeg: 0,
    position: 'tile',
  });
  const loadedImgPdf = await PDFDocument.load(imgRes.bytes);
  assert.equal(loadedImgPdf.getPageCount(), 1);
});

test('cropPdfPages trims MediaBox and CropBox to exact target dimensions', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  doc.addPage([600, 800]);
  const bytes = await doc.save();

  const res = await cropPdfPages(
    bytes,
    { topPts: 100, bottomPts: 50, leftPts: 40, rightPts: 60 },
    '1'
  );
  assert.deepEqual(res.croppedPages, [1]);
  assert.deepEqual(res.newDimensions, [{ page: 1, width: 500, height: 650 }]);

  const reloaded = await PDFDocument.load(res.bytes);
  const p1 = reloaded.getPages()[0].getCropBox();
  const p2 = reloaded.getPages()[1].getCropBox();
  assert.equal(p1.width, 500);
  assert.equal(p1.height, 650);
  assert.equal(p2.width, 600);
  assert.equal(p2.height, 800);
});

test('inspectPdfFormFields and fillPdfFormFields preserve AcroForm and persist values', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([500, 500]);
  const form = doc.getForm();
  const nameField = form.createTextField('applicant_name');
  nameField.addToPage(page, { x: 50, y: 400, width: 200, height: 24 });
  const agreeBox = form.createCheckBox('agree_terms');
  agreeBox.addToPage(page, { x: 50, y: 350, width: 18, height: 18 });
  const roleDrop = form.createDropdown('role');
  roleDrop.addOptions(['Engineer', 'Designer']);
  roleDrop.addToPage(page, { x: 50, y: 300, width: 180, height: 24 });
  const bytes = await doc.save();

  const inspected = await inspectPdfFormFields(bytes);
  assert.equal(inspected.fields.length, 3);

  const filled = await fillPdfFormFields(
    bytes,
    { applicant_name: 'Sanwal Malik', agree_terms: true, role: 'Engineer' },
    false
  );
  assert.equal(filled.updatedCount, 3);

  const reInspected = await inspectPdfFormFields(filled.bytes);
  const byName = Object.fromEntries(reInspected.fields.map((f) => [f.name, f.value]));
  assert.equal(byName.applicant_name, 'Sanwal Malik');
  assert.equal(byName.agree_terms, true);
  assert.equal(byName.role, 'Engineer');

  const flattened = await fillPdfFormFields(
    bytes,
    { applicant_name: 'Flattened User', agree_terms: false, role: 'Designer' },
    true
  );
  const postFlatten = await inspectPdfFormFields(flattened.bytes);
  assert.equal(postFlatten.fields.length, 0);
});

test('applySignatureImageToPdf embeds drawn signature image onto selected page', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const bytes = await doc.save();

  const signed = await applySignatureImageToPdf(bytes, makeTinyPng(), 'image/png', [
    { pageNumber: 1, xPct: 0.6, yPctFromTop: 0.75, widthPct: 0.25 },
  ]);
  assert.equal(signed.signaturesPlaced, 1);
  const reloaded = await PDFDocument.load(signed.bytes);
  assert.equal(reloaded.getPageCount(), 1);
  assert.ok(signed.bytes.length > bytes.length);
});

test('comparePdfTextLines detects identical, added, and removed lines accurately', () => {
  const diff = comparePdfTextLines(
    [['Header One', 'Line Keep', 'Line Removed'], ['Page Two Same']],
    [['Header One', 'Line Keep', 'Line Added'], ['Page Two Same']]
  );
  assert.equal(diff.totalAdded, 1);
  assert.equal(diff.totalRemoved, 1);
  assert.equal(diff.identicalPages, 1);
  assert.equal(diff.pages[0].identical, false);
  assert.equal(diff.pages[1].identical, true);
});

test('extractPdfMarkdownFromPages builds headings, lists, tables, and links', () => {
  const md = extractPdfMarkdownFromPages([
    {
      pageNumber: 1,
      blocks: [
        { id: '1', pageNumber: 1, originalText: 'Annual Report', x: 50, y: 760, width: 200, height: 24, fontSize: 22, fontName: 'F1', dir: 'ltr', bold: true },
        { id: '2', pageNumber: 1, originalText: '- Revenue grew 20%', x: 50, y: 720, width: 180, height: 14, fontSize: 12, fontName: 'F1', dir: 'ltr' },
        { id: '3', pageNumber: 1, originalText: 'Quarter', x: 50, y: 680, width: 60, height: 14, fontSize: 12, fontName: 'F1', dir: 'ltr' },
        { id: '4', pageNumber: 1, originalText: 'Amount', x: 250, y: 680, width: 60, height: 14, fontSize: 12, fontName: 'F1', dir: 'ltr' },
        { id: '5', pageNumber: 1, originalText: 'Q1', x: 50, y: 660, width: 40, height: 14, fontSize: 12, fontName: 'F1', dir: 'ltr' },
        { id: '6', pageNumber: 1, originalText: '$120k', x: 250, y: 660, width: 50, height: 14, fontSize: 12, fontName: 'F1', dir: 'ltr' },
      ],
      links: [{ text: 'Company Site', url: 'https://example.com' }],
    },
  ]);

  assert.ok(md.markdown.includes('# Annual Report'));
  assert.ok(md.markdown.includes('- Revenue grew 20%'));
  assert.ok(md.markdown.includes('| Quarter | Amount |'));
  assert.ok(md.markdown.includes('[Company Site](https://example.com)'));
  assert.equal(md.headingCount, 1);
  assert.equal(md.tableCount, 1);
  assert.equal(md.linkCount, 1);
});

test('buildSearchableOcrPdf embeds scanned page image and searchable invisible text layer', async () => {
  const out = await buildSearchableOcrPdf([
    {
      imageBytes: makeTinyPng(),
      imageMimeType: 'image/png',
      pdfWidth: 400,
      pdfHeight: 300,
      blocks: [
        {
          id: 'ocr-1',
          pageNumber: 1,
          originalText: 'Scanned Invoice 2026',
          x: 40,
          y: 220,
          width: 180,
          height: 16,
          fontSize: 14,
          fontName: 'Helvetica',
          dir: 'ltr',
          isOcr: true,
        },
      ],
    },
  ]);
  const extracted = await extractTextPerPage(out);
  assert.ok(extracted[0].includes('Scanned Invoice 2026'));
});

test('applySignatureImageToPdf and addWatermarkToPdf embed PNG via magic bytes even with mismatched MIME', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([500, 700]);
  const bytes = await doc.save();

  const signed = await applySignatureImageToPdf(bytes, makeTinyPng(), 'image/jpeg', [
    { pageNumber: 1, xPct: 0.5, yPctFromTop: 0.7, widthPct: 0.2 },
  ]);
  assert.equal(signed.signaturesPlaced, 1);

  const wm = await addWatermarkToPdf(bytes, {
    kind: 'image',
    imageBytes: makeTinyPng(),
    imageMimeType: 'image/jpeg',
    opacity: 0.4,
    rotationDeg: 0,
    position: 'center',
  });
  assert.equal(wm.watermarkedPages.length, 1);
});
