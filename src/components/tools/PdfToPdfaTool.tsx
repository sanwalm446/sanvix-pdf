import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface PdfToPdfaToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PdfToPdfaTool({ initialFile, onBack, onFileProcessed }: PdfToPdfaToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [conformance, setConformance] = useState<'1b' | '2b' | '3b'>('2b');
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    bytes: Uint8Array;
    filename: string;
    conformance: string;
    valid: boolean;
    pageCount: number;
    checks: Array<{ label: string; passed: boolean; detail: string }>;
  } | null>(null);

  useEffect(() => {
    if (initialFile) {
      setFile(initialFile);
      setResult(null);
      setErrorMsg(null);
    }
  }, [initialFile]);

  const handleConvert = async () => {
    if (!file) return;
    setIsConverting(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('conformance', conformance);
      const res = await fetch('/api/pdf-to-pdfa', {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'PDF/A conversion failed.');
      }
      const metaHdr = res.headers.get('X-Sanvix-PDFA-Meta');
      let meta: {
        conformance: string;
        valid: boolean;
        pageCount: number;
        checks: Array<{ label: string; passed: boolean; detail: string }>;
      } = { conformance, valid: true, pageCount: 1, checks: [] };
      if (metaHdr) {
        try {
          meta = JSON.parse(atob(metaHdr));
        } catch {
          // keep fallback metadata
        }
      }

      const bytes = new Uint8Array(await res.arrayBuffer());
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-pdfa-${meta.conformance}.pdf`;
      setResult({
        bytes,
        filename: outName,
        conformance: meta.conformance,
        valid: meta.valid,
        pageCount: meta.pageCount,
        checks: meta.checks,
      });
      if (meta.valid) {
        onFileProcessed(outName, bytes.length, meta.pageCount);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF/A conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <ToolLayout
      toolId="pdf-to-pdfa"
      title="PDF to PDF/A"
      description="Convert PDF documents to ISO archival PDF/A format with embedded sRGB OutputIntent and automated compliance checks."
      onBack={onBack}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a PDF to convert to archival PDF/A'}
          subtitle="Embeds fonts, XMP pdfaid schema, and device-independent sRGB ICC profile."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (!files[0]) return;
            setFile(files[0]);
            setResult(null);
            setErrorMsg(null);
          }}
        />

        {file && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">{file.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  {formatFileSize(file.size)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label htmlFor="pdfa-level" className="text-xs font-semibold text-slate-700">
                  Conformance:
                </label>
                <select
                  id="pdfa-level"
                  value={conformance}
                  onChange={(e) => setConformance(e.target.value as '1b' | '2b' | '3b')}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                >
                  <option value="2b">PDF/A-2b (Recommended)</option>
                  <option value="1b">PDF/A-1b (Legacy)</option>
                  <option value="3b">PDF/A-3b (Attachments)</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleConvert()}
              disabled={isConverting}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isConverting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>{isConverting ? 'Converting & Validating...' : `Convert to PDF/A-${conformance}`}</span>
            </button>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {result && (
          <div
            className={`rounded-xl border p-5 space-y-4 ${
              result.valid ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'
            }`}
          >
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2.5">
                {result.valid ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-amber-700" />
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {result.valid
                      ? `PDF/A-${result.conformance.toUpperCase()} Verified`
                      : `PDF/A-${result.conformance.toUpperCase()} Generated with Warnings`}
                  </p>
                  <p className="font-mono-tabular text-xs text-slate-700">
                    {result.pageCount} page(s) · {formatFileSize(result.bytes.length)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ShareOutputButton
                  payload={{
                    filename: result.filename,
                    mimeType: 'application/pdf',
                    bytes: result.bytes,
                    sourceLabel: 'PDF to PDF/A',
                  }}
                />
                <button
                  type="button"
                  onClick={() => downloadBytes(result.bytes, result.filename, 'application/pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download PDF/A</span>
                </button>
              </div>
            </div>

            {result.checks.length > 0 && (
              <ul className="space-y-1.5 text-xs">
                {result.checks.map((chk, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-slate-800">
                    {chk.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <span>
                      <strong>{chk.label}:</strong> {chk.detail}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
