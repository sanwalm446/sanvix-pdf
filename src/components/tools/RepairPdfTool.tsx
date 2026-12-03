import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Wrench } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface RepairPdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function RepairPdfTool({ initialFile, onBack, onFileProcessed }: RepairPdfToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [isRepairing, setIsRepairing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    bytes: Uint8Array;
    filename: string;
    engine: string;
    pageCount: number;
    notes: string[];
  } | null>(null);

  useEffect(() => {
    if (initialFile) {
      setFile(initialFile);
      setResult(null);
      setErrorMsg(null);
    }
  }, [initialFile]);

  const handleRepair = async () => {
    if (!file) return;
    setIsRepairing(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/repair-pdf', {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not repair this PDF file.');
      }
      const metaHdr = res.headers.get('X-Sanvix-Repair-Meta');
      let meta = { engine: 'ghostscript', pageCount: 1, notes: [] as string[] };
      if (metaHdr) {
        try {
          meta = JSON.parse(atob(metaHdr));
        } catch {
          // ignore header parse fallback
        }
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-repaired.pdf`;
      setResult({
        bytes,
        filename: outName,
        engine: meta.engine,
        pageCount: meta.pageCount,
        notes: meta.notes || [],
      });
      onFileProcessed(outName, bytes.length, meta.pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF repair failed.');
    } finally {
      setIsRepairing(false);
    }
  };

  return (
    <ToolLayout
      toolId="repair-pdf"
      title="Repair PDF"
      description="Rebuild broken cross-reference tables, stream dictionaries, and recover pages from damaged PDF files."
      onBack={onBack}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a damaged or unreadable PDF file'}
          subtitle="Attempts Ghostscript and structural XRef recovery for corrupted PDFs."
          buttonLabel={file ? 'Choose Different PDF' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (!files[0]) return;
            setFile(files[0]);
            setResult(null);
            setErrorMsg(null);
          }}
        />

        {file && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">{file.name}</p>
              <p className="font-mono-tabular text-xs text-slate-500">
                Original size: {formatFileSize(file.size)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRepair()}
              disabled={isRepairing}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isRepairing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
              <span>{isRepairing ? 'Repairing PDF...' : 'Repair PDF'}</span>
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
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="text-sm font-semibold text-emerald-950">PDF Repaired Successfully</p>
                  <p className="font-mono-tabular text-xs text-emerald-800">
                    {result.pageCount} page(s) · {formatFileSize(result.bytes.length)} · Engine: {result.engine}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ShareOutputButton
                  payload={{
                    filename: result.filename,
                    mimeType: 'application/pdf',
                    bytes: result.bytes,
                    sourceLabel: 'Repair PDF',
                  }}
                />
                <button
                  type="button"
                  onClick={() => downloadBytes(result.bytes, result.filename, 'application/pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Repaired PDF</span>
                </button>
              </div>
            </div>

            {result.notes.length > 0 && (
              <ul className="text-xs text-emerald-900 list-disc pl-5 space-y-1">
                {result.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
