import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {
  convertToPdfABuffer,
  protectPdfBuffer,
  redactPdfRegions,
  repairPdfBuffer,
  unlockPdfBuffer,
} from './pdfSecurityAndRepair';
import { convertHtmlToPdfBuffer, sanitizeHtmlForPdf } from './htmlToPdfConverter';

const require = createRequire(import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await loadingTask.promise;
  let full = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const tc = await p.getTextContent();
    full += tc.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n';
  }
  await loadingTask.destroy();
  return full;
}

async function makeSamplePdf(lines: string[], useObjectStreams = true): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const page = doc.addPage([595, 842]);
  const fontBytes = fs.readFileSync('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
  const font = await doc.embedFont(fontBytes);
  lines.forEach((line, idx) => {
    page.drawText(line, { x: 60, y: 740 - idx * 36, size: 15, font });
  });
  return await doc.save({ useObjectStreams });
}

test('repairPdfBuffer recovers pages from broken XRef offset and missing %%EOF', async () => {
  const validBytes = await makeSamplePdf(['Recovered Page Content'], false);
  const rawStr = Buffer.from(validBytes).toString('latin1');
  const damaged = new Uint8Array(
    Buffer.from(
      rawStr.replace(/%%EOF\s*$/, '').replace(/startxref\s+\d+/, 'startxref 999999'),
      'latin1'
    )
  );

  const repaired = await repairPdfBuffer(damaged);
  assert.equal(repaired.engine, 'ghostscript');
  assert.equal(repaired.pageCount, 1);
  const txt = await extractPdfText(repaired.bytes);
  assert.ok(txt.includes('Recovered Page Content'));
});

test('convertToPdfABuffer produces compliant PDF/A-2b with XMP and sRGB OutputIntents', async () => {
  const src = await makeSamplePdf(['Archival Document Record']);
  const result = await convertToPdfABuffer(src, '2b', 'Sanvix Archival Test');
  assert.equal(result.valid, true, JSON.stringify(result.checks));
  assert.equal(result.pageCount, 1);
  assert.ok(result.checks.every((c) => c.passed));
});

test('protectPdfBuffer encrypts PDF and unlockPdfBuffer requires correct password', async () => {
  const src = await makeSamplePdf(['Confidential Contract']);
  const protectedRes = await protectPdfBuffer(src, {
    userPassword: 'open123',
    ownerPassword: 'owner456',
    allowPrint: true,
    allowCopy: false,
    allowModify: false,
  });

  const loaded = await PDFDocument.load(protectedRes.bytes, { ignoreEncryption: true });
  assert.equal(loaded.isEncrypted, true);

  await assert.rejects(
    () => unlockPdfBuffer(protectedRes.bytes, 'wrong-pass', true),
    /Incorrect PDF password/i
  );

  await assert.rejects(
    () => unlockPdfBuffer(protectedRes.bytes, 'open123', false),
    /Authorization confirmation/i
  );

  const unlockedRes = await unlockPdfBuffer(protectedRes.bytes, 'open123', true);
  assert.equal(unlockedRes.hadEncryption, true);
  const unlockedDoc = await PDFDocument.load(unlockedRes.bytes, { ignoreEncryption: false });
  assert.equal(unlockedDoc.isEncrypted, false);
  const txt = await extractPdfText(unlockedRes.bytes);
  assert.ok(txt.includes('Confidential Contract'));
});

test('redactPdfRegions permanently removes redacted text operators while keeping unredacted text', async () => {
  // Line 0: y=740 -> "PUBLIC TITLE KEEP"
  // Line 1: y=704 -> "SECRET_SSN_999_00_1111"
  const src = await makeSamplePdf(['PUBLIC TITLE KEEP', 'SECRET_SSN_999_00_1111']);
  const res = await redactPdfRegions(src, [
    { pageNumber: 1, x: 50, y: 695, width: 260, height: 28 },
  ]);

  assert.equal(res.regionsApplied, 1);
  assert.ok(res.operatorsRemoved >= 1);

  const extracted = await extractPdfText(res.bytes);
  assert.ok(extracted.includes('PUBLIC TITLE KEEP'));
  assert.equal(extracted.includes('SECRET_SSN_999_00_1111'), false);
});

test('sanitizeHtmlForPdf blocks SSRF/scripts and convertHtmlToPdfBuffer renders valid PDF', async () => {
  const dirty = `
    <h1>Invoice Report</h1>
    <script>alert("xss")</script>
    <img src="http://127.0.0.1:3000/secret" />
    <iframe src="http://169.254.169.254/latest"></iframe>
    <p onclick="evil()">Customer: Sanwal</p>
  `;
  const { sanitizedHtml, strippedCount } = sanitizeHtmlForPdf(dirty);
  assert.ok(strippedCount >= 4);
  assert.equal(sanitizedHtml.includes('<script'), false);
  assert.equal(sanitizedHtml.includes('169.254.169.254'), false);
  assert.equal(sanitizedHtml.includes('127.0.0.1'), false);
  assert.equal(sanitizedHtml.includes('onclick'), false);

  const pdfRes = await convertHtmlToPdfBuffer(dirty, {
    paperSize: 'a4',
    orientation: 'portrait',
    marginMm: 12,
  });
  assert.equal(pdfRes.pageCount, 1);
  assert.ok(pdfRes.strippedDangerousElements >= 4);
  const txt = await extractPdfText(pdfRes.bytes);
  assert.ok(txt.includes('Invoice Report'));
  assert.ok(txt.includes('Customer: Sanwal'));
});

test('repairPdfBuffer, convertToPdfABuffer, protectPdfBuffer, and redactPdfRegions reject encrypted PDFs cleanly', async () => {
  const src = await makeSamplePdf(['Protected Payload']);
  const encrypted = await protectPdfBuffer(src, {
    userPassword: 'secret',
    ownerPassword: 'owner',
    allowPrint: true,
    allowCopy: false,
    allowModify: false,
  });

  await assert.rejects(() => repairPdfBuffer(encrypted.bytes), /encrypted|password/i);
  await assert.rejects(() => convertToPdfABuffer(encrypted.bytes, '2b', 'Test'), /encrypted|password/i);
  await assert.rejects(
    () =>
      protectPdfBuffer(encrypted.bytes, {
        userPassword: 'new',
        ownerPassword: 'new',
        allowPrint: true,
        allowCopy: true,
        allowModify: true,
      }),
    /already password-protected|Unlock PDF/i
  );
  await assert.rejects(
    () => redactPdfRegions(encrypted.bytes, [{ pageNumber: 1, x: 10, y: 10, width: 50, height: 20 }]),
    /encrypted|password/i
  );
});

