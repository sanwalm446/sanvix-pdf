import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Crop, Download, Loader2 } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  loadPdfJsDocument,
  renderPdfPageToCanvas,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import { cropPdfPages } from '../../utils/pdfExtras';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface CropPdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function CropPdfTool({ initialFile, onBack, onFileProcessed }: CropPdfToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);
  const [pageDims, setPageDims] = useState({ pdfWidth: 595, pdfHeight: 842 });

  const [topPts, setTopPts] = useState(24);
  const [rightPts, setRightPts] = useState(24);
  const [bottomPts, setBottomPts] = useState(24);
  const [leftPts, setLeftPts] = useState(24);
  const [applyScope, setApplyScope] = useState<'all' | 'current' | 'range'>('all');
  const [rangeStr, setRangeStr] = useState('1');

  const [isCropping, setIsCropping] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [croppedPagesCount, setCroppedPagesCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadFile = async (f: File) => {
    setErrorMsg(null);
    setOutBytes(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const doc = await loadPdfJsDocument(buf);
      setPdfDoc((prev) => {
        if (prev && prev !== doc) void prev.cleanup().catch(() => {});
        return doc;
      });
      setBytes(buf);
      setPageCount(doc.numPages);
      setPreviewPage(1);
      setRangeStr(`1-${doc.numPages}`);
      setFile(f);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open PDF.');
    }
  };

  useEffect(() => {
    return () => {
      if (pdfDoc) void pdfDoc.cleanup().catch(() => {});
    };
  }, [pdfDoc]);

  useEffect(() => {
    if (initialFile) void loadFile(initialFile);
  }, [initialFile]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    void renderPdfPageToCanvas(pdfDoc, previewPage, canvasRef.current, 0.85)
      .then((d) => {
        if (!cancelled) setPageDims({ pdfWidth: d.pdfWidth, pdfHeight: d.pdfHeight });
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : 'Unable to render page preview.');
      });
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, previewPage]);

  const handleCrop = async () => {
    if (!bytes || !file) return;
    setIsCropping(true);
    setErrorMsg(null);
    try {
      const targetRange =
        applyScope === 'all' ? '' : applyScope === 'current' ? String(previewPage) : rangeStr;
      const res = await cropPdfPages(bytes, { topPts, rightPts, bottomPts, leftPts }, targetRange);
      setOutBytes(res.bytes);
      setCroppedPagesCount(res.croppedPages.length);
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-cropped.pdf`;
      onFileProcessed(outName, res.bytes.length, res.croppedPages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Crop operation failed.');
    } finally {
      setIsCropping(false);
    }
  };

  const leftPct = Math.min(45, (leftPts / Math.max(1, pageDims.pdfWidth)) * 100);
  const rightPct = Math.min(45, (rightPts / Math.max(1, pageDims.pdfWidth)) * 100);
  const topPct = Math.min(45, (topPts / Math.max(1, pageDims.pdfHeight)) * 100);
  const bottomPct = Math.min(45, (bottomPts / Math.max(1, pageDims.pdfHeight)) * 100);
  const outName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}-cropped.pdf` : 'cropped.pdf';

  return (
    <ToolLayout
      toolId="crop-pdf"
      title="Crop PDF"
      description="Trim margins visually on a live page preview and apply the crop box to one, selected, or all PDF pages."
      onBack={onBack}
    >
      <div className="max-w-5xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a PDF to crop margins'}
          subtitle="Adjust Top, Right, Bottom, and Left crop insets in points with real-time visual preview."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
        />

        {file && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-100 p-4 flex flex-col items-center gap-3">
              <div className="w-full flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">
                  Preview Page {previewPage} of {pageCount} ({Math.round(pageDims.pdfWidth)}×{Math.round(pageDims.pdfHeight)} pt)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={previewPage <= 1}
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    className="px-2 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={previewPage >= pageCount}
                    onClick={() => setPreviewPage((p) => Math.min(pageCount, p + 1))}
                    className="px-2 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>

              <div className="relative inline-block shadow-md bg-white max-w-full overflow-hidden">
                <canvas ref={canvasRef} className="block max-w-full h-auto" />
                <div
                  aria-hidden="true"
                  className="absolute border-2 border-dashed border-rose-600 bg-rose-500/5 pointer-events-none"
                  style={{
                    left: `${leftPct}%`,
                    right: `${rightPct}%`,
                    top: `${topPct}%`,
                    bottom: `${bottomPct}%`,
                  }}
                />
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">Crop Margins (pt)</h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="crop-top" className="block text-xs font-semibold text-slate-700 mb-1">
                    Top Inset
                  </label>
                  <input
                    id="crop-top"
                    type="number"
                    min={0}
                    max={Math.floor(pageDims.pdfHeight * 0.45)}
                    value={topPts}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setTopPts(Math.max(0, n));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="crop-bottom" className="block text-xs font-semibold text-slate-700 mb-1">
                    Bottom Inset
                  </label>
                  <input
                    id="crop-bottom"
                    type="number"
                    min={0}
                    max={Math.floor(pageDims.pdfHeight * 0.45)}
                    value={bottomPts}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setBottomPts(Math.max(0, n));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="crop-left" className="block text-xs font-semibold text-slate-700 mb-1">
                    Left Inset
                  </label>
                  <input
                    id="crop-left"
                    type="number"
                    min={0}
                    max={Math.floor(pageDims.pdfWidth * 0.45)}
                    value={leftPts}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setLeftPts(Math.max(0, n));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="crop-right" className="block text-xs font-semibold text-slate-700 mb-1">
                    Right Inset
                  </label>
                  <input
                    id="crop-right"
                    type="number"
                    min={0}
                    max={Math.floor(pageDims.pdfWidth * 0.45)}
                    value={rightPts}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setRightPts(Math.max(0, n));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="crop-scope" className="block text-xs font-semibold text-slate-700 mb-1">
                  Apply Crop To
                </label>
                <select
                  id="crop-scope"
                  value={applyScope}
                  onChange={(e) => setApplyScope(e.target.value as 'all' | 'current' | 'range')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="all">All Pages ({pageCount})</option>
                  <option value="current">Current Page Only (Page {previewPage})</option>
                  <option value="range">Custom Page Range</option>
                </select>
              </div>

              {applyScope === 'range' && (
                <div>
                  <label htmlFor="crop-range" className="block text-xs font-semibold text-slate-700 mb-1">
                    Page Range
                  </label>
                  <input
                    id="crop-range"
                    type="text"
                    value={rangeStr}
                    onChange={(e) => setRangeStr(e.target.value)}
                    placeholder="e.g. 1-3, 5"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleCrop()}
                disabled={isCropping}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isCropping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crop className="w-4 h-4" />}
                <span>{isCropping ? 'Cropping Pages...' : 'Apply Crop to PDF'}</span>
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
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-emerald-950">PDF Cropped Successfully</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  Cropped {croppedPagesCount} page(s) · {formatFileSize(outBytes.length)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: outName,
                  mimeType: 'application/pdf',
                  bytes: outBytes,
                  sourceLabel: 'Crop PDF',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(outBytes, outName, 'application/pdf')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Cropped PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
