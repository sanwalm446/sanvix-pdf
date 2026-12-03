import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFileSize,
  parsePageRanges,
  containsUrduOrArabic,
  detectTextDirection,
  getVisualBidiSegments,
  groupPdfTextItemsIntoLines,
  replaceAllOccurrences,
  validatePageSelection,
} from './pdfLogic';

test('formatFileSize formats bytes, KB, and MB cleanly', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(1048576), '1.00 MB');
});

test('parsePageRanges parses single pages, ranges, and rejects invalid input', () => {
  const res = parsePageRanges('1-3, 5, 7-8', 10);
  assert.equal(res.error, undefined);
  assert.deepEqual(res.pages, [1, 2, 3, 5, 7, 8]);
  assert.deepEqual(res.groups, [[1, 2, 3], [5], [7, 8]]);

  const badRange = parsePageRanges('5-2', 10);
  assert.ok(badRange.error);

  const outOfBounds = parsePageRanges('1-12', 10);
  assert.ok(outOfBounds.error);
});

test('Urdu detection and BiDi visual segment ordering works for mixed Urdu and English', () => {
  assert.equal(containsUrduOrArabic('Hello World'), false);
  assert.equal(containsUrduOrArabic('سلام پاکستان'), true);
  assert.equal(detectTextDirection('سلام World'), 'rtl');
  assert.equal(detectTextDirection('Hello سلام'), 'ltr');

  const mixed = getVisualBidiSegments('سلام Sanvix دنیا', 'rtl');
  assert.ok(mixed.length >= 3);
  // In visual left-to-right order for an RTL line, trailing Urdu word comes leftmost
  assert.equal(mixed[0].text.trim(), 'دنیا');
  assert.equal(mixed[1].text.trim(), 'Sanvix');
  assert.equal(mixed[2].text.trim(), 'سلام');
});

test('groupPdfTextItemsIntoLines groups same-row words and separates distinct columns', () => {
  const blocks = groupPdfTextItemsIntoLines(
    [
      { str: 'Invoice', x: 72, y: 700, width: 45, height: 14, fontSize: 14, fontName: 'F1', dir: 'ltr' },
      { str: 'Summary', x: 122, y: 700, width: 55, height: 14, fontSize: 14, fontName: 'F1', dir: 'ltr' },
      { str: '$250.00', x: 420, y: 700, width: 50, height: 14, fontSize: 14, fontName: 'F1', dir: 'ltr' },
      { str: 'سلام', x: 380, y: 660, width: 40, height: 16, fontSize: 16, fontName: 'F2', dir: 'rtl' },
    ],
    1
  );

  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].originalText, 'Invoice Summary');
  assert.equal(blocks[0].dir, 'ltr');
  assert.equal(blocks[1].originalText, '$250.00');
  assert.equal(blocks[2].originalText, 'سلام');
  assert.equal(blocks[2].dir, 'rtl');
});

test('groupPdfTextItemsIntoLines strips FEFF visual markers and orders RTL chunks logically', () => {
  const blocks = groupPdfTextItemsIntoLines(
    [
      { str: '\uFEFF\uFEFF', x: 300, y: 700, width: 60, height: 16, fontSize: 16, fontName: 'FVisual', dir: 'ltr' },
      { str: 'پاکستان', x: 310, y: 700, width: 45, height: 16, fontSize: 16, fontName: 'FLogical', dir: 'rtl', colorHex: '#bf123d', fontFamilyHint: 'times', bold: true },
      { str: 'سلام', x: 365, y: 700, width: 35, height: 16, fontSize: 16, fontName: 'FLogical', dir: 'rtl' },
    ],
    1
  );

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].originalText, 'سلام پاکستان');
  assert.equal(blocks[0].dir, 'rtl');
  assert.equal(blocks[0].colorHex, '#bf123d');
  assert.equal(blocks[0].fontFamilyHint, 'times');
  assert.equal(blocks[0].bold, true);
});

test('replaceAllOccurrences supports case-insensitive and case-sensitive replacement', () => {
  assert.deepEqual(replaceAllOccurrences('Draft 1 and draft 2', 'draft', 'Final', false), {
    text: 'Final 1 and Final 2',
    count: 2,
  });
  assert.deepEqual(replaceAllOccurrences('Draft 1 and draft 2', 'draft', 'Final', true), {
    text: 'Draft 1 and Final 2',
    count: 1,
  });
  assert.deepEqual(replaceAllOccurrences('Hello $100', '$100', '$200', false), {
    text: 'Hello $200',
    count: 1,
  });
});

test('validatePageSelection verifies bounds and non-empty selection', () => {
  assert.equal(validatePageSelection([1, 3], 5).valid, true);
  assert.equal(validatePageSelection([], 5).valid, false);
  assert.equal(validatePageSelection([6], 5).valid, false);
});

test('groupPdfTextItemsIntoLines deduplicates overlapping faux-bold runs and attaches word spans', () => {
  const blocks = groupPdfTextItemsIntoLines(
    [
      { str: 'Annual', x: 72, y: 700, vx: 72, vy: 126, vWidth: 42, vHeight: 14, width: 42, height: 14, fontSize: 14, fontName: 'F1', dir: 'ltr' },
      { str: 'Annual', x: 72.3, y: 700.1, vx: 72.3, vy: 126, vWidth: 42, vHeight: 14, width: 42, height: 14, fontSize: 14, fontName: 'F1', dir: 'ltr' },
      { str: 'Report', x: 120, y: 700, vx: 120, vy: 126, vWidth: 44, vHeight: 14, width: 44, height: 14, fontSize: 14, fontName: 'F1', dir: 'ltr' },
      { str: '2026-12-03', x: 260, y: 700, vx: 260, vy: 126, vWidth: 68, vHeight: 14, width: 68, height: 14, fontSize: 14, fontName: 'F1', dir: 'ltr' },
    ],
    1
  );

  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].originalText, 'Annual Report');
  assert.ok(blocks[0].words && blocks[0].words.length === 2);
  assert.equal(blocks[0].words[0].text, 'Annual');
  assert.equal(blocks[0].words[1].text, 'Report');
  assert.equal(blocks[1].originalText, '2026-12-03');
});


