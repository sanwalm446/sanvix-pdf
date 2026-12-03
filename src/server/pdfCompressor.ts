import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PDFDocument } from 'pdf-lib';
import type { CompressionLevel } from '../types/pdf';

const execFileAsync = promisify(execFile);

const GS_PRESETS: Record<CompressionLevel, { pdfSettings: string; colorRes: number; grayRes: number }> = {
  low: { pdfSettings: '/printer', colorRes: 200, grayRes: 200 },
  medium: { pdfSettings: '/ebook', colorRes: 120, grayRes: 120 },
  high: { pdfSettings: '/screen', colorRes: 72, grayRes: 72 },
};

export async function compressPdfBuffer(
  inputBytes: Uint8Array,
  level: CompressionLevel
): Promise<{
  bytes: Uint8Array;
  originalSize: number;
  compressedSize: number;
  engine: 'ghostscript' | 'pdf-lib';
}> {
  const originalSize = inputBytes.length;

  let parsedDoc: PDFDocument;
  try {
    parsedDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
  } catch {
    throw new Error('Invalid or corrupted PDF file. Try Repair PDF first.');
  }
  if (parsedDoc.isEncrypted) {
    throw new Error('This PDF is password-protected. Please unlock it using the Unlock PDF tool before compressing.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanvix-compress-'));
  const inputPath = path.join(tmpDir, 'input.pdf');
  const outputPath = path.join(tmpDir, 'output.pdf');

  try {
    fs.writeFileSync(inputPath, inputBytes);
    const preset = GS_PRESETS[level] ?? GS_PRESETS.medium;

    try {
      await execFileAsync(
        '/usr/bin/gs',
        [
          '-sDEVICE=pdfwrite',
          '-dCompatibilityLevel=1.4',
          `-dPDFSETTINGS=${preset.pdfSettings}`,
          '-dNOPAUSE',
          '-dQUIET',
          '-dBATCH',
          '-dDetectDuplicateImages=true',
          '-dCompressFonts=true',
          '-dSubsetFonts=true',
          `-dColorImageResolution=${preset.colorRes}`,
          `-dGrayImageResolution=${preset.grayRes}`,
          `-sOutputFile=${outputPath}`,
          inputPath,
        ],
        { timeout: 45000 }
      );

      if (fs.existsSync(outputPath)) {
        const gsBytes = new Uint8Array(fs.readFileSync(outputPath));
        // Only return Ghostscript output if it's valid and actually smaller (or equal)
        if (gsBytes.length > 0 && gsBytes.length <= originalSize) {
          return {
            bytes: gsBytes,
            originalSize,
            compressedSize: gsBytes.length,
            engine: 'ghostscript',
          };
        }
      }
    } catch {
      // Fall back to structural pdf-lib re-serialization if Ghostscript is unavailable or fails
    }

    const reserialized = await parsedDoc.save({ useObjectStreams: true });
    const chosen = reserialized.length < originalSize ? reserialized : inputBytes;

    return {
      bytes: chosen,
      originalSize,
      compressedSize: chosen.length,
      engine: 'pdf-lib',
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
