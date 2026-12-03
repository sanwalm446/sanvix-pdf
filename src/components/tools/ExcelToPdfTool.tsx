import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  getPdfPageCount,
  loadPdfJsDocument,
  renderPdfPageToCanvas,
} from '../../utils/pdfClientOps';
import { createSampleExcelWorkbook } from '../../utils/sampleDocuments';
import { ShareOutputButton } from '../ShareOutputButton';
import type {
  AppSettings,
  ExcelMarginPreset,
  ExcelOrientation,
  ExcelPaperSize,
  ExcelScalingMode,
  ExcelWorksheetSummary,
} from '../../types/pdf';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';

interface ExcelToPdfToolProps {
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function ExcelToPdfTool({
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: ExcelToPdfToolProps) {
  const [excelFile, setExcelFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [worksheets, setWorksheets] = useState<ExcelWorksheetSummary[]>([]);
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [paperSize, setPaperSize] = useState<ExcelPaperSize>('a4');
  const [orientation, setOrientation] = useState<ExcelOrientation>('portrait');
  const [margins, setMargins] = useState<ExcelMarginPreset>('normal');
  const [scaling, setScaling] = useState<ExcelScalingMode>('fit-width');

  const [isInspecting, setIsInspecting] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [result, setResult] = useState<{
    pdfBytes: Uint8Array;
    filename: string;
    pages: number;
    stats: { sheetsExported: number; pagesCreated: number; rowsRendered: number; rtlSheets: number };
  } | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadWorkbook = async (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setResult(null);
    setIsInspecting(true);
    try {
      const fd = new FormData();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      fd.append(
        'file',
        new Blob([copy.buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        name
      );
      const res = await fetch('/api/excel-inspect', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        worksheets?: ExcelWorksheetSummary[];
      };
      if (!res.ok) {
        throw new Error(data.error || `Could not inspect Excel workbook (HTTP ${res.status}).`);
      }
      const list = data.worksheets || [];
      setExcelFile({ name, bytes });
      setWorksheets(list);
      setSelectedSheets(list.map((w) => w.name));
    } catch (err) {
      setExcelFile(null);
      setWorksheets([]);
      setErrorMsg(err instanceof Error ? err.message : 'Could not inspect Excel workbook.');
    } finally {
      setIsInspecting(false);
    }
  };

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((b) => void loadWorkbook(new Uint8Array(b), initialFile.name))
        .catch(() => setErrorMsg('Unable to read Excel workbook.'));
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
            await renderPdfPageToCanvas(doc, previewPage, canvasRef.current, 1.1);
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

  const toggleSheet = (name: string) => {
    setSelectedSheets((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]
    );
  };

  const handleConvert = async () => {
    if (!excelFile) return;
    if (selectedSheets.length === 0) {
      setErrorMsg('Please select at least one worksheet to export.');
      return;
    }

    setIsConverting(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const fd = new FormData();
      const copy = new Uint8Array(excelFile.bytes.byteLength);
      copy.set(excelFile.bytes);
      fd.append(
        'file',
        new Blob([copy.buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        excelFile.name
      );
      fd.append('selectedSheets', JSON.stringify(selectedSheets));
      fd.append('paperSize', paperSize);
      fd.append('orientation', orientation);
      fd.append('margins', margins);
      fd.append('scaling', scaling);
      fd.append('urduFont', settings.urduFont);
      if (settings.customNastaleeqFontBase64) {
        fd.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
      }

      const res = await fetch('/api/excel-to-pdf', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Excel to PDF conversion failed.');
      }

      const statsHeader = res.headers.get('X-Sanvix-Stats');
      let stats = { sheetsExported: selectedSheets.length, pagesCreated: 1, rowsRendered: 0, rtlSheets: 0 };
      if (statsHeader) {
        try {
          stats = JSON.parse(statsHeader);
        } catch {
          // keep fallback stats
        }
      }

      const pdfBytes = new Uint8Array(await res.arrayBuffer());
      const pages = await getPdfPageCount(pdfBytes);
      const filename = excelFile.name.replace(/\.(xlsx|xls)$/i, '') + '.pdf';

      setPreviewPage(1);
      setResult({ pdfBytes, filename, pages, stats });
      onFileProcessed(excelFile.name, pdfBytes.length, pages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Excel to PDF conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <ToolLayout
      toolId="excel-to-pdf"
      title="Excel to PDF"
      description="Convert XLSX spreadsheets to PDF with worksheet selection, paper size, orientation, margins, fit-to-width/page scaling, and Urdu RTL support."
      onBack={onBack}
    >
      {!excelFile ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            title="Drop your Excel (.xlsx) workbook here"
            subtitle="Supports multi-sheet XLSX workbooks with English and Urdu RTL cells. Legacy binary .xls files should be saved as .xlsx first."
            buttonLabel="Select Excel File"
            sampleActionLabel="Try with Sample XLSX"
            onLoadSample={async () => {
              const s = await createSampleExcelWorkbook();
              await loadWorkbook(s.bytes, s.name);
            }}
            onFilesSelected={(files) => {
              const f = files[0];
              if (f) {
                f.arrayBuffer()
                  .then((b) => void loadWorkbook(new Uint8Array(b), f.name))
                  .catch(() => setErrorMsg('Unable to read Excel workbook.'));
              }
            }}
          />

          {isInspecting && (
            <div className="flex items-center justify-center gap-2 text-sm text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-rose-700" />
              <span>Inspecting Excel worksheets...</span>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Workbook + Export Settings */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{excelFile.name}</p>
                  <p className="font-mono-tabular text-xs text-slate-500">
                    {formatFileSize(excelFile.bytes.length)} · {worksheets.length} worksheet(s)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExcelFile(null);
                  setWorksheets([]);
                  setResult(null);
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
              >
                Change
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Worksheets to Export
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSheets(
                      selectedSheets.length === worksheets.length
                        ? []
                        : worksheets.map((w) => w.name)
                    )
                  }
                  className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                >
                  {selectedSheets.length === worksheets.length ? 'Deselect All' : 'Select All'}
                </button>
              </div>

              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {worksheets.map((ws) => {
                  const checked = selectedSheets.includes(ws.name);
                  return (
                    <label
                      key={ws.name}
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm cursor-pointer ${
                        checked ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSheet(ws.name)}
                          className="accent-rose-700"
                        />
                        <span className="font-medium text-slate-900 truncate">{ws.name}</span>
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-500 shrink-0">
                        {ws.rowCount}×{ws.columnCount}
                        {ws.hasRtl ? ' · RTL' : ''}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label htmlFor="excel-paper" className="block text-xs font-medium text-slate-700 mb-1">
                    Paper Size
                  </label>
                  <select
                    id="excel-paper"
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value as ExcelPaperSize)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
                  >
                    <option value="a4">A4</option>
                    <option value="letter">Letter</option>
                    <option value="legal">Legal</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="excel-orientation" className="block text-xs font-medium text-slate-700 mb-1">
                    Orientation
                  </label>
                  <select
                    id="excel-orientation"
                    value={orientation}
                    onChange={(e) => setOrientation(e.target.value as ExcelOrientation)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
                  >
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="excel-margins" className="block text-xs font-medium text-slate-700 mb-1">
                    Margins
                  </label>
                  <select
                    id="excel-margins"
                    value={margins}
                    onChange={(e) => setMargins(e.target.value as ExcelMarginPreset)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
                  >
                    <option value="normal">Normal</option>
                    <option value="narrow">Narrow</option>
                    <option value="wide">Wide</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="excel-scaling" className="block text-xs font-medium text-slate-700 mb-1">
                    Scaling
                  </label>
                  <select
                    id="excel-scaling"
                    value={scaling}
                    onChange={(e) => setScaling(e.target.value as ExcelScalingMode)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
                  >
                    <option value="fit-width">Fit Sheet to Width</option>
                    <option value="fit-page">Fit Sheet on One Page</option>
                    <option value="actual">Actual Size</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={handleConvert}
                disabled={isConverting || selectedSheets.length === 0}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {isConverting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isConverting ? 'Rendering PDF...' : 'Convert Excel to PDF'}</span>
              </button>
            </div>

            {errorMsg && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Right: Live Converted PDF Preview & Download */}
          <div className="lg:col-span-7">
            {!result ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                Choose your worksheets and page layout options, then click <strong>Convert Excel to PDF</strong> to preview and download your PDF.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">PDF Ready ({result.pages} pages)</p>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {formatFileSize(result.pdfBytes.length)} · {result.stats.sheetsExported} worksheet(s) · {result.stats.rowsRendered} rows
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ShareOutputButton
                      payload={{
                        filename: result.filename,
                        mimeType: 'application/pdf',
                        bytes: result.pdfBytes,
                        sourceLabel: 'Excel to PDF',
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
                      Page {previewPage} of {result.pages}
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
