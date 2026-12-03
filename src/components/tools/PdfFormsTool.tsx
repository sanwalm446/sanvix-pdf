import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Info, Loader2 } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  loadPdfJsDocument,
  renderPdfPageToCanvas,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import {
  fillPdfFormFields,
  inspectPdfFormFields,
  type PdfFormFieldDescriptor,
} from '../../utils/pdfExtras';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface PdfFormsToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PdfFormsTool({ initialFile, onBack, onFileProcessed }: PdfFormsToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);

  const [fields, setFields] = useState<PdfFormFieldDescriptor[]>([]);
  const [values, setValues] = useState<Record<string, string | boolean | string[]>>({});
  const [flatten, setFlatten] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [updatedCount, setUpdatedCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadFile = async (f: File) => {
    setErrorMsg(null);
    setOutBytes(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const [inspected, jsDoc] = await Promise.all([
        inspectPdfFormFields(buf),
        loadPdfJsDocument(buf),
      ]);
      const initVals: Record<string, string | boolean | string[]> = {};
      for (const fld of inspected.fields) {
        initVals[fld.name] = fld.value;
      }
      setBytes(buf);
      setPdfDoc((prev) => {
        if (prev) void prev.cleanup().catch(() => {});
        return jsDoc;
      });
      setPageCount(inspected.pageCount);
      setPreviewPage(1);
      setFields(inspected.fields);
      setValues(initVals);
      setFile(f);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to inspect PDF form fields.');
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
    void renderPdfPageToCanvas(pdfDoc, previewPage, canvasRef.current, 0.9).catch(() => {});
  }, [pdfDoc, previewPage]);

  const handleSaveForm = async () => {
    if (!bytes || !file) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await fillPdfFormFields(bytes, values, flatten);
      setOutBytes(res.bytes);
      setUpdatedCount(res.updatedCount);
      const refreshedDoc = await loadPdfJsDocument(res.bytes);
      setPdfDoc((prev) => {
        if (prev) void prev.cleanup().catch(() => {});
        return refreshedDoc;
      });
      setBytes(res.bytes);
      if (res.flattened) {
        setFields([]);
        setValues({});
      }
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'form'}-filled.pdf`;
      onFileProcessed(outName, res.bytes.length, pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save PDF form values.');
    } finally {
      setIsSaving(false);
    }
  };

  const outName = file ? `${file.name.replace(/\.pdf$/i, '') || 'form'}-filled.pdf` : 'filled-form.pdf';

  return (
    <ToolLayout
      toolId="pdf-forms"
      title="PDF Forms"
      description="Inspect and fill interactive AcroForm fields (text boxes, checkboxes, radio buttons, dropdowns) preserving layout."
      onBack={onBack}
    >
      <div className="max-w-5xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select an interactive PDF form'}
          subtitle="Detects AcroForm fields automatically and preserves form field structure or flattens on export."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF Form'}
          onFilesSelected={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
        />

        {file && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-slate-100 p-4 flex flex-col items-center gap-3">
              <div className="w-full flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">Page {previewPage} of {pageCount}</span>
                <div className="flex gap-1.5">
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
              <canvas ref={canvasRef} className="shadow-md bg-white max-w-full h-auto" />
            </div>

            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Interactive Form Fields ({fields.length})
                </h2>
              </div>

              {fields.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 flex items-start gap-2.5 text-xs text-amber-900">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This PDF contains no interactive AcroForm fields. To type directly onto a flat/non-form PDF, open{' '}
                    <strong>Edit PDF</strong> instead.
                  </span>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="max-h-96 overflow-y-auto space-y-3 pr-1">
                    {fields.map((fld) => (
                      <div key={fld.name} className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`fld-${fld.name}`} className="text-xs font-semibold text-slate-800">
                            {fld.name}
                          </label>
                          <span className="text-[11px] font-mono text-slate-400 uppercase">{fld.type}</span>
                        </div>

                        {fld.type === 'text' && (
                          <input
                            id={`fld-${fld.name}`}
                            type="text"
                            disabled={fld.readOnly}
                            value={typeof values[fld.name] === 'string' ? (values[fld.name] as string) : ''}
                            onChange={(e) => setValues((prev) => ({ ...prev, [fld.name]: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                          />
                        )}

                        {fld.type === 'checkbox' && (
                          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                            <input
                              id={`fld-${fld.name}`}
                              type="checkbox"
                              disabled={fld.readOnly}
                              checked={Boolean(values[fld.name])}
                              onChange={(e) => setValues((prev) => ({ ...prev, [fld.name]: e.target.checked }))}
                              className="rounded border-slate-300 accent-rose-700"
                            />
                            <span>Checked</span>
                          </label>
                        )}

                        {(fld.type === 'dropdown' || fld.type === 'radio') && (
                          <select
                            id={`fld-${fld.name}`}
                            disabled={fld.readOnly}
                            value={typeof values[fld.name] === 'string' ? (values[fld.name] as string) : ''}
                            onChange={(e) => setValues((prev) => ({ ...prev, [fld.name]: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                          >
                            <option value="">— Select —</option>
                            {(fld.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        )}

                        {fld.type === 'optionlist' && (
                          <select
                            id={`fld-${fld.name}`}
                            multiple
                            disabled={fld.readOnly}
                            value={Array.isArray(values[fld.name]) ? (values[fld.name] as string[]) : []}
                            onChange={(e) => {
                              const selected = Array.from(e.target.selectedOptions).map((o) => o.value);
                              setValues((prev) => ({ ...prev, [fld.name]: selected }));
                            }}
                            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                          >
                            {(fld.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))}
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={flatten}
                      onChange={(e) => setFlatten(e.target.checked)}
                      className="rounded border-slate-300 accent-rose-700"
                    />
                    <span>Flatten form fields on export (locks filled values permanently into PDF layout)</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleSaveForm()}
                    disabled={isSaving}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    {isSaving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="w-4 h-4" />
                    )}
                    <span>{isSaving ? 'Saving Filled Form...' : 'Save Filled PDF Form'}</span>
                  </button>
                </div>
              )}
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
                <p className="text-sm font-semibold text-emerald-950">PDF Form Saved</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  Updated {updatedCount} field(s) · {formatFileSize(outBytes.length)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: outName,
                  mimeType: 'application/pdf',
                  bytes: outBytes,
                  sourceLabel: 'PDF Forms',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(outBytes, outName, 'application/pdf')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Filled PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
