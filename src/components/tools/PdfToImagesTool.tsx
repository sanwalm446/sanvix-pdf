import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import type { AppSettings } from '../../types/pdf';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  convertPdfPagesToImages,
  createZipFromFiles,
  downloadBytes,
  loadPdfJsDocument,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { type PageCardItem, PageThumbnailGrid } from '../PageThumbnailGrid';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface PdfToImagesToolProps {
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PdfToImagesTool({
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: PdfToImagesToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pageItems, setPageItems] = useState<PageCardItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [format, setFormat] = useState<'png' | 'jpg'>(settings.defaultImageFormat);
  const [scale, setScale] = useState<number>(2);
  const [selectAll, setSelectAll] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [images, setImages] = useState<
    Array<{ filename: string; bytes: Uint8Array; dataUrl: string; pageNumber: number }>
  >([]);

  const loadFile = async (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setImages([]);
    try {
      const doc = await loadPdfJsDocument(bytes);
      const items = Array.from({ length: doc.numPages }, (_, i) => ({
        id: `p-${i + 1}`,
        pageNumber: i + 1,
        rotationDelta: 0,
      }));
      setPdfDoc((prev) => {
        if (prev && prev !== doc) void prev.cleanup().catch(() => {});
        return doc;
      });
      setFile({ name, bytes });
      setPageItems(items);
      setSelectedIds(new Set(items.map((it) => it.id)));
      setSelectAll(true);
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

  const togglePage = (id: string) => {
    setSelectAll(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConvert = async () => {
    if (!file) return;
    const pages = selectAll
      ? pageItems.map((p) => p.pageNumber)
      : pageItems.filter((p) => selectedIds.has(p.id)).map((p) => p.pageNumber);

    if (pages.length === 0) {
      setErrorMsg('Select at least one page to convert.');
      return;
    }

    setIsExporting(true);
    setErrorMsg(null);
    setImages([]);
    setProgress({ done: 0, total: pages.length });

    try {
      const res = await convertPdfPagesToImages(
        file.bytes,
        file.name,
        { pages, format, scale, quality: 0.92 },
        (done, total) => setProgress({ done, total })
      );
      setImages(res);
      onFileProcessed(file.name, file.bytes.length, pages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image export failed.');
    } finally {
      setIsExporting(false);
      setProgress(null);
    }
  };

  const handleDownloadZip = async () => {
    if (images.length === 0) return;
    setErrorMsg(null);
    try {
      const zipBytes = await createZipFromFiles(images);
      const base = file?.name.replace(/\.pdf$/i, '') || 'pages';
      downloadBytes(zipBytes, `${base}-images.zip`, 'application/zip');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create ZIP archive.');
    }
  };

  return (
    <ToolLayout
      toolId="pdf-to-images"
      title="PDF to Images"
      description="Render PDF pages as crisp PNG or JPG images at your chosen resolution."
      onBack={onBack}
    >
      {!file || !pdfDoc ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop a PDF to export pages as PNG or JPG"
            subtitle="Convert all pages or specific selected pages with selectable output quality."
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
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">{file.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  {pageItems.length} pages · {formatFileSize(file.bytes.length)}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="p2i-format" className="text-xs font-medium text-slate-600">
                  Format:
                </label>
                <select
                  id="p2i-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'png' | 'jpg')}
                  className="text-xs font-medium bg-white border border-slate-300 rounded-lg px-2.5 py-1.5"
                >
                  <option value="png">PNG (Lossless)</option>
                  <option value="jpg">JPG (Compact)</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="p2i-quality" className="text-xs font-medium text-slate-600">
                  Resolution:
                </label>
                <select
                  id="p2i-quality"
                  value={scale}
                  onChange={(e) => setScale(Number(e.target.value))}
                  className="text-xs font-medium bg-white border border-slate-300 rounded-lg px-2.5 py-1.5"
                >
                  <option value={1}>Standard (72 DPI)</option>
                  <option value={2}>High (144 DPI)</option>
                  <option value={3}>Ultra (216 DPI)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  const nextAll = !selectAll;
                  setSelectAll(nextAll);
                  setSelectedIds(nextAll ? new Set(pageItems.map((p) => p.id)) : new Set());
                }}
                className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer"
              >
                {selectAll ? 'All Pages Selected' : 'Select All Pages'}
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (pdfDoc) void pdfDoc.cleanup().catch(() => {});
                  setFile(null);
                  setPdfDoc(null);
                  setImages([]);
                  setErrorMsg(null);
                }}
                className="px-3.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
              >
                Change File
              </button>
              <button
                type="button"
                onClick={handleConvert}
                disabled={isExporting}
                className="inline-flex items-center gap-2 px-5 py-2 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isExporting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {progress
                    ? `Rendering ${progress.done}/${progress.total}...`
                    : `Convert to ${format.toUpperCase()}`}
                </span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {images.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                  <p className="text-sm font-semibold text-emerald-950">
                    {images.length} image(s) rendered
                  </p>
                </div>

                {images.length > 1 && (
                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download All as ZIP</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {images.map((img) => (
                  <div
                    key={img.filename}
                    className="bg-white border border-emerald-200 rounded-lg p-2.5 space-y-2"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.filename}
                      className="w-full h-36 object-contain bg-slate-50 rounded"
                    />
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono-tabular text-[11px] text-slate-700 truncate">
                        Page {img.pageNumber}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <ShareOutputButton
                          payload={{
                            filename: img.filename,
                            mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
                            bytes: img.bytes,
                            sourceLabel: 'PDF to Images',
                          }}
                          label=""
                          className="px-2 py-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            downloadBytes(
                              img.bytes,
                              img.filename,
                              format === 'png' ? 'image/png' : 'image/jpeg'
                            )
                          }
                          aria-label={`Download ${img.filename}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-emerald-50 text-emerald-800 hover:bg-emerald-100 rounded cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                      </div>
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
            selectionMode
            onToggleSelect={togglePage}
          />
        </div>
      )}
    </ToolLayout>
  );
}
