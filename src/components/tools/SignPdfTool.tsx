import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eraser,
  Info,
  Loader2,
  PenTool,
  Type,
  Upload,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  loadPdfJsDocument,
  renderPdfPageToCanvas,
  type PdfJsDocument,
} from '../../utils/pdfClientOps';
import { applySignatureImageToPdf, type SignaturePlacement } from '../../utils/pdfExtras';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface SignPdfToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

type SignatureMode = 'draw' | 'upload' | 'type';

interface SignatureAsset {
  bytes: Uint8Array;
  mime: string;
  url: string;
  dataUrl?: string;
}

export function SignPdfTool({ initialFile, onBack, onFileProcessed }: SignPdfToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);

  const [sigMode, setSigMode] = useState<SignatureMode>('draw');
  const [inkColor, setInkColor] = useState('#0f172a');
  const [typedName, setTypedName] = useState('A. Rahman');
  const [hasDrawnStroke, setHasDrawnStroke] = useState(false);

  const [drawnSig, setDrawnSig] = useState<SignatureAsset | null>(null);
  const [typedSig, setTypedSig] = useState<SignatureAsset | null>(null);
  const [uploadedSig, setUploadedSig] = useState<SignatureAsset | null>(null);

  const [xPct, setXPct] = useState(0.62);
  const [yPctFromTop, setYPctFromTop] = useState(0.72);
  const [widthPct, setWidthPct] = useState(0.24);
  const [applyToAllPages, setApplyToAllPages] = useState(false);

  const [isSigning, setIsSigning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [placedCount, setPlacedCount] = useState(0);

  const pageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const drawnUrlRef = useRef<string | null>(null);
  const typedUrlRef = useRef<string | null>(null);
  const uploadedUrlRef = useRef<string | null>(null);

  const activeSig =
    sigMode === 'draw' ? drawnSig : sigMode === 'type' ? typedSig : uploadedSig;

  useEffect(() => {
    return () => {
      if (drawnUrlRef.current) URL.revokeObjectURL(drawnUrlRef.current);
      if (typedUrlRef.current) URL.revokeObjectURL(typedUrlRef.current);
      if (uploadedUrlRef.current) URL.revokeObjectURL(uploadedUrlRef.current);
    };
  }, []);

  const loadPdfFile = async (f: File) => {
    setErrorMsg(null);
    setOutBytes(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const doc = await loadPdfJsDocument(buf);
      setPdfDoc((prev) => {
        if (prev && prev !== doc) void prev.cleanup().catch(() => {});
        return doc;
      });
      setBytes(buf);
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
    if (initialFile) void loadPdfFile(initialFile);
  }, [initialFile]);

  useEffect(() => {
    if (!pdfDoc || !pageCanvasRef.current) return;
    let cancelled = false;
    void renderPdfPageToCanvas(pdfDoc, previewPage, pageCanvasRef.current, 0.9).catch(() => {
      if (!cancelled) setErrorMsg('Unable to render PDF preview page.');
    });
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, previewPage]);

  // Initialize and restore drawing canvas when entering draw mode
  useEffect(() => {
    if (sigMode !== 'draw') return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = inkColor;

    if (drawnSig?.dataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = drawnSig.dataUrl;
    }
  }, [sigMode, file]);

  useEffect(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.strokeStyle = inkColor;
  }, [inkColor]);

  const syncDrawCanvasToSignature = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    canvas.toBlob((blob) => {
      if (!blob) return;
      void blob.arrayBuffer().then((ab) => {
        const nextUrl = URL.createObjectURL(blob);
        if (drawnUrlRef.current) URL.revokeObjectURL(drawnUrlRef.current);
        drawnUrlRef.current = nextUrl;
        setDrawnSig({
          bytes: new Uint8Array(ab),
          mime: 'image/png',
          url: nextUrl,
          dataUrl,
        });
      });
    }, 'image/png');
  };

  useEffect(() => {
    if (sigMode !== 'type') return;
    const trimmed = typedName.trim();
    if (!trimmed) {
      if (typedUrlRef.current) {
        URL.revokeObjectURL(typedUrlRef.current);
        typedUrlRef.current = null;
      }
      setTypedSig(null);
      return;
    }

    let cancelled = false;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = inkColor;
    ctx.font = 'italic 600 58px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(trimmed, canvas.width / 2, canvas.height / 2);

    canvas.toBlob((blob) => {
      if (!blob || cancelled) return;
      void blob.arrayBuffer().then((ab) => {
        if (cancelled) return;
        const nextUrl = URL.createObjectURL(blob);
        if (typedUrlRef.current) URL.revokeObjectURL(typedUrlRef.current);
        typedUrlRef.current = nextUrl;
        setTypedSig({
          bytes: new Uint8Array(ab),
          mime: 'image/png',
          url: nextUrl,
        });
      });
    }, 'image/png');

    return () => {
      cancelled = true;
    };
  }, [sigMode, typedName, inkColor]);

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getPointerCoords(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    isDrawingRef.current = true;
    setHasDrawnStroke(true);
    setOutBytes(null);
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPointerCoords(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleDrawPointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    syncDrawCanvasToSignature();
  };

  const clearDrawnPad = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawnStroke(false);
    if (drawnUrlRef.current) {
      URL.revokeObjectURL(drawnUrlRef.current);
      drawnUrlRef.current = null;
    }
    setDrawnSig(null);
    setOutBytes(null);
  };

  const handleUploadSigImage = async (f: File) => {
    setErrorMsg(null);
    setOutBytes(null);
    const lower = f.name.toLowerCase();
    if (!/\.(png|jpe?g|webp)$/i.test(lower)) {
      setErrorMsg('Please upload a PNG, JPG, or WEBP signature image.');
      return;
    }
    try {
      const ab = await f.arrayBuffer();
      const mime =
        f.type ||
        (lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
      const blob = new Blob([ab], { type: mime });
      const nextUrl = URL.createObjectURL(blob);
      if (uploadedUrlRef.current) URL.revokeObjectURL(uploadedUrlRef.current);
      uploadedUrlRef.current = nextUrl;
      setUploadedSig({
        bytes: new Uint8Array(ab),
        mime,
        url: nextUrl,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read signature image.');
    }
  };

  const handleCanvasPlacementClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickXPct = Math.max(
      0.02,
      Math.min(0.95 - widthPct, (e.clientX - rect.left) / rect.width - widthPct / 2)
    );
    const clickYPct = Math.max(
      0.02,
      Math.min(0.88, (e.clientY - rect.top) / rect.height - 0.04)
    );
    setXPct(Math.round(clickXPct * 1000) / 1000);
    setYPctFromTop(Math.round(clickYPct * 1000) / 1000);
    setOutBytes(null);
  };

  const handleSignPdf = async () => {
    if (!bytes || !file || !activeSig) {
      setErrorMsg('Upload a PDF and draw, type, or upload a signature first.');
      return;
    }
    setIsSigning(true);
    setErrorMsg(null);
    try {
      const placements: SignaturePlacement[] = applyToAllPages
        ? Array.from({ length: pageCount }, (_, i) => ({
            pageNumber: i + 1,
            xPct,
            yPctFromTop,
            widthPct,
          }))
        : [{ pageNumber: previewPage, xPct, yPctFromTop, widthPct }];

      const res = await applySignatureImageToPdf(
        bytes,
        activeSig.bytes,
        activeSig.mime,
        placements
      );
      setOutBytes(res.bytes);
      setPlacedCount(res.signaturesPlaced);
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-signed.pdf`;
      onFileProcessed(outName, res.bytes.length, pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply signature.');
    } finally {
      setIsSigning(false);
    }
  };

  const outName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}-signed.pdf` : 'signed.pdf';

  return (
    <ToolLayout
      toolId="sign-pdf"
      title="Sign PDF"
      description="Draw, type, or upload a visual signature image and position it directly on your PDF pages."
      onBack={onBack}
    >
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 flex items-start gap-2.5 text-xs text-blue-900">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
          <span>
            <strong>Visual Signature Image Overlay:</strong> This tool embeds a visual signature graphic onto the PDF page. It is not a cryptographic PKCS#12 / X.509 certificate digital signature.
          </span>
        </div>

        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a PDF document to sign'}
          subtitle="Click anywhere on the rendered page preview to position your signature."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (files[0]) void loadPdfFile(files[0]);
          }}
        />

        {file && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-100 p-4 flex flex-col items-center gap-3">
              <div className="w-full flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold">
                  Click page to position signature · Page {previewPage} of {pageCount}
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
                role="button"
                tabIndex={0}
                onClick={handleCanvasPlacementClick}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    setXPct(0.62);
                    setYPctFromTop(0.72);
                  }
                }}
                aria-label="Click PDF preview to place signature"
                className="relative inline-block shadow-md bg-white cursor-crosshair select-none max-w-full overflow-hidden"
              >
                <canvas ref={pageCanvasRef} className="block max-w-full h-auto" />
                {activeSig?.url && (
                  <img
                    src={activeSig.url}
                    alt="Placed signature preview"
                    className="absolute pointer-events-none border border-dashed border-rose-500/80 bg-white/40 rounded"
                    style={{
                      left: `${xPct * 100}%`,
                      top: `${yPctFromTop * 100}%`,
                      width: `${widthPct * 100}%`,
                    }}
                  />
                )}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'draw', label: 'Draw', icon: PenTool },
                    { id: 'type', label: 'Type', icon: Type },
                    { id: 'upload', label: 'Upload', icon: Upload },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setSigMode(tab.id);
                        setOutBytes(null);
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md cursor-pointer ${
                        sigMode === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {sigMode !== 'upload' && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700">Ink Color</span>
                  <div className="flex items-center gap-2">
                    {[
                      { hex: '#0f172a', label: 'Black' },
                      { hex: '#1e3a8a', label: 'Blue' },
                      { hex: '#991b1b', label: 'Crimson' },
                    ].map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setInkColor(c.hex)}
                        aria-label={`Ink color ${c.label}`}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                          inkColor === c.hex ? 'border-rose-600 scale-110' : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {sigMode === 'draw' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>Draw your signature below</span>
                    <button
                      type="button"
                      onClick={clearDrawnPad}
                      className="inline-flex items-center gap-1 text-rose-700 font-semibold hover:underline cursor-pointer"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      Clear
                    </button>
                  </div>
                  <canvas
                    ref={drawCanvasRef}
                    width={440}
                    height={150}
                    onPointerDown={handleDrawPointerDown}
                    onPointerMove={handleDrawPointerMove}
                    onPointerUp={handleDrawPointerUp}
                    onPointerCancel={handleDrawPointerUp}
                    className="w-full h-36 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 touch-none cursor-crosshair"
                  />
                  {!hasDrawnStroke && !drawnSig && (
                    <p className="text-[11px] text-slate-500">Use mouse or touch inside the box to draw.</p>
                  )}
                </div>
              )}

              {sigMode === 'type' && (
                <div className="space-y-2">
                  <label htmlFor="typed-sig-input" className="block text-xs font-semibold text-slate-700">
                    Signature Text
                  </label>
                  <input
                    id="typed-sig-input"
                    type="text"
                    value={typedName}
                    onChange={(e) => setTypedName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  {typedSig?.url && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 flex justify-center">
                      <img src={typedSig.url} alt="Typed signature preview" className="max-h-16 object-contain" />
                    </div>
                  )}
                </div>
              )}

              {sigMode === 'upload' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Upload Signature Image (PNG / JPG / WEBP)
                  </label>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.currentTarget.value = '';
                      if (f) void handleUploadSigImage(f);
                    }}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-semibold hover:file:bg-slate-100 cursor-pointer"
                  />
                  {uploadedSig?.url && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 flex justify-center">
                      <img src={uploadedSig.url} alt="Uploaded signature" className="max-h-16 object-contain" />
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Signature Width</span>
                  <span className="font-mono-tabular text-slate-600">{Math.round(widthPct * 100)}% of page</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={60}
                  value={Math.round(widthPct * 100)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setWidthPct(n / 100);
                  }}
                  aria-label="Signature width percentage"
                  className="w-full accent-rose-700"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToAllPages}
                  onChange={(e) => setApplyToAllPages(e.target.checked)}
                  className="rounded border-slate-300 text-rose-700"
                />
                <span>Place signature at this position on all {pageCount} page(s)</span>
              </label>

              <button
                type="button"
                onClick={() => void handleSignPdf()}
                disabled={isSigning || !activeSig}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isSigning ? <Loader2 className="w-4 h-4 animate-spin" /> : <PenTool className="w-4 h-4" />}
                <span>{isSigning ? 'Signing PDF...' : 'Apply Visual Signature'}</span>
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
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-emerald-950">PDF Signed Successfully</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  Signature placed on {placedCount} page(s) · {formatFileSize(outBytes.length)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: outName,
                  mimeType: 'application/pdf',
                  bytes: outBytes,
                  sourceLabel: 'Sign PDF',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(outBytes, outName, 'application/pdf')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Signed PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
