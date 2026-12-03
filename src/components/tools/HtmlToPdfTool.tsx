import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Code2, Download, Loader2 } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

const SAMPLE_HTML = `<!doctype html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; }
    h1 { color: #be123c; margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; }
  </style>
</head>
<body>
  <h1>Sanvix Summary Statement</h1>
  <p>Generated cleanly from HTML markup into a paginated PDF document.</p>
  <table>
    <thead><tr><th>Item</th><th>Status</th><th>Total</th></tr></thead>
    <tbody>
      <tr><td>PDF Layout Engine</td><td>Verified</td><td>$120.00</td></tr>
      <tr><td>Typography &amp; Print CSS</td><td>Verified</td><td>$80.00</td></tr>
    </tbody>
  </table>
</body>
</html>`;

interface HtmlToPdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function HtmlToPdfTool({ initialFile, onBack, onFileProcessed }: HtmlToPdfToolProps) {
  const [mode, setMode] = useState<'paste' | 'upload'>('paste');
  const [htmlText, setHtmlText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [paperSize, setPaperSize] = useState<'a4' | 'letter' | 'legal'>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [marginMm, setMarginMm] = useState(14);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    bytes: Uint8Array;
    filename: string;
    pageCount: number;
    strippedDangerousElements: number;
  } | null>(null);

  useEffect(() => {
    if (initialFile) {
      setMode('upload');
      setFile(initialFile);
      setResult(null);
    }
  }, [initialFile]);

  const handleConvert = async () => {
    setIsConverting(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const form = new FormData();
      if (mode === 'upload') {
        if (!file) throw new Error('Please upload an .html or .htm file.');
        form.append('file', file);
      } else {
        if (!htmlText.trim()) throw new Error('Please paste HTML markup to convert.');
        form.append('html', htmlText);
      }
      form.append('paperSize', paperSize);
      form.append('orientation', orientation);
      form.append('marginMm', String(marginMm));

      const res = await fetch('/api/html-to-pdf', {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'HTML to PDF conversion failed.');
      }

      const metaHdr = res.headers.get('X-Sanvix-Html-Meta');
      let meta = { pageCount: 1, strippedDangerousElements: 0 };
      if (metaHdr) {
        try {
          meta = JSON.parse(atob(metaHdr)) as { pageCount: number; strippedDangerousElements: number };
        } catch {
          // keep fallback metadata
        }
      }

      const bytes = new Uint8Array(await res.arrayBuffer());
      const outName =
        mode === 'upload' && file
          ? `${file.name.replace(/\.html?$/i, '') || 'webpage'}.pdf`
          : 'sanvix-html.pdf';
      setResult({
        bytes,
        filename: outName,
        pageCount: meta.pageCount,
        strippedDangerousElements: meta.strippedDangerousElements,
      });
      onFileProcessed(outName, bytes.length, meta.pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'HTML conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <ToolLayout
      toolId="html-to-pdf"
      title="HTML to PDF"
      description="Convert HTML files or web markup snippets into clean paginated PDF documents preserving CSS, tables, and formatting."
      onBack={onBack}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-slate-200 p-1 bg-slate-50">
              <button
                type="button"
                onClick={() => setMode('paste')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mode === 'paste' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Paste HTML Code
              </button>
              <button
                type="button"
                onClick={() => setMode('upload')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mode === 'upload' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Upload .HTML File
              </button>
            </div>

            {mode === 'paste' && (
              <button
                type="button"
                onClick={() => {
                  setHtmlText(SAMPLE_HTML);
                  setResult(null);
                  setErrorMsg(null);
                }}
                className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
              >
                Load Sample HTML
              </button>
            )}
          </div>

          {mode === 'upload' ? (
            <FileDropzone
              accept=".html,.htm,text/html"
              compact={Boolean(file)}
              title={file ? file.name : 'Select an HTML (.html / .htm) file'}
              subtitle="Scripts and unsafe external URLs are sanitized automatically before rendering."
              buttonLabel={file ? 'Choose Different HTML File' : 'Select HTML File'}
              onFilesSelected={(files) => {
                if (!files[0]) return;
                setFile(files[0]);
                setResult(null);
                setErrorMsg(null);
              }}
            />
          ) : (
            <div>
              <label htmlFor="html-markup-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                HTML &amp; CSS Markup
              </label>
              <textarea
                id="html-markup-input"
                rows={10}
                value={htmlText}
                onChange={(e) => setHtmlText(e.target.value)}
                placeholder="<h1>Document Title</h1><p>Paste HTML or click 'Load Sample HTML'...</p>"
                className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="html-paper" className="block text-xs font-semibold text-slate-700 mb-1">
                Paper Size
              </label>
              <select
                id="html-paper"
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as 'a4' | 'letter' | 'legal')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="a4">A4</option>
                <option value="letter">US Letter</option>
                <option value="legal">Legal</option>
              </select>
            </div>
            <div>
              <label htmlFor="html-orient" className="block text-xs font-semibold text-slate-700 mb-1">
                Orientation
              </label>
              <select
                id="html-orient"
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
            <div>
              <label htmlFor="html-margin" className="block text-xs font-semibold text-slate-700 mb-1">
                Page Margin (mm)
              </label>
              <input
                id="html-margin"
                type="number"
                min={0}
                max={40}
                value={marginMm}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) setMarginMm(Math.max(0, Math.min(40, n)));
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleConvert()}
            disabled={isConverting}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            {isConverting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Code2 className="w-4 h-4" />}
            <span>{isConverting ? 'Rendering HTML to PDF...' : 'Convert HTML to PDF'}</span>
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {result && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-emerald-950">HTML Converted to PDF</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  {result.pageCount} page(s) · {formatFileSize(result.bytes.length)}
                  {result.strippedDangerousElements > 0
                    ? ` · Sanitized ${result.strippedDangerousElements} unsafe element(s)`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: result.filename,
                  mimeType: 'application/pdf',
                  bytes: result.bytes,
                  sourceLabel: 'HTML to PDF',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(result.bytes, result.filename, 'application/pdf')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
