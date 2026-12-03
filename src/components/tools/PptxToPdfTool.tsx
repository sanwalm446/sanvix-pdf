import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Presentation,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPdfPageToCanvas,
} from '../../utils/pdfClientOps';
import { createSamplePptxDeck } from '../../utils/sampleDocuments';
import type { AppSettings } from '../../types/pdf';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface PptxToPdfToolProps {
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PptxToPdfTool({
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: PptxToPdfToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    pdfBytes: Uint8Array;
    filename: string;
    pages: number;
    stats: {
      slides: number;
      textBoxesRendered: number;
      imagesRendered: number;
      tablesRendered: number;
      rtlSlides: number;
    };
  } | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadFile = (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setResult(null);
    setFile({ name, bytes });
  };

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((b) => loadFile(new Uint8Array(b), initialFile.name))
        .catch(() => setErrorMsg('Unable to read PowerPoint (.pptx) file.'));
    }
  }, [initialFile]);

  useEffect(() => {
    if (!result || !canvasRef.current) return;
    let cancelled = false;
    const draw = async () => {
      try {
        const doc = await loadPdfJsDocument(result.pdfBytes);
        try {
          if (!cancelled && canvasRef.current) {
            await renderPdfPageToCanvas(doc, previewPage, canvasRef.current, 1.0);
          }
        } finally {
          await doc.cleanup().catch(() => {});
        }
      } catch {
        // ignore preview draw error
      }
    };
    void draw();
    return () => {
      cancelled = true;
    };
  }, [result, previewPage]);

  const handleConvert = async () => {
    if (!file) return;
    setIsConverting(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const fd = new FormData();
      const copy = new Uint8Array(file.bytes.byteLength);
      copy.set(file.bytes);
      fd.append(
        'file',
        new Blob([copy.buffer], {
          type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        }),
        file.name
      );
      fd.append('urduFont', settings.urduFont);
      if (settings.customNastaleeqFontBase64) {
        fd.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
      }

      const res = await fetch('/api/pptx-to-pdf', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'PowerPoint to PDF conversion failed.');
      }

      const statsHeader = res.headers.get('X-Sanvix-Stats');
      let stats = { slides: 1, textBoxesRendered: 0, imagesRendered: 0, tablesRendered: 0, rtlSlides: 0 };
      if (statsHeader) {
        try {
          stats = JSON.parse(statsHeader);
        } catch {
          // keep fallback stats
        }
      }

      const pdfBytes = new Uint8Array(await res.arrayBuffer());
      const pages = await getPdfPageCount(pdfBytes);
      const filename = file.name.replace(/\.(pptx|ppt)$/i, '') + '.pdf';

      setPreviewPage(1);
      setResult({ pdfBytes, filename, pages, stats });
      onFileProcessed(file.name, pdfBytes.length, pages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PowerPoint to PDF conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <ToolLayout
      toolId="pptx-to-pdf"
      title="PowerPoint to PDF"
      description="Convert PowerPoint (.pptx) presentations to PDF preserving slide layouts, tables, images, colors, and English/Urdu RTL text."
      onBack={onBack}
    >
      {!file ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint"
            title="Drop your PowerPoint (.pptx) deck here"
            subtitle="Supports modern PPTX decks with Urdu RTL slides, shapes, tables, and embedded images. Legacy binary .ppt files should be saved as .pptx first."
            buttonLabel="Select PowerPoint File"
            sampleActionLabel="Try with Sample PPTX"
            onLoadSample={async () => {
              const s = await createSamplePptxDeck();
              loadFile(s.bytes, s.name);
            }}
            onFilesSelected={(files) => {
              const f = files[0];
              if (f) {
                f.arrayBuffer()
                  .then((b) => loadFile(new Uint8Array(b), f.name))
                  .catch(() => setErrorMsg('Unable to read PowerPoint (.pptx) file.'));
              }
            }}
          />
          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-orange-50 border border-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                  <Presentation className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{file.name}</p>
                  <p className="font-mono-tabular text-xs text-slate-500">
                    {formatFileSize(file.bytes.length)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setResult(null);
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Change
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <p className="text-sm text-slate-600">
                Slides preserve original widescreen or portrait dimensions, background colors, tables, embedded PNG/JPG media, and HarfBuzz Urdu RTL shaping.
              </p>

              <button
                type="button"
                onClick={handleConvert}
                disabled={isConverting}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {isConverting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isConverting ? 'Converting Slides to PDF...' : 'Convert PowerPoint to PDF'}</span>
              </button>
            </div>

            {errorMsg && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            {!result ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                Click <strong>Convert PowerPoint to PDF</strong> to inspect converted slides and download your PDF.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">PDF Ready ({result.pages} slides)</p>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {formatFileSize(result.pdfBytes.length)} · {result.stats.textBoxesRendered} text boxes · {result.stats.tablesRendered} tables
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ShareOutputButton
                      payload={{
                        filename: result.filename,
                        mimeType: 'application/pdf',
                        bytes: result.pdfBytes,
                        sourceLabel: 'PowerPoint to PDF',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => downloadBytes(result.pdfBytes, result.filename, 'application/pdf')}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download PDF</span>
                    </button>
                  </div>
                </div>

                {result.pages > 1 && (
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <button
                      type="button"
                      disabled={previewPage <= 1}
                      onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Previous</span>
                    </button>
                    <span className="font-mono-tabular">
                      Slide {previewPage} of {result.pages}
                    </span>
                    <button
                      type="button"
                      disabled={previewPage >= result.pages}
                      onClick={() => setPreviewPage((p) => Math.min(result.pages, p + 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <div className="bg-slate-100 rounded-xl p-4 overflow-auto flex justify-center">
                  <canvas
                    ref={canvasRef}
                    className="bg-white shadow-sm rounded max-w-full h-auto"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
