import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
  VideoOff,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { convertImagesToPdf, downloadBytes } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

type ScanFilter = 'color' | 'bw' | 'grayscale' | 'crisp';

interface ScannedPageItem {
  id: string;
  name: string;
  originalUrl: string;
  filteredUrl: string;
  filteredBytes: Uint8Array;
  filter: ScanFilter;
}

interface ScanToPdfToolProps {
  initialFiles?: File[];
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

async function applyScanFilterToDataUrl(
  srcUrl: string,
  filter: ScanFilter
): Promise<{ url: string; bytes: Uint8Array }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode scanned image.'));
    el.src = srcUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0);

  if (filter !== 'color') {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (filter === 'grayscale') {
        d[i] = d[i + 1] = d[i + 2] = lum;
      } else if (filter === 'bw') {
        const val = lum > 145 ? 255 : lum < 95 ? 0 : Math.min(255, Math.max(0, (lum - 115) * 3.8 + 128));
        d[i] = d[i + 1] = d[i + 2] = val;
      } else if (filter === 'crisp') {
        d[i] = Math.min(255, Math.max(0, (d[i] - 128) * 1.28 + 138));
        d[i + 1] = Math.min(255, Math.max(0, (d[i + 1] - 128) * 1.28 + 138));
        d[i + 2] = Math.min(255, Math.max(0, (d[i + 2] - 128) * 1.28 + 138));
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const outUrl = canvas.toDataURL('image/jpeg', 0.9);
  const base64 = outUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { url: outUrl, bytes };
}

export function ScanToPdfTool({ initialFiles, onBack, onFileProcessed }: ScanToPdfToolProps) {
  const [pages, setPages] = useState<ScannedPageItem[]>([]);
  const [defaultFilter, setDefaultFilter] = useState<ScanFilter>('crisp');
  const [pageSize, setPageSize] = useState<'a4' | 'letter' | 'fit'>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraCaptureInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  const addSourceDataUrl = async (name: string, srcUrl: string) => {
    const filtered = await applyScanFilterToDataUrl(srcUrl, defaultFilter);
    setPages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        originalUrl: srcUrl,
        filteredUrl: filtered.url,
        filteredBytes: filtered.bytes,
        filter: defaultFilter,
      },
    ]);
    setPdfBytes(null);
  };

  const handleFiles = async (files: File[]) => {
    setErrorMsg(null);
    for (const f of files) {
      const lower = f.name.toLowerCase();
      if (!/\.(jpe?g|png|webp)$/i.test(lower)) {
        setErrorMsg(`Skipped "${f.name}". Upload JPG, PNG, or WEBP scan images.`);
        continue;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error(`Failed to read ${f.name}`));
          reader.readAsDataURL(f);
        });
        await addSourceDataUrl(f.name, dataUrl);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : `Could not decode "${f.name}". Upload a valid image.`
        );
      }
    }
  };

  useEffect(() => {
    if (initialFiles && initialFiles.length > 0) {
      void handleFiles(initialFiles);
    }
  }, [initialFiles]);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera preview is unavailable in this browser. Use "Device Camera / Upload" below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError('Camera access was denied or no camera was detected. You can still upload scanned photos.');
    }
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      await addSourceDataUrl(`scan-${pages.length + 1}.jpg`, dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to capture camera frame.');
    }
  };

  const changePageFilter = async (id: string, nextFilter: ScanFilter) => {
    const target = pages.find((p) => p.id === id);
    if (!target) return;
    try {
      const filtered = await applyScanFilterToDataUrl(target.originalUrl, nextFilter);
      setPages((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, filter: nextFilter, filteredUrl: filtered.url, filteredBytes: filtered.bytes }
            : p
        )
      );
      setPdfBytes(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply scan filter.');
    }
  };

  const movePage = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
    setPdfBytes(null);
  };

  const handleBuildPdf = async () => {
    if (pages.length === 0) {
      setErrorMsg('Capture or upload at least one scanned page.');
      return;
    }
    setIsBuilding(true);
    setErrorMsg(null);
    try {
      const out = await convertImagesToPdf(
        pages.map((p) => ({ name: p.name, bytes: p.filteredBytes, mimeType: 'image/jpeg' })),
        { pageSize, orientation, marginPts: 16 }
      );
      setPdfBytes(out);
      onFileProcessed('sanvix-scanned.pdf', out.length, pages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create scanned PDF.');
    } finally {
      setIsBuilding(false);
    }
  };

  return (
    <ToolLayout
      toolId="scan-to-pdf"
      title="Scan to PDF"
      description="Capture documents with your camera or upload scanned images with contrast enhancement into a multi-page PDF."
      onBack={onBack}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Capture or Upload Scanned Pages
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Use live camera capture, mobile scanner input, or drop scanned photos.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Open Live Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <VideoOff className="w-4 h-4" />
                  <span>Close Camera</span>
                </button>
              )}

              <input
                ref={cameraCaptureInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files) void handleFiles(Array.from(e.target.files));
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => cameraCaptureInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-rose-700" />
                <span>Mobile Camera Capture</span>
              </button>
            </div>
          </div>

          {cameraError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              {cameraError}
            </div>
          )}

          {cameraActive && (
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-950 p-3 space-y-3">
              <video ref={videoRef} playsInline muted className="w-full max-h-80 object-contain rounded-lg mx-auto" />
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => void captureFromVideo()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Capture Page</span>
                </button>
              </div>
            </div>
          )}

          <FileDropzone
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            multiple
            compact={pages.length > 0}
            title={pages.length > 0 ? 'Add more scanned images' : 'Drop scanned page photos here'}
            subtitle="Supports JPG, PNG, and WEBP images from scanners or phones."
            buttonLabel={pages.length > 0 ? 'Add More Scans' : 'Select Scanned Images'}
            onFilesSelected={(files) => void handleFiles(files)}
          />
        </div>

        {pages.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="scan-filter-default" className="block text-xs font-semibold text-slate-700 mb-1">
                  Default Scan Filter
                </label>
                <select
                  id="scan-filter-default"
                  value={defaultFilter}
                  onChange={(e) => setDefaultFilter(e.target.value as ScanFilter)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="crisp">Crisp Document Color</option>
                  <option value="bw">High-Contrast B&amp;W Scan</option>
                  <option value="grayscale">Grayscale</option>
                  <option value="color">Original Photo</option>
                </select>
              </div>
              <div>
                <label htmlFor="scan-size" className="block text-xs font-semibold text-slate-700 mb-1">
                  Page Size
                </label>
                <select
                  id="scan-size"
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value as 'a4' | 'letter' | 'fit')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="a4">A4</option>
                  <option value="letter">US Letter</option>
                  <option value="fit">Fit to Scan</option>
                </select>
              </div>
              <div>
                <label htmlFor="scan-orient" className="block text-xs font-semibold text-slate-700 mb-1">
                  Orientation
                </label>
                <select
                  id="scan-orient"
                  disabled={pageSize === 'fit'}
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:opacity-50"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {pages.map((pg, idx) => (
                <div key={pg.id} className="rounded-xl border border-slate-200 p-3 bg-slate-50/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                    <span className="truncate">
                      {idx + 1}. {pg.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Move scan ${idx + 1} up`}
                        disabled={idx === 0}
                        onClick={() => movePage(idx, -1)}
                        className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move scan ${idx + 1} down`}
                        disabled={idx === pages.length - 1}
                        onClick={() => movePage(idx, 1)}
                        className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove scan ${idx + 1}`}
                        onClick={() => {
                          setPages((prev) => prev.filter((item) => item.id !== pg.id));
                          setPdfBytes(null);
                        }}
                        className="p-1 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <img
                    src={pg.filteredUrl}
                    alt={`Scanned page ${idx + 1}`}
                    className="w-full h-44 object-contain rounded border border-slate-200 bg-white"
                  />
                  <select
                    aria-label={`Enhancement filter for page ${idx + 1}`}
                    value={pg.filter}
                    onChange={(e) => void changePageFilter(pg.id, e.target.value as ScanFilter)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="crisp">Crisp Document Color</option>
                    <option value="bw">High-Contrast B&amp;W</option>
                    <option value="grayscale">Grayscale</option>
                    <option value="color">Original Photo</option>
                  </select>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleBuildPdf()}
              disabled={isBuilding}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isBuilding && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isBuilding ? 'Generating Scanned PDF...' : 'Create Scanned PDF'}</span>
            </button>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {pdfBytes && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-emerald-950">Scanned PDF Ready</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  {pages.length} page(s) · {formatFileSize(pdfBytes.length)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: 'sanvix-scanned.pdf',
                  mimeType: 'application/pdf',
                  bytes: pdfBytes,
                  sourceLabel: 'Scan to PDF',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(pdfBytes, 'sanvix-scanned.pdf', 'application/pdf')}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
