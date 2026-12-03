import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { pdfBufferToPptx, pptxBufferToPdf } from './pptxConverter';

test('pdfBufferToPptx and pptxBufferToPdf convert round-trip editable slides cleanly', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([960, 540]);
  page.drawText('Sanvix Presentation Deck', { x: 60, y: 460, size: 22, font });
  page.drawText('Quarterly Summary 2026', { x: 60, y: 410, size: 14, font });

  const pdfBytes = await doc.save();

  const pptxRes = await pdfBufferToPptx(pdfBytes, 'editable');
  assert.equal(pptxRes.stats.slides, 1);
  assert.ok(pptxRes.stats.textBoxes >= 2);
  assert.ok(pptxRes.pptxBytes.length > 1000);

  const backToPdf = await pptxBufferToPdf(pptxRes.pptxBytes);
  assert.equal(backToPdf.stats.slides, 1);
  assert.ok(backToPdf.stats.textBoxesRendered >= 1);

  const loaded = await PDFDocument.load(backToPdf.pdfBytes);
  assert.equal(loaded.getPageCount(), 1);

  // Legacy .ppt magic bytes should return explicit limitation explanation
  await assert.rejects(
    () => pptxBufferToPdf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0x00])),
    /Legacy binary \.ppt/
  );
});

test('pptxBufferToPdf renders auto-height (cy=0) text boxes from PptxGenJS presentations', async () => {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  const s1 = pptx.addSlide();
  s1.addText('Auto Height Slide Title', { x: 1, y: 1, fontSize: 24, bold: true });
  const raw = new Uint8Array((await pptx.write({ outputType: 'nodebuffer' })) as Buffer);
  const res = await pptxBufferToPdf(raw);
  assert.equal(res.stats.slides, 1);
  assert.ok(res.stats.textBoxesRendered >= 1);
  assert.ok(res.pdfBytes.length > 5000);
});

