import bidiFactory from 'bidi-js';
import type {
  EditableTextBlock,
  EditableWordSpan,
  RawPdfTextItem,
} from '../types/pdf';

const bidi = bidiFactory();

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

/**
 * Parses human page range expressions such as "1-3, 5, 7-9" into sorted unique 1-indexed page numbers.
 */
export function parsePageRanges(
  rangeStr: string,
  totalPages: number
): { pages: number[]; groups: number[][]; error?: string } {
  const cleaned = rangeStr.trim();
  if (!cleaned) {
    return { pages: [], groups: [], error: 'Please enter at least one page number or range.' };
  }
  if (totalPages < 1) {
    return { pages: [], groups: [], error: 'Document has no pages.' };
  }

  const tokens = cleaned.split(',').map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) {
    return { pages: [], groups: [], error: 'Please enter valid page numbers.' };
  }

  const uniquePages = new Set<number>();
  const groups: number[][] = [];

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const page = Number(token);
      if (page < 1 || page > totalPages) {
        return {
          pages: [],
          groups: [],
          error: `Page ${page} is out of range (1–${totalPages}).`,
        };
      }
      uniquePages.add(page);
      groups.push([page]);
    } else {
      const match = token.match(/^(\d+)\s*-\s*(\d+)$/);
      if (!match) {
        return {
          pages: [],
          groups: [],
          error: `Invalid range syntax "${token}". Use formats like "1-3, 5".`,
        };
      }
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        return {
          pages: [],
          groups: [],
          error: `Range "${token}" exceeds document bounds (1–${totalPages}).`,
        };
      }
      if (start > end) {
        return {
          pages: [],
          groups: [],
          error: `Range "${token}" has start page greater than end page.`,
        };
      }
      const group: number[] = [];
      for (let p = start; p <= end; p++) {
        uniquePages.add(p);
        group.push(p);
      }
      groups.push(group);
    }
  }

  return {
    pages: Array.from(uniquePages).sort((a, b) => a - b),
    groups,
  };
}

/**
 * Checks whether text contains Arabic/Urdu Unicode characters.
 */
export function containsUrduOrArabic(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

/**
 * Normalizes Arabic Presentation Forms (often stored in legacy PDFs) to canonical Urdu/Arabic Unicode.
 */
export function normalizeArabicPresentationForms(text: string): string {
  // NFKC converts presentation forms (FB50-FEFF) back to canonical Arabic/Urdu codepoints
  return text.normalize('NFKC');
}

/**
 * Detects base paragraph direction (RTL if Urdu/Arabic characters appear first or dominate).
 */
export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  for (const ch of text) {
    if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(ch)) {
      return 'rtl';
    }
    if (/[A-Za-z]/.test(ch)) {
      return 'ltr';
    }
  }
  return 'ltr';
}

export interface BidiVisualSegment {
  text: string;
  dir: 'rtl' | 'ltr';
  isArabicScript: boolean;
}

/**
 * Splits mixed Urdu + English strings into logically ordered segments with resolved BiDi direction,
 * and returns visual display order (left-to-right on canvas) using UAX #9 embedding levels.
 */
export function getVisualBidiSegments(
  inputText: string,
  baseDirection: 'auto' | 'rtl' | 'ltr' = 'auto'
): BidiVisualSegment[] {
  const text = normalizeArabicPresentationForms(inputText);
  if (!text) return [];

  const resolvedBase: 'rtl' | 'ltr' =
    baseDirection === 'auto' ? detectTextDirection(text) : baseDirection;

  const embeddingLevels = bidi.getEmbeddingLevels(text, resolvedBase);
  const segments: Array<{ start: number; end: number; level: number; dir: 'rtl' | 'ltr' }> = [];

  let segStart = 0;
  let currentLevel = embeddingLevels.levels[0] ?? 0;

  for (let i = 1; i < text.length; i++) {
    const lvl = embeddingLevels.levels[i] ?? currentLevel;
    if (lvl !== currentLevel) {
      segments.push({
        start: segStart,
        end: i,
        level: currentLevel,
        dir: currentLevel % 2 === 1 ? 'rtl' : 'ltr',
      });
      segStart = i;
      currentLevel = lvl;
    }
  }
  segments.push({
    start: segStart,
    end: text.length,
    level: currentLevel,
    dir: currentLevel % 2 === 1 ? 'rtl' : 'ltr',
  });

  // Apply UAX #9 L2 reordering on runs
  const maxLevel = Math.max(...segments.map((s) => s.level), 0);
  const reordered = [...segments];
  for (let level = maxLevel; level >= 1; level--) {
    let i = 0;
    while (i < reordered.length) {
      if (reordered[i].level >= level) {
        let j = i;
        while (j + 1 < reordered.length && reordered[j + 1].level >= level) {
          j++;
        }
        // Reverse slice [i..j]
        const slice = reordered.slice(i, j + 1).reverse();
        reordered.splice(i, slice.length, ...slice);
        i = j + 1;
      } else {
        i++;
      }
    }
  }

  return reordered.map((seg) => {
    const sliceText = text.slice(seg.start, seg.end);
    return {
      text: sliceText,
      dir: seg.dir,
      isArabicScript: containsUrduOrArabic(sliceText),
    };
  });
}

function isRtlChunk(text: string): boolean {
  const rtlChars = (text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) ?? []).length;
  const ltrChars = (text.match(/[A-Za-z0-9]/g) ?? []).length;
  return rtlChars > 0 && rtlChars >= ltrChars;
}

/**
 * Orders left-to-right visual chunks inside an RTL cluster so RTL runs flow right-to-left
 * while contiguous English/number/date runs keep left-to-right internal order.
 */
function orderClusterItemsLogically(cluster: RawPdfTextItem[], isPredominantlyRtl: boolean): RawPdfTextItem[] {
  if (!isPredominantlyRtl || cluster.length <= 1) return cluster;

  const groups: RawPdfTextItem[][] = [];
  for (const item of cluster) {
    const trimmed = item.str.trim();
    const itemIsRtl = item.dir === 'rtl' || isRtlChunk(trimmed);
    const prevGroup = groups[groups.length - 1];
    if (!itemIsRtl && prevGroup) {
      const prevTrimmed = prevGroup[0].str.trim();
      const prevIsRtl = prevGroup[0].dir === 'rtl' || isRtlChunk(prevTrimmed);
      if (!prevIsRtl) {
        prevGroup.push(item);
        continue;
      }
    }
    groups.push([item]);
  }

  return [...groups].reverse().flat();
}

function buildWordsForNativeBlock(
  blockId: string,
  originalText: string,
  orderedItems: RawPdfTextItem[],
  isPredominantlyRtl: boolean,
  blockMinX: number,
  blockY: number,
  blockMaxFont: number,
  blockMaxHeight: number,
  blockVx: number,
  blockVy: number,
  blockVWidth: number,
  blockVHeight: number
): EditableWordSpan[] {
  // Split originalText into whitespace-delimited tokens with exact offsets
  const tokenMatches = Array.from(originalText.matchAll(/\S+/g));
  if (tokenMatches.length === 0) return [];

  // Build visual spans from raw items if item count aligns closely, else interpolate proportionally by character width
  const words: EditableWordSpan[] = [];
  const totalChars = Math.max(1, originalText.length);

  // If items already correspond 1:1 with tokens and share visual coordinates, map directly
  const cleanTokens = orderedItems
    .flatMap((it) => {
      const trimmed = it.str.trim();
      if (!trimmed) return [];
      const parts = trimmed.split(/\s+/);
      const itVx = it.vx ?? it.x;
      const itVy = it.vy ?? blockVy;
      const itVW = Math.max(it.vWidth ?? it.width, it.fontSize * 0.5);
      const itVH = Math.max(it.vHeight ?? it.height, it.fontSize * 1.15);
      const partCharTotal = Math.max(1, parts.reduce((s, p) => s + p.length, 0));
      let curOffset = 0;
      return parts.map((p) => {
        const fracStart = curOffset / partCharTotal;
        const fracSpan = p.length / partCharTotal;
        curOffset += p.length;
        const subVx = isPredominantlyRtl
          ? itVx + (1 - (fracStart + fracSpan)) * itVW
          : itVx + fracStart * itVW;
        return {
          text: normalizeArabicPresentationForms(p),
          x: it.x + fracStart * Math.max(it.width, it.fontSize * 0.5),
          y: it.y,
          width: Math.max(itVW * fracSpan, 6),
          height: Math.max(it.height, blockMaxHeight),
          vx: subVx,
          vy: itVy,
          vWidth: Math.max(itVW * fracSpan, 6),
          vHeight: itVH,
        };
      });
    });

  if (cleanTokens.length === tokenMatches.length) {
    for (let i = 0; i < tokenMatches.length; i++) {
      const m = tokenMatches[i];
      const tok = cleanTokens[i];
      const start = m.index ?? 0;
      words.push({
        id: `${blockId}-w${i + 1}`,
        text: m[0],
        x: tok.x,
        y: tok.y,
        width: tok.width,
        height: tok.height,
        vx: tok.vx,
        vy: tok.vy,
        vWidth: tok.vWidth,
        vHeight: tok.vHeight,
        startOffset: start,
        endOffset: start + m[0].length,
      });
    }
    return words;
  }

  for (let i = 0; i < tokenMatches.length; i++) {
    const m = tokenMatches[i];
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const startFrac = start / totalChars;
    const endFrac = end / totalChars;
    const wFrac = Math.max(0.05, endFrac - startFrac);
    const vx = isPredominantlyRtl
      ? blockVx + (1 - endFrac) * blockVWidth
      : blockVx + startFrac * blockVWidth;
    const vw = Math.max(blockVWidth * wFrac, blockMaxFont * 0.5);
    words.push({
      id: `${blockId}-w${i + 1}`,
      text: m[0],
      x: isPredominantlyRtl ? blockMinX + (1 - endFrac) * blockVWidth : blockMinX + startFrac * blockVWidth,
      y: blockY,
      width: vw,
      height: blockMaxHeight,
      vx,
      vy: blockVy,
      vWidth: vw,
      vHeight: blockVHeight,
      startOffset: start,
      endOffset: end,
    });
  }
  return words;
}

/**
 * Groups raw PDF.js text items on a page into clean, clickable line-level EditableTextBlocks
 * while deduplicating faux-bold overlaps, separating table columns, preserving coordinates, and keeping RTL/LTR order.
 */
export function groupPdfTextItemsIntoLines(
  items: RawPdfTextItem[],
  pageNumber: number
): EditableTextBlock[] {
  const cleanItemStr = (s: string) => s.replace(/\uFEFF/g, '');
  const nonEmpty = items
    .map((item) => ({ ...item, str: cleanItemStr(item.str) }))
    .filter((item) => item.str.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  // Deduplicate faux-bold / shadow / overlapping identical runs at essentially identical coordinates
  const deduped: RawPdfTextItem[] = [];
  for (const item of nonEmpty) {
    const normStr = normalizeArabicPresentationForms(item.str).trim();
    const dupIdx = deduped.findIndex((existing) => {
      const refSize = Math.max(existing.fontSize, item.fontSize, 8);
      const samePos =
        Math.abs(existing.x - item.x) <= refSize * 0.25 &&
        Math.abs(existing.y - item.y) <= refSize * 0.25;
      if (!samePos) return false;
      return normalizeArabicPresentationForms(existing.str).trim() === normStr;
    });
    if (dupIdx === -1) {
      deduped.push(item);
    } else if ((item.bold && !deduped[dupIdx].bold) || (item.colorHex && !deduped[dupIdx].colorHex)) {
      deduped[dupIdx] = item;
    }
  }

  const getVisualY = (it: RawPdfTextItem) => it.vy ?? -it.y;
  const getVisualX = (it: RawPdfTextItem) => it.vx ?? it.x;

  // Sort top-to-bottom visually, then left-to-right
  const sorted = [...deduped].sort((a, b) => {
    const vyDiff = getVisualY(a) - getVisualY(b);
    const tol = Math.min(a.fontSize, b.fontSize, 14) * 0.55;
    if (Math.abs(vyDiff) <= tol) {
      return getVisualX(a) - getVisualX(b);
    }
    return vyDiff;
  });

  const rows: RawPdfTextItem[][] = [];
  for (const item of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([item]);
      continue;
    }
    const refItem = lastRow[0];
    const tol = Math.min(refItem.fontSize, item.fontSize, 14) * 0.55;
    if (Math.abs(getVisualY(item) - getVisualY(refItem)) <= tol) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  const blocks: EditableTextBlock[] = [];
  let blockCounter = 0;

  for (const row of rows) {
    // Sort row left-to-right visually
    row.sort((a, b) => getVisualX(a) - getVisualX(b));

    // Split row into separate blocks when horizontal gap indicates separate table columns or distinct labels
    const clusters: RawPdfTextItem[][] = [];
    for (const item of row) {
      const prevCluster = clusters[clusters.length - 1];
      if (!prevCluster) {
        clusters.push([item]);
        continue;
      }
      const prevItem = prevCluster[prevCluster.length - 1];
      const prevRight = getVisualX(prevItem) + (prevItem.vWidth ?? prevItem.width);
      const gap = getVisualX(item) - prevRight;
      const maxSpaceGap = Math.max(prevItem.fontSize, item.fontSize, 8) * 1.15;
      if (gap > maxSpaceGap) {
        clusters.push([item]);
      } else {
        prevCluster.push(item);
      }
    }

    for (const cluster of clusters) {
      const minX = Math.min(...cluster.map((c) => c.x));
      const maxX = Math.max(...cluster.map((c) => c.x + c.width));

      // Use median baseline Y so outliers don't shift line anchor
      const sortedYs = [...cluster.map((c) => c.y)].sort((a, b) => a - b);
      const medianY = sortedYs[Math.floor(sortedYs.length / 2)];

      const maxFont = Math.max(...cluster.map((c) => c.fontSize || c.height || 12));
      const maxHeight = Math.max(...cluster.map((c) => c.height || c.fontSize || 12));

      const hasViewport = cluster.every(
        (c) =>
          typeof c.vx === 'number' &&
          typeof c.vy === 'number' &&
          typeof c.vWidth === 'number' &&
          typeof c.vHeight === 'number'
      );

      const minVx = hasViewport ? Math.min(...cluster.map((c) => c.vx!)) : minX;
      const minVy = hasViewport ? Math.min(...cluster.map((c) => c.vy!)) : undefined;
      const maxVx = hasViewport ? Math.max(...cluster.map((c) => c.vx! + c.vWidth!)) : maxX;
      const maxVy = hasViewport ? Math.max(...cluster.map((c) => c.vy! + c.vHeight!)) : undefined;

      // Determine if this cluster is predominantly RTL with visual LTR items
      const rtlWeight = cluster.reduce(
        (sum, c) => sum + (c.dir === 'rtl' || containsUrduOrArabic(c.str) ? c.str.length : 0),
        0
      );
      const ltrWeight = cluster.reduce(
        (sum, c) =>
          sum + (!(c.dir === 'rtl' || containsUrduOrArabic(c.str)) && /[A-Za-z0-9]/.test(c.str) ? c.str.length : 0),
        0
      );
      const isPredominantlyRtl =
        cluster.length > 1 && rtlWeight > 0 && rtlWeight >= ltrWeight;

      const orderedForJoin = orderClusterItemsLogically(cluster, isPredominantlyRtl);

      // Join items carefully, inserting single spaces where horizontal gap indicates word separation
      let combined = '';
      for (let i = 0; i < orderedForJoin.length; i++) {
        const cur = orderedForJoin[i];
        if (i > 0) {
          const prev = orderedForJoin[i - 1];
          const prevRight = getVisualX(prev) + (prev.vWidth ?? prev.width);
          const curLeft = getVisualX(cur);
          const gap =
            curLeft >= prevRight
              ? curLeft - prevRight
              : getVisualX(prev) - (curLeft + (cur.vWidth ?? cur.width));
          const spaceThreshold = Math.max(prev.fontSize, cur.fontSize, 8) * 0.16;
          if (
            gap > spaceThreshold &&
            !prev.str.endsWith(' ') &&
            !cur.str.startsWith(' ')
          ) {
            combined += ' ';
          }
        }
        combined += cur.str;
      }

      const normalized = normalizeArabicPresentationForms(combined).trim();
      if (!normalized) continue;

      const hasRtl = containsUrduOrArabic(normalized) || cluster.some((c) => c.dir === 'rtl');
      const primaryItem =
        cluster.find((c) => c.str.trim().length > 0) ?? cluster[0];
      blockCounter += 1;
      const blockId = `p${pageNumber}-b${blockCounter}`;
      const blockWidth = Math.max(maxX - minX, maxFont * 0.6);
      const blockHeight = Math.max(maxHeight, maxFont * 1.15);
      const vWidth = Math.max(maxVx - minVx, blockWidth);
      const vHeight =
        minVy !== undefined && maxVy !== undefined
          ? Math.max(maxVy - minVy, blockHeight)
          : blockHeight;

      const words = buildWordsForNativeBlock(
        blockId,
        normalized,
        orderedForJoin,
        hasRtl,
        minX,
        medianY,
        maxFont,
        blockHeight,
        minVx,
        minVy ?? 0,
        vWidth,
        vHeight
      );

      blocks.push({
        id: blockId,
        pageNumber,
        originalText: normalized,
        x: minX,
        y: medianY,
        width: blockWidth,
        height: blockHeight,
        ...(hasViewport && minVy !== undefined
          ? {
              vx: minVx,
              vy: minVy,
              vWidth,
              vHeight,
            }
          : {}),
        fontSize: Math.round(maxFont * 10) / 10,
        fontName: primaryItem?.fontName || 'Helvetica',
        dir: hasRtl ? 'rtl' : 'ltr',
        sourceKind: 'native',
        words,
        fontFamilyHint: primaryItem?.fontFamilyHint,
        bold: cluster.some((c) => Boolean(c.bold)),
        italic: cluster.some((c) => Boolean(c.italic)),
        colorHex: primaryItem?.colorHex,
      });
    }
  }

  return blocks;
}

export function validatePageSelection(
  pages: number[],
  totalPages: number
): { valid: boolean; error?: string } {
  if (totalPages < 1) {
    return { valid: false, error: 'Document contains no pages.' };
  }
  if (pages.length === 0) {
    return { valid: false, error: 'Select at least one page.' };
  }
  for (const p of pages) {
    if (!Number.isInteger(p) || p < 1 || p > totalPages) {
      return { valid: false, error: `Invalid page number ${p}.` };
    }
  }
  return { valid: true };
}

export function replaceAllOccurrences(
  source: string,
  findStr: string,
  replaceStr: string,
  matchCase = false
): { text: string; count: number } {
  if (!findStr) return { text: source, count: 0 };
  if (matchCase) {
    const parts = source.split(findStr);
    return {
      text: parts.join(replaceStr),
      count: parts.length - 1,
    };
  }
  const escaped = findStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, 'gi');
  let count = 0;
  const text = source.replace(regex, () => {
    count += 1;
    return replaceStr;
  });
  return { text, count };
}
