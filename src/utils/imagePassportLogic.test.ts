import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAspectLockedDimensions,
  calculateSizeReductionPercent,
  clampCropRect,
  computeCenteredAspectCrop,
  computePassportSheetLayout,
  passportSizeToPixels,
} from './imagePassportLogic';

test('passportSizeToPixels converts Pakistan/UK 35x45mm and US 2x2in accurately at 300 DPI', () => {
  const pk = passportSizeToPixels(35, 45, 'mm', 300);
  assert.equal(pk.widthPx, 413);
  assert.equal(pk.heightPx, 531);

  const us = passportSizeToPixels(2, 2, 'in', 300);
  assert.equal(us.widthPx, 600);
  assert.equal(us.heightPx, 600);
});

test('computeCenteredAspectCrop and clampCropRect stay strictly inside image bounds', () => {
  const crop = computeCenteredAspectCrop(1200, 900, 35 / 45, 1.5);
  assert.equal(crop.height, 600);
  assert.equal(crop.width, 467);
  assert.ok(crop.left >= 0 && crop.left + crop.width <= 1200);
  assert.ok(crop.top >= 0 && crop.top + crop.height <= 900);

  const clamped = clampCropRect({ left: -20, top: 800, width: 300, height: 300 }, 1000, 900);
  assert.equal(clamped.left, 0);
  assert.equal(clamped.top, 600);
});

test('computePassportSheetLayout fits standard copies cleanly on 4x6 and A4 sheets', () => {
  const layout = computePassportSheetLayout({
    paper: '4x6',
    photoWidthMm: 35,
    photoHeightMm: 45,
    dpi: 300,
    spacingMm: 2,
    requestedCopies: 8,
  });
  assert.equal(layout.maxCapacity, 8);
  assert.equal(layout.placedCount, 8);
  assert.equal(layout.positions.length, 8);
  for (const pos of layout.positions) {
    assert.ok(pos.x >= 0 && pos.x + layout.photoWidthPx <= layout.sheetWidthPx);
    assert.ok(pos.y >= 0 && pos.y + layout.photoHeightPx <= layout.sheetHeightPx);
  }

  const a4 = computePassportSheetLayout({
    paper: 'a4',
    photoWidthMm: 35,
    photoHeightMm: 45,
    dpi: 300,
    spacingMm: 3,
    requestedCopies: 24,
  });
  assert.ok(a4.maxCapacity >= 20);
  assert.equal(a4.placedCount, Math.min(24, a4.maxCapacity));
});

test('calculateAspectLockedDimensions and calculateSizeReductionPercent compute exact resize math', () => {
  const byWidth = calculateAspectLockedDimensions({
    origWidth: 2000,
    origHeight: 1000,
    changedAxis: 'width',
    value: 500,
    lockAspect: true,
    otherDimension: 1000,
  });
  assert.deepEqual(byWidth, { width: 500, height: 250 });

  const byPct = calculateAspectLockedDimensions({
    origWidth: 800,
    origHeight: 600,
    changedAxis: 'percent',
    value: 150,
    lockAspect: true,
    otherDimension: 600,
  });
  assert.deepEqual(byPct, { width: 1200, height: 900 });

  assert.equal(calculateSizeReductionPercent(1000, 350), 65);
});
