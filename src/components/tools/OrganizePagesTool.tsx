import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, RotateCcw } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  extractPdfPages,
  loadPdfJsDocument,
  organizePdfPages,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { type PageCardItem, PageThumbnailGrid } from '../PageThumbnailGrid';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface OrganizePagesToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function OrganizePagesTool({
  initialFile,
  onBack,
  onFileProcessed,
}: OrganizePagesToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [items, setItems] = useState<PageCardItem[]>([]);
  const [initialItems, setInitialItems] = useState<PageCardItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [outLabel, setOutLabel] = useState<string>('');

  const loadFile = async (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setOutBytes(null);
    try {
      const doc = await loadPdfJsDocument(bytes);
      const list: PageCardItem[] = Array.from({ length: doc.numPages }, (_, i) => ({
        id: `org-${i + 1}`,
        pageNumber: i + 1,
        rotationDelta: 0,
      }));
      setPdfDoc((prev) => {
        if (prev && prev !== doc) void prev.cleanup().catch(() => {});
        return doc;
      });
      setFile({ name, bytes });
      setItems(list);
      setInitialItems(list);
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

  const handleReorder = (fromIdx: number, toIdx: number) => {
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
    setOutBytes(null);
  };

  const handleRotate = (id: string, delta: number) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id ? { ...it, rotationDelta: (it.rotationDelta + delta) % 360 } : it
      )
    );
    setOutBytes(null);
  };

  const handleDelete = (id: string) => {
    if (items.length <= 1) {
      setErrorMsg('At least one page must remain in the document.');
      return;
    }
    setItems((prev) => prev.filter((it) => it.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setOutBytes(null);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveOrganized = async () => {
    if (!file) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const saved = await organizePdfPages(
        file.bytes,
        items.map((it) => ({ sourcePage: it.pageNumber, rotationDelta: it.rotationDelta }))
      );
      setOutBytes(saved);
      setOutLabel(`Organized ${items.length}-page PDF`);
      onFileProcessed(file.name, saved.length, items.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to organize PDF.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleExtractSelected = async () => {
    if (!file) return;
    const selectedPages = items
      .filter((it) => selectedIds.has(it.id))
      .map((it) => it.pageNumber);
    if (selectedPages.length === 0) {
      setErrorMsg('Select one or more pages to extract.');
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const saved = await extractPdfPages(file.bytes, selectedPages);
      setOutBytes(saved);
      setOutLabel(`Extracted ${selectedPages.length} selected page(s)`);
      onFileProcessed(file.name, saved.length, selectedPages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to extract pages.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ToolLayout
      toolId="organize-pages"
      title="Organize PDF Pages"
      description="Drag and drop thumbnails to reorder pages, rotate or delete individual pages, and extract selected pages."
      onBack={onBack}
    >
      {!file || !pdfDoc ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop a PDF to reorder, rotate, delete, or extract pages"
            subtitle="Preview the exact page sequence before saving your organized PDF."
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
                {items.length} page(s) in current order · Drag cards or use arrows to reorder
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setItems(initialItems);
                  setSelectedIds(new Set());
                  setOutBytes(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Order</span>
              </button>

              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleExtractSelected}
                  disabled={isSaving}
                  className="px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer"
                >
                  Extract Selected ({selectedIds.size})
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveOrganized}
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-5 py-2 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save Organized PDF</span>
              </button>
            </div>
          </div>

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
                  {outLabel} ready ({formatFileSize(outBytes.length)})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ShareOutputButton
                  payload={{
                    filename: file.name.replace(/\.pdf$/i, '') + '-organized.pdf',
                    mimeType: 'application/pdf',
                    bytes: outBytes,
                    sourceLabel: 'Organize PDF Pages',
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    downloadBytes(
                      outBytes,
                      file.name.replace(/\.pdf$/i, '') + '-organized.pdf',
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
            onRotateItem={handleRotate}
            onDeleteItem={handleDelete}
            onReorder={handleReorder}
          />
        </div>
      )}
    </ToolLayout>
  );
}
