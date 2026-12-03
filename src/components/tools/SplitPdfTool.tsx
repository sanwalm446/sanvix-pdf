import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  createZipFromFiles,
  downloadBytes,
  loadPdfJsDocument,
  type PdfJsDocument,
  splitPdfByMode,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { type PageCardItem, PageThumbnailGrid } from '../PageThumbnailGrid';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface SplitPdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function SplitPdfTool({ initialFile, onBack, onFileProcessed }: SplitPdfToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pageItems, setPageItems] = useState<PageCardItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [mode, setMode] = useState<'ranges' | 'selected' | 'every-page'>('ranges');
  const [rangeStr, setRangeStr] = useState('1-2');
  const [isSplitting, setIsSplitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<
    Array<{ filename: string; bytes: Uint8Array; pageLabel: string }>
  >([]);

  const loadFile = async (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setOutputs([]);
    try {
      const doc = await loadPdfJsDocument(bytes);
      const items: PageCardItem[] = Array.from({ length: doc.numPages }, (_, idx) => ({
        id: `page-${idx + 1}`,
        pageNumber: idx + 1,
        rotationDelta: 0,
      }));
      setFile({ name, bytes });
      setPdfDoc((prev) => {
        if (prev) void prev.cleanup().catch(() => {});
        return doc;
      });
      setPageItems(items);
      setSelectedIds(new Set());
      setRangeStr(doc.numPages > 1 ? `1-${Math.min(2, doc.numPages)}` : '1');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to parse PDF file.');
    }
  };

  useEffect(() => {
    return () => {
      if (pdfDoc) void pdfDoc.cleanup().catch(() => {});
    };
  }, [pdfDoc]);

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((b) => void loadFile(new Uint8Array(b), initialFile.name))
        .catch(() => setErrorMsg('Unable to read the selected PDF file.'));
    }
  }, [initialFile]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSplit = async () => {
    if (!file) return;
    setIsSplitting(true);
    setErrorMsg(null);
    setOutputs([]);

    try {
      const selectedPages = pageItems
        .filter((it) => selectedIds.has(it.id))
        .map((it) => it.pageNumber);

      const res = await splitPdfByMode(file.bytes, file.name, mode, rangeStr, selectedPages);
      setOutputs(res);
      onFileProcessed(file.name, file.bytes.length, pageItems.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Split operation failed.');
    } finally {
      setIsSplitting(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (outputs.length === 0) return;
    try {
      const zipBytes = await createZipFromFiles(outputs);
      const base = file?.name.replace(/\.pdf$/i, '') || 'split-pdfs';
      downloadBytes(zipBytes, `${base}-split.zip`, 'application/zip');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create ZIP archive.');
    }
  };

  return (
    <ToolLayout
      toolId="split-pdf"
      title="Split PDF"
      description="Split a PDF by custom page ranges, extract selected pages, or separate every page into its own PDF."
      onBack={onBack}
    >
      {!file || !pdfDoc ? (
        <div className="max-w-2xl mx-auto py-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop a PDF to split into parts or individual pages"
            subtitle="Supports multi-page documents with range syntax (e.g. 1-3, 5, 7-9)."
            buttonLabel="Select PDF File"
            sampleActionLabel="Try Sample 2-Page PDF"
            onLoadSample={async () => {
              const s = await createSampleEnglishPdf();
              await loadFile(s.bytes, s.name);
            }}
            onFilesSelected={(files) => {
              const f = files[0];
              if (f) {
                f.arrayBuffer()
                  .then((b) => void loadFile(new Uint8Array(b), f.name))
                  .catch(() => setErrorMsg('Unable to read the selected PDF file.'));
              }
            }}
          />
          {errorMsg && (
            <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">{file.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  {pageItems.length} pages · {formatFileSize(file.bytes.length)}
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMode('ranges')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    mode === 'ranges' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  By Page Ranges
                </button>
                <button
                  type="button"
                  onClick={() => setMode('selected')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    mode === 'selected' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Selected Pages
                </button>
                <button
                  type="button"
                  onClick={() => setMode('every-page')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    mode === 'every-page' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Every Page
                </button>
              </div>
            </div>

            {mode === 'ranges' && (
              <div className="max-w-md space-y-1.5">
                <label htmlFor="split-range-input" className="block text-xs font-semibold text-slate-700">
                  Page Ranges (1 to {pageItems.length})
                </label>
                <input
                  id="split-range-input"
                  type="text"
                  value={rangeStr}
                  onChange={(e) => setRangeStr(e.target.value)}
                  placeholder="e.g. 1-2, 4, 5-8"
                  className="font-mono-tabular w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
                <p className="text-xs text-slate-500">
                  Each comma-separated range produces a separate downloadable PDF part.
                </p>
              </div>
            )}

            {mode === 'selected' && (
              <p className="text-xs text-slate-600">
                Click pages in the grid below to select them ({selectedIds.size} selected).
              </p>
            )}

            {mode === 'every-page' && (
              <p className="text-xs text-slate-600">
                Creates {pageItems.length} individual PDF file(s), one per page.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSplit}
                disabled={isSplitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isSplitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Split PDF</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setPdfDoc(null);
                  setOutputs([]);
                }}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Change File
              </button>
            </div>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {outputs.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                  <p className="text-sm font-semibold text-emerald-950">
                    Generated {outputs.length} PDF file(s)
                  </p>
                </div>

                {outputs.length > 1 && (
                  <button
                    type="button"
                    onClick={handleDownloadAllZip}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download All as ZIP</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {outputs.map((out) => (
                  <div
                    key={out.filename}
                    className="bg-white border border-emerald-200 rounded-lg p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">{out.filename}</p>
                      <p className="font-mono-tabular text-[11px] text-slate-500">
                        {out.pageLabel} · {formatFileSize(out.bytes.length)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <ShareOutputButton
                        payload={{
                          filename: out.filename,
                          mimeType: 'application/pdf',
                          bytes: out.bytes,
                          sourceLabel: 'Split PDF',
                        }}
                        className="px-2.5 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => downloadBytes(out.bytes, out.filename, 'application/pdf')}
                        aria-label={`Download ${out.filename}`}
                        className="p-2 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer shrink-0"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <PageThumbnailGrid
            pdfDoc={pdfDoc}
            items={pageItems}
            selectedIds={selectedIds}
            selectionMode={mode === 'selected'}
            onToggleSelect={mode === 'selected' ? toggleSelect : undefined}
          />
        </div>
      )}
    </ToolLayout>
  );
}
