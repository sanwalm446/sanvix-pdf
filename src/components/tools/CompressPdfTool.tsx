import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Minimize2 } from 'lucide-react';
import type { AppSettings, CompressionLevel } from '../../types/pdf';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ShareOutputButton } from '../ShareOutputButton';
import { ToolLayout } from '../ToolLayout';

interface CompressPdfToolProps {
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number) => void;
}

const LEVELS: Array<{ id: CompressionLevel; title: string; detail: string }> = [
  { id: 'low', title: 'Low Compression', detail: 'High quality (200 DPI images), best for print documents.' },
  { id: 'medium', title: 'Medium Compression', detail: 'Balanced quality & size (120 DPI), ideal for sharing.' },
  { id: 'high', title: 'High Compression', detail: 'Maximum size reduction (72 DPI), compact web delivery.' },
];

export function CompressPdfTool({
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: CompressPdfToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [level, setLevel] = useState<CompressionLevel>(settings.defaultCompression);
  const [isCompressing, setIsCompressing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    bytes: Uint8Array;
    filename: string;
    originalSize: number;
    compressedSize: number;
    engine: string;
  } | null>(null);

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((b) => {
          setErrorMsg(null);
          setFile({ name: initialFile.name, bytes: new Uint8Array(b) });
        })
        .catch(() => setErrorMsg('Unable to read PDF file.'));
    }
  }, [initialFile]);

  const handleCompress = async () => {
    if (!file) return;
    setIsCompressing(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const formData = new FormData();
      const copy = new Uint8Array(file.bytes.byteLength);
      copy.set(file.bytes);
      formData.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), file.name);
      formData.append('level', level);

      const res = await fetch('/api/compress-pdf', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'PDF compression failed.');
      }

      const origSize = Number(res.headers.get('X-Sanvix-Original-Size') || file.bytes.length);
      const compSize = Number(res.headers.get('X-Sanvix-Compressed-Size') || 0);
      const engine = res.headers.get('X-Sanvix-Engine') || 'ghostscript';

      const outBytes = new Uint8Array(await res.arrayBuffer());
      const outName = file.name.replace(/\.pdf$/i, '') + '-compressed.pdf';
      setResult({
        bytes: outBytes,
        filename: outName,
        originalSize: origSize,
        compressedSize: compSize || outBytes.length,
        engine,
      });
      onFileProcessed(file.name, outBytes.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF compression failed.');
    } finally {
      setIsCompressing(false);
    }
  };

  const savedPercent =
    result && result.originalSize > 0
      ? Math.max(0, Math.round(((result.originalSize - result.compressedSize) / result.originalSize) * 100))
      : 0;

  return (
    <ToolLayout
      toolId="compress-pdf"
      title="Compress PDF"
      description="Shrink PDF file size while preserving text sharpness and page layout."
      onBack={onBack}
    >
      {!file ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop a PDF file to optimize and compress"
            subtitle="Choose Low, Medium, or High compression powered by Ghostscript PDF optimization."
            buttonLabel="Select PDF File"
            onFilesSelected={(files) => {
              const f = files[0];
              if (f) {
                f.arrayBuffer()
                  .then((b) => {
                    setErrorMsg(null);
                    setFile({ name: f.name, bytes: new Uint8Array(b) });
                  })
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
                <Minimize2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{file.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  Original Size: {formatFileSize(file.bytes.length)}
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
            <p className="text-sm font-semibold text-slate-900">Compression Level</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {LEVELS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLevel(opt.id)}
                  className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                    level === opt.id
                      ? 'border-rose-600 bg-rose-50/50'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <p className="text-sm font-semibold text-slate-900">{opt.title}</p>
                  <p className="text-xs text-slate-600 mt-1">{opt.detail}</p>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCompress}
              disabled={isCompressing}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isCompressing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isCompressing ? 'Compressing PDF...' : 'Compress PDF'}</span>
            </button>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-emerald-950">Compression Complete</p>
                  <p className="font-mono-tabular text-xs text-emerald-800 mt-1">
                    {formatFileSize(result.originalSize)} → {formatFileSize(result.compressedSize)} ({savedPercent}% smaller)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => downloadBytes(result.bytes, result.filename, 'application/pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Compressed PDF</span>
                </button>
                <ShareOutputButton
                  payload={{
                    filename: result.filename,
                    mimeType: 'application/pdf',
                    bytes: result.bytes,
                    sourceLabel: 'Compressed PDF',
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </ToolLayout>
  );
}
