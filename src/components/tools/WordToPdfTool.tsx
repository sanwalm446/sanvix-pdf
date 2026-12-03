import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileOutput, Loader2 } from 'lucide-react';
import type { AppSettings } from '../../types/pdf';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes } from '../../utils/pdfClientOps';
import { createSampleBilingualDocx } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { ShareOutputButton } from '../ShareOutputButton';
import { ToolLayout } from '../ToolLayout';

interface WordToPdfToolProps {
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function WordToPdfTool({
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: WordToPdfToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [urduFont, setUrduFont] = useState(settings.urduFont);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    pdfBytes: Uint8Array;
    filename: string;
    stats: { pages: number; paragraphs: number; tables: number; images: number; rtlParagraphs: number };
  } | null>(null);

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((b) => {
          setErrorMsg(null);
          setFile({ name: initialFile.name, bytes: new Uint8Array(b) });
        })
        .catch(() => setErrorMsg('Unable to read Word (.docx) file.'));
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
      formData.append(
        'file',
        new Blob([copy.buffer], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
        file.name
      );
      formData.append('urduFont', urduFont);
      if (settings.customNastaleeqFontBase64) {
        formData.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
      }

      const res = await fetch('/api/word-to-pdf', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Word to PDF conversion failed.');
      }

      const statsHeader = res.headers.get('X-Sanvix-Stats');
      let stats = { pages: 1, paragraphs: 0, tables: 0, images: 0, rtlParagraphs: 0 };
      if (statsHeader) {
        try {
          stats = JSON.parse(statsHeader);
        } catch {
          // keep fallback stats
        }
      }

      const pdfBytes = new Uint8Array(await res.arrayBuffer());
      const outName = file.name.replace(/\.docx$/i, '') + '.pdf';
      setResult({ pdfBytes, filename: outName, stats });
      onFileProcessed(file.name, file.bytes.length, stats.pages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Word to PDF conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <ToolLayout
      toolId="word-to-pdf"
      title="Word to PDF"
      description="Convert DOCX Word documents into PDF while preserving margins, tables, images, headings, and shaped Urdu Nastaleeq RTL text."
      onBack={onBack}
    >
      {!file ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            title="Drop a Word (.docx) file to convert to PDF"
            subtitle="Supports English and Urdu RTL documents with Nastaleeq ligature shaping, tables, and embedded images."
            buttonLabel="Select DOCX File"
            sampleActionLabel="Try Bilingual Urdu + English DOCX"
            onLoadSample={async () => {
              const s = await createSampleBilingualDocx();
              setErrorMsg(null);
              setFile(s);
            }}
            onFilesSelected={(files) => {
              const f = files[0];
              if (f) {
                f.arrayBuffer()
                  .then((b) => {
                    setErrorMsg(null);
                    setFile({ name: f.name, bytes: new Uint8Array(b) });
                  })
                  .catch(() => setErrorMsg('Unable to read Word (.docx) file.'));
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
              <div className="w-10 h-10 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <FileOutput className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{file.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  {formatFileSize(file.bytes.length)}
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
              <label htmlFor="word2pdf-urdu-font" className="block text-sm font-medium text-slate-800 mb-1.5">
                Urdu Rendering Font
              </label>
              <select
                id="word2pdf-urdu-font"
                value={urduFont}
                onChange={(e) => setUrduFont(e.target.value as AppSettings['urduFont'])}
                className="w-full sm:w-80 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
              >
                <option value="jameel-noori-nastaleeq">
                  Jameel Noori Nastaleeq {settings.customNastaleeqFontName ? '(Custom TTF)' : '(with Noto Nastaliq fallback)'}
                </option>
                <option value="noto-nastaliq-urdu">Noto Nastaliq Urdu</option>
                <option value="noto-naskh-arabic">Noto Naskh Arabic</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleConvert}
              disabled={isConverting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {isConverting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isConverting ? 'Rendering PDF...' : 'Convert to PDF'}</span>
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
                    <p className="text-sm font-semibold text-emerald-950">PDF Generated Successfully</p>
                    <p className="font-mono-tabular text-xs text-emerald-800 mt-1">
                      {result.stats.pages} page(s) · {result.stats.paragraphs} paragraphs · {result.stats.tables} table(s) · {result.stats.rtlParagraphs} Urdu/RTL paragraphs · {formatFileSize(result.pdfBytes.length)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => downloadBytes(result.pdfBytes, result.filename, 'application/pdf')}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download PDF</span>
                  </button>
                  <ShareOutputButton
                    payload={{
                      filename: result.filename,
                      mimeType: 'application/pdf',
                      bytes: result.pdfBytes,
                      sourceLabel: 'Word to PDF',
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
