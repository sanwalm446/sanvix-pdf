import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPdfPage,
  findWordSpanAtViewportPoint,
  inspectTextLayerHealth,
  mergeNativeAndOcrBlocks,
  normalizeOcrRecognizedText,
  parseTesseractBlocksToEditableBlocks,
  replaceWordSpanInLineText,
} from './ocrEngineLogic';
import type { EditableTextBlock } from '../types/pdf';

test('inspectTextLayerHealth detects corrupted Jameel Noori Nastaleeq and PUA glyph streams', () => {
  const corruptReport = inspectTextLayerHealth([
    { str: '\uE001\uE002\uE010\uFFFD', fontName: 'g_d0_f1', fontObjName: 'JameelNooriNastaleeq' },
    { str: '~!@#$%^', fontName: 'g_d0_f1', fontObjName: 'JameelNooriNastaleeq' },
  ]);
  assert.equal(corruptReport.hasCorruptedEncoding, true);
  assert.equal(corruptReport.hasValidTextLayer, false);

  const validReport = inspectTextLayerHealth([
    { str: 'Invoice Summary 2026-12-03', fontName: 'F1', fontObjName: 'Helvetica-Bold' },
    { str: 'اردو دستاویز مکمل', fontName: 'F2', fontObjName: 'NotoNastaliqUrdu' },
  ]);
  assert.equal(validReport.hasCorruptedEncoding, false);
  assert.equal(validReport.hasValidTextLayer, true);
});

test('classifyPdfPage classifies searchable, scanned, hybrid, corrupt-font, and empty pages accurately', () => {
  const validText = inspectTextLayerHealth([{ str: 'Quarterly Report 2026', fontName: 'F1' }]);
  const emptyText = inspectTextLayerHealth([]);
  const corruptText = inspectTextLayerHealth([{ str: '\uE004\uE005\uE006', fontName: 'F3' }]);

  assert.equal(
    classifyPdfPage({ pageNumber: 1, textHealth: validText, imageCount: 0, imageCoverageRatio: 0 }).kind,
    'searchable-text'
  );
  assert.equal(
    classifyPdfPage({ pageNumber: 1, textHealth: emptyText, imageCount: 1, imageCoverageRatio: 0.92 }).kind,
    'scanned-image'
  );
  assert.equal(
    classifyPdfPage({ pageNumber: 1, textHealth: validText, imageCount: 1, imageCoverageRatio: 0.45 }).kind,
    'hybrid'
  );
  assert.equal(
    classifyPdfPage({ pageNumber: 1, textHealth: corruptText, imageCount: 1, imageCoverageRatio: 0.1 }).kind,
    'embedded-fonts-corrupt'
  );
  assert.equal(
    classifyPdfPage({ pageNumber: 1, textHealth: emptyText, imageCount: 0, imageCoverageRatio: 0 }).kind,
    'empty'
  );
});

test('normalizeOcrRecognizedText canonicalizes Urdu Kaf/Yeh and preserves ZWNJ', () => {
  const raw = '\u0643\u062a\u0627\u0628\u200c\u062e\u0627\u0646\u0647 \u067e\u0627\u0643\u0633\u062a\u0627\u0646\u064a';
  const normalized = normalizeOcrRecognizedText(raw, 'eng+urd');
  assert.ok(normalized.includes('\u200C'), 'ZWNJ must be preserved');
  assert.ok(normalized.includes('\u06A9'), 'Arabic Kaf normalized to Urdu Keheh');
  assert.ok(normalized.includes('\u06CC'), 'Arabic Yeh normalized to Urdu Farsi Yeh');
});

test('parseTesseractBlocksToEditableBlocks separates table columns, filters noise, preserves mixed Urdu+English+Date order, and flags low confidence', () => {
  const blocks = parseTesseractBlocksToEditableBlocks({
    pageNumber: 1,
    pdfWidth: 595,
    pdfHeight: 842,
    canvasWidth: 1190,
    canvasHeight: 1684,
    languages: 'eng+urd',
    blocks: [
      {
        paragraphs: [
          {
            is_ltr: true,
            lines: [
              {
                text: '| INV-2026-09 2026-12-03 $1,450.00',
                confidence: 92,
                bbox: { x0: 80, y0: 200, x1: 980, y1: 230 },
                baseline: { x0: 80, y0: 224, x1: 980, y1: 224 },
                words: [
                  { text: '|', confidence: 41, bbox: { x0: 82, y0: 196, x1: 86, y1: 234 } },
                  { text: 'INV-2026-09', confidence: 94, bbox: { x0: 100, y0: 200, x1: 250, y1: 228 } },
                  { text: '2026-12-03', confidence: 95, bbox: { x0: 420, y0: 200, x1: 560, y1: 228 } },
                  { text: '$1,450.00', confidence: 91, bbox: { x0: 760, y0: 200, x1: 910, y1: 228 } },
                ],
              },
            ],
          },
          {
            is_ltr: false,
            lines: [
              {
                text: 'مکمل Report 2026-12-03 تاریخ',
                confidence: 88,
                bbox: { x0: 180, y0: 300, x1: 820, y1: 336 },
                words: [
                  // Visually left-to-right on canvas (x0 ascending) for RTL Urdu + embedded LTR run
                  { text: 'مکمل', confidence: 89, bbox: { x0: 200, y0: 302, x1: 290, y1: 334 } },
                  { text: 'Report', confidence: 93, bbox: { x0: 310, y0: 302, x1: 400, y1: 334 } },
                  { text: '2026-12-03', confidence: 94, bbox: { x0: 415, y0: 302, x1: 560, y1: 334 } },
                  { text: 'x', confidence: 42, bbox: { x0: 570, y0: 308, x1: 582, y1: 330 } },
                  { text: 'تاریخ:', confidence: 87, bbox: { x0: 600, y0: 302, x1: 710, y1: 334 } },
                ],
              },
              {
                text: 'blurry scan',
                confidence: 48,
                bbox: { x0: 100, y0: 420, x1: 260, y1: 446 },
                words: [
                  { text: 'blurry', confidence: 45, bbox: { x0: 100, y0: 420, x1: 170, y1: 446 } },
                  { text: 'scan', confidence: 51, bbox: { x0: 180, y0: 420, x1: 260, y1: 446 } },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  // Table row split into 3 columns and border '|' dropped
  assert.equal(blocks[0].originalText, 'INV-2026-09');
  assert.equal(blocks[1].originalText, '2026-12-03');
  assert.equal(blocks[2].originalText, '$1,450.00');

  // Mixed Urdu+English+Date keeps RTL reading order with LTR internal order for "Report 2026-12-03" and drops stray 'x'
  const mixed = blocks[3];
  assert.equal(mixed.dir, 'rtl');
  assert.equal(mixed.originalText, 'تاریخ: Report 2026-12-03 مکمل');
  assert.equal(mixed.lowConfidence, false);

  // Low-confidence block is flagged cleanly
  const blurry = blocks[4];
  assert.equal(blurry.originalText, 'blurry scan');
  assert.equal(blurry.lowConfidence, true);
});

test('mergeNativeAndOcrBlocks preserves native text and discards overlapping OCR duplicates', () => {
  const nativeBlocks: EditableTextBlock[] = [
    {
      id: 'p1-b1',
      pageNumber: 1,
      originalText: 'Official Header Title',
      x: 50,
      y: 750,
      width: 180,
      height: 18,
      vx: 50,
      vy: 74,
      vWidth: 180,
      vHeight: 18,
      fontSize: 16,
      fontName: 'Helvetica',
      dir: 'ltr',
    },
  ];
  const ocrBlocks: EditableTextBlock[] = [
    {
      id: 'p1-ocr-1',
      pageNumber: 1,
      originalText: 'Official Header Title',
      x: 52,
      y: 749,
      width: 178,
      height: 18,
      vx: 52,
      vy: 75,
      vWidth: 178,
      vHeight: 18,
      fontSize: 16,
      fontName: 'Helvetica',
      dir: 'ltr',
      isOcr: true,
    },
    {
      id: 'p1-ocr-2',
      pageNumber: 1,
      originalText: 'Scanned Stamp Signature',
      x: 60,
      y: 260,
      width: 190,
      height: 16,
      vx: 60,
      vy: 566,
      vWidth: 190,
      vHeight: 16,
      fontSize: 14,
      fontName: 'Helvetica',
      dir: 'ltr',
      isOcr: true,
    },
  ];

  const merged = mergeNativeAndOcrBlocks(nativeBlocks, ocrBlocks, 842);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'p1-b1');
  assert.equal(merged[1].id, 'p1-ocr-2');
});

test('findWordSpanAtViewportPoint and replaceWordSpanInLineText target exact single words cleanly', () => {
  const lineBlock: EditableTextBlock = {
    id: 'p1-b1',
    pageNumber: 1,
    originalText: 'Contract Status: Draft Only',
    x: 60,
    y: 700,
    width: 240,
    height: 14,
    vx: 60,
    vy: 128,
    vWidth: 240,
    vHeight: 14,
    fontSize: 12,
    fontName: 'Helvetica',
    dir: 'ltr',
    words: [
      { id: 'w1', text: 'Contract', x: 60, y: 700, width: 55, height: 14, vx: 60, vy: 128, vWidth: 55, vHeight: 14, startOffset: 0, endOffset: 8 },
      { id: 'w2', text: 'Status:', x: 120, y: 700, width: 45, height: 14, vx: 120, vy: 128, vWidth: 45, vHeight: 14, startOffset: 9, endOffset: 16 },
      { id: 'w3', text: 'Draft', x: 170, y: 700, width: 35, height: 14, vx: 170, vy: 128, vWidth: 35, vHeight: 14, startOffset: 17, endOffset: 22 },
      { id: 'w4', text: 'Only', x: 210, y: 700, width: 32, height: 14, vx: 210, vy: 128, vWidth: 32, vHeight: 14, startOffset: 23, endOffset: 27 },
    ],
  };

  const clicked = findWordSpanAtViewportPoint(lineBlock, 185, 134);
  assert.ok(clicked);
  assert.equal(clicked.text, 'Draft');

  const updated = replaceWordSpanInLineText(lineBlock.originalText, clicked, 'Approved');
  assert.equal(updated, 'Contract Status: Approved Only');
});
