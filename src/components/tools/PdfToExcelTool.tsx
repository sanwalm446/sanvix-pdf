import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes, getPdfPageCount } from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import type { PdfToExcelSheetMode } from '../../types/pdf';
import { FileDropzone } from '../FileDropzone';
import { ShareOutputButton } from '../ShareOutputButton';
import { ToolLayout } from '../ToolLayout';

interface PdfToExcelToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PdfToExcelTool({
  initialFile,
  onBack,
  onFileProcessed,
}: PdfToExcelToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array; pages: number } | null>(null);
  const [sheetMode, setSheetMode] = useState<PdfToExcelSheetMode>('separate');
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    xlsxBytes: Uint8Array;
    filename: string;
    stats: {
      pages: number;
      sheetsCreated: number;
      tablesDetected: number;
      rows: number;
      columns: number;
      rtlCells: number;
      scannedPagesDetected: number;
      sheetMode: PdfToExcelSheetMode;
    };
  } | null>(null);

  const loadFile = async (bytes: Uint8Array, name: string) => {
    setErrorMsg(null);
    setResult(null);
    try {
      const pages = await getPdfPageCount(bytes);
      setFile({ name, bytes, pages });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not read PDF file. Make sure it is a valid, uncorrupted PDF.'
      );
    }
  };

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((b) => void loadFile(new Uint8Array(b), initialFile.name))
        .catch(() => setErrorMsg('Unable to read PDF file.'));
    }
  }, [initialFile]);

  const handleConvert = async () => {
    if (!file) return;
    setIsConverting(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const formData = new FormData();
      const copy = new Uint8Array(file.bytes.byteLength);
      copy.set(file.bytes);
      formData.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), file.name);
      formData.append('sheetMode', sheetMode);

      const res = await fetch('/api/pdf-to-excel', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'PDF to Excel conversion failed.');
      }

      const statsHeader = res.headers.get('X-Sanvix-Stats');
      let stats = {
        pages: file.pages,
        sheetsCreated: sheetMode === 'combined' ? 1 : file.pages,
        tablesDetected: 1,
        rows: 0,
        columns: 1,
        rtlCells: 0,
        scannedPagesDetected: 0,
        sheetMode,
      };
      if (statsHeader) {
        try {
          stats = JSON.parse(statsHeader);
        } catch {
          // keep fallback stats
        }
      }

      const xlsxBytes = new Uint8Array(await res.arrayBuffer());
      const outName = file.name.replace(/\.pdf$/i, '') + '.xlsx';
      setResult({ xlsxBytes, filename: outName, stats });
      onFileProcessed(file.name, file.bytes.length, file.pages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF to Excel conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <ToolLayout
      toolId="pdf-to-excel"
      title="PDF to Excel"
      description="Extract tables and structured text rows from PDF pages into an editable Excel (.xlsx) workbook with Urdu RTL sheet support."
      onBack={onBack}
    >
      {!file ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop your PDF file to convert to Excel (.xlsx)"
            subtitle="Detects multiple tables across PDF pages and supports English and Urdu RTL cells."
            buttonLabel="Select PDF File"
            sampleActionLabel="Try with Sample PDF"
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
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{file.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  {formatFileSize(file.bytes.length)} · {file.pages} page(s)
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
              Change File
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Worksheet Layout
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSheetMode('separate')}
                  className={`text-left rounded-lg border px-3.5 py-2.5 transition-colors cursor-pointer ${
                    sheetMode === 'separate'
                      ? 'border-rose-600 bg-rose-50/70 text-slate-900'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <p className="text-sm font-semibold">Separate Worksheets</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Create individual tabs per page or detected table.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSheetMode('combined')}
                  className={`text-left rounded-lg border px-3.5 py-2.5 transition-colors cursor-pointer ${
                    sheetMode === 'combined'
                      ? 'border-rose-600 bg-rose-50/70 text-slate-900'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <p className="text-sm font-semibold">Single Combined Sheet</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Stack all tables sequentially onto one worksheet.
                  </p>
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              Note: Text-based PDFs convert cleanly into editable columns. Complex merged cells or scanned image tables may require manual adjustment or OCR in Edit PDF first.
            </p>

            <button
              type="button"
              onClick={handleConvert}
              disabled={isConverting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {isConverting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isConverting ? 'Converting PDF to Excel...' : 'Convert to Excel (.xlsx)'}</span>
            </button>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {result && (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-emerald-950">Excel Workbook Ready</p>
                      <p className="font-mono-tabular text-xs text-emerald-800 mt-1">
                        {result.stats.sheetsCreated} worksheet(s) · {result.stats.tablesDetected} table(s) · {result.stats.rows} rows · {result.stats.columns} column(s) · {result.stats.rtlCells} RTL cells
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        downloadBytes(
                          result.xlsxBytes,
                          result.filename,
                          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                        )
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download XLSX</span>
                    </button>
                    <ShareOutputButton
                      payload={{
                        filename: result.filename,
                        mimeType:
                          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                        bytes: result.xlsxBytes,
                        sourceLabel: 'PDF to Excel',
                      }}
                    />
                  </div>
                </div>
              </div>

              {result.stats.scannedPagesDetected > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    {result.stats.scannedPagesDetected} page(s) contained no selectable text (likely scanned images). To extract data from scanned tables, run OCR inside Edit PDF or verify/enter those cells manually in Excel.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </ToolLayout>
  );
}
