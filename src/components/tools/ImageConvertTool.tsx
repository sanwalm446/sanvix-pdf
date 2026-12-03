import { useEffect, useRef, useState } from 'react';
import { calculateAspectLockedDimensions, calculateSizeReductionPercent } from '../../utils/imagePassportLogic';
import { createSampleImageFile } from '../../utils/sampleDocuments';
import type { ProcessedImageItem } from '../../types/pdf';
import { ToolLayout } from '../ToolLayout';
import {
  base64ToUint8Array,
  ImageBatchWorkspace,
  readQueuedImageFile,
  type QueuedImageInput,
} from './ImageBatchWorkspace';

interface ImageConvertToolProps {
  mode: 'png-to-jpg' | 'jpg-to-png';
  initialFiles?: File[];
  onBack: () => void;
  onFileProcessed: (name: string, size: number) => void;
}

export function ImageConvertTool({
  mode,
  initialFiles,
  onBack,
  onFileProcessed,
}: ImageConvertToolProps) {
  const isPngToJpg = mode === 'png-to-jpg';
  const [inputs, setInputs] = useState<QueuedImageInput[]>([]);
  const [results, setResults] = useState<ProcessedImageItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [quality, setQuality] = useState(90);
  const [bgPreset, setBgPreset] = useState<'#ffffff' | '#000000' | 'custom'>('#ffffff');
  const [customBg, setCustomBg] = useState('#f1f5f9');
  const [enableResize, setEnableResize] = useState(false);
  const [targetWidth, setTargetWidth] = useState(800);
  const [targetHeight, setTargetHeight] = useState(600);
  const [lockAspect, setLockAspect] = useState(true);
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
          setTargetWidth(decoded[0].width);
          setTargetHeight(decoded[0].height);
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

  const handleDimensionChange = (axis: 'width' | 'height', value: number) => {
    if (!Number.isFinite(value)) return;
    const base = inputs[0];
    if (!base) return;
    const next = calculateAspectLockedDimensions({
      origWidth: base.width,
      origHeight: base.height,
      changedAxis: axis,
      value,
      lockAspect,
      otherDimension: axis === 'width' ? targetHeight : targetWidth,
    });
    setTargetWidth(next.width);
    setTargetHeight(next.height);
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
        fd.append('targetFormat', isPngToJpg ? 'jpg' : 'png');
        if (isPngToJpg) {
          fd.append('quality', String(quality));
          fd.append('backgroundColor', bgPreset === 'custom' ? customBg : bgPreset);
        }
        if (enableResize) {
          const scaled =
            inputs.length === 1
              ? { width: targetWidth, height: targetHeight }
              : calculateAspectLockedDimensions({
                  origWidth: item.width,
                  origHeight: item.height,
                  changedAxis: 'width',
                  value: targetWidth,
                  lockAspect,
                  otherDimension: targetHeight,
                });
          fd.append('width', String(scaled.width));
          fd.append('height', String(scaled.height));
        }

        const res = await fetch('/api/image/process', {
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
          throw new Error(data.error || `Failed to convert ${item.name} (HTTP ${res.status})`);
        }

        const bytes = base64ToUint8Array(data.outputBase64);
        const blobUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: data.mimeType }));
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
      setErrorMsg(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <ToolLayout
      toolId={mode}
      title={isPngToJpg ? 'PNG to JPG' : 'JPG to PNG'}
      description={
        isPngToJpg
          ? 'Batch convert PNG images to JPG with adjustable quality, transparency background fill, and optional resizing.'
          : 'Batch convert JPG/JPEG photos into lossless PNG images with optional resizing.'
      }
      onBack={onBack}
    >
      <ImageBatchWorkspace
        accept={isPngToJpg ? '.png,image/png' : '.jpg,.jpeg,image/jpeg'}
        dropzoneTitle={
          isPngToJpg ? 'Drop PNG images to convert to JPG' : 'Drop JPG/JPEG images to convert to PNG'
        }
        dropzoneSubtitle="Supports batch uploads with instant before/after previews and ZIP bundle export."
        onLoadSample={async () => {
          const s = await createSampleImageFile(isPngToJpg ? 'png' : 'jpg', isPngToJpg);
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
        actionLabel={isPngToJpg ? 'Convert PNG to JPG' : 'Convert JPG to PNG'}
        processingLabel="Converting Images..."
        onRunProcess={() => void handleRun()}
        errorMsg={errorMsg}
        zipFilename={isPngToJpg ? 'sanvix-png-to-jpg.zip' : 'sanvix-jpg-to-png.zip'}
        controls={
          <div className="space-y-4">
            {isPngToJpg && (
              <>
                <div>
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                    <label htmlFor="jpg-quality-slider">JPG Quality</label>
                    <span className="font-mono-tabular text-slate-900">{quality}%</span>
                  </div>
                  <input
                    id="jpg-quality-slider"
                    type="range"
                    min={15}
                    max={100}
                    value={quality}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setQuality(n);
                    }}
                    className="w-full accent-rose-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700">
                    Transparent Background Fill
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setBgPreset('#ffffff')}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                        bgPreset === '#ffffff'
                          ? 'border-rose-600 bg-rose-50 text-rose-900'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      White
                    </button>
                    <button
                      type="button"
                      onClick={() => setBgPreset('#000000')}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                        bgPreset === '#000000'
                          ? 'border-rose-600 bg-rose-50 text-rose-900'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      Black
                    </button>
                    <button
                      type="button"
                      onClick={() => setBgPreset('custom')}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                        bgPreset === 'custom'
                          ? 'border-rose-600 bg-rose-50 text-rose-900'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  {bgPreset === 'custom' && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="color"
                        aria-label="Custom background fill color"
                        value={customBg}
                        onChange={(e) => setCustomBg(e.target.value)}
                        className="h-8 w-10 rounded border border-slate-300 cursor-pointer"
                      />
                      <span className="font-mono-tabular text-xs text-slate-600">{customBg}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableResize}
                  onChange={(e) => setEnableResize(e.target.checked)}
                  className="accent-rose-700"
                />
                <span>Resize dimensions during conversion</span>
              </label>

              {enableResize && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="conv-w" className="block text-[11px] text-slate-600 mb-0.5">
                        Width (px)
                      </label>
                      <input
                        id="conv-w"
                        type="number"
                        min={16}
                        max={10000}
                        value={targetWidth}
                        onChange={(e) => handleDimensionChange('width', Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label htmlFor="conv-h" className="block text-[11px] text-slate-600 mb-0.5">
                        Height (px)
                      </label>
                      <input
                        id="conv-h"
                        type="number"
                        min={16}
                        max={10000}
                        value={targetHeight}
                        onChange={(e) => handleDimensionChange('height', Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lockAspect}
                      onChange={(e) => setLockAspect(e.target.checked)}
                      className="accent-rose-700"
                    />
                    <span>Lock aspect ratio</span>
                  </label>
                </div>
              )}
            </div>
          </div>
        }
      />
    </ToolLayout>
  );
}
