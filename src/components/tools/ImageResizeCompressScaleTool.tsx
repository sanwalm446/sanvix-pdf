import { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import {
  calculateAspectLockedDimensions,
  calculateSizeReductionPercent,
} from '../../utils/imagePassportLogic';
import { createSampleImageFile } from '../../utils/sampleDocuments';
import type {
  CompressionLevel,
  ImageResamplingKernel,
  ProcessedImageItem,
} from '../../types/pdf';
import { ToolLayout } from '../ToolLayout';
import {
  base64ToUint8Array,
  ImageBatchWorkspace,
  readQueuedImageFile,
  type QueuedImageInput,
} from './ImageBatchWorkspace';

interface ImageResizeCompressScaleToolProps {
  mode: 'image-resize' | 'image-compress' | 'image-upscale' | 'image-downscale';
  initialFiles?: File[];
  onBack: () => void;
  onFileProcessed: (name: string, size: number) => void;
}

const TOOL_META = {
  'image-resize': {
    title: 'Custom Image Resize',
    description:
      'Resize PNG, JPG, JPEG, and WEBP images by custom pixels or percentage with optional aspect ratio locking.',
    actionLabel: 'Resize Images',
    processingLabel: 'Resizing...',
    zipName: 'sanvix-resized-images.zip',
  },
  'image-compress': {
    title: 'Image Compression',
    description:
      'Compress JPG, PNG, and WEBP files using quality presets, custom slider, or an exact target file size in KB.',
    actionLabel: 'Compress Images',
    processingLabel: 'Compressing...',
    zipName: 'sanvix-compressed-images.zip',
  },
  'image-upscale': {
    title: 'Image Upscaler',
    description:
      'Enlarge image pixel dimensions via high-precision resampling kernels or optional AI super-resolution.',
    actionLabel: 'Upscale Images',
    processingLabel: 'Upscaling...',
    zipName: 'sanvix-upscaled-images.zip',
  },
  'image-downscale': {
    title: 'Image Downscaler',
    description:
      'Reduce image resolution cleanly by percentage or target pixel bounds for faster sharing and web uploads.',
    actionLabel: 'Downscale Images',
    processingLabel: 'Downscaling...',
    zipName: 'sanvix-downscaled-images.zip',
  },
};

export function ImageResizeCompressScaleTool({
  mode,
  initialFiles,
  onBack,
  onFileProcessed,
}: ImageResizeCompressScaleToolProps) {
  const meta = TOOL_META[mode];
  const [inputs, setInputs] = useState<QueuedImageInput[]>([]);
  const [results, setResults] = useState<ProcessedImageItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Resize / Scale controls
  const [targetWidth, setTargetWidth] = useState(800);
  const [targetHeight, setTargetHeight] = useState(600);
  const [lockAspect, setLockAspect] = useState(true);
  const [scalePercent, setScalePercent] = useState(
    mode === 'image-upscale' ? 200 : mode === 'image-downscale' ? 50 : 100
  );
  const [kernel, setKernel] = useState<ImageResamplingKernel>('lanczos3');
  const [useAiEnhancement, setUseAiEnhancement] = useState(false);

  // Compression controls
  const [compressPreset, setCompressPreset] = useState<CompressionLevel>('medium');
  const [quality, setQuality] = useState(72);
  const [useTargetKb, setUseTargetKb] = useState(false);
  const [targetSizeKb, setTargetSizeKb] = useState(150);
  const [resizeOnCompress, setResizeOnCompress] = useState(false);
  const inputsRef = useRef<QueuedImageInput[]>([]);
  const resultsRef = useRef<ProcessedImageItem[]>([]);
  inputsRef.current = inputs;
  resultsRef.current = results;

  useEffect(() => {
    return () => {
      for (const i of inputsRef.current) URL.revokeObjectURL(i.previewUrl);
      for (const r of resultsRef.current) URL.revokeObjectURL(r.previewUrl);
    };
  }, []);

  const syncDimensionsFromInput = (base: QueuedImageInput, pct: number) => {
    const next = calculateAspectLockedDimensions({
      origWidth: base.width,
      origHeight: base.height,
      changedAxis: 'percent',
      value: pct,
      lockAspect: true,
      otherDimension: base.height,
    });
    setTargetWidth(next.width);
    setTargetHeight(next.height);
  };

  const handleAddFiles = async (files: File[]) => {
    setErrorMsg(null);
    const decoded: QueuedImageInput[] = [];
    for (const f of files) {
      try {
        decoded.push(await readQueuedImageFile(f));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Invalid image file.');
      }
    }
    if (decoded.length > 0) {
      setInputs((prev) => {
        const next = [...prev, ...decoded];
        if (prev.length === 0) {
          syncDimensionsFromInput(decoded[0], scalePercent);
        }
        return next;
      });
    }
  };

  useEffect(() => {
    if (initialFiles && initialFiles.length > 0) {
      void handleAddFiles(initialFiles);
    }
  }, [initialFiles]);

  const handleDimensionChange = (axis: 'width' | 'height' | 'percent', val: number) => {
    if (!Number.isFinite(val)) return;
    const base = inputs[0];
    if (!base) return;
    if (axis === 'percent') setScalePercent(val);
    const next = calculateAspectLockedDimensions({
      origWidth: base.width,
      origHeight: base.height,
      changedAxis: axis,
      value: val,
      lockAspect,
      otherDimension: axis === 'width' ? targetHeight : targetWidth,
    });
    setTargetWidth(next.width);
    setTargetHeight(next.height);
  };

  const handlePresetClick = (lvl: CompressionLevel) => {
    setCompressPreset(lvl);
    setQuality(lvl === 'low' ? 88 : lvl === 'medium' ? 72 : 48);
  };

  const handleRun = async () => {
    if (inputs.length === 0) return;
    setIsProcessing(true);
    setErrorMsg(null);
    const processed: ProcessedImageItem[] = [];

    try {
      for (const item of inputs) {
        const fd = new FormData();
        fd.append('file', item.file, item.name);

        let endpoint = '/api/image/process';
        if (mode === 'image-compress') {
          endpoint = '/api/image/compress';
          fd.append('quality', String(quality));
          if (useTargetKb && targetSizeKb >= 5) {
            fd.append('targetSizeKb', String(targetSizeKb));
          }
          if (resizeOnCompress) {
            fd.append('width', String(targetWidth));
            fd.append('height', String(targetHeight));
          }
        } else if (mode === 'image-upscale' && useAiEnhancement) {
          endpoint = '/api/image/ai-upscale';
          fd.append('targetScale', String(Math.max(1.25, Math.min(4, scalePercent / 100))));
        } else {
          const dims =
            inputs.length === 1
              ? { width: targetWidth, height: targetHeight }
              : calculateAspectLockedDimensions({
                  origWidth: item.width,
                  origHeight: item.height,
                  changedAxis: 'percent',
                  value: scalePercent,
                  lockAspect,
                  otherDimension: item.height,
                });
          fd.append('width', String(dims.width));
          fd.append('height', String(dims.height));
          fd.append('kernel', kernel);
          fd.append('quality', '92');
        }

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'X-Sanvix-Tool-Id': mode },
          body: fd,
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          outputBase64: string;
          mimeType: string;
          outputName: string;
          originalSize: number;
          outputSize: number;
          originalWidth: number;
          originalHeight: number;
          outputWidth: number;
          outputHeight: number;
        };
        if (!res.ok) {
          throw new Error(data.error || `Failed to process ${item.name} (HTTP ${res.status})`);
        }

        const bytes = base64ToUint8Array(data.outputBase64);
        const blobUrl = URL.createObjectURL(
          new Blob([bytes.buffer as ArrayBuffer], { type: data.mimeType })
        );
        processed.push({
          id: `${item.id}-out`,
          originalName: item.name,
          outputName: data.outputName,
          mimeType: data.mimeType,
          bytes,
          originalSize: data.originalSize,
          outputSize: data.outputSize,
          originalWidth: data.originalWidth,
          originalHeight: data.originalHeight,
          outputWidth: data.outputWidth,
          outputHeight: data.outputHeight,
          reductionPercent: calculateSizeReductionPercent(data.originalSize, data.outputSize),
          previewUrl: blobUrl,
        });
        onFileProcessed(data.outputName, data.outputSize);
      }
      setResults((prev) => {
        for (const r of prev) URL.revokeObjectURL(r.previewUrl);
        return processed;
      });
    } catch (err) {
      for (const r of processed) URL.revokeObjectURL(r.previewUrl);
      setErrorMsg(err instanceof Error ? err.message : 'Image processing failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <ToolLayout
      toolId={mode}
      title={meta.title}
      description={meta.description}
      onBack={onBack}
    >
      <ImageBatchWorkspace
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        dropzoneTitle={`Drop PNG, JPG, or WEBP images for ${meta.title}`}
        dropzoneSubtitle="Originals stay untouched. Preview output pixel dimensions and file size before downloading."
        onLoadSample={async () => {
          const s = await createSampleImageFile('jpg', false);
          await handleAddFiles([s.file]);
        }}
        inputs={inputs}
        onAddFiles={handleAddFiles}
        onRemoveInput={(id) => {
          setInputs((prev) => {
            const removed = prev.find((item) => item.id === id);
            if (removed) URL.revokeObjectURL(removed.previewUrl);
            return prev.filter((item) => item.id !== id);
          });
          setResults((prev) => {
            for (const r of prev) URL.revokeObjectURL(r.previewUrl);
            return [];
          });
        }}
        onClearAll={() => {
          setInputs((prev) => {
            for (const item of prev) URL.revokeObjectURL(item.previewUrl);
            return [];
          });
          setResults((prev) => {
            for (const r of prev) URL.revokeObjectURL(r.previewUrl);
            return [];
          });
          setErrorMsg(null);
        }}
        results={results}
        isProcessing={isProcessing}
        actionLabel={
          mode === 'image-upscale' && useAiEnhancement ? 'Enhance & Upscale with AI' : meta.actionLabel
        }
        processingLabel={meta.processingLabel}
        onRunProcess={() => void handleRun()}
        errorMsg={errorMsg}
        zipFilename={meta.zipName}
        controls={
          <div className="space-y-4">
            {mode === 'image-compress' ? (
              <>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700">Compression Preset</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['low', 'medium', 'high'] as CompressionLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => handlePresetClick(lvl)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold capitalize cursor-pointer ${
                          compressPreset === lvl && !useTargetKb
                            ? 'border-rose-600 bg-rose-50 text-rose-900'
                            : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                    <label htmlFor="img-compress-quality">Quality</label>
                    <span className="font-mono-tabular">{quality}%</span>
                  </div>
                  <input
                    id="img-compress-quality"
                    type="range"
                    min={12}
                    max={96}
                    disabled={useTargetKb}
                    value={quality}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setQuality(n);
                    }}
                    className="w-full accent-rose-700 disabled:opacity-40"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useTargetKb}
                      onChange={(e) => setUseTargetKb(e.target.checked)}
                      className="accent-rose-700"
                    />
                    <span>Compress to approximate target size (KB)</span>
                  </label>
                  {useTargetKb && (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        aria-label="Target file size in KB"
                        min={10}
                        max={10000}
                        value={targetSizeKb}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (Number.isFinite(n)) setTargetSizeKb(n);
                        }}
                        className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                      <span className="text-xs text-slate-500">KB</span>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resizeOnCompress}
                      onChange={(e) => setResizeOnCompress(e.target.checked)}
                      className="accent-rose-700"
                    />
                    <span>Also resize dimensions</span>
                  </label>
                  {resizeOnCompress && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        aria-label="Width px"
                        min={16}
                        max={10000}
                        value={targetWidth}
                        onChange={(e) => handleDimensionChange('width', Number(e.target.value))}
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                      <input
                        type="number"
                        aria-label="Height px"
                        min={16}
                        max={10000}
                        value={targetHeight}
                        onChange={(e) => handleDimensionChange('height', Number(e.target.value))}
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-700">Quick Scale Percentage</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(mode === 'image-upscale'
                      ? [150, 200, 300, 400]
                      : mode === 'image-downscale'
                      ? [75, 50, 25]
                      : [25, 50, 75, 150, 200]
                    ).map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleDimensionChange('percent', pct)}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-mono-tabular cursor-pointer ${
                          scalePercent === pct
                            ? 'border-rose-600 bg-rose-50 text-rose-900 font-semibold'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {!useAiEnhancement && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="res-w" className="block text-[11px] font-medium text-slate-600 mb-1">
                        Width (px)
                      </label>
                      <input
                        id="res-w"
                        type="number"
                        min={16}
                        max={12000}
                        value={targetWidth}
                        onChange={(e) => handleDimensionChange('width', Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label htmlFor="res-h" className="block text-[11px] font-medium text-slate-600 mb-1">
                        Height (px)
                      </label>
                      <input
                        id="res-h"
                        type="number"
                        min={16}
                        max={12000}
                        value={targetHeight}
                        onChange={(e) => handleDimensionChange('height', Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                  </div>
                )}

                {!useAiEnhancement && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lockAspect}
                      onChange={(e) => setLockAspect(e.target.checked)}
                      className="accent-rose-700"
                    />
                    <span>Lock aspect ratio</span>
                  </label>
                )}

                {!useAiEnhancement && (
                  <div>
                    <label htmlFor="res-kernel" className="block text-xs font-medium text-slate-700 mb-1">
                      Resampling Method
                    </label>
                    <select
                      id="res-kernel"
                      value={kernel}
                      onChange={(e) => setKernel(e.target.value as ImageResamplingKernel)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                    >
                      <option value="lanczos3">Lanczos3 (Sharpest photos & downscaling)</option>
                      <option value="mitchell">Mitchell-Netravali (Balanced edges)</option>
                      <option value="cubic">Bicubic (Smooth gradients)</option>
                      <option value="nearest">Nearest Neighbor (Pixel art)</option>
                    </select>
                  </div>
                )}

                {mode === 'image-upscale' && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useAiEnhancement}
                        onChange={(e) => setUseAiEnhancement(e.target.checked)}
                        className="accent-rose-700"
                      />
                      <span>Optional AI Super-Resolution Mode</span>
                    </label>
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex items-start gap-2 text-[11px] text-slate-600 leading-relaxed">
                      <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                      <span>
                        {useAiEnhancement
                          ? 'Uses Gemini (gemini-3.1-flash-lite-image) to sharpen compression artifacts while upscaling. Requires a billing-enabled Gemini API key in Secrets.'
                          : 'Standard Lanczos3/Bicubic interpolation increases pixel dimensions smoothly without AI generation or fabricating lost micro-detail.'}
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        }
      />
    </ToolLayout>
  );
}
