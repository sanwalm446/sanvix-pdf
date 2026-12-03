import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFDocument,
  decodePDFRawStream,
  rgb,
} from 'pdf-lib';
import {
  containsUrduOrArabic,
  normalizeArabicPresentationForms,
} from '../utils/pdfLogic';
import type {
  AddedTextElement,
  EditDiagnostic,
  EditorFontFamily,
  ExistingTextEdit,
} from '../types/pdf';
import { drawShapedTextLine, PdfFontBundle } from './urduPdfShaper';

interface StreamToken {
  type: 'literal' | 'hex' | 'name' | 'number' | 'operator' | 'array-start' | 'array-end' | 'dict-start' | 'dict-end';
  raw: string;
  start: number;
  end: number;
}

/**
 * Tokenizes a decoded PDF content stream while preserving exact byte/character offsets
 * so matched text operators can be rewritten or cleared surgically without touching unrelated operators.
 */
function tokenizeContentStream(src: string): StreamToken[] {
  const tokens: StreamToken[] = [];
  const len = src.length;
  let i = 0;

  while (i < len) {
    const ch = src[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0') {
      i++;
      continue;
    }

    // Comment
    if (ch === '%') {
      while (i < len && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }

    // Literal string (...)
    if (ch === '(') {
      const start = i;
      i++;
      let depth = 1;
      while (i < len && depth > 0) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '(') depth++;
        else if (src[i] === ')') depth--;
        i++;
      }
      tokens.push({ type: 'literal', raw: src.slice(start, i), start, end: i });
      continue;
    }

    // Dict << >> or Hex string <...>
    if (ch === '<') {
      if (src[i + 1] === '<') {
        tokens.push({ type: 'dict-start', raw: '<<', start: i, end: i + 2 });
        i += 2;
        continue;
      }
      const start = i;
      i++;
      while (i < len && src[i] !== '>') i++;
      if (i < len) i++;
      tokens.push({ type: 'hex', raw: src.slice(start, i), start, end: i });
      continue;
    }

    if (ch === '>') {
      if (src[i + 1] === '>') {
        tokens.push({ type: 'dict-end', raw: '>>', start: i, end: i + 2 });
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (ch === '[') {
      tokens.push({ type: 'array-start', raw: '[', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ']') {
      tokens.push({ type: 'array-end', raw: ']', start: i, end: i + 1 });
      i++;
      continue;
    }

    // Name /...
    if (ch === '/') {
      const start = i;
      i++;
      while (
        i < len &&
        !/[\s()<>[\]{}/%]/.test(src[i])
      ) {
        i++;
      }
      tokens.push({ type: 'name', raw: src.slice(start, i), start, end: i });
      continue;
    }

    // Number or operator
    const start = i;
    while (
      i < len &&
      !/[\s()<>[\]{}/%]/.test(src[i])
    ) {
      i++;
    }
    const word = src.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'number', raw: word, start, end: i });
    } else {
      tokens.push({ type: 'operator', raw: word, start, end: i });
    }
  }

  return tokens;
}

function decodeLiteralBytes(raw: string): number[] {
  // raw includes surrounding ( )
  const inner = raw.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '\\' && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (next === 'n') { bytes.push(10); i++; }
      else if (next === 'r') { bytes.push(13); i++; }
      else if (next === 't') { bytes.push(9); i++; }
      else if (next === 'b') { bytes.push(8); i++; }
      else if (next === 'f') { bytes.push(12); i++; }
      else if (next === '(' || next === ')' || next === '\\') { bytes.push(next.charCodeAt(0)); i++; }
      else if (/[0-7]/.test(next)) {
        let oct = next;
        if (i + 2 < inner.length && /[0-7]/.test(inner[i + 2])) oct += inner[i + 2];
        if (oct.length === 2 && i + 3 < inner.length && /[0-7]/.test(inner[i + 3])) oct += inner[i + 3];
        bytes.push(parseInt(oct, 8) & 0xff);
        i += oct.length;
      } else {
        bytes.push(next.charCodeAt(0));
        i++;
      }
    } else {
      bytes.push(c.charCodeAt(0) & 0xff);
    }
  }
  return bytes;
}

function decodeHexBytes(raw: string): number[] {
  const hex = raw.slice(1, -1).replace(/\s+/g, '');
  const padded = hex.length % 2 === 1 ? hex + '0' : hex;
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) {
    bytes.push(parseInt(padded.slice(i, i + 2), 16));
  }
  return bytes;
}

function encodePdfLiteralString(text: string, codeMap?: Map<string, number>): string | null {
  let out = '(';
  for (const ch of text) {
    let code = codeMap?.get(ch);
    if (code === undefined) {
      const cp = ch.codePointAt(0);
      if (cp !== undefined && cp >= 32 && cp <= 126) {
        code = cp;
      } else {
        return null;
      }
    }
    if (code > 255) return null;
    if (code === 40 || code === 41 || code === 92) {
      out += '\\' + String.fromCharCode(code);
    } else {
      out += String.fromCharCode(code);
    }
  }
  out += ')';
  return out;
}

function encodePdfHexString2Byte(text: string, reverseMap: Map<string, number>): string | null {
  let hex = '<';
  for (const ch of text) {
    const code = reverseMap.get(ch);
    if (code === undefined) return null;
    hex += code.toString(16).padStart(4, '0');
  }
  hex += '>';
  return hex;
}

interface FontCodec {
  isTwoByte: boolean;
  toUnicode: Map<number, string>;
  fromUnicode: Map<string, number>;
  fontFamilyHint: EditorFontFamily;
  bold: boolean;
}

function inferFontHintFromBaseFont(baseFont: string): {
  fontFamilyHint: EditorFontFamily;
  bold: boolean;
} {
  const lower = baseFont.toLowerCase();
  const bold = /bold|black|heavy|semibold|\b700\b/.test(lower);
  if (lower.includes('naskh')) return { fontFamilyHint: 'noto-naskh-arabic', bold };
  if (lower.includes('nastaliq') || lower.includes('jameel')) {
    return { fontFamilyHint: 'jameel-noori-nastaleeq', bold };
  }
  if (/courier|mono|consolas|dejavusansmono/.test(lower)) {
    return { fontFamilyHint: 'courier', bold };
  }
  if (/times|serif|georgia|garamond|cambria|dejavuserif/.test(lower)) {
    return { fontFamilyHint: 'times', bold };
  }
  return { fontFamilyHint: 'helvetica', bold };
}

function parseToUnicodeCMap(cmapText: string): {
  toUnicode: Map<number, string>;
  fromUnicode: Map<string, number>;
  isTwoByte: boolean;
} {
  const toUnicode = new Map<number, string>();
  const fromUnicode = new Map<string, number>();
  let isTwoByte = false;

  // Parse beginbfchar ... endbfchar
  const bfCharMatches = cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
  for (const m of bfCharMatches) {
    const pairs = m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g);
    for (const pair of pairs) {
      if (pair[1].length >= 4) isTwoByte = true;
      const srcCode = parseInt(pair[1], 16);
      const dstHex = pair[2];
      let unicodeStr = '';
      for (let i = 0; i < dstHex.length; i += 4) {
        const cp = parseInt(dstHex.slice(i, i + 4), 16);
        if (!Number.isNaN(cp)) unicodeStr += String.fromCharCode(cp);
      }
      if (unicodeStr) {
        toUnicode.set(srcCode, unicodeStr);
        if (!fromUnicode.has(unicodeStr)) fromUnicode.set(unicodeStr, srcCode);
      }
    }
  }

  // Parse beginbfrange ... endbfrange
  const bfRangeMatches = cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
  for (const m of bfRangeMatches) {
    const lines = m[1].split(/\r?\n/);
    for (const line of lines) {
      const rangeSimple = line.match(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/);
      if (rangeSimple) {
        if (rangeSimple[1].length >= 4) isTwoByte = true;
        const start = parseInt(rangeSimple[1], 16);
        const end = parseInt(rangeSimple[2], 16);
        let dstStart = parseInt(rangeSimple[3], 16);
        for (let code = start; code <= end && code - start < 2048; code++) {
          const ch = String.fromCharCode(dstStart++);
          toUnicode.set(code, ch);
          if (!fromUnicode.has(ch)) fromUnicode.set(ch, code);
        }
      }
    }
  }

  return { toUnicode, fromUnicode, isTwoByte };
}

function buildFontCodecsForPage(page: PDFPage): Map<string, FontCodec> {
  const codecs = new Map<string, FontCodec>();
  const resources = page.node.Resources();
  if (!resources) return codecs;

  const fontDictObj = resources.lookupMaybe(PDFName.of('Font'), PDFDict);
  if (!fontDictObj) return codecs;

  for (const [nameKey, fontRef] of fontDictObj.entries()) {
    const fontName = nameKey.decodeText();
    const fontDict = page.doc.context.lookupMaybe(fontRef, PDFDict);
    if (!fontDict) continue;

    let toUnicode = new Map<number, string>();
    let fromUnicode = new Map<string, number>();
    let isTwoByte = false;

    const subtype = fontDict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText();
    if (subtype === 'Type0') {
      isTwoByte = true;
    }

    const baseFont = fontDict.lookupMaybe(PDFName.of('BaseFont'), PDFName)?.decodeText() ?? '';
    const { fontFamilyHint, bold } = inferFontHintFromBaseFont(baseFont);

    const toUnicodeObj = fontDict.lookup(PDFName.of('ToUnicode'));
    if (toUnicodeObj instanceof PDFRawStream) {
      try {
        const decoded = decodePDFRawStream(toUnicodeObj).decode();
        const cmapText = Buffer.from(decoded).toString('latin1');
        const parsed = parseToUnicodeCMap(cmapText);
        toUnicode = parsed.toUnicode;
        fromUnicode = parsed.fromUnicode;
        if (parsed.isTwoByte) isTwoByte = true;
      } catch {
        // ignore broken CMap
      }
    }

    // Seed ASCII defaults for 1-byte simple fonts if ToUnicode is absent
    if (!isTwoByte && toUnicode.size === 0) {
      for (let c = 32; c <= 126; c++) {
        const s = String.fromCharCode(c);
        toUnicode.set(c, s);
        fromUnicode.set(s, c);
      }
    }

    codecs.set(fontName, { isTwoByte, toUnicode, fromUnicode, fontFamilyHint, bold });
  }

  return codecs;
}

interface TextOpEntry {
  streamIndex: number;
  replaceStart: number; // start offset in stream string of the text argument(s)
  replaceEnd: number;   // end offset in stream string of the text argument(s)
  operator: string;     // Tj, TJ, ', "
  fontName: string;
  fontSize: number;
  x: number;
  y: number;
  colorHex: string;
  decodedText: string;
  wasHex: boolean;
  groupStart?: number;
  groupEnd?: number;
  followsPrevWithoutMove?: boolean;
}

function decodeOperandTokens(
  argTokens: StreamToken[],
  codec?: FontCodec
): { text: string; wasHex: boolean } {
  let out = '';
  let wasHex = false;

  for (const tok of argTokens) {
    if (tok.type !== 'literal' && tok.type !== 'hex') continue;
    if (tok.type === 'hex') wasHex = true;
    const bytes = tok.type === 'literal' ? decodeLiteralBytes(tok.raw) : decodeHexBytes(tok.raw);

    if (codec?.isTwoByte) {
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        const code = (bytes[i] << 8) | bytes[i + 1];
        out += codec.toUnicode.get(code) ?? '';
      }
    } else {
      for (const b of bytes) {
        if (codec && codec.toUnicode.has(b)) {
          out += codec.toUnicode.get(b) ?? '';
        } else if (b >= 32 && b <= 126) {
          out += String.fromCharCode(b);
        }
      }
    }
  }
  return { text: normalizeArabicPresentationForms(out), wasHex };
}

function multiplyMatrices(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

function rgbComponentsToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return (
    '#' +
    [toByte(r), toByte(g), toByte(b)].map((n) => n.toString(16).padStart(2, '0')).join('')
  );
}

function extractStreamEntries(
  streamStrings: string[],
  codecs: Map<string, FontCodec>
): TextOpEntry[] {
  const entries: TextOpEntry[] = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let currentColor = '#0f172a';
  const stateStack: Array<{ ctm: number[]; color: string }> = [];
  let tm = [1, 0, 0, 1, 0, 0];
  let tlm = [1, 0, 0, 1, 0, 0];
  let leading = 14;
  let currentFont = '';
  let currentSize = 12;
  let movedSinceLastShow = true;

  for (let streamIndex = 0; streamIndex < streamStrings.length; streamIndex++) {
    const src = streamStrings[streamIndex];
    const tokens = tokenizeContentStream(src);
    const operands: StreamToken[] = [];
    let inArray = false;
    let arrayTokens: StreamToken[] = [];
    const mcStack: Array<{ isSanvix: boolean; start: number; entryIndices: number[] }> = [];

    for (const tok of tokens) {
      if (tok.type === 'array-start') {
        inArray = true;
        arrayTokens = [tok];
        continue;
      }
      if (tok.type === 'array-end') {
        arrayTokens.push(tok);
        inArray = false;
        operands.push(...arrayTokens);
        continue;
      }
      if (inArray) {
        arrayTokens.push(tok);
        continue;
      }

      if (tok.type !== 'operator') {
        operands.push(tok);
        continue;
      }

      const op = tok.raw;
      if (op === 'q') {
        stateStack.push({ ctm: [...ctm], color: currentColor });
      } else if (op === 'Q') {
        const popped = stateStack.pop();
        ctm = popped?.ctm ?? [1, 0, 0, 1, 0, 0];
        currentColor = popped?.color ?? '#0f172a';
      } else if (op === 'BMC' && operands.length >= 1) {
        const tagTok = operands[operands.length - 1];
        mcStack.push({
          isSanvix: tagTok.raw === '/SanvixLine',
          start: tagTok.start,
          entryIndices: [],
        });
      } else if (op === 'BDC' && operands.length >= 1) {
        mcStack.push({
          isSanvix: false,
          start: operands[0]?.start ?? tok.start,
          entryIndices: [],
        });
      } else if (op === 'EMC') {
        const closed = mcStack.pop();
        if (closed?.isSanvix) {
          for (const idx of closed.entryIndices) {
            entries[idx].groupStart = closed.start;
            entries[idx].groupEnd = tok.end;
          }
        }
      } else if (op === 'cm' && operands.length >= 6) {
        const nums = operands.slice(-6).map((t) => parseFloat(t.raw) || 0);
        ctm = multiplyMatrices(nums, ctm);
      } else if (op === 'rg' && operands.length >= 3) {
        const [r, g, b] = operands.slice(-3).map((t) => parseFloat(t.raw) || 0);
        currentColor = rgbComponentsToHex(r, g, b);
      } else if (op === 'g' && operands.length >= 1) {
        const gray = parseFloat(operands[operands.length - 1].raw) || 0;
        currentColor = rgbComponentsToHex(gray, gray, gray);
      } else if (op === 'k' && operands.length >= 4) {
        const [c, m, y, k] = operands.slice(-4).map((t) => parseFloat(t.raw) || 0);
        currentColor = rgbComponentsToHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
      } else if (op === 'BT') {
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
        movedSinceLastShow = true;
      } else if (op === 'Tf' && operands.length >= 2) {
        const nameTok = operands[operands.length - 2];
        const sizeTok = operands[operands.length - 1];
        currentFont = nameTok.raw.startsWith('/') ? nameTok.raw.slice(1) : nameTok.raw;
        currentSize = parseFloat(sizeTok.raw) || currentSize;
      } else if (op === 'TL' && operands.length >= 1) {
        leading = parseFloat(operands[operands.length - 1].raw) || leading;
      } else if (op === 'Tm' && operands.length >= 6) {
        const nums = operands.slice(-6).map((t) => parseFloat(t.raw) || 0);
        tm = nums;
        tlm = [...nums];
        movedSinceLastShow = true;
      } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
        const tx = parseFloat(operands[operands.length - 2].raw) || 0;
        const ty = parseFloat(operands[operands.length - 1].raw) || 0;
        if (op === 'TD') leading = -ty;
        tlm = multiplyMatrices([1, 0, 0, 1, tx, ty], tlm);
        tm = [...tlm];
        movedSinceLastShow = true;
      } else if (op === 'T*') {
        tlm = multiplyMatrices([1, 0, 0, 1, 0, -leading], tlm);
        tm = [...tlm];
        movedSinceLastShow = true;
      } else if ((op === 'Tj' || op === "'" || op === '"') && operands.length >= 1) {
        if (op === "'" || op === '"') {
          tlm = multiplyMatrices([1, 0, 0, 1, 0, -leading], tlm);
          tm = [...tlm];
          movedSinceLastShow = true;
        }
        const arg = operands[operands.length - 1];
        if (arg.type === 'literal' || arg.type === 'hex') {
          const combined = multiplyMatrices(tm, ctm);
          const codec = codecs.get(currentFont);
          const decoded = decodeOperandTokens([arg], codec);
          const cleanText = decoded.text.replace(/\uFEFF/g, '');
          if (cleanText.trim()) {
            const entryIdx = entries.length;
            entries.push({
              streamIndex,
              replaceStart: arg.start,
              replaceEnd: arg.end,
              operator: op,
              fontName: currentFont,
              fontSize: currentSize * Math.hypot(combined[0], combined[1]),
              x: combined[4],
              y: combined[5],
              colorHex: currentColor,
              decodedText: cleanText,
              wasHex: decoded.wasHex,
              followsPrevWithoutMove: !movedSinceLastShow,
            });
            for (const mc of mcStack) {
              if (mc.isSanvix) mc.entryIndices.push(entryIdx);
            }
            movedSinceLastShow = false;
          }
        }
      } else if (op === 'TJ') {
        let arrStartIdx = -1;
        let arrEndIdx = -1;
        for (let k = operands.length - 1; k >= 0; k--) {
          if (arrEndIdx === -1 && operands[k].type === 'array-end') arrEndIdx = k;
          if (operands[k].type === 'array-start') {
            arrStartIdx = k;
            break;
          }
        }
        if (arrStartIdx >= 0 && arrEndIdx > arrStartIdx) {
          const slice = operands.slice(arrStartIdx, arrEndIdx + 1);
          const combined = multiplyMatrices(tm, ctm);
          const codec = codecs.get(currentFont);
          const decoded = decodeOperandTokens(slice, codec);
          const cleanText = decoded.text.replace(/\uFEFF/g, '');
          if (cleanText.trim()) {
            const entryIdx = entries.length;
            entries.push({
              streamIndex,
              replaceStart: slice[0].start,
              replaceEnd: slice[slice.length - 1].end,
              operator: 'TJ',
              fontName: currentFont,
              fontSize: currentSize * Math.hypot(combined[0], combined[1]),
              x: combined[4],
              y: combined[5],
              colorHex: currentColor,
              decodedText: cleanText,
              wasHex: decoded.wasHex,
              followsPrevWithoutMove: !movedSinceLastShow,
            });
            for (const mc of mcStack) {
              if (mc.isSanvix) mc.entryIndices.push(entryIdx);
            }
            movedSinceLastShow = false;
          }
        }
      }

      operands.length = 0;
    }
  }

  return entries;
}

function getPageDecodedStreams(page: PDFPage): Array<{ ref: PDFRef | null; stream: PDFStream; text: string }> {
  const contents = page.node.Contents();
  if (!contents) return [];

  const refs: Array<{ ref: PDFRef | null; obj: unknown }> = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const item = contents.get(i);
      const looked = page.doc.context.lookup(item);
      refs.push({ ref: item instanceof PDFRef ? item : null, obj: looked });
    }
  } else {
    const rawContents = page.node.get(PDFName.of('Contents'));
    refs.push({ ref: rawContents instanceof PDFRef ? rawContents : null, obj: contents });
  }

  const out: Array<{ ref: PDFRef | null; stream: PDFStream; text: string }> = [];
  for (const r of refs) {
    if (r.obj instanceof PDFRawStream) {
      const bytes = decodePDFRawStream(r.obj).decode();
      out.push({
        ref: r.ref,
        stream: r.obj,
        text: Buffer.from(bytes).toString('latin1'),
      });
    } else if (r.obj instanceof PDFStream) {
      const bytes = r.obj.getContents();
      out.push({
        ref: r.ref,
        stream: r.obj,
        text: Buffer.from(bytes).toString('latin1'),
      });
    }
  }
  return out;
}

function normalizeForMatch(s: string): string {
  return normalizeArabicPresentationForms(s).replace(/\s+/g, ' ').trim();
}

export async function applyPdfEdits(
  pdfBytes: Uint8Array,
  edits: ExistingTextEdit[],
  additions: AddedTextElement[],
  customNastaleeqBase64?: string | null
): Promise<{ pdfBytes: Uint8Array; diagnostics: EditDiagnostic[] }> {
  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  } catch {
    throw new Error('Invalid or corrupted PDF file.');
  }
  if (pdfDoc.isEncrypted) {
    throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool before editing.');
  }
  const bundle = new PdfFontBundle(pdfDoc, customNastaleeqBase64);
  const diagnostics: EditDiagnostic[] = [];
  const pages = pdfDoc.getPages();

  // Group edits and additions by 1-indexed page number
  const editsByPage = new Map<number, ExistingTextEdit[]>();
  for (const edit of edits) {
    const list = editsByPage.get(edit.pageNumber) ?? [];
    list.push(edit);
    editsByPage.set(edit.pageNumber, list);
  }

  const addsByPage = new Map<number, AddedTextElement[]>();
  for (const add of additions) {
    const list = addsByPage.get(add.pageNumber) ?? [];
    list.push(add);
    addsByPage.set(add.pageNumber, list);
  }

  for (const [pageNumber, pageEdits] of editsByPage.entries()) {
    const page = pages[pageNumber - 1];
    if (!page) continue;

    const codecs = buildFontCodecsForPage(page);
    const streams = getPageDecodedStreams(page);
    const streamTexts = streams.map((s) => s.text);
    const opEntries = extractStreamEntries(streamTexts, codecs);

    // Collect string patches per streamIndex
    const patchesByStream = new Map<number, Array<{ start: number; end: number; replacement: string }>>();
    const pendingOverlayDraw: Array<{ edit: ExistingTextEdit; maskedOverlay: boolean }> = [];

    for (const edit of pageEdits) {
      const targetNorm = normalizeForMatch(edit.originalText);

      // Find text operators sitting tightly on the same baseline band and within this cell's horizontal span
      const candidates = opEntries.filter((entry) => {
        const refSize = edit.isOcr
          ? Math.max(edit.fontSize, entry.fontSize, 8)
          : Math.min(Math.max(edit.fontSize, 8), Math.max(entry.fontSize, 8));
        const yTol = refSize * 0.58;
        const xLeftPad = Math.min(Math.max(edit.fontSize, 8) * 0.75, 12);
        const xRightPad = Math.min(Math.max(edit.fontSize, 8) * 0.35, 6);
        const yClose = Math.abs(entry.y - edit.y) <= yTol;
        const xClose = entry.x >= edit.x - xLeftPad && entry.x <= edit.x + edit.width + xRightPad;
        return yClose && xClose;
      });

      // Expand any /SanvixLine group whose ops sit inside this cell so dual-layer Urdu runs stay atomic
      const candidateSanvixKeys = Array.from(
        new Set(
          candidates
            .filter((c) => c.groupStart !== undefined && c.groupEnd !== undefined)
            .map((c) => `${c.streamIndex}:${c.groupStart}:${c.groupEnd}`)
        )
      );

      let matchedOps: TextOpEntry[] = [];
      const exactSingle = candidates.find((c) => normalizeForMatch(c.decodedText) === targetNorm);
      if (exactSingle) {
        matchedOps = [exactSingle];
      } else if (candidateSanvixKeys.length > 0 && !edit.isOcr) {
        // Test each overlapping /SanvixLine group independently rather than merging distinct columns
        const noSpaceTarget = targetNorm.replace(/\s+/g, '');
        for (const key of candidateSanvixKeys) {
          const [sIdxStr, gsStr, geStr] = key.split(':');
          const groupOps = opEntries.filter(
            (entry) =>
              entry.streamIndex === Number(sIdxStr) &&
              entry.groupStart === Number(gsStr) &&
              entry.groupEnd === Number(geStr)
          );
          const groupCombined = normalizeForMatch(groupOps.map((c) => c.decodedText).join(' '));
          const groupRevChars = normalizeForMatch(
            [...groupOps].reverse().map((c) => [...c.decodedText].reverse().join('')).join(' ')
          );
          const groupRevEach = normalizeForMatch(
            groupOps.map((c) => [...c.decodedText].reverse().join('')).join(' ')
          );
          const gNorm = groupCombined.replace(/\s+/g, '');
          const gRevC = groupRevChars.replace(/\s+/g, '');
          const gRevE = groupRevEach.replace(/\s+/g, '');
          if (
            gNorm === noSpaceTarget ||
            gRevC === noSpaceTarget ||
            gRevE === noSpaceTarget ||
            noSpaceTarget.includes(gNorm) ||
            gNorm.includes(noSpaceTarget) ||
            noSpaceTarget.includes(gRevC) ||
            gRevC.includes(noSpaceTarget)
          ) {
            matchedOps = groupOps;
            break;
          }
        }
      }

      if (matchedOps.length === 0 && candidates.length > 0 && !edit.isOcr) {
        // Split candidates horizontally if multiple adjacent table cells somehow fell near the boundary
        const sortedByX = [...candidates].sort((a, b) => a.x - b.x);
        const cellClusters: TextOpEntry[][] = [];
        for (const op of sortedByX) {
          const last = cellClusters[cellClusters.length - 1];
          if (!last) {
            cellClusters.push([op]);
            continue;
          }
          const prev = last[last.length - 1];
          const prevEstimatedWidth = Math.max(prev.decodedText.length * Math.max(prev.fontSize, 8) * 0.45, prev.fontSize);
          const gap = op.x - (prev.x + prevEstimatedWidth);
          if (!op.followsPrevWithoutMove && gap > Math.max(edit.fontSize, 8) * 1.15) {
            cellClusters.push([op]);
          } else {
            last.push(op);
          }
        }

        const noSpaceTarget = targetNorm.replace(/\s+/g, '');
        for (const cluster of cellClusters) {
          const combined = normalizeForMatch(cluster.map((c) => c.decodedText).join(' '));
          const revChars = normalizeForMatch(
            [...cluster].reverse().map((c) => [...c.decodedText].reverse().join('')).join(' ')
          );
          const revEach = normalizeForMatch(
            cluster.map((c) => [...c.decodedText].reverse().join('')).join(' ')
          );
          const noSpaceCombined = combined.replace(/\s+/g, '');
          const noSpaceRevChars = revChars.replace(/\s+/g, '');
          const noSpaceRevEach = revEach.replace(/\s+/g, '');

          if (
            noSpaceCombined === noSpaceTarget ||
            noSpaceRevChars === noSpaceTarget ||
            noSpaceRevEach === noSpaceTarget ||
            noSpaceCombined.includes(noSpaceTarget) ||
            noSpaceTarget.includes(noSpaceCombined) ||
            noSpaceRevChars.includes(noSpaceTarget) ||
            noSpaceTarget.includes(noSpaceRevChars) ||
            noSpaceRevEach.includes(noSpaceTarget) ||
            noSpaceTarget.includes(noSpaceRevEach)
          ) {
            matchedOps = cluster;
            break;
          }
        }
      }

      if (matchedOps.length === 0) {
        // Could be OCR scanned text or complex Form XObject — handle transparently
        if (edit.newText.trim() === '') {
          page.drawRectangle({
            x: edit.x - 2,
            y: edit.y - edit.fontSize * 0.25,
            width: edit.width + 4,
            height: edit.height + 4,
            color: rgb(1, 1, 1),
          });
          diagnostics.push({
            blockId: edit.blockId,
            status: 'overlay-fallback',
            message: edit.isOcr
              ? 'Removed scanned/OCR text region cleanly.'
              : 'Original text resides inside a nested Form XObject or vector outline; masked cleanly.',
          });
        } else {
          pendingOverlayDraw.push({ edit, maskedOverlay: true });
          diagnostics.push({
            blockId: edit.blockId,
            status: 'overlay-fallback',
            message: edit.isOcr
              ? 'Replaced OCR text from scanned page with embedded Unicode font.'
              : 'Text lives in a nested Form XObject or unsupported encoding; replaced using clean background mask + embedded font.',
          });
        }
        continue;
      }

      const isDelete = edit.newText.trim() === '';
      const primaryOp = matchedOps[0];
      const primaryCodec = codecs.get(primaryOp.fontName);

      // Check if this edit modifies a /SanvixLine BMC ... EMC dual-layer Urdu/Unicode block
      const sanvixGroups = new Set<string>();
      for (const op of matchedOps) {
        if (op.groupStart !== undefined && op.groupEnd !== undefined) {
          sanvixGroups.add(`${op.streamIndex}:${op.groupStart}:${op.groupEnd}`);
        }
      }

      const styleChanged =
        (primaryCodec && edit.fontFamily !== primaryCodec.fontFamilyHint) ||
        (primaryCodec && Boolean(edit.bold) !== Boolean(primaryCodec.bold)) ||
        Math.abs(edit.fontSize - primaryOp.fontSize) > 0.45 ||
        edit.colorHex.toLowerCase() !== primaryOp.colorHex.toLowerCase();

      // Can we replace directly inside the existing PDF content stream keeping the exact original font & style?
      const wantsCustomUrduFont =
        containsUrduOrArabic(edit.newText) ||
        edit.fontFamily === 'jameel-noori-nastaleeq' ||
        edit.fontFamily === 'noto-nastaliq-urdu' ||
        edit.fontFamily === 'noto-naskh-arabic';

      let inlineEncoded: string | null = null;
      if (
        !isDelete &&
        sanvixGroups.size === 0 &&
        !styleChanged &&
        matchedOps.length === 1 &&
        !wantsCustomUrduFont &&
        primaryCodec
      ) {
        if (primaryCodec.isTwoByte) {
          const hexStr = encodePdfHexString2Byte(edit.newText, primaryCodec.fromUnicode);
          if (hexStr) {
            inlineEncoded = primaryOp.operator === 'TJ' ? `[${hexStr}]` : hexStr;
          }
        } else {
          const litStr = encodePdfLiteralString(edit.newText, primaryCodec.fromUnicode);
          if (litStr) {
            inlineEncoded = primaryOp.operator === 'TJ' ? `[${litStr}]` : litStr;
          }
        }
      }

      if (inlineEncoded) {
        const list = patchesByStream.get(primaryOp.streamIndex) ?? [];
        list.push({
          start: primaryOp.replaceStart,
          end: primaryOp.replaceEnd,
          replacement: inlineEncoded,
        });
        patchesByStream.set(primaryOp.streamIndex, list);

        diagnostics.push({
          blockId: edit.blockId,
          status: 'stream-inline',
          message: 'Modified directly inside the PDF content stream preserving original embedded font.',
        });
      } else {
        // Clear matched dual-layer /SanvixLine spans cleanly first (strips both visual GIDs and 3-Tr text)
        const handledSanvixOps = new Set<TextOpEntry>();
        for (const groupKey of sanvixGroups) {
          const [sIdxStr, gsStr, geStr] = groupKey.split(':');
          const sIdx = Number(sIdxStr);
          const gs = Number(gsStr);
          const ge = Number(geStr);
          const list = patchesByStream.get(sIdx) ?? [];
          list.push({ start: gs, end: ge, replacement: '' });
          patchesByStream.set(sIdx, list);
          for (const op of matchedOps) {
            if (op.groupStart === gs && op.groupEnd === ge && op.streamIndex === sIdx) {
              handledSanvixOps.add(op);
            }
          }
        }

        // Clear any standard stream operators not inside a handled /SanvixLine span
        for (const op of matchedOps) {
          if (handledSanvixOps.has(op)) continue;
          const list = patchesByStream.get(op.streamIndex) ?? [];
          list.push({
            start: op.replaceStart,
            end: op.replaceEnd,
            replacement: op.operator === 'TJ' ? '[()]' : '()',
          });
          patchesByStream.set(op.streamIndex, list);
        }

        if (isDelete) {
          diagnostics.push({
            blockId: edit.blockId,
            status: 'stream-inline',
            message: 'Deleted text directly from the PDF content stream.',
          });
        } else {
          pendingOverlayDraw.push({ edit, maskedOverlay: false });
          diagnostics.push({
            blockId: edit.blockId,
            status: 'stream-replace-font',
            message: containsUrduOrArabic(edit.newText)
              ? 'Removed original stream text and rendered shaped Urdu Nastaleeq text at exact position.'
              : 'Removed original stream text and rendered embedded Unicode replacement preserving style.',
          });
        }
      }
    }

    // Apply stream patches in reverse offset order per stream
    for (const [streamIdx, patches] of patchesByStream.entries()) {
      const targetStream = streams[streamIdx];
      if (!targetStream) continue;

      // Deduplicate overlapping patches
      const sorted = [...patches].sort((a, b) => b.start - a.start);
      let updatedText = targetStream.text;
      let lastStart = Infinity;
      for (const p of sorted) {
        if (p.end > lastStart) continue;
        updatedText = updatedText.slice(0, p.start) + p.replacement + updatedText.slice(p.end);
        lastStart = p.start;
      }

      const newStream = pdfDoc.context.flateStream(Buffer.from(updatedText, 'latin1'));
      if (targetStream.ref) {
        pdfDoc.context.assign(targetStream.ref, newStream);
      } else {
        const newRef = pdfDoc.context.register(newStream);
        const contents = page.node.Contents();
        if (contents instanceof PDFArray) {
          contents.set(streamIdx, newRef);
        } else {
          page.node.set(PDFName.of('Contents'), newRef);
        }
      }
    }

    // Draw replaced text that used stream-replace-font or overlay-fallback
    for (const { edit, maskedOverlay } of pendingOverlayDraw) {
      if (maskedOverlay) {
        page.drawRectangle({
          x: edit.x - 2,
          y: edit.y - edit.fontSize * 0.25,
          width: edit.width + 4,
          height: edit.height + 4,
          color: rgb(1, 1, 1),
        });
      }

      await drawShapedTextLine({
        page,
        bundle,
        text: edit.newText,
        x: edit.x,
        y: edit.y,
        maxWidth: edit.width,
        fontSize: edit.fontSize,
        fontFamily: edit.fontFamily,
        alignment: edit.alignment,
        direction: edit.direction,
        colorHex: edit.colorHex,
        bold: Boolean(edit.bold),
      });
    }
  }

  // Apply separately added new text elements
  for (const [pageNumber, pageAdds] of addsByPage.entries()) {
    const page = pages[pageNumber - 1];
    if (!page) continue;

    for (const add of pageAdds) {
      if (!add.text.trim()) continue;
      const lines = add.text.split(/\r?\n/);
      const lineHeight = add.fontSize * (containsUrduOrArabic(add.text) ? 1.8 : 1.35);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        await drawShapedTextLine({
          page,
          bundle,
          text: line,
          x: add.x,
          y: add.y - i * lineHeight,
          fontSize: add.fontSize,
          fontFamily: add.fontFamily,
          alignment: add.alignment,
          direction: add.direction,
          colorHex: add.colorHex,
          bold: Boolean(add.bold),
        });
      }

      diagnostics.push({
        blockId: add.id,
        status: 'added',
        message: 'Added new text element.',
      });
    }
  }

  const outBytes = await pdfDoc.save();
  return { pdfBytes: outBytes, diagnostics };
}
