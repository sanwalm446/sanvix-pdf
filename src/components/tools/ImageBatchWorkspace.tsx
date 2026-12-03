import { useState, type ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileArchive,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { createZipFromFiles, downloadBytes } from '../../utils/pdfClientOps';
import type { ProcessedImageItem } from '../../types/pdf';
import { FileDropzone } from '../FileDropzone';
import { ShareOutputButton } from '../ShareOutputButton';

export interface QueuedImageInput {
  id: string;
  file: File;
  name: string;
  size: number;
  width: number;
  height: number;
  previewUrl: string;
}

export async function readQueuedImageFile(file: File): Promise<QueuedImageInput> {
  const previewUrl = URL.createObjectURL(file);
  const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => {
      URL.revokeObjectURL(previewUrl);
      reject(new Error(`Could not decode "${file.name}" as a valid image.`));
    };
    img.src = previewUrl;
  });

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    file,
    name: file.name,
    size: file.size,
    width: dims.width,
    height: dims.height,
    previewUrl,
  };
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

interface ImageBatchWorkspaceProps {
  accept: string;
  dropzoneTitle: string;
  dropzoneSubtitle: string;
  sampleActionLabel?: string;
  onLoadSample: () => Promise<void>;
  inputs: QueuedImageInput[];
  onAddFiles: (files: File[]) => Promise<void>;
  onRemoveInput: (id: string) => void;
  onClearAll: () => void;
  results: ProcessedImageItem[];
  isProcessing: boolean;
  actionLabel: string;
  processingLabel: string;
  onRunProcess: () => void;
  errorMsg: string | null;
  zipFilename: string;
  controls: ReactNode;
}

export function ImageBatchWorkspace({
  accept,
  dropzoneTitle,
  dropzoneSubtitle,
  sampleActionLabel = 'Try with Sample Photo',
  onLoadSample,
  inputs,
  onAddFiles,
  onRemoveInput,
  onClearAll,
  results,
  isProcessing,
  actionLabel,
  processingLabel,
  onRunProcess,
  errorMsg,
  zipFilename,
  controls,
}: ImageBatchWorkspaceProps) {
  const [zipError, setZipError] = useState<string | null>(null);

  const handleDownloadAllZip = async () => {
    if (results.length === 0) return;
    setZipError(null);
    try {
      const zipBytes = await createZipFromFiles(
        results.map((r) => ({ filename: r.outputName, bytes: r.bytes }))
      );
      downloadBytes(zipBytes, zipFilename, 'application/zip');
    } catch (err) {
      setZipError(err instanceof Error ? err.message : 'Failed to create ZIP archive.');
    }
  };

  if (inputs.length === 0) {
    return (
      <div className="max-w-2xl mx-auto py-4 space-y-4">
        <FileDropzone
          accept={accept}
          multiple
          title={dropzoneTitle}
          subtitle={dropzoneSubtitle}
          buttonLabel="Select Images"
          sampleActionLabel={sampleActionLabel}
          onLoadSample={onLoadSample}
          onFilesSelected={(files) => void onAddFiles(files)}
        />
        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Settings & Action */}
      <div className="lg:col-span-4 space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <p className="font-display text-sm font-bold text-slate-900">
                {inputs.length} Image{inputs.length > 1 ? 's' : ''} Queued
              </p>
              <p className="font-mono-tabular text-xs text-slate-500">
                {inputs[0].width} × {inputs[0].height} px · {formatFileSize(inputs[0].size)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClearAll}
              className="text-xs font-medium text-slate-600 hover:text-red-700 cursor-pointer"
            >
              Clear All
            </button>
          </div>

          {controls}

          <button
            type="button"
            onClick={onRunProcess}
            disabled={isProcessing}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {isProcessing && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isProcessing ? processingLabel : actionLabel}</span>
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Right: Input Queue & Processed Previews */}
      <div className="lg:col-span-8 space-y-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Source Images
            </h2>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              <span>Add More</span>
              <input
                type="file"
                accept={accept}
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  if (files.length > 0) void onAddFiles(files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {inputs.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3 bg-slate-50/50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={item.previewUrl}
                    alt={item.name}
                    className="w-14 h-14 object-cover rounded-lg border border-slate-200 bg-white shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{item.name}</p>
                    <p className="font-mono-tabular text-[11px] text-slate-500 mt-0.5">
                      {item.width} × {item.height} px · {formatFileSize(item.size)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveInput(item.id)}
                  aria-label={`Remove ${item.name}`}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {results.length > 0 ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <p className="text-sm font-semibold text-emerald-950">
                  {results.length} Processed Image{results.length > 1 ? 's' : ''} Ready
                </p>
              </div>
              {results.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleDownloadAllZip()}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  <FileArchive className="w-4 h-4" />
                  <span>Download All (.zip)</span>
                </button>
              )}
            </div>

            {zipError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{zipError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {results.map((res) => (
                <div
                  key={res.id}
                  className="rounded-xl border border-emerald-200 bg-white p-3.5 space-y-3"
                >
                  <div className="aspect-video w-full rounded-lg bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center">
                    <img
                      src={res.previewUrl}
                      alt={res.outputName}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {res.outputName}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-slate-600">
                      {res.originalWidth}×{res.originalHeight} → {res.outputWidth}×{res.outputHeight} px
                    </p>
                    <p className="font-mono-tabular text-[11px] text-slate-600">
                      {formatFileSize(res.originalSize)} → {formatFileSize(res.outputSize)}
                      {res.reductionPercent !== 0
                        ? ` (${res.reductionPercent > 0 ? `-${res.reductionPercent}%` : `+${Math.abs(res.reductionPercent)}%`})`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadBytes(res.bytes, res.outputName, res.mimeType)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                    <ShareOutputButton
                      payload={{
                        filename: res.outputName,
                        mimeType: res.mimeType,
                        bytes: res.bytes,
                        sourceLabel: 'Processed Image',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
            <ImageIcon className="w-6 h-6 text-slate-400" aria-hidden="true" />
            <p>Adjust your settings on the left and run the operation to preview and download processed files.</p>
          </div>
        )}
      </div>
    </div>
  );
}
