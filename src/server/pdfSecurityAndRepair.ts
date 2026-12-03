import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  rgb,
} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;

const GS_BIN = '/usr/bin/gs';
const ICC_RGB_PATH = '/usr/share/ghostscript/9.55.0/iccprofiles/default_rgb.icc';

export interface RepairPdfResult {
  bytes: Uint8Array;
  engine: 'ghostscript' | 'pdf-lib';
  pageCount: number;
  notes: string[];
}

export async function repairPdfBuffer(inputBytes: Uint8Array): Promise<RepairPdfResult> {
  if (!inputBytes || inputBytes.length < 8) {
    throw new Error('Uploaded file is empty or too small to be a PDF.');
  }
  const headerSlice = Buffer.from(inputBytes.slice(0, 1024)).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw new Error('File does not contain a PDF header (%PDF-). Only PDF files can be repaired.');
  }

  let preCheckEncrypted = false;
  try {
    const pre = await PDFDocument.load(inputBytes, {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
      updateMetadata: false,
    });
    preCheckEncrypted = pre.isEncrypted;
  } catch {
    // Damaged xref/object table — proceed to Ghostscript recovery
  }
  if (preCheckEncrypted) {
    throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool before repairing.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanvix-repair-'));
  const inPath = path.join(tmpDir, 'damaged.pdf');
  const outPath = path.join(tmpDir, 'repaired.pdf');
  const notes: string[] = [];

  try {
    fs.writeFileSync(inPath, inputBytes);

    try {
      const { stderr } = await execFileAsync(
        GS_BIN,
        [
          '-sDEVICE=pdfwrite',
          '-dNOPAUSE',
          '-dBATCH',
          '-dQUIET',
          '-dSAFER',
          '-dCompatibilityLevel=1.5',
          `-sOutputFile=${outPath}`,
          inPath,
        ],
        { timeout: 45000 }
      );
      if (stderr && stderr.trim()) {
        notes.push('Ghostscript recovered cross-reference entries and stream objects.');
      }
      if (fs.existsSync(outPath)) {
        const repairedBytes = new Uint8Array(fs.readFileSync(outPath));
        const loaded = await PDFDocument.load(repairedBytes, { ignoreEncryption: true });
        if (loaded.isEncrypted) {
          throw new Error('This PDF is password-protected. Please unlock it first.');
        }
        const pageCount = loaded.getPageCount();
        if (pageCount > 0) {
          notes.push(`Rebuilt PDF structure with ${pageCount} readable page(s) via Ghostscript.`);
          return {
            bytes: repairedBytes,
            engine: 'ghostscript',
            pageCount,
            notes,
          };
        }
      }
    } catch {
      notes.push('Ghostscript could not repair stream directly; attempting structural pdf-lib recovery.');
    }

    // Fallback: pdf-lib tolerant parser + re-serialization
    const loaded = await PDFDocument.load(inputBytes, {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
      updateMetadata: false,
    });
    if (loaded.isEncrypted) {
      throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool first.');
    }
    const pageCount = loaded.getPageCount();
    if (pageCount === 0) {
      throw new Error('No recoverable pages found in the uploaded PDF.');
    }
    const cleanBytes = await loaded.save({ useObjectStreams: false });
    notes.push(`Recovered ${pageCount} page(s) and rebuilt clean XRef table.`);
    return {
      bytes: cleanBytes,
      engine: 'pdf-lib',
      pageCount,
      notes,
    };
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `Unable to repair this PDF: ${err.message}`
        : 'Unable to repair this damaged PDF file.'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export type PdfAConformance = '1b' | '2b' | '3b';

export interface PdfAConversionResult {
  bytes: Uint8Array;
  conformance: PdfAConformance;
  valid: boolean;
  pageCount: number;
  checks: Array<{ label: string; passed: boolean; detail: string }>;
}

export async function convertToPdfABuffer(
  inputBytes: Uint8Array,
  conformance: PdfAConformance = '2b',
  title = 'Sanvix PDF/A Archive'
): Promise<PdfAConversionResult> {
  if (!inputBytes || inputBytes.length < 8) {
    throw new Error('Invalid PDF input for PDF/A conversion.');
  }
  const headerSlice = Buffer.from(inputBytes.slice(0, 1024)).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw new Error('Invalid file: please upload a valid PDF document.');
  }
  try {
    const checkDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
    if (checkDoc.isEncrypted) {
      throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool before converting to PDF/A.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('password-protected')) {
      throw err;
    }
    throw new Error('This PDF appears damaged or unreadable. Try Repair PDF before converting to PDF/A.');
  }

  const partNumber = conformance === '1b' ? '1' : conformance === '3b' ? '3' : '2';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanvix-pdfa-'));
  const inPath = path.join(tmpDir, 'input.pdf');
  const outPath = path.join(tmpDir, 'output-pdfa.pdf');
  const iccLocal = path.join(tmpDir, 'srgb.icc');
  const defPsPath = path.join(tmpDir, 'pdfa_def.ps');

  try {
    fs.writeFileSync(inPath, inputBytes);
    if (!fs.existsSync(ICC_RGB_PATH)) {
      throw new Error('Server ICC RGB color profile not found for PDF/A generation.');
    }
    fs.copyFileSync(ICC_RGB_PATH, iccLocal);

    const safeTitle = title.replace(/[()\\]/g, ' ').slice(0, 120) || 'Sanvix Archive';
    const defPs = `%!
[ /Title (${safeTitle}) /DOCINFO pdfmark
/ICCProfile (${iccLocal}) def
[/_objdef {icc_PDFA} /type /stream /OBJ pdfmark
[{icc_PDFA} << /N 3 >> /PUT pdfmark
[{icc_PDFA} ICCProfile (r) file /PUT pdfmark
[/_objdef {OutputIntent_PDFA} /type /dict /OBJ pdfmark
[{OutputIntent_PDFA} <<
  /Type /OutputIntent
  /S /GTS_PDFA1
  /DestOutputProfile {icc_PDFA}
  /OutputConditionIdentifier (sRGB IEC61966-2.1)
>> /PUT pdfmark
[{Catalog} << /OutputIntents [ {OutputIntent_PDFA} ] >> /PUT pdfmark
`;
    fs.writeFileSync(defPsPath, defPs, 'utf8');

    try {
      await execFileAsync(
        GS_BIN,
        [
          '-q',
          `-dPDFA=${partNumber}`,
          '-dBATCH',
          '-dNOPAUSE',
          '-dSAFER',
          `--permit-file-read=${tmpDir}/`,
          '-sColorConversionStrategy=RGB',
          '-sProcessColorModel=DeviceRGB',
          '-dPDFACompatibilityPolicy=1',
          '-sDEVICE=pdfwrite',
          `-sOutputFile=${outPath}`,
          defPsPath,
          inPath,
        ],
        { timeout: 60000 }
      );
    } catch {
      throw new Error('PDF/A archival conversion failed for this PDF. Try repairing the document first.');
    }

    if (!fs.existsSync(outPath)) {
      throw new Error('Archival engine failed to produce PDF/A output.');
    }

    const outBytes = new Uint8Array(fs.readFileSync(outPath));
    const rawLatin = Buffer.from(outBytes).toString('latin1');
    const doc = await PDFDocument.load(outBytes, { ignoreEncryption: false });
    const pageCount = doc.getPageCount();

    const hasPdfHeader = rawLatin.startsWith('%PDF-');
    const hasXmpPdfAid =
      rawLatin.includes('pdfaid:part') ||
      rawLatin.includes('pdfaid') ||
      rawLatin.includes('http://www.aiim.org/pdfa/ns/id/');
    const hasOutputIntent = rawLatin.includes('/OutputIntents') && rawLatin.includes('/GTS_PDFA1');
    const hasNoEncryption = !rawLatin.includes('/Encrypt');
    const hasPages = pageCount > 0;

    const checks = [
      {
        label: 'Valid PDF Structure & Pages',
        passed: hasPdfHeader && hasPages,
        detail: hasPages ? `${pageCount} archival page(s) verified.` : 'No pages found.',
      },
      {
        label: `PDF/A-${conformance.toUpperCase()} XMP Metadata`,
        passed: hasXmpPdfAid,
        detail: hasXmpPdfAid
          ? `XMP pdfaid conformance identifier embedded (Part ${partNumber}).`
          : 'Missing XMP pdfaid schema.',
      },
      {
        label: 'Device-Independent sRGB OutputIntent',
        passed: hasOutputIntent,
        detail: hasOutputIntent
          ? 'Embedded sRGB IEC61966-2.1 ICC output intent profile.'
          : 'Missing GTS_PDFA1 OutputIntents profile.',
      },
      {
        label: 'Encryption Free (Archival Requirement)',
        passed: hasNoEncryption,
        detail: hasNoEncryption ? 'Document contains no encryption dictionary.' : 'Encrypted PDF is invalid for PDF/A.',
      },
    ];

    return {
      bytes: outBytes,
      conformance,
      valid: checks.every((c) => c.passed),
      pageCount,
      checks,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export interface ProtectPdfOptions {
  userPassword?: string;
  ownerPassword?: string;
  allowPrint: boolean;
  allowCopy: boolean;
  allowModify: boolean;
}

export async function protectPdfBuffer(
  inputBytes: Uint8Array,
  options: ProtectPdfOptions
): Promise<{ bytes: Uint8Array; pageCount: number; permissionsApplied: string[] }> {
  const userPass = (options.userPassword ?? '').trim();
  const ownerPass = (options.ownerPassword ?? '').trim();

  if (!userPass && !ownerPass) {
    throw new Error('Provide at least a Document Open Password or an Owner Permissions Password.');
  }
  if (!inputBytes || inputBytes.length < 8) {
    throw new Error('Uploaded file is empty or too small to be a PDF.');
  }
  const headerSlice = Buffer.from(inputBytes.slice(0, 1024)).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw new Error('Invalid file: please upload a valid PDF document.');
  }
  try {
    const checkDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
    if (checkDoc.isEncrypted) {
      throw new Error('This PDF is already password-protected. Unlock it first before applying new protection.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('already password-protected')) {
      throw err;
    }
    throw new Error('Invalid or corrupted PDF file. Please repair it before protecting.');
  }

  // Standard PDF Rev 3 permissions bitmask:
  // Base locked value -3904 (bits 7..12 set for Rev3 negative representation with restricted print/modify/copy/annot).
  // Bit 3 (4): print; Bit 4 (8): modify; Bit 5 (16): copy; Bit 6 (32): annot/forms; Bit 12 (2048): high-quality print
  let permissions = -3904;
  const permissionsApplied: string[] = [];
  if (options.allowPrint) {
    permissions |= 4 | 2048;
    permissionsApplied.push('Printing allowed');
  } else {
    permissionsApplied.push('Printing restricted');
  }
  if (options.allowCopy) {
    permissions |= 16;
    permissionsApplied.push('Text copying allowed');
  } else {
    permissionsApplied.push('Text copying restricted');
  }
  if (options.allowModify) {
    permissions |= 8 | 32;
    permissionsApplied.push('Editing/forms allowed');
  } else {
    permissionsApplied.push('Editing/forms restricted');
  }

  const effectiveOwner = ownerPass || `${userPass}_owner`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanvix-protect-'));
  const inPath = path.join(tmpDir, 'input.pdf');
  const outPath = path.join(tmpDir, 'protected.pdf');

  try {
    fs.writeFileSync(inPath, inputBytes);
    const gsArgs = [
      '-q',
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      '-sDEVICE=pdfwrite',
      `-sOwnerPassword=${effectiveOwner}`,
      ...(userPass ? [`-sUserPassword=${userPass}`] : []),
      '-dEncryptionR=3',
      '-dKeyLength=128',
      `-dPermissions=${permissions}`,
      `-sOutputFile=${outPath}`,
      inPath,
    ];

    try {
      await execFileAsync(GS_BIN, gsArgs, { timeout: 45000 });
    } catch {
      throw new Error('Could not encrypt this PDF. Ensure it is unlocked and structurally valid.');
    }
    if (!fs.existsSync(outPath)) {
      throw new Error('Failed to generate encrypted PDF output.');
    }

    const outBytes = new Uint8Array(fs.readFileSync(outPath));
    const loaded = await PDFDocument.load(outBytes, { ignoreEncryption: true });
    if (!loaded.isEncrypted) {
      throw new Error('Output verification failed: encryption dictionary missing.');
    }

    return {
      bytes: outBytes,
      pageCount: loaded.getPageCount(),
      permissionsApplied,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function unlockPdfBuffer(
  inputBytes: Uint8Array,
  password: string,
  authorized: boolean
): Promise<{ bytes: Uint8Array; pageCount: number; hadEncryption: boolean }> {
  if (!authorized) {
    throw new Error('Authorization confirmation is required before unlocking a protected PDF.');
  }
  if (!inputBytes || inputBytes.length < 8) {
    throw new Error('Uploaded file is empty or too small to be a PDF.');
  }
  const headerSlice = Buffer.from(inputBytes.slice(0, 1024)).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw new Error('Invalid file: please upload a valid PDF document.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanvix-unlock-'));
  const inPath = path.join(tmpDir, 'locked.pdf');
  const outPath = path.join(tmpDir, 'unlocked.pdf');

  try {
    fs.writeFileSync(inPath, inputBytes);

    let hadEncryption = false;
    try {
      const checkDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
      hadEncryption = checkDoc.isEncrypted;
    } catch {
      hadEncryption = true;
    }

    const args = [
      '-q',
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      '-sDEVICE=pdfwrite',
      ...(password ? [`-sPDFPassword=${password}`] : []),
      `-sOutputFile=${outPath}`,
      inPath,
    ];

    try {
      await execFileAsync(GS_BIN, args, { timeout: 45000 });
    } catch {
      throw new Error(
        password
          ? 'Incorrect PDF password. Access cannot be unlocked without the valid password.'
          : 'This PDF requires a valid open password. Enter the authorized password to unlock.'
      );
    }

    if (!fs.existsSync(outPath)) {
      throw new Error('Failed to write unlocked PDF.');
    }

    const outBytes = new Uint8Array(fs.readFileSync(outPath));
    const verifyDoc = await PDFDocument.load(outBytes, { ignoreEncryption: false });
    return {
      bytes: outBytes,
      pageCount: verifyDoc.getPageCount(),
      hadEncryption,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export interface RedactionRegion {
  pageNumber: number; // 1-indexed
  x: number; // PDF points from left
  y: number; // PDF points from bottom
  width: number;
  height: number;
}

interface RedactStreamToken {
  type: 'literal' | 'hex' | 'name' | 'number' | 'operator' | 'array-start' | 'array-end' | 'dict-start' | 'dict-end';
  raw: string;
  start: number;
  end: number;
}

function tokenizeStreamForRedaction(src: string): RedactStreamToken[] {
  const tokens: RedactStreamToken[] = [];
  const len = src.length;
  let i = 0;

  while (i < len) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0') {
      i++;
      continue;
    }
    if (ch === '%') {
      while (i < len && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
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
    if (ch === '/') {
      const start = i;
      i++;
      while (i < len && !/[\s()<>[\]{}/%]/.test(src[i])) i++;
      tokens.push({ type: 'name', raw: src.slice(start, i), start, end: i });
      continue;
    }
    const start = i;
    while (i < len && !/[\s()<>[\]{}/%]/.test(src[i])) i++;
    const word = src.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'number', raw: word, start, end: i });
    } else {
      tokens.push({ type: 'operator', raw: word, start, end: i });
    }
  }
  return tokens;
}

function mulMat(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

function getDecodedStreamsForPage(page: PDFPage): Array<{ ref: PDFRef | null; text: string }> {
  const contents = page.node.Contents();
  if (!contents) return [];
  const refs: Array<{ ref: PDFRef | null; obj: unknown }> = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const item = contents.get(i);
      refs.push({ ref: item instanceof PDFRef ? item : null, obj: page.doc.context.lookup(item) });
    }
  } else {
    const raw = page.node.get(PDFName.of('Contents'));
    refs.push({ ref: raw instanceof PDFRef ? raw : null, obj: contents });
  }
  const out: Array<{ ref: PDFRef | null; text: string }> = [];
  for (const r of refs) {
    if (r.obj instanceof PDFRawStream) {
      out.push({ ref: r.ref, text: Buffer.from(decodePDFRawStream(r.obj).decode()).toString('latin1') });
    } else if (r.obj instanceof PDFStream) {
      out.push({ ref: r.ref, text: Buffer.from(r.obj.getContents()).toString('latin1') });
    }
  }
  return out;
}

function rectsOverlap(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number
): boolean {
  return ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1;
}

/**
 * Permanently strips PDF text operators overlapping redaction boxes via pdfjs item positions +
 * content stream coordinate tracking, then masks the area with opaque rectangles.
 */
export async function redactPdfRegions(
  inputBytes: Uint8Array,
  regions: RedactionRegion[],
  fillColorHex = '#0f172a'
): Promise<{ bytes: Uint8Array; operatorsRemoved: number; regionsApplied: number }> {
  if (!regions || regions.length === 0) {
    throw new Error('Select at least one region to redact.');
  }

  const cleanHex = fillColorHex.replace('#', '');
  const rByte = /^[0-9a-fA-F]{6}$/.test(cleanHex) ? parseInt(cleanHex.slice(0, 2), 16) / 255 : 0.06;
  const gByte = /^[0-9a-fA-F]{6}$/.test(cleanHex) ? parseInt(cleanHex.slice(2, 4), 16) / 255 : 0.09;
  const bByte = /^[0-9a-fA-F]{6}$/.test(cleanHex) ? parseInt(cleanHex.slice(4, 6), 16) / 255 : 0.16;

  // Step 1: Use pdfjs-dist to find exact text item bounding boxes inside redaction areas
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(inputBytes), verbosity: 0 });
  let pdfJsDoc: pdfjsLib.PDFDocumentProxy | null = null;

  try {
    let pdfDoc: PDFDocument;
    try {
      pdfDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
    } catch {
      throw new Error('Invalid or corrupted PDF file.');
    }
    if (pdfDoc.isEncrypted) {
      throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool before redacting.');
    }

    try {
      pdfJsDoc = await loadingTask.promise;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : '';
      if (name === 'PasswordException' || /password/i.test(msg)) {
        throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool before redacting.');
      }
      throw new Error('Unable to parse this PDF for redaction.');
    }

    const pages = pdfDoc.getPages();

    let operatorsRemoved = 0;
    let regionsApplied = 0;

    const byPage = new Map<number, RedactionRegion[]>();
    for (const reg of regions) {
      const list = byPage.get(reg.pageNumber) ?? [];
      list.push(reg);
      byPage.set(reg.pageNumber, list);
    }

    for (const [pageNumber, pageRegions] of byPage.entries()) {
      const page = pages[pageNumber - 1];
      if (!page) continue;

      // Also collect exact matched text item boxes from pdfjs for precise overlap matching
      const jsPage = await pdfJsDoc.getPage(pageNumber);
      const tc = await jsPage.getTextContent();
      const targetBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = pageRegions.map((reg) => ({
        x1: reg.x,
        y1: reg.y,
        x2: reg.x + reg.width,
        y2: reg.y + reg.height,
      }));
      for (const item of tc.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const ix = item.transform[4];
        const iy = item.transform[5];
        const ih = Math.hypot(item.transform[0], item.transform[1]) || item.height || 12;
        const iw = item.width || ih * 0.6;
        const hit = pageRegions.some((reg) =>
          rectsOverlap(
            ix,
            iy - ih * 0.25,
            ix + iw,
            iy + ih * 0.9,
            reg.x,
            reg.y,
            reg.x + reg.width,
            reg.y + reg.height
          )
        );
        if (hit) {
          targetBoxes.push({ x1: ix - 2, y1: iy - ih * 0.4, x2: ix + iw + 2, y2: iy + ih });
        }
      }

      // Strip overlapping text operators inside page content streams
      const streams = getDecodedStreamsForPage(page);
      for (let streamIdx = 0; streamIdx < streams.length; streamIdx++) {
        const streamObj = streams[streamIdx];
        const src = streamObj.text;
        const tokens = tokenizeStreamForRedaction(src);
        const patches: Array<{ start: number; end: number; replacement: string }> = [];

        let ctm = [1, 0, 0, 1, 0, 0];
        const stack: number[][] = [];
        let tm = [1, 0, 0, 1, 0, 0];
        let tlm = [1, 0, 0, 1, 0, 0];
        let leading = 14;
        let currentSize = 12;

        const operands: RedactStreamToken[] = [];
        let inArray = false;
        let arrayTokens: RedactStreamToken[] = [];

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
            stack.push([...ctm]);
          } else if (op === 'Q') {
            ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
          } else if (op === 'cm' && operands.length >= 6) {
            const nums = operands.slice(-6).map((t) => parseFloat(t.raw) || 0);
            ctm = mulMat(nums, ctm);
          } else if (op === 'BT') {
            tm = [1, 0, 0, 1, 0, 0];
            tlm = [1, 0, 0, 1, 0, 0];
          } else if (op === 'Tf' && operands.length >= 2) {
            currentSize = parseFloat(operands[operands.length - 1].raw) || currentSize;
          } else if (op === 'TL' && operands.length >= 1) {
            leading = parseFloat(operands[operands.length - 1].raw) || leading;
          } else if (op === 'Tm' && operands.length >= 6) {
            const nums = operands.slice(-6).map((t) => parseFloat(t.raw) || 0);
            tm = nums;
            tlm = [...nums];
          } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
            const tx = parseFloat(operands[operands.length - 2].raw) || 0;
            const ty = parseFloat(operands[operands.length - 1].raw) || 0;
            if (op === 'TD') leading = -ty;
            tlm = mulMat([1, 0, 0, 1, tx, ty], tlm);
            tm = [...tlm];
          } else if (op === 'T*') {
            tlm = mulMat([1, 0, 0, 1, 0, -leading], tlm);
            tm = [...tlm];
          } else if ((op === 'Tj' || op === "'" || op === '"') && operands.length >= 1) {
            if (op === "'" || op === '"') {
              tlm = mulMat([1, 0, 0, 1, 0, -leading], tlm);
              tm = [...tlm];
            }
            const arg = operands[operands.length - 1];
            if (arg.type === 'literal' || arg.type === 'hex') {
              const combined = mulMat(tm, ctm);
              const px = combined[4];
              const py = combined[5];
              const fsPts = currentSize * Math.hypot(combined[0], combined[1]);
              const estWidth = Math.max(fsPts * 0.6, arg.raw.length * fsPts * 0.35);
              const overlaps = targetBoxes.some((b) =>
                rectsOverlap(px, py - fsPts * 0.2, px + estWidth, py + fsPts * 0.9, b.x1, b.y1, b.x2, b.y2)
              );
              if (overlaps) {
                patches.push({ start: arg.start, end: arg.end, replacement: '()' });
                operatorsRemoved++;
              }
            }
          } else if (op === 'TJ') {
            let arrStart = -1;
            let arrEnd = -1;
            for (let k = operands.length - 1; k >= 0; k--) {
              if (arrEnd === -1 && operands[k].type === 'array-end') arrEnd = k;
              if (operands[k].type === 'array-start') {
                arrStart = k;
                break;
              }
            }
            if (arrStart >= 0 && arrEnd > arrStart) {
              const slice = operands.slice(arrStart, arrEnd + 1);
              const combined = mulMat(tm, ctm);
              const px = combined[4];
              const py = combined[5];
              const fsPts = currentSize * Math.hypot(combined[0], combined[1]);
              const strLen = slice.filter((t) => t.type === 'literal' || t.type === 'hex').reduce((s, t) => s + t.raw.length, 0);
              const estWidth = Math.max(fsPts * 0.6, strLen * fsPts * 0.3);
              const overlaps = targetBoxes.some((b) =>
                rectsOverlap(px, py - fsPts * 0.2, px + estWidth, py + fsPts * 0.9, b.x1, b.y1, b.x2, b.y2)
              );
              if (overlaps) {
                patches.push({
                  start: slice[0].start,
                  end: slice[slice.length - 1].end,
                  replacement: '[()]',
                });
                operatorsRemoved++;
              }
            }
          }
          operands.length = 0;
        }

        if (patches.length > 0) {
          patches.sort((a, b) => b.start - a.start);
          let updated = src;
          let lastStart = Infinity;
          for (const p of patches) {
            if (p.end > lastStart) continue;
            updated = updated.slice(0, p.start) + p.replacement + updated.slice(p.end);
            lastStart = p.start;
          }
          const newStream = pdfDoc.context.flateStream(Buffer.from(updated, 'latin1'));
          if (streamObj.ref) {
            pdfDoc.context.assign(streamObj.ref, newStream);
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
      }

      // Draw permanent opaque redaction bars over selected regions
      for (const reg of pageRegions) {
        page.drawRectangle({
          x: reg.x,
          y: reg.y,
          width: reg.width,
          height: reg.height,
          color: rgb(rByte, gByte, bByte),
        });
        regionsApplied++;
      }
    }

    const outBytes = await pdfDoc.save();
    return {
      bytes: outBytes,
      operatorsRemoved,
      regionsApplied,
    };
  } finally {
    await loadingTask.destroy();
  }
}
