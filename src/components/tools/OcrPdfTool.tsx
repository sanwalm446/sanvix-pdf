import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileSearch,
  Loader2,
  Search,
} from 'lucide-react';
import type { EditableTextBlock, OcrLanguageOption, PdfPageKind } from '../../types/pdf';
import {
  createOcrWorker,
  downloadBytes,
  extractPageCompositionAndText,
  loadPdfJsDocument,
  renderPageForHighDpiOcr,
  renderPdfPageToCanvas,
  runOcrOnCanvas,
} from '../../utils/pdfClientOps';
import { mergeNativeAndOcrBlocks } from '../../utils/ocrEngineLogic';
import { buildSearchableOcrPdf } from '../../utils/pdfExtras';
import { containsUrduOrArabic, formatFileSize } from '../../utils/pdfLogic';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface OcrPdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

interface OcrPageOutput {
  pageNumber: number;
  pageKind: PdfPageKind;
  usedNativeText: boolean;
  avgConfidence: number | null;
  lowConfidenceLines: number;
  text: string;
}

export function OcrPdfTool({ initialFile, onBack, onFileProcessed }: OcrPdfToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [languages, setLanguages] = useState<OcrLanguageOption>('eng+urd');
  const [smartSkipSearchable, setSmartSkipSearchable] = useState(true);
  const [progress, setProgress] = useState<{ page: number; total: number; pct: number } | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [extractedByPage, setExtractedByPage] = useState<OcrPageOutput[]>([]);
  const [searchablePdfBytes, setSearchablePdfBytes] = useState<Uint8Array | null>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [copied, setCopied] = useState(false);

  const loadFile = async (f: File) => {
    setErrorMsg(null);
    setExtractedByPage([]);
    setSearchablePdfBytes(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const doc = await loadPdfJsDocument(buf);
      setPageCount(doc.numPages);
      setBytes(buf);
      setFile(f);
      await doc.cleanup();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read uploaded PDF.');
    }
  };

  useEffect(() => {
    if (initialFile) void loadFile(initialFile);
  }, [initialFile]);

  const handleRunOcr = async () => {
    if (!bytes || !file) return;
    setIsRunning(true);
    setErrorMsg(null);
    setExtractedByPage([]);
    setSearchablePdfBytes(null);

    let pdfDoc: Awaited<ReturnType<typeof loadPdfJsDocument>> | null = null;
    let worker: Awaited<ReturnType<typeof createOcrWorker>> | null = null;
    let activePage = 1;
    let totalPagesCount = 1;

    try {
      pdfDoc = await loadPdfJsDocument(bytes);
      totalPagesCount = pdfDoc.numPages;
      if (totalPagesCount === 0) {
        throw new Error('This PDF contains no pages.');
      }

      const displayCanvas = document.createElement('canvas');
      const pageResults: OcrPageOutput[] = [];
      const searchablePages: Array<{
        imageBytes: Uint8Array;
        imageMimeType: 'image/jpeg';
        pdfWidth: number;
        pdfHeight: number;
        blocks: EditableTextBlock[];
      }> = [];

      let anyUrduDetected = false;

      for (let p = 1; p <= totalPagesCount; p++) {
        activePage = p;
        setProgress({ page: p, total: totalPagesCount, pct: 0 });

        const { analysis, blocks: nativeBlocks } = await extractPageCompositionAndText(pdfDoc, p);
        const dims = await renderPdfPageToCanvas(pdfDoc, p, displayCanvas, 2.0);

        let finalBlocks: EditableTextBlock[] = [];
        let usedNativeText = false;

        if (smartSkipSearchable && analysis.kind === 'searchable-text' && nativeBlocks.length > 0) {
          finalBlocks = nativeBlocks;
          usedNativeText = true;
          setProgress({ page: p, total: totalPagesCount, pct: 100 });
        } else {
          if (!worker) {
            worker = await createOcrWorker(languages, (pct) => {
              setProgress({ page: activePage, total: totalPagesCount, pct });
            });
          }
          const { canvas: ocrCanvas, pdfWidth, pdfHeight, viewportToPdfPoint } =
            await renderPageForHighDpiOcr(pdfDoc, p);

          const ocrBlocks = await runOcrOnCanvas(
            ocrCanvas,
            p,
            pdfWidth,
            pdfHeight,
            languages,
            undefined,
            worker,
            viewportToPdfPoint
          );

          if (analysis.kind === 'hybrid' && nativeBlocks.length > 0) {
            finalBlocks = mergeNativeAndOcrBlocks(nativeBlocks, ocrBlocks, pdfHeight);
            usedNativeText = true;
          } else {
            finalBlocks = ocrBlocks;
          }
        }

        const text = finalBlocks.map((b) => b.originalText).join('\n');
        if (containsUrduOrArabic(text)) anyUrduDetected = true;

        const ocrOnlyBlocks = finalBlocks.filter((b) => b.isOcr && typeof b.confidence === 'number');
        const avgConfidence =
          ocrOnlyBlocks.length > 0
            ? Math.round(
                ocrOnlyBlocks.reduce((s, b) => s + (b.confidence ?? 0), 0) / ocrOnlyBlocks.length
              )
            : null;
        const lowConfidenceLines = finalBlocks.filter((b) => b.lowConfidence).length;

        pageResults.push({
          pageNumber: p,
          pageKind: analysis.kind,
          usedNativeText,
          avgConfidence,
          lowConfidenceLines,
          text,
        });

        const dataUrl = displayCanvas.toDataURL('image/jpeg', 0.88);
        const b64 = dataUrl.split(',')[1] || '';
        const bin = atob(b64);
        const jpgBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) jpgBytes[i] = bin.charCodeAt(i);

        searchablePages.push({
          imageBytes: jpgBytes,
          imageMimeType: 'image/jpeg',
          pdfWidth: dims.pdfWidth,
          pdfHeight: dims.pdfHeight,
          blocks: finalBlocks,
        });
      }

      let unicodeFontBytes: Uint8Array | null = null;
      if (anyUrduDetected) {
        try {
          const resp = await fetch('/api/fonts/noto-naskh-regular.ttf');
          if (resp.ok) {
            unicodeFontBytes = new Uint8Array(await resp.arrayBuffer());
          }
        } catch {
          unicodeFontBytes = null;
        }
      }

      const outPdf = await buildSearchableOcrPdf(searchablePages, { unicodeFontBytes });
      setExtractedByPage(pageResults);
      setSearchablePdfBytes(outPdf);
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'scanned'}-ocr.pdf`;
      onFileProcessed(outName, outPdf.length, searchablePages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OCR processing failed.');
    } finally {
      if (worker) await worker.terminate().catch(() => {});
      if (pdfDoc) await pdfDoc.cleanup().catch(() => {});
      setIsRunning(false);
      setProgress(null);
    }
  };

  const fullText = extractedByPage
    .map((p) => `--- Page ${p.pageNumber} ---\n${p.text || '(No text detected)'}`)
    .join('\n\n');

  const handleCopyText = async () => {
    if (!fullText.trim()) return;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg('Clipboard copy was blocked by the browser. Use Download .TXT instead.');
    }
  };

  const outPdfName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}-ocr.pdf` : 'ocr-searchable.pdf';
  const outTxtName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}-ocr.txt` : 'ocr-text.txt';

  return (
    <ToolLayout
      toolId="ocr-pdf"
      title="OCR PDF"
      description="Extract searchable text from scanned or corrupt-font PDFs in English and Urdu/Nastaleeq, preserving native text layers when present."
      onBack={onBack}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a scanned PDF to run OCR'}
          subtitle="High-DPI Tesseract OCR with smart native-text detection, English/Urdu support, and confidence checks."
          buttonLabel={file ? 'Change PDF File' : 'Select Scanned PDF'}
          onFilesSelected={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
        />

        {file && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">{file.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  {pageCount} page(s) · {formatFileSize(file.size)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="ocr-lang-select" className="text-xs font-semibold text-slate-700">
                  OCR Languages:
                </label>
                <select
                  id="ocr-lang-select"
                  value={languages}
                  onChange={(e) => setLanguages(e.target.value as OcrLanguageOption)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                >
                  <option value="eng+urd">English + Urdu (eng+urd)</option>
                  <option value="urd">Urdu / Nastaleeq Only (urd)</option>
                  <option value="eng">English Only (eng)</option>
                </select>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={smartSkipSearchable}
                onChange={(e) => setSmartSkipSearchable(e.target.checked)}
                className="accent-rose-700"
              />
              <span>Preserve valid searchable PDF text layers automatically (only run OCR on scanned, hybrid images, or corrupt fonts)</span>
            </label>

            {progress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-medium text-slate-700">
                  <span>Processing page {progress.page} of {progress.total}...</span>
                  <span className="font-mono-tabular">{progress.pct}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-rose-700 transition-all"
                    style={{ width: `${progress.pct}%` }}
                  />
                </div>
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={() => void handleRunOcr()}
                disabled={isRunning}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSearch className="w-4 h-4" />}
                <span>{isRunning ? 'Running OCR...' : 'Start OCR Recognition'}</span>
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {searchablePdfBytes && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="text-sm font-semibold text-emerald-950">Searchable OCR Output Ready</p>
                  <p className="font-mono-tabular text-xs text-emerald-800">
                    {extractedByPage.length} page(s) · {formatFileSize(searchablePdfBytes.length)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ShareOutputButton
                  payload={{
                    filename: outPdfName,
                    mimeType: 'application/pdf',
                    bytes: searchablePdfBytes,
                    sourceLabel: 'OCR PDF',
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    downloadBytes(new TextEncoder().encode(fullText), outTxtName, 'text/plain;charset=utf-8')
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-700 bg-white hover:bg-emerald-100 text-emerald-800 text-sm font-semibold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download .TXT</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadBytes(searchablePdfBytes, outPdfName, 'application/pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Searchable PDF</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Extracted OCR Text (Search &amp; Copy)
                </h3>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      aria-label="Search extracted OCR text"
                      placeholder="Filter recognized lines..."
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyText()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copied ? 'Copied!' : 'Copy All Text'}</span>
                  </button>
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto space-y-3 divide-y divide-slate-100">
                {extractedByPage.map((pg) => {
                  const lines = pg.text
                    .split('\n')
                    .filter((l) => !searchFilter.trim() || l.toLowerCase().includes(searchFilter.trim().toLowerCase()));
                  return (
                    <div key={pg.pageNumber} className="pt-3 first:pt-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-600">
                          Page {pg.pageNumber} ·{' '}
                          <span className="font-normal text-slate-500">
                            {pg.usedNativeText && pg.avgConfidence === null
                              ? 'Native Searchable Text Layer'
                              : pg.usedNativeText
                              ? `Hybrid (Native + OCR ${pg.avgConfidence ?? '--'}%)`
                              : `OCR Recognized (${pg.avgConfidence ?? '--'}% avg confidence)`}
                          </span>
                        </p>
                        {pg.lowConfidenceLines > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
                            <AlertTriangle className="w-3 h-3 text-amber-700" />
                            {pg.lowConfidenceLines} low-confidence line(s)
                          </span>
                        )}
                      </div>
                      {lines.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">No matching recognized text on this page.</p>
                      ) : (
                        lines.map((line, i) => (
                          <p
                            key={i}
                            dir={containsUrduOrArabic(line) ? 'rtl' : 'ltr'}
                            className="text-sm text-slate-800 leading-relaxed bg-slate-50 rounded px-2.5 py-1"
                          >
                            {line}
                          </p>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
