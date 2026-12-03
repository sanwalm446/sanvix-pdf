import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  RotateCcw,
} from 'lucide-react';
import {
  PASSPORT_PRESETS,
  PRINT_SHEET_PAPERS_MM,
  clampCropRect,
  computeCenteredAspectCrop,
  computePassportSheetLayout,
  getPassportPresetById,
  passportSizeToPixels,
} from '../../utils/imagePassportLogic';
import { formatFileSize } from '../../utils/pdfLogic';
import { createSampleImageFile } from '../../utils/sampleDocuments';
import type {
  ImageCropRect,
  PassportPresetId,
  PassportSheetPaper,
  PassportUnit,
} from '../../types/pdf';
import { FileDropzone } from '../FileDropzone';
import { ShareOutputButton } from '../ShareOutputButton';
import { ToolLayout } from '../ToolLayout';
import { base64ToUint8Array, readQueuedImageFile, type QueuedImageInput } from './ImageBatchWorkspace';
import { downloadBytes } from '../../utils/pdfClientOps';

interface PassportPhotoToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number) => void;
}

export function PassportPhotoTool({
  initialFile,
  onBack,
  onFileProcessed,
}: PassportPhotoToolProps) {
  const [source, setSource] = useState<QueuedImageInput | null>(null);
  const [presetId, setPresetId] = useState<PassportPresetId>('pk-uk-eu-35x45');
  const [customWidth, setCustomWidth] = useState(35);
  const [customHeight, setCustomHeight] = useState(45);
  const [customUnit, setCustomUnit] = useState<PassportUnit>('mm');
  const [dpi, setDpi] = useState(300);
  const [format, setFormat] = useState<'jpg' | 'png'>('jpg');
  const [backgroundColor, setBackgroundColor] = useState('#ffffff');

  // Interactive crop state in natural image coordinates
  const [zoom, setZoom] = useState(1);
  const [cropRect, setCropRect] = useState<ImageCropRect | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
    scale: number;
  } | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImgElRef = useRef<HTMLImageElement | null>(null);

  // Print sheet options
  const [sheetEnabled, setSheetEnabled] = useState(true);
  const [sheetPaper, setSheetPaper] = useState<PassportSheetPaper>('4x6');
  const [sheetCopies, setSheetCopies] = useState(8);
  const [sheetSpacingMm, setSheetSpacingMm] = useState(2);

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<{
    single: {
      name: string;
      mimeType: string;
      bytes: Uint8Array;
      previewUrl: string;
      width: number;
      height: number;
      size: number;
    };
    sheet: {
      name: string;
      mimeType: string;
      bytes: Uint8Array;
      previewUrl: string;
      width: number;
      height: number;
      size: number;
      placedCount: number;
      maxCapacity: number;
    } | null;
  } | null>(null);
  const sourceRef = useRef<QueuedImageInput | null>(null);
  const outputRef = useRef<typeof output>(null);
  sourceRef.current = source;
  outputRef.current = output;

  useEffect(() => {
    return () => {
      if (sourceRef.current) URL.revokeObjectURL(sourceRef.current.previewUrl);
      if (outputRef.current) {
        URL.revokeObjectURL(outputRef.current.single.previewUrl);
        if (outputRef.current.sheet) URL.revokeObjectURL(outputRef.current.sheet.previewUrl);
      }
    };
  }, []);

  const activePreset = getPassportPresetById(presetId);
  const effWidth = presetId === 'custom' ? Math.max(1, customWidth) : activePreset.width;
  const effHeight = presetId === 'custom' ? Math.max(1, customHeight) : activePreset.height;
  const effUnit: PassportUnit = presetId === 'custom' ? customUnit : activePreset.unit;

  const targetPixels = passportSizeToPixels(effWidth, effHeight, effUnit, dpi);
  const sheetPlan = computePassportSheetLayout({
    paper: sheetPaper,
    photoWidthMm: targetPixels.widthMm,
    photoHeightMm: targetPixels.heightMm,
    dpi,
    spacingMm: sheetSpacingMm,
    requestedCopies: sheetCopies,
  });

  const handleLoadImageFile = async (file: File) => {
    setErrorMsg(null);
    setOutput((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev.single.previewUrl);
        if (prev.sheet) URL.revokeObjectURL(prev.sheet.previewUrl);
      }
      return null;
    });
    try {
      const queued = await readQueuedImageFile(file);
      const imgEl = new Image();
      await new Promise<void>((resolve, reject) => {
        imgEl.onload = () => resolve();
        imgEl.onerror = () => reject(new Error('Could not load portrait image.'));
        imgEl.src = queued.previewUrl;
      });
      loadedImgElRef.current = imgEl;
      setSource((prev) => {
        if (prev && prev.previewUrl !== queued.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return queued;
      });
      setZoom(1);
      setCropRect(
        computeCenteredAspectCrop(
          queued.width,
          queued.height,
          targetPixels.widthPx / targetPixels.heightPx,
          1
        )
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid portrait photo.');
    }
  };

  useEffect(() => {
    if (initialFile) {
      void handleLoadImageFile(initialFile);
    }
  }, [initialFile]);

  // Recalculate crop aspect ratio cleanly when preset or zoom changes
  useEffect(() => {
    if (!source) return;
    const ratio = targetPixels.widthPx / targetPixels.heightPx;
    setCropRect(computeCenteredAspectCrop(source.width, source.height, ratio, zoom));
  }, [source?.id, presetId, customWidth, customHeight, customUnit, zoom]);

  // Draw interactive crop & head-alignment canvas
  useEffect(() => {
    const canvas = cropCanvasRef.current;
    const imgEl = loadedImgElRef.current;
    if (!canvas || !imgEl || !source || !cropRect) return;

    const maxW = 460;
    const maxH = 380;
    const scale = Math.min(maxW / source.width, maxH / source.height);
    const drawW = Math.round(source.width * scale);
    const drawH = Math.round(source.height * scale);

    canvas.width = drawW;
    canvas.height = drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, drawW, drawH);
    ctx.drawImage(imgEl, 0, 0, drawW, drawH);

    // Darken region outside passport crop frame
    ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
    ctx.fillRect(0, 0, drawW, drawH);

    const cx = cropRect.left * scale;
    const cy = cropRect.top * scale;
    const cw = cropRect.width * scale;
    const ch = cropRect.height * scale;

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx, cy, cw, ch);
    ctx.clip();
    ctx.drawImage(imgEl, 0, 0, drawW, drawH);

    // Subtle passport head/eye alignment guides
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    // Vertical centerline
    ctx.beginPath();
    ctx.moveTo(cx + cw / 2, cy);
    ctx.lineTo(cx + cw / 2, cy + ch);
    // Eye/crown guidance lines (~12% top margin, ~44% eye level)
    ctx.moveTo(cx, cy + ch * 0.12);
    ctx.lineTo(cx + cw, cy + ch * 0.12);
    ctx.moveTo(cx, cy + ch * 0.44);
    ctx.lineTo(cx + cw, cy + ch * 0.44);
    ctx.stroke();
    ctx.restore();

    // Crisp crop border frame
    ctx.strokeStyle = '#be123c';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx + 1, cy + 1, Math.max(2, cw - 2), Math.max(2, ch - 2));
  }, [source, cropRect]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!source || !cropRect || !cropCanvasRef.current) return;
    const scale = cropCanvasRef.current.width / source.width;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origLeft: cropRect.left,
      origTop: cropRect.top,
      scale,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || !source || !cropRect) return;
    const { startX, startY, origLeft, origTop, scale } = dragRef.current;
    const dx = (e.clientX - startX) / scale;
    const dy = (e.clientY - startY) / scale;
    setCropRect(
      clampCropRect(
        {
          ...cropRect,
          left: origLeft + dx,
          top: origTop + dy,
        },
        source.width,
        source.height
      )
    );
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleGenerate = async () => {
    if (!source || !cropRect) return;
    setIsGenerating(true);
    setErrorMsg(null);
    setOutput(null);

    try {
      const fd = new FormData();
      fd.append('file', source.file, source.name);
      fd.append('width', String(effWidth));
      fd.append('height', String(effHeight));
      fd.append('unit', effUnit);
      fd.append('dpi', String(dpi));
      fd.append('format', format);
      fd.append('backgroundColor', backgroundColor);
      fd.append('crop', JSON.stringify(cropRect));
      fd.append(
        'sheet',
        JSON.stringify({
          enabled: sheetEnabled,
          paper: sheetPaper,
          copies: Math.min(sheetCopies, sheetPlan.maxCapacity),
          spacingMm: sheetSpacingMm,
        })
      );

      const res = await fetch('/api/image/passport', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Passport photo generation failed (HTTP ${res.status}).`);
      }

      const sBytes = base64ToUint8Array(data.singlePhoto.outputBase64);
      const sUrl = URL.createObjectURL(
        new Blob([sBytes.buffer as ArrayBuffer], { type: data.singlePhoto.mimeType })
      );

      let sheetObj: NonNullable<typeof output>['sheet'] = null;
      if (data.printSheet) {
        const shBytes = base64ToUint8Array(data.printSheet.outputBase64);
        const shUrl = URL.createObjectURL(
          new Blob([shBytes.buffer as ArrayBuffer], { type: data.printSheet.mimeType })
        );
        sheetObj = {
          name: data.printSheet.outputName,
          mimeType: data.printSheet.mimeType,
          bytes: shBytes,
          previewUrl: shUrl,
          width: data.printSheet.outputWidth,
          height: data.printSheet.outputHeight,
          size: data.printSheet.outputSize,
          placedCount: data.printSheet.placedCount,
          maxCapacity: data.printSheet.maxCapacity,
        };
      }

      setOutput((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev.single.previewUrl);
          if (prev.sheet) URL.revokeObjectURL(prev.sheet.previewUrl);
        }
        return {
          single: {
            name: data.singlePhoto.outputName,
            mimeType: data.singlePhoto.mimeType,
            bytes: sBytes,
            previewUrl: sUrl,
            width: data.singlePhoto.outputWidth,
            height: data.singlePhoto.outputHeight,
            size: data.singlePhoto.outputSize,
          },
          sheet: sheetObj,
        };
      });
      onFileProcessed(data.singlePhoto.outputName, data.singlePhoto.outputSize);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Passport photo generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <ToolLayout
      toolId="passport-photo"
      title="Passport Size Photo Maker"
      description="Crop portrait photos to official passport and visa dimensions with DPI control and printable multi-photo sheets. Your original face and likeness are never altered with AI."
      onBack={onBack}
    >
      {!source ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
            title="Upload your portrait photo"
            subtitle="Supports JPG, PNG, and WEBP. Crop interactively to Pakistan/UK/Schengen, US/India, Canada, UAE, or custom mm/in sizes."
            buttonLabel="Select Portrait Photo"
            sampleActionLabel="Try with Sample Portrait"
            onLoadSample={async () => {
              const s = await createSampleImageFile('png', false);
              await handleLoadImageFile(s.file);
            }}
            onFilesSelected={(files) => {
              if (files[0]) void handleLoadImageFile(files[0]);
            }}
          />
          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Preset & Sheet Configuration */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{source.name}</p>
                <p className="font-mono-tabular text-xs text-slate-500">
                  Original: {source.width} × {source.height} px · {formatFileSize(source.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSource((prev) => {
                    if (prev) URL.revokeObjectURL(prev.previewUrl);
                    return null;
                  });
                  setOutput((prev) => {
                    if (prev) {
                      URL.revokeObjectURL(prev.single.previewUrl);
                      if (prev.sheet) URL.revokeObjectURL(prev.sheet.previewUrl);
                    }
                    return null;
                  });
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
              >
                Change Photo
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <label htmlFor="passport-country" className="block text-xs font-semibold text-slate-800 mb-1.5">
                  Country / Document Size Preset
                </label>
                <select
                  id="passport-country"
                  value={presetId}
                  onChange={(e) => setPresetId(e.target.value as PassportPresetId)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {PASSPORT_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">{activePreset.notes}</p>
              </div>

              {presetId === 'custom' && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <label htmlFor="pp-w" className="block text-[11px] text-slate-600 mb-0.5">
                      Width
                    </label>
                    <input
                      id="pp-w"
                      type="number"
                      step="0.1"
                      min={1}
                      value={customWidth}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) setCustomWidth(n);
                      }}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label htmlFor="pp-h" className="block text-[11px] text-slate-600 mb-0.5">
                      Height
                    </label>
                    <input
                      id="pp-h"
                      type="number"
                      step="0.1"
                      min={1}
                      value={customHeight}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) setCustomHeight(n);
                      }}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label htmlFor="pp-unit" className="block text-[11px] text-slate-600 mb-0.5">
                      Unit
                    </label>
                    <select
                      id="pp-unit"
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value as PassportUnit)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="mm">mm</option>
                      <option value="cm">cm</option>
                      <option value="in">in</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="pp-dpi" className="block text-xs font-medium text-slate-700 mb-1">
                    Print DPI
                  </label>
                  <select
                    id="pp-dpi"
                    value={dpi}
                    onChange={(e) => setDpi(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                  >
                    <option value={150}>150 DPI</option>
                    <option value={300}>300 DPI</option>
                    <option value={600}>600 DPI</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="pp-fmt" className="block text-xs font-medium text-slate-700 mb-1">
                    Format
                  </label>
                  <select
                    id="pp-fmt"
                    value={format}
                    onChange={(e) => setFormat(e.target.value as 'jpg' | 'png')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="jpg">JPG</option>
                    <option value="png">PNG</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="pp-bg" className="block text-xs font-medium text-slate-700 mb-1">
                    Bg Fill
                  </label>
                  <select
                    id="pp-bg"
                    value={backgroundColor}
                    onChange={(e) => setBackgroundColor(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="#ffffff">White</option>
                    <option value="#e0f2fe">Soft Blue</option>
                    <option value="#f1f5f9">Light Gray</option>
                  </select>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700 flex items-center justify-between">
                <span>Final Photo Resolution:</span>
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {targetPixels.widthPx} × {targetPixels.heightPx} px
                </span>
              </div>

              {/* Print-Ready Sheet Options */}
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sheetEnabled}
                    onChange={(e) => setSheetEnabled(e.target.checked)}
                    className="accent-rose-700"
                  />
                  <Printer className="w-3.5 h-3.5 text-slate-600" />
                  <span>Generate Printable Photo Sheet</span>
                </label>

                {sheetEnabled && (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="pp-paper" className="block text-[11px] text-slate-600 mb-0.5">
                        Paper
                      </label>
                      <select
                        id="pp-paper"
                        value={sheetPaper}
                        onChange={(e) => setSheetPaper(e.target.value as PassportSheetPaper)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        {Object.entries(PRINT_SHEET_PAPERS_MM).map(([key, spec]) => (
                          <option key={key} value={key}>
                            {spec.label.split(' ')[0]} {key === 'a4' ? 'Sheet' : 'in'}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="pp-copies" className="block text-[11px] text-slate-600 mb-0.5">
                        Copies (max {sheetPlan.maxCapacity})
                      </label>
                      <input
                        id="pp-copies"
                        type="number"
                        min={1}
                        max={sheetPlan.maxCapacity}
                        value={Math.min(sheetCopies, sheetPlan.maxCapacity)}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (Number.isFinite(n)) setSheetCopies(Math.max(1, n));
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label htmlFor="pp-gap" className="block text-[11px] text-slate-600 mb-0.5">
                        Gap (mm)
                      </label>
                      <input
                        id="pp-gap"
                        type="number"
                        min={0}
                        max={10}
                        value={sheetSpacingMm}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (Number.isFinite(n)) setSheetSpacingMm(Math.max(0, Math.min(10, n)));
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={isGenerating}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isGenerating ? 'Building Passport Photo...' : 'Create Passport Photo'}</span>
              </button>
            </div>

            {errorMsg && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Right Column: Interactive Crop Canvas & Results */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Interactive Crop & Alignment Frame
                  </h2>
                  <p className="text-xs text-slate-500">
                    Drag inside the canvas to position your subject cleanly within the eye and crown guides.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setCropRect(
                      computeCenteredAspectCrop(
                        source.width,
                        source.height,
                        targetPixels.widthPx / targetPixels.heightPx,
                        1
                      )
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Center Crop</span>
                </button>
              </div>

              <div className="flex justify-center bg-slate-100 rounded-xl p-4 overflow-hidden">
                <canvas
                  ref={cropCanvasRef}
                  data-testid="passport-crop-canvas"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="rounded-lg shadow-sm cursor-move touch-none max-w-full"
                />
              </div>

              <div className="flex items-center gap-3">
                <label htmlFor="pp-zoom" className="text-xs font-medium text-slate-700 shrink-0">
                  Crop Zoom
                </label>
                <input
                  id="pp-zoom"
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setZoom(n);
                  }}
                  className="flex-1 accent-rose-700"
                />
                <span className="font-mono-tabular text-xs text-slate-600 w-10 text-right">
                  {zoom.toFixed(1)}×
                </span>
              </div>
            </div>

            {output && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                  <p className="text-sm font-semibold text-emerald-950">Passport Photo Ready</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-3">
                    <p className="text-xs font-semibold text-slate-800">Single Passport Photo</p>
                    <div className="h-44 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center p-2">
                      <img
                        src={output.single.previewUrl}
                        alt="Final single passport photo"
                        className="max-h-full max-w-full object-contain shadow-xs"
                      />
                    </div>
                    <p className="font-mono-tabular text-[11px] text-slate-600">
                      {output.single.width} × {output.single.height} px · {dpi} DPI · {formatFileSize(output.single.size)}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadBytes(output.single.bytes, output.single.name, output.single.mimeType)
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Single Photo</span>
                      </button>
                      <ShareOutputButton
                        payload={{
                          filename: output.single.name,
                          mimeType: output.single.mimeType,
                          bytes: output.single.bytes,
                          sourceLabel: 'Passport Photo',
                        }}
                      />
                    </div>
                  </div>

                  {output.sheet && (
                    <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-3">
                      <p className="text-xs font-semibold text-slate-800">
                        Print-Ready Sheet ({output.sheet.placedCount} photos)
                      </p>
                      <div className="h-44 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center p-2">
                        <img
                          src={output.sheet.previewUrl}
                          alt="Print-ready passport photo sheet"
                          className="max-h-full max-w-full object-contain shadow-xs"
                        />
                      </div>
                      <p className="font-mono-tabular text-[11px] text-slate-600">
                        {output.sheet.width} × {output.sheet.height} px · {formatFileSize(output.sheet.size)}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            downloadBytes(
                              output.sheet!.bytes,
                              output.sheet!.name,
                              output.sheet!.mimeType
                            )
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Print Sheet</span>
                        </button>
                        <ShareOutputButton
                          payload={{
                            filename: output.sheet.name,
                            mimeType: output.sheet.mimeType,
                            bytes: output.sheet.bytes,
                            sourceLabel: 'Passport Print Sheet',
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
