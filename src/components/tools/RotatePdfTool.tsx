import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, RotateCw } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  loadPdfJsDocument,
  type PdfJsDocument,
  rotatePdfDocument,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { type PageCardItem, PageThumbnailGrid } from '../PageThumbnailGrid';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface RotatePdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function RotatePdfTool({ initialFile, onBack, onFileProcessed }: RotatePdfToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [items, setItems] = useState<PageCardItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);

  const loadFile = async (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setOutBytes(null);
    try {
      const doc = await loadPdfJsDocument(bytes);
      setPdfDoc((prev) => {
        if (prev && prev !== doc) void prev.cleanup().catch(() => {});
        return doc;
      });
      setFile({ name, bytes });
      setItems(
        Array.from({ length: doc.numPages }, (_, idx) => ({
          id: `rot-${idx + 1}`,
          pageNumber: idx + 1,
          rotationDelta: 0,
        }))
      );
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

  const rotateAll = (deg: number) => {
    setItems((prev) =>
      prev.map((it) => ({ ...it, rotationDelta: (it.rotationDelta + deg) % 360 }))
    );
    setOutBytes(null);
  };

  const rotateSingle = (id: string, deg: number) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id ? { ...it, rotationDelta: (it.rotationDelta + deg) % 360 } : it
      )
    );
    setOutBytes(null);
  };

  const handleSave = async () => {
    if (!file) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const map: Record<number, number> = {};
      for (const it of items) map[it.pageNumber] = it.rotationDelta;
      const saved = await rotatePdfDocument(file.bytes, map);
      setOutBytes(saved);
      onFileProcessed(file.name, saved.length, items.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rotate PDF.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ToolLayout
      toolId="rotate-pdf"
      title="Rotate PDF"
      description="Rotate individual pages or the entire PDF by 90°, 180°, or 270° with live page previews."
      onBack={onBack}
    >
      {!file || !pdfDoc ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop a PDF to rotate pages"
            subtitle="Preview each page thumbnail as you rotate individual pages or all pages at once."
            buttonLabel="Select PDF File"
            sampleActionLabel="Try Sample PDF"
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 mr-2">{file.name}</span>
              <button
                type="button"
                onClick={() => rotateAll(90)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotate All 90°</span>
              </button>
              <button
                type="button"
                onClick={() => rotateAll(180)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
              >
                <span>Rotate All 180°</span>
              </button>
              <button
                type="button"
                onClick={() => rotateAll(270)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg cursor-pointer"
              >
                <span>Rotate All 270°</span>
              </button>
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
                onClick={handleSave}
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-5 py-2 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save Rotated PDF</span>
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
                  Rotated PDF ready ({formatFileSize(outBytes.length)})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ShareOutputButton
                  payload={{
                    filename: file.name.replace(/\.pdf$/i, '') + '-rotated.pdf',
                    mimeType: 'application/pdf',
                    bytes: outBytes,
                    sourceLabel: 'Rotate PDF',
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    downloadBytes(
                      outBytes,
                      file.name.replace(/\.pdf$/i, '') + '-rotated.pdf',
                      'application/pdf'
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Rotated PDF</span>
                </button>
              </div>
            </div>
          )}

          <PageThumbnailGrid
            pdfDoc={pdfDoc}
            items={items}
            onRotateItem={rotateSingle}
          />
        </div>
      )}
    </ToolLayout>
  );
}
