import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PDFDocument } from 'pdf-lib';

const execFileAsync = promisify(execFile);
const CHROME_HEADLESS_BIN = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

export interface HtmlToPdfOptions {
  paperSize: 'a4' | 'letter' | 'legal';
  orientation: 'portrait' | 'landscape';
  marginMm: number;
}

const PRIVATE_OR_LOCAL_URL_RE =
  /^(?:file:|javascript:|vbscript:|data:text\/html|https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|169\.254\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+))/i;

export function sanitizeHtmlForPdf(rawHtml: string): {
  sanitizedHtml: string;
  strippedCount: number;
} {
  let strippedCount = 0;
  let html = rawHtml || '';

  const patterns: RegExp[] = [
    /<script\b[^>]*>[\s\S]*?<\/script>/gi,
    /<script\b[^>]*\/?>/gi,
    /<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi,
    /<object\b[^>]*>[\s\S]*?<\/object>/gi,
    /<embed\b[^>]*>/gi,
    /<applet\b[^>]*>[\s\S]*?<\/applet>/gi,
    /<base\b[^>]*>/gi,
    /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi,
  ];

  for (const re of patterns) {
    html = html.replace(re, () => {
      strippedCount++;
      return '';
    });
  }

  // Strip inline event handlers like onclick="..."
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, () => {
    strippedCount++;
    return '';
  });

  // Neutralize dangerous or internal SSRF URLs in src/href/url(...)
  html = html.replace(
    /\b(src|href|action|poster)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (full, attr: string, dbl?: string, sgl?: string) => {
      const val = (dbl ?? sgl ?? '').trim();
      if (PRIVATE_OR_LOCAL_URL_RE.test(val)) {
        strippedCount++;
        return `${attr}="about:blank"`;
      }
      return full;
    }
  );

  html = html.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (full, _q: string, urlVal: string) => {
    if (PRIVATE_OR_LOCAL_URL_RE.test(urlVal.trim())) {
      strippedCount++;
      return 'url("")';
    }
    return full;
  });

  return { sanitizedHtml: html, strippedCount };
}

export async function convertHtmlToPdfBuffer(
  rawHtml: string,
  options: HtmlToPdfOptions = { paperSize: 'a4', orientation: 'portrait', marginMm: 14 }
): Promise<{ bytes: Uint8Array; pageCount: number; strippedDangerousElements: number }> {
  if (!rawHtml || !rawHtml.trim()) {
    throw new Error('Please provide HTML content or upload an HTML file.');
  }

  const { sanitizedHtml, strippedCount } = sanitizeHtmlForPdf(rawHtml);

  const paperCss = options.paperSize === 'letter' ? 'Letter' : options.paperSize === 'legal' ? 'Legal' : 'A4';
  const margin = Math.max(0, Math.min(40, Math.round(options.marginMm)));
  const pageStyle = `<style id="sanvix-page-setup">
    @page { size: ${paperCss} ${options.orientation}; margin: ${margin}mm; }
    @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style>`;

  let fullDocument = sanitizedHtml;
  if (!/<html[\s>]/i.test(fullDocument)) {
    fullDocument = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  ${pageStyle}
  <style>
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #0f172a; line-height: 1.55; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 10px; text-align: left; }
  </style>
</head>
<body>${sanitizedHtml}</body>
</html>`;
  } else if (/<\/head>/i.test(fullDocument)) {
    fullDocument = fullDocument.replace(/<\/head>/i, `${pageStyle}</head>`);
  } else {
    fullDocument = fullDocument.replace(/<html([^>]*)>/i, `<html$1><head>${pageStyle}</head>`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanvix-html2pdf-'));
  const htmlPath = path.join(tmpDir, 'document.html');
  const pdfPath = path.join(tmpDir, 'output.pdf');

  try {
    fs.writeFileSync(htmlPath, fullDocument, 'utf8');

    await execFileAsync(
      CHROME_HEADLESS_BIN,
      [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--no-pdf-header-footer',
        '--proxy-server=direct://',
        '--host-resolver-rules=MAP * ~NOTFOUND',
        `--print-to-pdf=${pdfPath}`,
        `file://${htmlPath}`,
      ],
      { timeout: 45000 }
    );

    if (!fs.existsSync(pdfPath)) {
      throw new Error('Headless Chromium failed to generate a PDF from the HTML input.');
    }

    const bytes = new Uint8Array(fs.readFileSync(pdfPath));
    const doc = await PDFDocument.load(bytes);
    return {
      bytes,
      pageCount: doc.getPageCount(),
      strippedDangerousElements: strippedCount,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
