import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { buildPassportPhoto, processRasterImage } from './imageProcessor';

async function createSamplePngBuffer(w = 600, h = 600): Promise<Uint8Array> {
  const buf = await sharp({
    create: {
      width: w,
      height: h,
      channels: 4,
      background: { r: 220, g: 38, b: 38, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

test('processRasterImage converts PNG to JPG with background flatten, resizes cleanly, and hits target KB', async () => {
  const pngBytes = await createSamplePngBuffer(800, 600);

  const jpgRes = await processRasterImage(pngBytes, {
    targetFormat: 'jpg',
    quality: 88,
    backgroundColor: '#ffffff',
  });
  assert.equal(jpgRes.extension, 'jpg');
  assert.equal(jpgRes.outputWidth, 800);
  assert.equal(jpgRes.outputHeight, 600);

  const resized = await processRasterImage(pngBytes, {
    targetFormat: 'png',
    width: 400,
    height: 300,
    kernel: 'mitchell',
  });
  assert.equal(resized.outputWidth, 400);
  assert.equal(resized.outputHeight, 300);

  const compressed = await processRasterImage(jpgRes.bytes, {
    targetFormat: 'jpg',
    targetSizeKb: 15,
  });
  assert.ok(compressed.outputSize <= 18 * 1024);
});

test('buildPassportPhoto generates exact DPI dimensions and 8-up 4x6 print sheet', async () => {
  const portrait = await createSamplePngBuffer(900, 1200);
  const res = await buildPassportPhoto(portrait, {
    width: 35,
    height: 45,
    unit: 'mm',
    dpi: 300,
    format: 'jpg',
    backgroundColor: '#ffffff',
    sheet: {
      enabled: true,
      paper: '4x6',
      copies: 8,
      spacingMm: 2,
    },
  });

  assert.equal(res.singlePhoto.outputWidth, 413);
  assert.equal(res.singlePhoto.outputHeight, 531);
  assert.ok(res.printSheet);
  assert.equal(res.printSheet.placedCount, 8);
  assert.equal(res.printSheet.maxCapacity, 8);
});
