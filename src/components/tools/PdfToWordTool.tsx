import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileText, Loader2 } from 'lucide-react';
import type { AppSettings } from '../../types/pdf';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes, getPdfPageCount } from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { ShareOutputButton } from '../ShareOutputButton';
import { ToolLayout } from '../ToolLayout';

interface PdfToWordToolProps {
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PdfToWordTool({
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: PdfToWordToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array; pages: number } | null>(null);
  const [urduFont, setUrduFont] = useState(settings.urduFont);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    docxBytes: Uint8Array;
    filename: string;
    stats: { pages: number; paragraphs: number; tables: number; images: number; rtlBlocks: number };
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
      formData.append('urduFont', urduFont);

      const res = await fetch('/api/pdf-to-word', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'PDF to Word conversion failed.');
      }

      const statsHeader = res.headers.get('X-Sanvix-Stats');
      let stats = { pages: file.pages, paragraphs: 0, tables: 0, images: 0, rtlBlocks: 0 };
      if (statsHeader) {
        try {
          stats = JSON.parse(statsHeader);
        } catch {
          // keep fallback stats
        }
      }

      const docxBytes = new Uint8Array(await res.arrayBuffer());
      const outName = file.name.replace(/\.pdf$/i, '') + '.docx';
      setResult({ docxBytes, filename: outName, stats });
      onFileProcessed(file.name, file.bytes.length, file.pages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF to Word conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <ToolLayout
      toolId="pdf-to-word"
      title="PDF to Word"
      description="Convert multi-page English and Urdu PDFs into editable DOCX documents preserving paragraphs, tables, images, and RTL direction."
      onBack={onBack}
    >
      {!file ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop your PDF file to convert to Word (.docx)"
            subtitle="Extracts text, detected tables, embedded images, and right-to-left Urdu paragraphs."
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
              <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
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
            <div>
              <label htmlFor="pdf2word-urdu-font" className="block text-sm font-medium text-slate-800 mb-1.5">
                Preferred Urdu Font in Word Output
              </label>
              <select
                id="pdf2word-urdu-font"
                value={urduFont}
                onChange={(e) => setUrduFont(e.target.value as AppSettings['urduFont'])}
                className="w-full sm:w-80 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
              >
                <option value="jameel-noori-nastaleeq">Jameel Noori Nastaleeq</option>
                <option value="noto-nastaliq-urdu">Noto Nastaliq Urdu</option>
                <option value="noto-naskh-arabic">Noto Naskh Arabic</option>
              </select>
              <p className="text-xs text-slate-500 mt-1.5">
                Right-to-left (RTL) paragraphs are automatically flagged with Word bidirectional layout.
              </p>
            </div>

            <button
              type="button"
              onClick={handleConvert}
              disabled={isConverting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {isConverting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isConverting ? 'Converting PDF to Word...' : 'Convert to Word (.docx)'}</span>
            </button>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-emerald-950">Word Document Ready</p>
                    <p className="font-mono-tabular text-xs text-emerald-800 mt-1">
                      {result.stats.pages} page(s) · {result.stats.paragraphs} paragraphs · {result.stats.tables} table(s) · {result.stats.images} image(s) · {result.stats.rtlBlocks} RTL blocks
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      downloadBytes(
                        result.docxBytes,
                        result.filename,
                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download DOCX</span>
                  </button>
                  <ShareOutputButton
                    payload={{
                      filename: result.filename,
                      mimeType:
                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                      bytes: result.docxBytes,
                      sourceLabel: 'PDF to Word',
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </ToolLayout>
  );
}
