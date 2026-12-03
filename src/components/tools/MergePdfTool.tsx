import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes, getPdfPageCount, mergePdfBuffers } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface MergeFileItem {
  id: string;
  name: string;
  bytes: Uint8Array;
  pages: number;
}

interface MergePdfToolProps {
  initialFiles?: File[];
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function MergePdfTool({ initialFiles, onBack, onFileProcessed }: MergePdfToolProps) {
  const [items, setItems] = useState<MergeFileItem[]>([]);
  const [isMerging, setIsMerging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mergedBytes, setMergedBytes] = useState<Uint8Array | null>(null);

  const appendFiles = async (files: File[]) => {
    setErrorMsg(null);
    setMergedBytes(null);
    const added: MergeFileItem[] = [];
    for (const f of files) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const pages = await getPdfPageCount(bytes);
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          bytes,
          pages,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : `"${f.name}" is not a valid PDF file.`);
      }
    }
    if (added.length > 0) {
      setItems((prev) => [...prev, ...added]);
    }
  };

  useEffect(() => {
    if (initialFiles && initialFiles.length > 0) {
      void appendFiles(initialFiles);
    }
  }, [initialFiles]);

  const moveItem = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
    setMergedBytes(null);
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    setMergedBytes(null);
  };

  const handleMerge = async () => {
    if (items.length < 2) {
      setErrorMsg('Upload at least 2 PDF files to merge.');
      return;
    }
    setIsMerging(true);
    setErrorMsg(null);
    try {
      const out = await mergePdfBuffers(items.map((it) => ({ name: it.name, bytes: it.bytes })));
      setMergedBytes(out);
      const totalPages = items.reduce((sum, it) => sum + it.pages, 0);
      onFileProcessed('sanvix-merged.pdf', out.length, totalPages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to merge PDFs.');
    } finally {
      setIsMerging(false);
    }
  };

  const totalPages = items.reduce((sum, it) => sum + it.pages, 0);

  return (
    <ToolLayout
      toolId="merge-pdf"
      title="Merge PDF"
      description="Upload multiple PDFs, arrange their sequence, and combine them into a single document."
      onBack={onBack}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          multiple
          compact={items.length > 0}
          title={items.length > 0 ? 'Add more PDF files' : 'Select or drop multiple PDF files to merge'}
          subtitle="Original page dimensions, fonts, and quality are preserved cleanly."
          buttonLabel={items.length > 0 ? 'Add More PDFs' : 'Select PDF Files'}
          onFilesSelected={(files) => void appendFiles(files)}
        />

        {items.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                Files to Merge ({items.length})
              </span>
              <span className="font-mono-tabular text-xs text-slate-600">
                Total: {totalPages} page(s)
              </span>
            </div>

            <ul className="divide-y divide-slate-100">
              {items.map((item, idx) => (
                <li key={item.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-tabular text-xs font-semibold text-slate-500 w-6">
                      {idx + 1}.
                    </span>
                    <FileText className="w-4 h-4 text-rose-700 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {item.pages} page(s) · {formatFileSize(item.bytes.length)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Move ${item.name} up`}
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, -1)}
                      className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${item.name} down`}
                      disabled={idx === items.length - 1}
                      onClick={() => moveItem(idx, 1)}
                      className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => removeItem(item.id)}
                      className="p-1.5 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Plus className="w-3.5 h-3.5" />
                <span>Use the dropzone above to add more PDFs</span>
              </p>

              <button
                type="button"
                onClick={handleMerge}
                disabled={isMerging || items.length < 2}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {isMerging && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isMerging ? 'Merging PDFs...' : 'Merge PDF Files'}</span>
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

        {mergedBytes && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-emerald-950">Merged PDF Ready</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  {totalPages} pages · {formatFileSize(mergedBytes.length)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: 'sanvix-merged.pdf',
                  mimeType: 'application/pdf',
                  bytes: mergedBytes,
                  sourceLabel: 'Merge PDF',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(mergedBytes, 'sanvix-merged.pdf', 'application/pdf')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Merged PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
