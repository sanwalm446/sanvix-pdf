import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCaptionTimeline,
  evaluateTextEditPlan,
  findMatchingTextBlocks,
  getCaptionAtProgress,
} from './assistantLogic';
import type { EditableTextBlock } from '../types/pdf';

const SAMPLE_BLOCKS: EditableTextBlock[] = [
  {
    id: 'p1-b1',
    pageNumber: 1,
    originalText: 'Candidate Name: Muhammad Samil',
    x: 60,
    y: 720,
    width: 240,
    height: 16,
    fontSize: 13,
    fontName: 'Helvetica',
    dir: 'ltr',
  },
  {
    id: 'p2-b1',
    pageNumber: 2,
    originalText: 'Signed by Muhammad Samil on 2026-11-01',
    x: 60,
    y: 410,
    width: 280,
    height: 14,
    fontSize: 12,
    fontName: 'Helvetica',
    dir: 'ltr',
  },
  {
    id: 'p2-b2',
    pageNumber: 2,
    originalText: 'نام: محمد سامل — لاہور',
    x: 300,
    y: 360,
    width: 180,
    height: 18,
    fontSize: 14,
    fontName: 'NotoNastaliqUrdu',
    dir: 'rtl',
  },
];

test('findMatchingTextBlocks preserves surrounding text on replacement', () => {
  const matches = findMatchingTextBlocks(SAMPLE_BLOCKS, 'Muhammad Samil', 'Muhammad Anan', 1);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].updatedLineText, 'Candidate Name: Muhammad Anan');
});

test('evaluateTextEditPlan flags ambiguous multiple occurrences when applyToAllMatches is false', () => {
  const evalRes = evaluateTextEditPlan(
    SAMPLE_BLOCKS,
    { searchText: 'Muhammad Samil', replacementText: 'Muhammad Anan' },
    { urduFont: 'jameel-noori-nastaleeq' }
  );
  assert.equal(evalRes.status, 'ambiguous');
  assert.equal(evalRes.matches.length, 2);
  assert.equal(evalRes.edits.length, 0);
  assert.match(evalRes.clarificationQuestion || '', /2 times/);
});

test('evaluateTextEditPlan builds all edits when applyToAllMatches is true and supports Urdu RTL', () => {
  const evalAll = evaluateTextEditPlan(
    SAMPLE_BLOCKS,
    { searchText: 'Muhammad Samil', replacementText: 'Muhammad Anan', applyToAllMatches: true },
    { urduFont: 'jameel-noori-nastaleeq' }
  );
  assert.equal(evalAll.status, 'ready');
  assert.equal(evalAll.edits.length, 2);
  assert.equal(evalAll.edits[1].newText, 'Signed by Muhammad Anan on 2026-11-01');

  const evalUrdu = evaluateTextEditPlan(
    SAMPLE_BLOCKS,
    { searchText: 'محمد سامل', replacementText: 'محمد عنان' },
    { urduFont: 'jameel-noori-nastaleeq' }
  );
  assert.equal(evalUrdu.status, 'ready');
  assert.equal(evalUrdu.edits.length, 1);
  assert.equal(evalUrdu.edits[0].direction, 'rtl');
  assert.equal(evalUrdu.edits[0].newText, 'نام: محمد عنان — لاہور');
});

test('buildCaptionTimeline and getCaptionAtProgress progress smoothly across speech ratio', () => {
  const chunks = buildCaptionTimeline('Splitting pages one to three now');
  assert.equal(chunks.length, 6);
  assert.equal(getCaptionAtProgress(chunks, 0), 'Splitting');
  assert.equal(getCaptionAtProgress(chunks, 1), 'Splitting pages one to three now');
});
