import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  GitCompare,
  Loader2,
} from 'lucide-react';
import {
  downloadBytes,
  extractEditableTextBlocks,
  loadPdfJsDocument,
  renderPdfPageToCanvas,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import { comparePdfTextLines, type PageComparisonResult } from '../../utils/pdfExtras';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';

interface ComparePdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function ComparePdfTool({ initialFile, onBack, onFileProcessed }: ComparePdfToolProps) {
  const [fileA, setFileA] = useState<File | null>(null);
  const [fileB, setFileB] = useState<File | null>(null);
  const [docA, setDocA] = useState<PdfJsDocument | null>(null);
  const [docB, setDocB] = useState<PdfJsDocument | null>(null);

  const [isComparing, setIsComparing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [comparison, setComparison] = useState<{
    pages: PageComparisonResult[];
    totalAdded: number;
    totalRemoved: number;
    identicalPages: number;
  } | null>(null);
  const [activePage, setActivePage] = useState(1);
  const [onlyShowChanges, setOnlyShowChanges] = useState(false);

  const canvasARef = useRef<HTMLCanvasElement | null>(null);
  const canvasBRef = useRef<HTMLCanvasElement | null>(null);
  const diffCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadDoc = async (f: File, side: 'A' | 'B') => {
    setErrorMsg(null);
    setComparison(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const doc = await loadPdfJsDocument(buf);
      if (side === 'A') {
        setFileA(f);
        setDocA((prev) => {
          if (prev) void prev.cleanup().catch(() => {});
          return doc;
        });
      } else {
        setFileB(f);
        setDocB((prev) => {
          if (prev) void prev.cleanup().catch(() => {});
          return doc;
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Unable to open PDF ${side}.`);
    }
  };

  useEffect(() => {
    return () => {
      if (docA) void docA.cleanup().catch(() => {});
    };
  }, [docA]);

  useEffect(() => {
    return () => {
      if (docB) void docB.cleanup().catch(() => {});
    };
  }, [docB]);

  useEffect(() => {
    if (initialFile) void loadDoc(initialFile, 'A');
  }, [initialFile]);

  const handleCompare = async () => {
    if (!docA || !docB || !fileA || !fileB) {
      setErrorMsg('Please upload both PDF Document A and PDF Document B.');
      return;
    }
    setIsComparing(true);
    setErrorMsg(null);
    try {
      const extractAll = async (doc: PdfJsDocument): Promise<string[][]> => {
        const res: string[][] = [];
        for (let p = 1; p <= doc.numPages; p++) {
          const blocks = await extractEditableTextBlocks(doc, p);
          res.push(blocks.map((b) => b.originalText));
        }
        return res;
      };

      const [pagesA, pagesB] = await Promise.all([extractAll(docA), extractAll(docB)]);
      const diff = comparePdfTextLines(pagesA, pagesB);
      setComparison(diff);
      setActivePage(1);
      onFileProcessed(`${fileA.name} vs ${fileB.name}`, fileA.size + fileB.size, diff.pages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF comparison failed.');
    } finally {
      setIsComparing(false);
    }
  };

  // Render Page A, Page B, and Pixel Visual Diff Overlay whenever comparison active page changes
  useEffect(() => {
    if (!comparison || !docA || !docB) return;
    let cancelled = false;

    const renderAll = async () => {
      try {
        const cA = canvasARef.current;
        const cB = canvasBRef.current;
        const cDiff = diffCanvasRef.current;
        if (!cA || !cB || !cDiff) return;

        if (activePage <= docA.numPages) {
          await renderPdfPageToCanvas(docA, activePage, cA, 0.65);
        } else {
          const ctx = cA.getContext('2d');
          cA.width = 400;
          cA.height = 520;
          if (ctx) {
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(0, 0, cA.width, cA.height);
          }
        }

        if (activePage <= docB.numPages) {
          await renderPdfPageToCanvas(docB, activePage, cB, 0.65);
        } else {
          const ctx = cB.getContext('2d');
          cB.width = 400;
          cB.height = 520;
          if (ctx) {
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(0, 0, cB.width, cB.height);
          }
        }

        if (cancelled) return;

        const w = Math.max(cA.width, cB.width, 1);
        const h = Math.max(cA.height, cB.height, 1);
        cDiff.width = w;
        cDiff.height = h;
        cDiff.style.width = cA.style.width || '100%';
        cDiff.style.height = cA.style.height || 'auto';

        const ctxA = cA.getContext('2d');
        const ctxB = cB.getContext('2d');
        const ctxD = cDiff.getContext('2d');
        if (!ctxA || !ctxB || !ctxD) return;

        const imgA = ctxA.getImageData(0, 0, Math.min(w, cA.width), Math.min(h, cA.height));
        const imgB = ctxB.getImageData(0, 0, Math.min(w, cB.width), Math.min(h, cB.height));
        const outImg = ctxD.createImageData(w, h);

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const outIdx = (y * w + x) * 4;
            const inA = x < imgA.width && y < imgA.height;
            const inB = x < imgB.width && y < imgB.height;
            const idxA = (y * imgA.width + x) * 4;
            const idxB = (y * imgB.width + x) * 4;

            const rA = inA ? imgA.data[idxA] : 255;
            const gA = inA ? imgA.data[idxA + 1] : 255;
            const bA = inA ? imgA.data[idxA + 2] : 255;

            const rB = inB ? imgB.data[idxB] : 255;
            const gB = inB ? imgB.data[idxB + 1] : 255;
            const bB = inB ? imgB.data[idxB + 2] : 255;

            const delta = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);
            if (delta > 45) {
              outImg.data[outIdx] = 225;
              outImg.data[outIdx + 1] = 29;
              outImg.data[outIdx + 2] = 72;
              outImg.data[outIdx + 3] = 255;
            } else {
              const lum = Math.round((rB + gB + bB) / 3);
              const faded = Math.min(255, Math.round(lum * 0.35 + 165));
              outImg.data[outIdx] = faded;
              outImg.data[outIdx + 1] = faded;
              outImg.data[outIdx + 2] = faded;
              outImg.data[outIdx + 3] = 255;
            }
          }
        }
        ctxD.putImageData(outImg, 0, 0);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to render visual comparison preview.');
        }
      }
    };

    void renderAll();
    return () => {
      cancelled = true;
    };
  }, [comparison, docA, docB, activePage]);

  const handleDownloadReport = () => {
    if (!comparison || !fileA || !fileB) return;
    const lines: string[] = [
      `SANVIX PDF COMPARISON REPORT`,
      `Original (A): ${fileA.name}`,
      `Updated  (B): ${fileB.name}`,
      `Summary: +${comparison.totalAdded} added lines | -${comparison.totalRemoved} removed lines | ${comparison.identicalPages}/${comparison.pages.length} identical pages`,
      '',
    ];
    for (const p of comparison.pages) {
      lines.push(`=== Page ${p.pageNumber} (${p.similarityPercent}% match) ===`);
      for (const l of p.lines) {
        const prefix = l.status === 'added' ? '+ ' : l.status === 'removed' ? '- ' : '  ';
        lines.push(`${prefix}${l.text}`);
      }
      lines.push('');
    }
    const bytes = new TextEncoder().encode(lines.join('\n'));
    downloadBytes(bytes, 'sanvix-pdf-comparison.txt', 'text/plain;charset=utf-8');
  };

  const currentPageResult = comparison?.pages.find((p) => p.pageNumber === activePage) ?? null;
  const visibleDiffLines = currentPageResult
    ? onlyShowChanges
      ? currentPageResult.lines.filter((l) => l.status !== 'equal')
      : currentPageResult.lines
    : [];

  return (
    <ToolLayout
      toolId="compare-pdf"
      title="Compare PDF"
      description="Compare two PDF documents side-by-side to inspect text additions, removals, and visual pixel differences."
      onBack={onBack}
    >
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            compact={Boolean(fileA)}
            title={fileA ? `A: ${fileA.name}` : 'Document A (Original PDF)'}
            subtitle={docA ? `${docA.numPages} page(s) loaded` : 'Select baseline PDF file'}
            buttonLabel={fileA ? 'Change PDF A' : 'Select PDF A'}
            onFilesSelected={(files) => {
              if (files[0]) void loadDoc(files[0], 'A');
            }}
          />
          <FileDropzone
            accept=".pdf,application/pdf"
            compact={Boolean(fileB)}
            title={fileB ? `B: ${fileB.name}` : 'Document B (Updated PDF)'}
            subtitle={docB ? `${docB.numPages} page(s) loaded` : 'Select revised PDF file'}
            buttonLabel={fileB ? 'Change PDF B' : 'Select PDF B'}
            onFilesSelected={(files) => {
              if (files[0]) void loadDoc(files[0], 'B');
            }}
          />
        </div>

        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => void handleCompare()}
            disabled={isComparing || !docA || !docB}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            {isComparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompare className="w-4 h-4" />}
            <span>{isComparing ? 'Comparing Documents...' : 'Compare PDFs Now'}</span>
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {comparison && (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800">
                  +{comparison.totalAdded} Added Line(s)
                </span>
                <span className="px-2.5 py-1 rounded-md bg-red-50 border border-red-200 text-red-800">
                  -{comparison.totalRemoved} Removed Line(s)
                </span>
                <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700">
                  {comparison.identicalPages} / {comparison.pages.length} Identical Page(s)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-semibold text-slate-700">Page:</span>
                  <select
                    value={activePage}
                    onChange={(e) => setActivePage(Number(e.target.value))}
                    aria-label="Comparison page selector"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                  >
                    {comparison.pages.map((p) => (
                      <option key={p.pageNumber} value={p.pageNumber}>
                        Page {p.pageNumber} ({p.similarityPercent}% match)
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyShowChanges}
                    onChange={(e) => setOnlyShowChanges(e.target.checked)}
                    className="rounded border-slate-300 text-rose-700"
                  />
                  <span>Changes only</span>
                </label>

                <button
                  type="button"
                  onClick={handleDownloadReport}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Diff Report</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-slate-200 bg-slate-100 p-3 flex flex-col items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Document A (Original)</span>
                <canvas ref={canvasARef} className="max-w-full h-auto bg-white shadow-xs" />
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-100 p-3 flex flex-col items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Document B (Updated)</span>
                <canvas ref={canvasBRef} className="max-w-full h-auto bg-white shadow-xs" />
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 flex flex-col items-center gap-2">
                <span className="text-xs font-semibold text-rose-800">Visual Pixel Diff (Crimson = Changed)</span>
                <canvas ref={diffCanvasRef} className="max-w-full h-auto bg-white shadow-xs" />
              </div>
            </div>

            {currentPageResult && (
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    Page {currentPageResult.pageNumber} Text Comparison
                  </span>
                  <span className="font-mono-tabular text-slate-500">
                    Similarity: {currentPageResult.similarityPercent}%
                  </span>
                </div>
                {visibleDiffLines.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    {onlyShowChanges
                      ? 'No text differences detected on this page.'
                      : 'No extractable text lines on this page.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 font-mono text-xs max-h-96 overflow-y-auto">
                    {visibleDiffLines.map((line, idx) => (
                      <div
                        key={idx}
                        className={`px-4 py-1.5 flex items-start gap-2.5 ${
                          line.status === 'added'
                            ? 'bg-emerald-50 text-emerald-950'
                            : line.status === 'removed'
                            ? 'bg-red-50 text-red-950 line-through'
                            : 'text-slate-700'
                        }`}
                      >
                        <span className="font-bold select-none w-4 shrink-0">
                          {line.status === 'added' ? '+' : line.status === 'removed' ? '-' : ' '}
                        </span>
                        <span className="whitespace-pre-wrap break-words">{line.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
