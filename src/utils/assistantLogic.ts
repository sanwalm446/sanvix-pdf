import type {
  AppSettings,
  EditableTextBlock,
  EditorFontFamily,
  ExistingTextEdit,
} from '../types/pdf';
import { containsUrduOrArabic, normalizeArabicPresentationForms } from './pdfLogic';

export interface TextMatchResult {
  block: EditableTextBlock;
  matchedSlice: string;
  updatedLineText: string;
}

export interface TextEditEvaluation {
  status: 'ready' | 'ambiguous' | 'not_found';
  matches: TextMatchResult[];
  edits: ExistingTextEdit[];
  clarificationQuestion?: string;
}

export interface CaptionChunk {
  text: string;
  cumulativeText: string;
  startRatio: number;
  endRatio: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeQueryText(input: string): string {
  return normalizeArabicPresentationForms(input).replace(/\s+/g, ' ').trim();
}

/**
 * Finds text blocks matching a search phrase (supporting Urdu NFKC normalization and English case-insensitive matching)
 * and computes in-line replacement text preserving surrounding tokens on that line.
 */
export function findMatchingTextBlocks(
  blocks: EditableTextBlock[],
  searchText: string,
  replacementText: string,
  pageNumber?: number
): TextMatchResult[] {
  const query = normalizeQueryText(searchText);
  if (!query) return [];

  const isUrduQuery = containsUrduOrArabic(query);
  const regex = new RegExp(escapeRegExp(query), isUrduQuery ? 'g' : 'gi');
  const results: TextMatchResult[] = [];

  for (const blk of blocks) {
    if (pageNumber && blk.pageNumber !== pageNumber) continue;
    const normalizedBlock = normalizeQueryText(blk.originalText);
    const match = normalizedBlock.match(regex);
    if (!match || match.length === 0) continue;

    const updatedLineText = normalizedBlock.replace(regex, replacementText).replace(/\s{2,}/g, ' ').trim();
    results.push({
      block: blk,
      matchedSlice: match[0],
      updatedLineText,
    });
  }

  return results;
}

/**
 * Resolves natural-language text replacement instructions against active document blocks,
 * requesting clarification if multiple occurrences exist and user did not specify which one or "all".
 */
export function evaluateTextEditPlan(
  blocks: EditableTextBlock[],
  instruction: {
    searchText: string;
    replacementText: string;
    applyToAllMatches?: boolean;
    targetBlockIds?: string[];
    pageNumber?: number;
  },
  settings: Pick<AppSettings, 'urduFont'>
): TextEditEvaluation {
  const allMatches = findMatchingTextBlocks(
    blocks,
    instruction.searchText,
    instruction.replacementText,
    instruction.pageNumber
  );

  if (allMatches.length === 0) {
    return {
      status: 'not_found',
      matches: [],
      edits: [],
      clarificationQuestion: `Could not find "${instruction.searchText}" in the active PDF text. Please check the exact spelling or run OCR if this is a scanned PDF.`,
    };
  }

  let selectedMatches = allMatches;
  if (instruction.targetBlockIds && instruction.targetBlockIds.length > 0) {
    const idSet = new Set(instruction.targetBlockIds);
    const filtered = allMatches.filter((m) => idSet.has(m.block.id));
    if (filtered.length > 0) {
      selectedMatches = filtered;
    }
  } else if (allMatches.length > 1 && !instruction.applyToAllMatches) {
    const previewList = allMatches
      .slice(0, 4)
      .map((m, idx) => `${idx + 1}. Page ${m.block.pageNumber}: "${m.block.originalText}"`)
      .join(' | ');
    return {
      status: 'ambiguous',
      matches: allMatches,
      edits: [],
      clarificationQuestion: `"${instruction.searchText}" appears ${allMatches.length} times (${previewList}). Should I replace all occurrences, or tell me which page/occurrence to update?`,
    };
  }

  const edits: ExistingTextEdit[] = selectedMatches.map((m) => {
    const isUrdu = containsUrduOrArabic(m.updatedLineText) || m.block.dir === 'rtl';
    const fontFamily: EditorFontFamily = isUrdu ? settings.urduFont : 'helvetica';
    return {
      blockId: m.block.id,
      pageNumber: m.block.pageNumber,
      originalText: m.block.originalText,
      newText: m.updatedLineText,
      x: m.block.x,
      y: m.block.y,
      width: m.block.width,
      height: m.block.height,
      fontSize: m.block.fontSize,
      fontFamily,
      alignment: isUrdu ? 'right' : 'left',
      direction: isUrdu ? 'rtl' : 'ltr',
      colorHex: '#0f172a',
      isOcr: m.block.isOcr,
    };
  });

  return {
    status: 'ready',
    matches: selectedMatches,
    edits,
  };
}

/**
 * Builds proportional word-by-word caption timings so live spoken captions track audio playback cleanly.
 */
export function buildCaptionTimeline(text: string): CaptionChunk[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const weights = words.map((w) => Math.max(2, w.length + 1));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const chunks: CaptionChunk[] = [];
  let accWeight = 0;
  let running = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    running = running ? `${running} ${word}` : word;
    const startRatio = accWeight / totalWeight;
    accWeight += weights[i];
    const endRatio = accWeight / totalWeight;
    chunks.push({
      text: word,
      cumulativeText: running,
      startRatio,
      endRatio,
    });
  }

  return chunks;
}

export function getCaptionAtProgress(chunks: CaptionChunk[], ratio: number): string {
  if (chunks.length === 0) return '';
  if (ratio <= 0) return chunks[0].text;
  if (ratio >= 1) return chunks[chunks.length - 1].cumulativeText;
  for (let i = 0; i < chunks.length; i++) {
    if (ratio <= chunks[i].endRatio) {
      return chunks[i].cumulativeText;
    }
  }
  return chunks[chunks.length - 1].cumulativeText;
}

