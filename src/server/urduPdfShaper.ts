import * as hb from 'harfbuzzjs';
import {
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFPage,
  PDFName,
  PDFHexString,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  rgb,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import crypto from 'node:crypto';
import {
  containsUrduOrArabic,
  getVisualBidiSegments,
  normalizeArabicPresentationForms,
} from '../utils/pdfLogic';
import { loadSystemFontBytes, loadUrduFontBytes } from './fontRegistry';
import type { EditorFontFamily, TextAlignment } from '../types/pdf';

interface CachedHbFont {
  blob: hb.Blob;
  face: hb.Face;
  font: hb.Font;
  upem: number;
}

const hbFontCache = new Map<string, CachedHbFont>();

function getHbFont(bytes: Uint8Array): CachedHbFont {
  const hash = crypto.createHash('sha1').update(bytes).digest('hex');
  const existing = hbFontCache.get(hash);
  if (existing) return existing;

  const blob = new hb.Blob(bytes);
  const face = new hb.Face(blob, 0);
  const font = new hb.Font(face);
  const upem = face.upem || 1000;
  font.setScale(upem, upem);

  const entry: CachedHbFont = { blob, face, font, upem };
  hbFontCache.set(hash, entry);
  return entry;
}

export interface ShapedGlyph {
  gid: number;
  xAdvance: number;
  yAdvance: number;
  xOffset: number;
  yOffset: number;
}

export interface ShapedRun {
  glyphs: ShapedGlyph[];
  totalWidthPts: number;
  upem: number;
}

/**
 * Shapes a text run via HarfBuzz (OpenType GSUB/GPOS) so Urdu Nastaleeq ligatures,
 * diagonal positioning, and contextual forms render accurately.
 */
export function shapeTextWithHarfBuzz(
  text: string,
  fontBytes: Uint8Array,
  fontSize: number,
  dir: 'rtl' | 'ltr',
  isArabicScript: boolean
): ShapedRun {
  const hbEntry = getHbFont(fontBytes);
  const buffer = new hb.Buffer();
  try {
    buffer.addText(text);
    buffer.guessSegmentProperties();
    buffer.setDirection(dir === 'rtl' ? hb.Direction.RTL : hb.Direction.LTR);
    if (isArabicScript) {
      buffer.setScript('Arab');
      buffer.setLanguage('ur');
    } else {
      buffer.setScript('Latn');
      buffer.setLanguage('en');
    }

    hb.shape(hbEntry.font, buffer);

    const infos = buffer.getGlyphInfos();
    const positions = buffer.getGlyphPositions();
    const scale = fontSize / hbEntry.upem;

    const glyphs: ShapedGlyph[] = [];
    let totalWidthPts = 0;

    for (let i = 0; i < infos.length; i++) {
      const info = infos[i];
      const pos = positions[i];
      const xAdvancePts = pos.xAdvance * scale;
      const yAdvancePts = pos.yAdvance * scale;
      const xOffsetPts = pos.xOffset * scale;
      const yOffsetPts = pos.yOffset * scale;

      glyphs.push({
        gid: info.codepoint,
        xAdvance: xAdvancePts,
        yAdvance: yAdvancePts,
        xOffset: xOffsetPts,
        yOffset: yOffsetPts,
      });
      totalWidthPts += xAdvancePts;
    }

    return { glyphs, totalWidthPts, upem: hbEntry.upem };
  } finally {
    buffer.clearContents();
  }
}

export function hexToRgbComponents(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16) / 255,
      g: parseInt(cleaned.slice(2, 4), 16) / 255,
      b: parseInt(cleaned.slice(4, 6), 16) / 255,
    };
  }
  return { r: 0.06, g: 0.09, b: 0.16 };
}

export function hexToRgbColor(hex: string) {
  const { r, g, b } = hexToRgbComponents(hex);
  return rgb(r, g, b);
}

export class PdfFontBundle {
  private doc: PDFDocument;
  private embeddedFonts = new Map<string, { pdfFont: PDFFont; bytes: Uint8Array }>();
  private customNastaleeqBase64?: string | null;

  constructor(doc: PDFDocument, customNastaleeqBase64?: string | null) {
    this.doc = doc;
    this.doc.registerFontkit(fontkit);
    this.customNastaleeqBase64 = customNastaleeqBase64;
  }

  async getUrduFont(
    preference: 'jameel-noori-nastaleeq' | 'noto-nastaliq-urdu' | 'noto-naskh-arabic',
    bold = false
  ): Promise<{ pdfFont: PDFFont; bytes: Uint8Array; effectiveName: string } | null> {
    const cacheKey = `urdu:${preference}:${bold ? 'b' : 'r'}:${this.customNastaleeqBase64 ? 'custom' : 'sys'}`;
    const cached = this.embeddedFonts.get(cacheKey);
    if (cached) {
      return { ...cached, effectiveName: preference };
    }

    const loaded = loadUrduFontBytes(preference, bold, this.customNastaleeqBase64);
    if (!loaded) return null;

    // subset: false ensures every HarfBuzz-shaped ligature glyph ID exists in the embedded font stream
    const pdfFont = await this.doc.embedFont(loaded.bytes, { subset: false });
    this.embeddedFonts.set(cacheKey, { pdfFont, bytes: loaded.bytes });
    return { pdfFont, bytes: loaded.bytes, effectiveName: loaded.effectiveFontName };
  }

  async getLatinFont(
    family: 'sans' | 'serif' | 'mono' = 'sans',
    bold = false
  ): Promise<{ pdfFont: PDFFont; bytes: Uint8Array }> {
    const key =
      family === 'serif'
        ? bold
          ? 'serif-bold'
          : 'serif-regular'
        : family === 'mono'
        ? bold
          ? 'mono-bold'
          : 'mono-regular'
        : bold
        ? 'sans-bold'
        : 'sans-regular';

    const cached = this.embeddedFonts.get(key);
    if (cached) return cached;

    const bytes = loadSystemFontBytes(key) ?? loadSystemFontBytes('sans-regular');
    if (!bytes) {
      throw new Error('No Latin Unicode font found on server.');
    }

    const pdfFont = await this.doc.embedFont(bytes, { subset: false });
    this.embeddedFonts.set(key, { pdfFont, bytes });
    return { pdfFont, bytes };
  }
}

interface VisualFontState {
  visualRef: import('pdf-lib').PDFRef;
  toUnicodeRef: import('pdf-lib').PDFRef;
  usedGids: Set<number>;
}

const visualFontCache = new WeakMap<PDFDocument, Map<string, VisualFontState>>();

function buildVisualSuppressionCMap(gids: Set<number>): string {
  const sorted = Array.from(gids).sort((a, b) => a - b);
  const chunks: string[] = [];
  for (let i = 0; i < sorted.length; i += 100) {
    const slice = sorted.slice(i, i + 100);
    chunks.push(
      `${slice.length} beginbfchar\n` +
        slice.map((gid) => `<${gid.toString(16).padStart(4, '0')}> <FEFF>`).join('\n') +
        '\nendbfchar'
    );
  }
  return (
    '/CIDInit /ProcSet findresource begin\n' +
    '12 dict begin\n' +
    'begincmap\n' +
    '/CIDSystemInfo << /Registry (Sanvix) /Ordering (Visual) /Supplement 0 >> def\n' +
    '/CMapName /Sanvix-Visual-Suppressed def\n' +
    '/CMapType 2 def\n' +
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
    chunks.join('\n') +
    '\nendcmap\n' +
    'CMapName currentdict /CMap defineresource pop\nend\nend'
  );
}

/**
 * Ensures the PDFFont is registered in the PDFPage's /Resources/Font dictionary and returns its PDFName key.
 */
function ensurePageFontResource(page: PDFPage, pdfFont: PDFFont): PDFName {
  page.setFont(pdfFont);
  const internalPage = page as unknown as { fontKey?: PDFName };
  if (internalPage.fontKey) {
    return internalPage.fontKey;
  }
  return page.node.newFontDictionary(pdfFont.name, pdfFont.ref);
}

/**
 * Creates or updates a lightweight visual-only clone of `pdfFont` sharing the exact same
 * DescendantFonts/FontFile2 stream, whose ToUnicode maps visual HarfBuzz GIDs to <FEFF>
 * so PDF text extractors don't read unmapped ligature CIDs as garbage Latin characters.
 */
async function ensureVisualFontResource(
  page: PDFPage,
  pdfFont: PDFFont,
  gids: number[]
): Promise<PDFName> {
  const doc = page.doc;
  await pdfFont.embed();

  let docMap = visualFontCache.get(doc);
  if (!docMap) {
    docMap = new Map<string, VisualFontState>();
    visualFontCache.set(doc, docMap);
  }

  const refKey = pdfFont.ref.toString();
  let state = docMap.get(refKey);
  if (!state) {
    const origDict = doc.context.lookup(pdfFont.ref) as import('pdf-lib').PDFDict;
    const clonedDict = origDict.clone(doc.context);
    const usedGids = new Set<number>(gids);
    const toUnicodeStream = doc.context.flateStream(buildVisualSuppressionCMap(usedGids));
    const toUnicodeRef = doc.context.register(toUnicodeStream);
    clonedDict.set(PDFName.of('ToUnicode'), toUnicodeRef);
    const visualRef = doc.context.register(clonedDict);
    state = { visualRef, toUnicodeRef, usedGids };
    docMap.set(refKey, state);
  } else {
    let addedNew = false;
    for (const gid of gids) {
      if (!state.usedGids.has(gid)) {
        state.usedGids.add(gid);
        addedNew = true;
      }
    }
    if (addedNew) {
      const updatedStream = doc.context.flateStream(buildVisualSuppressionCMap(state.usedGids));
      doc.context.assign(state.toUnicodeRef, updatedStream);
    }
  }

  const pageFontDict = page.node.Resources()?.lookupMaybe(
    PDFName.of('Font'),
    PDFDict
  );
  if (pageFontDict) {
    for (const [k, v] of pageFontDict.entries()) {
      if (v === state.visualRef) {
        return k;
      }
    }
  }
  return page.node.newFontDictionary(`${pdfFont.name}_V`, state.visualRef);
}

export interface DrawShapedTextOptions {
  page: PDFPage;
  bundle: PdfFontBundle;
  text: string;
  x: number;
  y: number;
  maxWidth?: number;
  fontSize: number;
  fontFamily: EditorFontFamily;
  alignment?: TextAlignment;
  direction?: 'auto' | 'rtl' | 'ltr';
  colorHex?: string;
  bold?: boolean;
}

/**
 * Measures the total rendered width (in PDF points) of a single line after BiDi segmentation + HarfBuzz shaping.
 */
export async function measureShapedLineWidth(
  bundle: PdfFontBundle,
  text: string,
  fontSize: number,
  fontFamily: EditorFontFamily,
  direction: 'auto' | 'rtl' | 'ltr' = 'auto',
  bold = false
): Promise<number> {
  const segments = getVisualBidiSegments(text, direction);
  const urduPref =
    fontFamily === 'noto-naskh-arabic'
      ? 'noto-naskh-arabic'
      : fontFamily === 'noto-nastaliq-urdu'
      ? 'noto-nastaliq-urdu'
      : 'jameel-noori-nastaleeq';

  const latinFamily =
    fontFamily === 'times' ? 'serif' : fontFamily === 'courier' ? 'mono' : 'sans';

  let total = 0;
  for (const seg of segments) {
    if (seg.isArabicScript) {
      const urdu = await bundle.getUrduFont(urduPref, bold);
      if (urdu) {
        const shaped = shapeTextWithHarfBuzz(seg.text, urdu.bytes, fontSize, seg.dir, true);
        total += shaped.totalWidthPts;
        continue;
      }
    }
    const latin = await bundle.getLatinFont(latinFamily, bold);
    const shaped = shapeTextWithHarfBuzz(seg.text, latin.bytes, fontSize, seg.dir, false);
    total += shaped.totalWidthPts;
  }
  return total;
}

/**
 * Draws mixed Urdu Nastaleeq + English text onto a PDFPage using true BiDi visual ordering,
 * HarfBuzz OpenType glyph positioning, and a matched invisible 3-Tr Unicode text layer so
 * downstream extractors (pdfjs, Word/Excel/PPTX export, Edit PDF) read exact clean text.
 */
export async function drawShapedTextLine(opts: DrawShapedTextOptions): Promise<{
  widthPts: number;
  usedUrduFont: string | null;
}> {
  const {
    page,
    bundle,
    text,
    x,
    y,
    maxWidth,
    fontSize,
    fontFamily,
    alignment = 'left',
    direction = 'auto',
    colorHex = '#0f172a',
    bold = false,
  } = opts;

  const normalized = normalizeArabicPresentationForms(text);
  if (!normalized.trim()) {
    return { widthPts: 0, usedUrduFont: null };
  }

  const segments = getVisualBidiSegments(normalized, direction);
  const urduPref =
    fontFamily === 'noto-naskh-arabic'
      ? 'noto-naskh-arabic'
      : fontFamily === 'noto-nastaliq-urdu'
      ? 'noto-nastaliq-urdu'
      : 'jameel-noori-nastaleeq';

  const latinFamily =
    fontFamily === 'times' ? 'serif' : fontFamily === 'courier' ? 'mono' : 'sans';

  const fallbackLatin = await bundle.getLatinFont(latinFamily, bold);

  const shapedSegments: Array<{
    pdfFont: PDFFont;
    shaped: ShapedRun;
    isArabic: boolean;
    text: string;
    dir: 'rtl' | 'ltr';
  }> = [];

  let usedUrduFont: string | null = null;
  let totalWidth = 0;

  for (const seg of segments) {
    if (seg.isArabicScript || (containsUrduOrArabic(normalized) && !/[A-Za-z0-9]/.test(seg.text))) {
      const urdu = await bundle.getUrduFont(urduPref, bold);
      if (urdu) {
        usedUrduFont = urdu.effectiveName;
        const shaped = shapeTextWithHarfBuzz(seg.text, urdu.bytes, fontSize, seg.dir, true);
        shapedSegments.push({
          pdfFont: urdu.pdfFont,
          shaped,
          isArabic: true,
          text: seg.text,
          dir: seg.dir,
        });
        totalWidth += shaped.totalWidthPts;
        continue;
      }
    }
    const shaped = shapeTextWithHarfBuzz(seg.text, fallbackLatin.bytes, fontSize, seg.dir, false);
    shapedSegments.push({
      pdfFont: fallbackLatin.pdfFont,
      shaped,
      isArabic: false,
      text: seg.text,
      dir: seg.dir,
    });
    totalWidth += shaped.totalWidthPts;
  }

  // Resolve horizontal starting X according to alignment inside maxWidth (if provided)
  let cursorX = x;
  if (typeof maxWidth === 'number' && maxWidth > 0) {
    if (alignment === 'right') {
      cursorX = x + maxWidth - totalWidth;
    } else if (alignment === 'center') {
      cursorX = x + (maxWidth - totalWidth) / 2;
    }
  } else if (alignment === 'right') {
    cursorX = x - totalWidth;
  } else if (alignment === 'center') {
    cursorX = x - totalWidth / 2;
  }

  let cursorY = y;
  const color = hexToRgbComponents(colorHex);

  const ops: PDFOperator[] = [
    PDFOperator.of(PDFOperatorNames.PushGraphicsState),
    PDFOperator.of(PDFOperatorNames.BeginMarkedContent, [PDFName.of('SanvixLine')]),
    PDFOperator.of(PDFOperatorNames.BeginText),
    PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(0)]),
    PDFOperator.of(PDFOperatorNames.NonStrokingColorRgb, [
      PDFNumber.of(color.r),
      PDFNumber.of(color.g),
      PDFNumber.of(color.b),
    ]),
  ];

  const logicalPlacements: Array<{
    seg: (typeof shapedSegments)[number];
    startX: number;
    startY: number;
  }> = [];

  // 1. Visual HarfBuzz-shaped glyph pass (ToUnicode -> <FEFF>)
  for (const seg of shapedSegments) {
    const startX = cursorX;
    const startY = cursorY;
    logicalPlacements.push({ seg, startX, startY });

    const visualFontKey = await ensureVisualFontResource(
      page,
      seg.pdfFont,
      seg.shaped.glyphs.map((g) => g.gid)
    );
    ops.push(
      PDFOperator.of(PDFOperatorNames.SetFontAndSize, [
        visualFontKey,
        PDFNumber.of(fontSize),
      ])
    );

    for (const glyph of seg.shaped.glyphs) {
      const gx = cursorX + glyph.xOffset;
      const gy = cursorY + glyph.yOffset;
      const hexGid = glyph.gid.toString(16).padStart(4, '0');

      ops.push(
        PDFOperator.of(PDFOperatorNames.SetTextMatrix, [
          PDFNumber.of(1),
          PDFNumber.of(0),
          PDFNumber.of(0),
          PDFNumber.of(1),
          PDFNumber.of(Number(gx.toFixed(3))),
          PDFNumber.of(Number(gy.toFixed(3))),
        ]),
        PDFOperator.of(PDFOperatorNames.ShowText, [PDFHexString.of(hexGid)])
      );

      cursorX += glyph.xAdvance;
      cursorY += glyph.yAdvance;
    }
  }

  // 2. Invisible logical Unicode pass (3 Tr) matched cleanly to each segment's bounding box
  ops.push(PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)]));

  for (const placement of logicalPlacements) {
    const { seg, startX, startY } = placement;
    const chars = seg.dir === 'rtl' ? Array.from(seg.text).reverse() : Array.from(seg.text);
    const segFkFont = (
      seg.pdfFont as unknown as {
        embedder?: {
          font?: {
            unitsPerEm?: number;
            glyphForCodePoint: (cp: number) => { id: number; advanceWidth: number };
          };
        };
      }
    ).embedder?.font;
    const latinFkFont = (
      fallbackLatin.pdfFont as unknown as {
        embedder?: {
          font?: {
            unitsPerEm?: number;
            glyphForCodePoint: (cp: number) => { id: number; advanceWidth: number };
          };
        };
      }
    ).embedder?.font;

    if (!segFkFont) continue;

    // Group contiguous glyphs by font (using seg.pdfFont, falling back to latin if seg font misses a character)
    let curRunFont: PDFFont = seg.pdfFont;
    let curRunHex = '';
    let curRunUnshapedWidth = 0;
    const runs: Array<{ pdfFont: PDFFont; hex: string; unshapedWidth: number }> = [];

    for (const ch of chars) {
      const cp = ch.codePointAt(0);
      if (cp === undefined) continue;
      let targetFont: PDFFont = seg.pdfFont;
      let fk = segFkFont;
      let g = fk.glyphForCodePoint(cp);
      if ((!g || g.id === 0) && latinFkFont) {
        const altG = latinFkFont.glyphForCodePoint(cp);
        if (altG && altG.id > 0) {
          targetFont = fallbackLatin.pdfFont;
          fk = latinFkFont;
          g = altG;
        }
      }
      if (!g || g.id === 0) continue;

      if (targetFont !== curRunFont && curRunHex.length > 0) {
        runs.push({ pdfFont: curRunFont, hex: curRunHex, unshapedWidth: curRunUnshapedWidth });
        curRunHex = '';
        curRunUnshapedWidth = 0;
      }
      curRunFont = targetFont;
      curRunHex += g.id.toString(16).padStart(4, '0');
      curRunUnshapedWidth += (g.advanceWidth || 0) * (fontSize / (fk.unitsPerEm || 1000));
    }
    if (curRunHex.length > 0) {
      runs.push({ pdfFont: curRunFont, hex: curRunHex, unshapedWidth: curRunUnshapedWidth });
    }

    const totalUnshaped = runs.reduce((acc, r) => acc + r.unshapedWidth, 0);
    const tzScale =
      totalUnshaped > 0.1
        ? Math.max(15, Math.min(400, (seg.shaped.totalWidthPts / totalUnshaped) * 100))
        : 100;

    let runX = startX;
    for (const run of runs) {
      const logicalFontKey = ensurePageFontResource(page, run.pdfFont);
      ops.push(
        PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [
          PDFNumber.of(Number(tzScale.toFixed(2))),
        ]),
        PDFOperator.of(PDFOperatorNames.SetFontAndSize, [
          logicalFontKey,
          PDFNumber.of(fontSize),
        ]),
        PDFOperator.of(PDFOperatorNames.SetTextMatrix, [
          PDFNumber.of(1),
          PDFNumber.of(0),
          PDFNumber.of(0),
          PDFNumber.of(1),
          PDFNumber.of(Number(runX.toFixed(3))),
          PDFNumber.of(Number(startY.toFixed(3))),
        ]),
        PDFOperator.of(PDFOperatorNames.ShowText, [PDFHexString.of(run.hex)])
      );
      runX += run.unshapedWidth * (tzScale / 100);
    }
  }

  ops.push(
    PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(100)]),
    PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(0)]),
    PDFOperator.of(PDFOperatorNames.EndText),
    PDFOperator.of(PDFOperatorNames.EndMarkedContent),
    PDFOperator.of(PDFOperatorNames.PopGraphicsState)
  );

  page.pushOperators(...ops);

  return { widthPts: totalWidth, usedUrduFont };
}
