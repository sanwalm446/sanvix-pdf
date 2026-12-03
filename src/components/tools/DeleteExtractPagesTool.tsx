import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Trash2 } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  deletePdfPages,
  downloadBytes,
  extractPdfPages,
  loadPdfJsDocument,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { type PageCardItem, PageThumbnailGrid } from '../PageThumbnailGrid';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface DeleteExtractPagesToolProps {
  mode: 'delete' | 'extract';
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function DeleteExtractPagesTool({
  mode,
  initialFile,
  onBack,
  onFileProcessed,
}: DeleteExtractPagesToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [items, setItems] = useState<PageCardItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [outCount, setOutCount] = useState(0);

  const loadFile = async (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setOutBytes(null);
    setConfirmOpen(false);
    try {
      const doc = await loadPdfJsDocument(bytes);
      setPdfDoc((prev) => {
        if (prev && prev !== doc) void prev.cleanup().catch(() => {});
        return doc;
      });
      setFile({ name, bytes });
      setItems(
        Array.from({ length: doc.numPages }, (_, idx) => ({
          id: `pg-${idx + 1}`,
          pageNumber: idx + 1,
          rotationDelta: 0,
        }))
      );
      setSelectedIds(new Set());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open PDF file.');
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
        .catch(() => setErrorMsg('Unable to read PDF file.'));
    }
  }, [initialFile]);

  const toggleSelect = (id: string) => {
    setOutBytes(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedPages = items
    .filter((it) => selectedIds.has(it.id))
    .map((it) => it.pageNumber);

  const executeAction = async () => {
    if (!file) return;
    setConfirmOpen(false);
    setIsProcessing(true);
    setErrorMsg(null);

    try {
      if (mode === 'delete') {
        const res = await deletePdfPages(file.bytes, selectedPages);
        const remaining = items.length - selectedPages.length;
        setOutBytes(res);
        setOutCount(remaining);
        onFileProcessed(file.name, res.length, remaining);
      } else {
        const res = await extractPdfPages(file.bytes, selectedPages);
        setOutBytes(res);
        setOutCount(selectedPages.length);
        onFileProcessed(file.name, res.length, selectedPages.length);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePrimaryClick = () => {
    if (selectedPages.length === 0) {
      setErrorMsg(`Please select at least one page to ${mode}.`);
      return;
    }
    if (mode === 'delete') {
      if (selectedPages.length >= items.length) {
        setErrorMsg('Cannot delete every page. Keep at least one page in the PDF.');
        return;
      }
      setConfirmOpen(true);
    } else {
      void executeAction();
    }
  };

  const isDelete = mode === 'delete';

  return (
    <ToolLayout
      toolId={isDelete ? 'delete-pages' : 'extract-pages'}
      title={isDelete ? 'Delete PDF Pages' : 'Extract PDF Pages'}
      description={
        isDelete
          ? 'Select unwanted pages from the visual preview grid and permanently remove them.'
          : 'Select specific pages to save into a new standalone PDF document.'
      }
      onBack={onBack}
    >
      {!file || !pdfDoc ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title={isDelete ? 'Drop a PDF to remove pages' : 'Drop a PDF to extract pages'}
            subtitle="All pages are displayed as numbered thumbnails for accurate selection."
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
                  .catch(() => setErrorMsg('Unable to read PDF file.'));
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
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">{file.name}</p>
              <p className="font-mono-tabular text-xs text-slate-500">
                {items.length} total pages · {selectedPages.length} selected
                {selectedPages.length > 0 ? ` (${selectedPages.join(', ')})` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (pdfDoc) void pdfDoc.cleanup().catch(() => {});
                  setFile(null);
                  setPdfDoc(null);
                  setOutBytes(null);
                  setErrorMsg(null);
                }}
                className="px-3.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
              >
                Change File
              </button>
              <button
                type="button"
                onClick={handlePrimaryClick}
                disabled={isProcessing || selectedPages.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isProcessing && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isDelete
                    ? `Delete ${selectedPages.length} Page(s)`
                    : `Extract ${selectedPages.length} Page(s)`}
                </span>
              </button>
            </div>
          </div>

          {/* Explicit Deletion Confirmation Dialog */}
          {confirmOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-delete-heading"
              className="rounded-xl border border-red-300 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <Trash2 className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <div>
                  <h2 id="confirm-delete-heading" className="text-sm font-bold text-red-950">
                    Confirm Page Deletion
                  </h2>
                  <p className="text-xs text-red-800 mt-0.5">
                    Remove page(s) {selectedPages.join(', ')} from {file.name}? Remaining PDF will have {items.length - selectedPages.length} page(s).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium bg-white border border-red-200 text-slate-700 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void executeAction()}
                  className="px-4 py-2 text-xs font-semibold bg-red-700 hover:bg-red-800 text-white rounded-lg cursor-pointer"
                >
                  Yes, Delete Selected Pages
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

          {outBytes && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <p className="text-sm font-semibold text-emerald-950">
                  Generated {outCount}-page PDF ({formatFileSize(outBytes.length)})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ShareOutputButton
                  payload={{
                    filename:
                      file.name.replace(/\.pdf$/i, '') + (isDelete ? '-cleaned.pdf' : '-extracted.pdf'),
                    mimeType: 'application/pdf',
                    bytes: outBytes,
                    sourceLabel: isDelete ? 'Delete PDF Pages' : 'Extract PDF Pages',
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    downloadBytes(
                      outBytes,
                      file.name.replace(/\.pdf$/i, '') + (isDelete ? '-cleaned.pdf' : '-extracted.pdf'),
                      'application/pdf'
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download PDF</span>
                </button>
              </div>
            </div>
          )}

          <PageThumbnailGrid
            pdfDoc={pdfDoc}
            items={items}
            selectedIds={selectedIds}
            selectionMode
            onToggleSelect={toggleSelect}
          />
        </div>
      )}
    </ToolLayout>
  );
}
