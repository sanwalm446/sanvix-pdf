import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  Presentation,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  convertPdfPagesToImages,
  downloadBytes,
  getPdfPageCount,
  loadPdfJsDocument,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import type { PdfToPptxMode } from '../../types/pdf';
import { FileDropzone } from '../FileDropzone';
import { ShareOutputButton } from '../ShareOutputButton';
import { ToolLayout } from '../ToolLayout';

interface PdfToPptxToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PdfToPptxTool({
  initialFile,
  onBack,
  onFileProcessed,
}: PdfToPptxToolProps) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array; pages: number } | null>(null);
  const [mode, setMode] = useState<PdfToPptxMode>('editable');
  const [isConverting, setIsConverting] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    pptxBytes: Uint8Array;
    filename: string;
    stats: {
      slides: number;
      textBoxes: number;
      imagesExtracted: number;
      rtlSlides: number;
      scannedPages: number;
      mode: PdfToPptxMode;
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
        err instanceof Error ? err.message : 'Could not read PDF file. Make sure it is a valid PDF.'
      );
    }
  };

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((b) => void loadFile(new Uint8Array(b), initialFile.name))
        .catch(() => setErrorMsg('Unable to read the selected PDF file.'));
    }
  }, [initialFile]);

  const handleConvert = async () => {
    if (!file) return;
    setIsConverting(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const fd = new FormData();
      const copy = new Uint8Array(file.bytes.byteLength);
      copy.set(file.bytes);
      fd.append('file', new Blob([copy.buffer], { type: 'application/pdf' }), file.name);
      fd.append('mode', mode);

      if (mode === 'image-based') {
        setStatusNote('Rendering PDF pages at high resolution...');
        const pageNums = Array.from({ length: file.pages }, (_, i) => i + 1);
        const doc = await loadPdfJsDocument(file.bytes);
        const pageDims: Array<{ widthPts: number; heightPts: number }> = [];
        try {
          for (const p of pageNums) {
            const page = await doc.getPage(p);
            const vp = page.getViewport({ scale: 1 });
            pageDims.push({ widthPts: vp.width, heightPts: vp.height });
          }
        } finally {
          await doc.cleanup().catch(() => {});
        }

        const images = await convertPdfPagesToImages(file.bytes, file.name, {
          pages: pageNums,
          format: 'jpg',
          scale: file.pages > 10 ? 1.35 : 1.75,
          quality: 0.85,
        });

        const renderedSlides = images.map((img, idx) => ({
          pageNumber: img.pageNumber,
          dataBase64: img.dataUrl,
          widthPts: pageDims[idx]?.widthPts ?? 960,
          heightPts: pageDims[idx]?.heightPts ?? 540,
        }));
        fd.append('renderedSlides', JSON.stringify(renderedSlides));
      }

      setStatusNote('Building PowerPoint (.pptx) presentation...');
      const res = await fetch('/api/pdf-to-pptx', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'PDF to PowerPoint conversion failed.');
      }

      const statsHeader = res.headers.get('X-Sanvix-Stats');
      let stats = {
        slides: file.pages,
        textBoxes: 0,
        imagesExtracted: 0,
        rtlSlides: 0,
        scannedPages: 0,
        mode,
      };
      if (statsHeader) {
        try {
          stats = JSON.parse(statsHeader);
        } catch {
          // keep default fallback stats
        }
      }

      const pptxBytes = new Uint8Array(await res.arrayBuffer());
      const filename = file.name.replace(/\.pdf$/i, '') + '.pptx';
      setResult({ pptxBytes, filename, stats });
      onFileProcessed(file.name, pptxBytes.length, file.pages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF to PowerPoint conversion failed.');
    } finally {
      setIsConverting(false);
      setStatusNote('');
    }
  };

  return (
    <ToolLayout
      toolId="pdf-to-pptx"
      title="PDF to PowerPoint"
      description="Convert PDF pages into editable PowerPoint (.pptx) slides or exact-appearance visual slide decks."
      onBack={onBack}
    >
      {!file ? (
        <div className="max-w-2xl mx-auto py-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Drop your PDF file to convert to PowerPoint (.pptx)"
            subtitle="Choose between editable PowerPoint objects or image-preserved visual slides."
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
                  .catch(() => setErrorMsg('Unable to read the selected PDF file.'));
              }
            }}
          />
          {errorMsg && (
            <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-orange-50 border border-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                <Presentation className="w-5 h-5" />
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
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Slide Conversion Mode
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('editable')}
                className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                  mode === 'editable'
                    ? 'border-rose-600 bg-rose-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-sm font-semibold text-slate-900">Editable Slides</p>
                <p className="text-xs text-slate-600 mt-1">
                  Extracts text lines into editable PowerPoint textboxes (with Urdu RTL flags) and extracted images.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('image-based')}
                className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                  mode === 'image-based'
                    ? 'border-rose-600 bg-rose-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-sm font-semibold text-slate-900">Image-Based Slides</p>
                <p className="text-xs text-slate-600 mt-1">
                  Renders each PDF page cleanly as a full-bleed high-resolution slide preserving exact fonts & layout.
                </p>
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-600">
              <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                {mode === 'editable'
                  ? 'Complex overlapping vector illustrations or scanned pages may shift slightly when reconstructed into editable PowerPoint objects; switch to Image-Based Slides if visual fidelity is top priority.'
                  : 'Image-based slides preserve exact original appearance, calligraphy, and complex tables across every device, though text inside the slide images will not be directly editable.'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleConvert}
              disabled={isConverting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {isConverting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isConverting ? statusNote || 'Converting...' : 'Convert to PowerPoint (.pptx)'}</span>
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
                    <p className="text-sm font-semibold text-emerald-950">PowerPoint Presentation Ready</p>
                    <p className="font-mono-tabular text-xs text-emerald-800 mt-1">
                      {result.stats.slides} slide(s) · {result.stats.textBoxes} text box(es) · {result.stats.imagesExtracted} image(s)
                      {result.stats.rtlSlides > 0 ? ` · ${result.stats.rtlSlides} RTL slide(s)` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      downloadBytes(
                        result.pptxBytes,
                        result.filename,
                        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download PPTX</span>
                  </button>
                  <ShareOutputButton
                    payload={{
                      filename: result.filename,
                      mimeType:
                        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                      bytes: result.pptxBytes,
                      sourceLabel: 'PDF to PowerPoint',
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
