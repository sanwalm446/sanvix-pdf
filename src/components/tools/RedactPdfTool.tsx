import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  EyeOff,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  extractEditableTextBlocks,
  loadPdfJsDocument,
  renderPdfPageToCanvas,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface RedactPdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

interface RedactionBox {
  id: string;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
}

export function RedactPdfTool({ initialFile, onBack, onFileProcessed }: RedactPdfToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);
  const [pageDims, setPageDims] = useState({ pdfWidth: 595, pdfHeight: 842 });

  const [regions, setRegions] = useState<RedactionBox[]>([]);
  const [dragBoxPct, setDragBoxPct] = useState<{ left: number; top: number; width: number; height: number } | null>(
    null
  );
  const [fillColorHex, setFillColorHex] = useState('#0f172a');
  const [searchPhrase, setSearchPhrase] = useState('');

  const [isRedacting, setIsRedacting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [redactStats, setRedactStats] = useState<{ operatorsRemoved: number; regionsApplied: number } | null>(
    null
  );
  const [verifiedTextPreview, setVerifiedTextPreview] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ xPct: number; yPct: number } | null>(null);

  const loadFile = async (f: File) => {
    setErrorMsg(null);
    setOutBytes(null);
    setRedactStats(null);
    setVerifiedTextPreview(null);
    setRegions([]);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const doc = await loadPdfJsDocument(buf);
      setPdfDoc((prev) => {
        if (prev) void prev.cleanup().catch(() => {});
        return doc;
      });
      setPageCount(doc.numPages);
      setPreviewPage(1);
      setFile(f);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open PDF.');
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
    let cancelled = false;
    void renderPdfPageToCanvas(pdfDoc, previewPage, canvasRef.current, 0.95)
      .then((dims) => {
        if (!cancelled) setPageDims({ pdfWidth: dims.pdfWidth, pdfHeight: dims.pdfHeight });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, previewPage]);

  const toOverlayPct = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = overlayRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      xPct: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      yPct: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!overlayRef.current) return;
    const pt = toOverlayPct(e);
    if (!pt) return;
    overlayRef.current.setPointerCapture(e.pointerId);
    dragStartRef.current = pt;
    setDragBoxPct({ left: pt.xPct * 100, top: pt.yPct * 100, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const pt = toOverlayPct(e);
    if (!pt) return;
    const left = Math.min(dragStartRef.current.xPct, pt.xPct);
    const top = Math.min(dragStartRef.current.yPct, pt.yPct);
    const width = Math.abs(pt.xPct - dragStartRef.current.xPct);
    const height = Math.abs(pt.yPct - dragStartRef.current.yPct);
    setDragBoxPct({
      left: left * 100,
      top: top * 100,
      width: width * 100,
      height: height * 100,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const pt = toOverlayPct(e);
    if (!pt) {
      dragStartRef.current = null;
      setDragBoxPct(null);
      return;
    }
    const left = Math.min(dragStartRef.current.xPct, pt.xPct);
    const top = Math.min(dragStartRef.current.yPct, pt.yPct);
    const wPct = Math.abs(pt.xPct - dragStartRef.current.xPct);
    const hPct = Math.abs(pt.yPct - dragStartRef.current.yPct);

    dragStartRef.current = null;
    setDragBoxPct(null);

    if (wPct < 0.015 || hPct < 0.01) return;

    const pdfX = left * pageDims.pdfWidth;
    const pdfW = wPct * pageDims.pdfWidth;
    const pdfH = hPct * pageDims.pdfHeight;
    const pdfY = pageDims.pdfHeight - (top + hPct) * pageDims.pdfHeight;

    setRegions((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        pageNumber: previewPage,
        x: Math.round(pdfX * 10) / 10,
        y: Math.round(pdfY * 10) / 10,
        width: Math.round(pdfW * 10) / 10,
        height: Math.round(pdfH * 10) / 10,
      },
    ]);
    setOutBytes(null);
  };

  const handleMarkByTextSearch = async () => {
    if (!pdfDoc) return;
    const query = searchPhrase.trim().toLowerCase();
    if (!query) return;
    setErrorMsg(null);
    const found: RedactionBox[] = [];
    for (let p = 1; p <= pageCount; p++) {
      const blocks = await extractEditableTextBlocks(pdfDoc, p);
      for (const blk of blocks) {
        if (blk.originalText.toLowerCase().includes(query)) {
          found.push({
            id: `search-${p}-${blk.id}-${Math.random().toString(36).slice(2, 6)}`,
            pageNumber: p,
            x: Math.max(0, Math.round((blk.x - 2) * 10) / 10),
            y: Math.max(0, Math.round((blk.y - 3) * 10) / 10),
            width: Math.round((blk.width + 6) * 10) / 10,
            height: Math.round((blk.height + 6) * 10) / 10,
            label: blk.originalText.slice(0, 32),
          });
        }
      }
    }
    if (found.length === 0) {
      setErrorMsg(`No text blocks containing "${searchPhrase.trim()}" were found.`);
      return;
    }
    setRegions((prev) => [...prev, ...found]);
    setOutBytes(null);
  };

  const handleApplyRedaction = async () => {
    if (!file || regions.length === 0) {
      setErrorMsg('Draw at least one redaction rectangle or mark matching text first.');
      return;
    }
    setIsRedacting(true);
    setErrorMsg(null);
    setVerifiedTextPreview(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append(
        'regions',
        JSON.stringify(
          regions.map(({ pageNumber, x, y, width, height }) => ({
            pageNumber,
            x,
            y,
            width,
            height,
          }))
        )
      );
      formData.append('fillColorHex', fillColorHex);

      const response = await fetch('/api/redact-pdf', {
        method: 'POST',
        body: formData,
      });
      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errJson?.error || 'PDF redaction failed.');
      }

      const metaHdr = response.headers.get('X-Sanvix-Redact-Meta');
      if (metaHdr) {
        try {
          setRedactStats(JSON.parse(atob(metaHdr)));
        } catch {
          setRedactStats(null);
        }
      }

      const ab = await response.arrayBuffer();
      const resultBytes = new Uint8Array(ab);
      setOutBytes(resultBytes);
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-redacted.pdf`;
      onFileProcessed(outName, resultBytes.length, pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF redaction failed.');
    } finally {
      setIsRedacting(false);
    }
  };

  const handleVerifyExtractedText = async () => {
    if (!outBytes) return;
    let redactedDoc: PdfJsDocument | null = null;
    try {
      redactedDoc = await loadPdfJsDocument(outBytes);
      const lines: string[] = [];
      for (let p = 1; p <= redactedDoc.numPages; p++) {
        const blocks = await extractEditableTextBlocks(redactedDoc, p);
        const text = blocks.map((b) => b.originalText).join('\n');
        lines.push(`--- Page ${p} ---\n${text || '(no remaining text)'}`);
      }
      setVerifiedTextPreview(lines.join('\n\n'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify redacted PDF text.');
    } finally {
      if (redactedDoc) await redactedDoc.cleanup().catch(() => {});
    }
  };

  const pageRegions = regions.filter((r) => r.pageNumber === previewPage);
  const outName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}-redacted.pdf` : 'redacted.pdf';

  return (
    <ToolLayout
      toolId="redact-pdf"
      title="Redact PDF"
      description="Permanently remove sensitive text inside selected regions from the underlying PDF content streams — not just a visual box."
      onBack={onBack}
    >
      <div className="max-w-5xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a PDF to redact sensitive content'}
          subtitle="Drag rectangles on any page or search for a phrase to mark every occurrence for permanent removal."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
        />

        {file && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-100 p-4 flex flex-col items-center gap-3">
              <div className="w-full flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">
                  Drag to draw redaction area · Page {previewPage} of {pageCount}
                </span>
                <div className="flex items-center gap-1.5">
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

              <div
                ref={overlayRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                className="relative inline-block shadow-md bg-white select-none touch-none cursor-crosshair max-w-full overflow-hidden"
              >
                <canvas ref={canvasRef} className="block max-w-full h-auto pointer-events-none" />

                {pageRegions.map((r) => {
                  const leftPct = (r.x / pageDims.pdfWidth) * 100;
                  const widthPct = (r.width / pageDims.pdfWidth) * 100;
                  const heightPct = (r.height / pageDims.pdfHeight) * 100;
                  const topPct = ((pageDims.pdfHeight - r.y - r.height) / pageDims.pdfHeight) * 100;
                  return (
                    <div
                      key={r.id}
                      className="absolute border-2 border-red-600 pointer-events-none"
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        width: `${widthPct}%`,
                        height: `${heightPct}%`,
                        backgroundColor: `${fillColorHex}d8`,
                      }}
                    />
                  );
                })}

                {dragBoxPct && (
                  <div
                    className="absolute border-2 border-dashed border-red-600 bg-red-600/20 pointer-events-none"
                    style={{
                      left: `${dragBoxPct.left}%`,
                      top: `${dragBoxPct.top}%`,
                      width: `${dragBoxPct.width}%`,
                      height: `${dragBoxPct.height}%`,
                    }}
                  />
                )}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="space-y-2">
                <label htmlFor="redact-search" className="block text-xs font-semibold text-slate-700">
                  Find Text &amp; Mark Across All Pages
                </label>
                <div className="flex gap-2">
                  <input
                    id="redact-search"
                    type="text"
                    value={searchPhrase}
                    onChange={(e) => setSearchPhrase(e.target.value)}
                    placeholder="e.g. SSN, Confidential, Account #"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void handleMarkByTextSearch()}
                    disabled={!searchPhrase.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Mark</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                <span className="font-semibold text-slate-700">Mask Fill Color</span>
                <div className="flex items-center gap-2">
                  {[
                    { hex: '#0f172a', label: 'Black' },
                    { hex: '#991b1b', label: 'Dark Red' },
                  ].map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setFillColorHex(c.hex)}
                      className={`px-2.5 py-1 rounded border text-xs font-medium cursor-pointer ${
                        fillColorHex === c.hex
                          ? 'border-rose-700 bg-rose-50 text-rose-800'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Marked Redaction Regions ({regions.length})
                  </span>
                  {regions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setRegions([])}
                      className="text-rose-700 hover:underline font-semibold cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                {regions.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Drag on the preview page or use text search above to select content for permanent removal.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {regions.map((r, idx) => (
                      <div key={r.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800 truncate">
                            #{idx + 1} · Page {r.pageNumber} {r.label ? `(${r.label})` : ''}
                          </p>
                          <p className="font-mono-tabular text-[11px] text-slate-500">
                            {r.width}×{r.height} pt at ({r.x}, {r.y})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRegions((prev) => prev.filter((item) => item.id !== r.id))}
                          aria-label={`Remove redaction region ${idx + 1}`}
                          className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleApplyRedaction()}
                disabled={isRedacting || regions.length === 0}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isRedacting ? <Loader2 className="w-4 h-4 animate-spin" /> : <EyeOff className="w-4 h-4" />}
                <span>{isRedacting ? 'Permanently Redacting...' : 'Apply Permanent Redaction'}</span>
              </button>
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
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="text-sm font-semibold text-emerald-950">PDF Redacted Permanently</p>
                  <p className="font-mono-tabular text-xs text-emerald-800">
                    {redactStats
                      ? `${redactStats.regionsApplied} region(s) masked · ${redactStats.operatorsRemoved} text operator(s) stripped`
                      : 'Content streams sanitized'}{' '}
                    · {formatFileSize(outBytes.length)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleVerifyExtractedText()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-emerald-700/30 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verify Remaining Text</span>
                </button>
                <ShareOutputButton
                  payload={{
                    filename: outName,
                    mimeType: 'application/pdf',
                    bytes: outBytes,
                    sourceLabel: 'Redact PDF',
                  }}
                />
                <button
                  type="button"
                  onClick={() => downloadBytes(outBytes, outName, 'application/pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Redacted PDF</span>
                </button>
              </div>
            </div>

            {verifiedTextPreview !== null && (
              <div className="rounded-lg border border-emerald-200 bg-white p-3 space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  Extracted Text Remaining in Redacted PDF:
                </p>
                <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {verifiedTextPreview}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
