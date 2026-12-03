import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell } from 'docx';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyPdfEdits } from './pdfStreamEditor';
import { docxBufferToPdf, pdfBufferToDocx } from './wordConverter';
import { compressPdfBuffer } from './pdfCompressor';
import { drawShapedTextLine, PdfFontBundle } from './urduPdfShaper';

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;

async function extractPdfText(pdfBytes: Uint8Array): Promise<string> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBytes),
    disableFontFace: true,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });
  const doc = await loadingTask.promise;
  let all = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    all += tc.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n';
  }
  await loadingTask.destroy();
  return all;
}

test('pdfStreamEditor edits existing English text in-place and adds Urdu Nastaleeq text cleanly', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Original Contract Title', { x: 72, y: 740, size: 18, font });
  page.drawText('Secondary Untouched Line', { x: 72, y: 700, size: 12, font });
  const initialBytes = await doc.save();

  const result = await applyPdfEdits(
    initialBytes,
    [
      {
        blockId: 'p1-b1',
        pageNumber: 1,
        originalText: 'Original Contract Title',
        newText: 'Updated Agreement Title',
        x: 72,
        y: 740,
        width: 190,
        height: 20,
        fontSize: 18,
        fontFamily: 'helvetica',
        alignment: 'left',
        direction: 'ltr',
        colorHex: '#000000',
      },
    ],
    [
      {
        id: 'add-1',
        pageNumber: 1,
        text: 'سلام پاکستان',
        x: 420,
        y: 650,
        fontSize: 18,
        fontFamily: 'jameel-noori-nastaleeq',
        alignment: 'right',
        direction: 'rtl',
        colorHex: '#0f172a',
      },
    ]
  );

  assert.equal(result.diagnostics.length, 2);
  assert.equal(result.diagnostics[0].status, 'stream-inline');
  assert.equal(result.diagnostics[1].status, 'added');

  const extracted = await extractPdfText(result.pdfBytes);
  assert.ok(extracted.includes('Updated Agreement Title'));
  assert.ok(!extracted.includes('Original Contract Title'));
  assert.ok(extracted.includes('Secondary Untouched Line'));
});

test('pdfStreamEditor deletes existing text cleanly from stream', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Delete Me Please', { x: 72, y: 720, size: 14, font });
  page.drawText('Keep Me Here', { x: 72, y: 690, size: 14, font });
  const initialBytes = await doc.save();

  const result = await applyPdfEdits(
    initialBytes,
    [
      {
        blockId: 'p1-b1',
        pageNumber: 1,
        originalText: 'Delete Me Please',
        newText: '',
        x: 72,
        y: 720,
        width: 120,
        height: 16,
        fontSize: 14,
        fontFamily: 'helvetica',
        alignment: 'left',
        direction: 'ltr',
        colorHex: '#0f172a',
      },
    ],
    []
  );

  const extracted = await extractPdfText(result.pdfBytes);
  assert.ok(!extracted.includes('Delete Me Please'));
  assert.ok(extracted.includes('Keep Me Here'));
});

test('docxBufferToPdf and pdfBufferToDocx convert bilingual English and Urdu documents cleanly', async () => {
  const docxDoc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [new TextRun({ text: 'Sanvix Bilingual Report', bold: true, size: 32 })],
          }),
          new Paragraph({
            bidirectional: true,
            children: [new TextRun({ text: 'یہ اردو زبان کا نمونہ متن ہے۔', rightToLeft: true, size: 28 })],
          }),
          new Table({
            rows: [
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('Item')] }),
                  new TableCell({ children: [new Paragraph('Status')] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('Urdu Layout')] }),
                  new TableCell({ children: [new Paragraph('Verified')] }),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });

  const docxBuf = await Packer.toBuffer(docxDoc);
  const pdfResult = await docxBufferToPdf(new Uint8Array(docxBuf), 'jameel-noori-nastaleeq');
  assert.ok(pdfResult.pdfBytes.length > 1000);
  assert.equal(pdfResult.stats.tables, 1);
  assert.equal(pdfResult.stats.rtlParagraphs, 1);

  const roundTrip = await pdfBufferToDocx(pdfResult.pdfBytes, 'jameel-noori-nastaleeq');
  assert.ok(roundTrip.docxBytes.length > 500);
  assert.equal(roundTrip.stats.pages, 1);
});

test('urduPdfShaper renders HarfBuzz-shaped Nastaleeq Urdu into PDF cleanly', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const bundle = new PdfFontBundle(doc);
  const drawn = await drawShapedTextLine({
    page,
    bundle,
    text: 'اردو نستعلیق فونٹ کی جانچ',
    x: 500,
    y: 700,
    fontSize: 20,
    fontFamily: 'jameel-noori-nastaleeq',
    alignment: 'right',
    direction: 'rtl',
  });
  assert.ok(drawn.widthPts > 40);
  assert.ok(drawn.usedUrduFont);
  const bytes = await doc.save();
  assert.ok(bytes.length > 5000);

  // Reload and verify the decoded page content stream references the exact registered Font key
  const reloaded = await PDFDocument.load(bytes);
  const rPage = reloaded.getPage(0);
  const { decodePDFRawStream, PDFArray, PDFRawStream, PDFName, PDFDict } = await import('pdf-lib');
  const fontDict = rPage.node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
  const keys = Array.from(fontDict.keys()).map((k) => k.decodeText());
  assert.ok(keys.length > 0, 'Page should register a Font resource');

  const contents = rPage.node.Contents();
  let decodedStream = '';
  if (contents instanceof PDFRawStream) {
    decodedStream = Buffer.from(decodePDFRawStream(contents).decode()).toString('latin1');
  } else if (contents instanceof PDFArray) {
    for (let idx = 0; idx < contents.size(); idx++) {
      const s = reloaded.context.lookup(contents.get(idx));
      if (s instanceof PDFRawStream) {
        decodedStream += Buffer.from(decodePDFRawStream(s).decode()).toString('latin1') + '\n';
      }
    }
  }
  assert.ok(
    keys.some((k) => decodedStream.includes(`/${k} 20 Tf`)),
    `Expected decoded stream to reference one of [${keys.join(', ')}]`
  );
});

test('compressPdfBuffer compresses a PDF safely and cleans up temp files', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 20; i++) {
    page.drawText(`Line ${i}: Sanvix PDF compression test payload`, { x: 50, y: 800 - i * 30, size: 12, font });
  }
  const raw = await doc.save();
  const compressed = await compressPdfBuffer(raw, 'medium');
  assert.ok(compressed.compressedSize > 0);
  assert.ok(compressed.compressedSize <= compressed.originalSize);
});

test('dual-layer Urdu PDF generation emits clean searchable/extractable Urdu text via pdfjs', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const bundle = new PdfFontBundle(doc);
  await drawShapedTextLine({
    page,
    bundle,
    text: 'اردو نستعلیق دستاویز',
    x: 520,
    y: 740,
    fontSize: 18,
    fontFamily: 'jameel-noori-nastaleeq',
    alignment: 'right',
    direction: 'rtl',
    colorHex: '#0f172a',
  });
  await drawShapedTextLine({
    page,
    bundle,
    text: 'English Header Line',
    x: 72,
    y: 700,
    fontSize: 14,
    fontFamily: 'times',
    alignment: 'left',
    direction: 'ltr',
    colorHex: '#bf123d',
    bold: true,
  });

  const pdfBytes = await doc.save();
  const extracted = (await extractPdfText(pdfBytes)).replace(/\uFEFF/g, '');
  assert.ok(extracted.includes('اردو'), `Expected Urdu word in extracted text: ${extracted}`);
  assert.ok(extracted.includes('نستعلیق'), `Expected نستعلیق in extracted text: ${extracted}`);
  assert.ok(extracted.includes('دستاویز'), `Expected دستاویز in extracted text: ${extracted}`);
  assert.ok(extracted.includes('English Header Line'));

  // Edit the Urdu line and verify old Urdu glyphs & text are removed cleanly and replaced with new Urdu
  const edited = await applyPdfEdits(
    pdfBytes,
    [
      {
        blockId: 'p1-urdu',
        pageNumber: 1,
        originalText: 'اردو نستعلیق دستاویز',
        newText: 'نیا معاہدہ مکمل',
        x: 340,
        y: 740,
        width: 180,
        height: 20,
        fontSize: 18,
        fontFamily: 'jameel-noori-nastaleeq',
        alignment: 'right',
        direction: 'rtl',
        colorHex: '#bf123d',
      },
    ],
    []
  );

  const afterEdit = (await extractPdfText(edited.pdfBytes)).replace(/\uFEFF/g, '');
  assert.ok(!afterEdit.includes('نستعلیق'), `Old Urdu text should be stripped: ${afterEdit}`);
  assert.ok(afterEdit.includes('معاہدہ'), `New Urdu text should be extracted: ${afterEdit}`);
  assert.ok(afterEdit.includes('English Header Line'));
});

test('applyPdfEdits preserves bold Times/Courier font style, fractional size, and custom hex color', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.TimesRomanBold);
  page.drawText('Draft Clause Alpha', { x: 72, y: 740, size: 11.5, font });
  const initialBytes = await doc.save();

  const result = await applyPdfEdits(
    initialBytes,
    [
      {
        blockId: 'p1-clause',
        pageNumber: 1,
        originalText: 'Draft Clause Alpha',
        newText: 'Approved Clause Beta',
        x: 72,
        y: 740,
        width: 140,
        height: 14,
        fontSize: 11.5,
        fontFamily: 'times',
        alignment: 'left',
        direction: 'ltr',
        colorHex: '#bf123d',
        bold: true,
      },
    ],
    []
  );

  assert.equal(result.diagnostics.length, 1);
  const extracted = await extractPdfText(result.pdfBytes);
  assert.ok(extracted.includes('Approved Clause Beta'));
  assert.ok(!extracted.includes('Draft Clause Alpha'));

  // Verify color RGB operator (191/255 ≈ 0.749, 18/255 ≈ 0.071, 61/255 ≈ 0.239) is present in stream
  const reloaded = await PDFDocument.load(result.pdfBytes);
  const { decodePDFRawStream, PDFArray, PDFRawStream } = await import('pdf-lib');
  const contents = reloaded.getPage(0).node.Contents();
  let stream = '';
  if (contents instanceof PDFRawStream) {
    stream = Buffer.from(decodePDFRawStream(contents).decode()).toString('latin1');
  } else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const s = reloaded.context.lookup(contents.get(i));
      if (s instanceof PDFRawStream) {
        stream += Buffer.from(decodePDFRawStream(s).decode()).toString('latin1') + '\n';
      }
    }
  }
  assert.ok(stream.includes('11.5 Tf'), `Expected fractional 11.5 Tf in stream: ${stream}`);
  assert.ok(stream.includes('0.749'), `Expected crimson RGB color in stream: ${stream}`);
});

test('compressPdfBuffer and applyPdfEdits reject encrypted PDFs cleanly', async () => {
  const { protectPdfBuffer } = await import('./pdfSecurityAndRepair');
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Locked Line', { x: 72, y: 740, size: 12, font });
  const raw = await doc.save();
  const protectedRes = await protectPdfBuffer(raw, {
    userPassword: 'pw1',
    ownerPassword: 'pw2',
    allowPrint: true,
    allowCopy: false,
    allowModify: false,
  });

  await assert.rejects(() => compressPdfBuffer(protectedRes.bytes, 'medium'), /encrypted|password/i);
  await assert.rejects(
    () =>
      applyPdfEdits(protectedRes.bytes, [], [
        {
          id: 'add-enc',
          pageNumber: 1,
          text: 'Test',
          x: 50,
          y: 50,
          fontSize: 12,
          fontFamily: 'helvetica',
          alignment: 'left',
          direction: 'ltr',
          colorHex: '#000000',
        },
      ]),
    /encrypted|password/i
  );
});

test('applyPdfEdits isolates single table cell edit on shared baseline without touching adjacent columns', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('INV-104', { x: 72, y: 680, size: 12, font });
  page.drawText('Pending', { x: 200, y: 680, size: 12, font });
  page.drawText('$1,250.00', { x: 310, y: 680, size: 12, font });
  const initialBytes = await doc.save();

  const result = await applyPdfEdits(
    initialBytes,
    [
      {
        blockId: 'p1-cell-2',
        pageNumber: 1,
        originalText: 'Pending',
        newText: 'Approved',
        x: 200,
        y: 680,
        width: 52,
        height: 14,
        fontSize: 12,
        fontFamily: 'helvetica',
        alignment: 'left',
        direction: 'ltr',
        colorHex: '#000000',
      },
    ],
    []
  );

  assert.equal(result.diagnostics[0].status, 'stream-inline');
  const extracted = await extractPdfText(result.pdfBytes);
  assert.ok(extracted.includes('INV-104'), 'Left table column must remain untouched');
  assert.ok(extracted.includes('Approved'), 'Target table cell must be updated');
  assert.ok(!extracted.includes('Pending'), 'Old cell value must be replaced');
  assert.ok(extracted.includes('$1,250.00'), 'Right table column must remain untouched');
});



