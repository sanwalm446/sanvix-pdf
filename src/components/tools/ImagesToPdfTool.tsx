import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { convertImagesToPdf, downloadBytes } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface ImageFileItem {
  id: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  previewUrl: string;
}

interface ImagesToPdfToolProps {
  initialFiles?: File[];
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function ImagesToPdfTool({
  initialFiles,
  onBack,
  onFileProcessed,
}: ImagesToPdfToolProps) {
  const [images, setImages] = useState<ImageFileItem[]>([]);
  const [pageSize, setPageSize] = useState<'a4' | 'letter' | 'fit'>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [marginPts, setMarginPts] = useState<number>(24);

  const [isBuilding, setIsBuilding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const imagesRef = useRef<ImageFileItem[]>([]);
  imagesRef.current = images;

  useEffect(() => {
    return () => {
      for (const item of imagesRef.current) URL.revokeObjectURL(item.previewUrl);
    };
  }, []);

  const addImages = async (files: File[]) => {
    setErrorMsg(null);
    setPdfBytes(null);
    const next: ImageFileItem[] = [];
    for (const f of files) {
      const lower = f.name.toLowerCase();
      if (!/\.(png|jpe?g|webp)$/i.test(lower)) {
        setErrorMsg(`Skipped "${f.name}". Only JPG, PNG, and WEBP images are supported.`);
        continue;
      }
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const previewUrl = URL.createObjectURL(f);
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          mimeType:
            f.type ||
            (lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg'),
          bytes,
          previewUrl,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : `Failed to read "${f.name}".`);
      }
    }
    if (next.length > 0) setImages((prev) => [...prev, ...next]);
  };

  useEffect(() => {
    if (initialFiles && initialFiles.length > 0) {
      void addImages(initialFiles);
    }
  }, [initialFiles]);

  const moveImage = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
    setPdfBytes(null);
  };

  const removeImage = (id: string) => {
    setImages((prev) => {
      const found = prev.find((it) => it.id === id);
      if (found) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((it) => it.id !== id);
    });
    setPdfBytes(null);
  };

  const handleGenerate = async () => {
    if (images.length === 0) {
      setErrorMsg('Please upload at least one image.');
      return;
    }
    setIsBuilding(true);
    setErrorMsg(null);
    try {
      const out = await convertImagesToPdf(
        images.map((im) => ({ name: im.name, bytes: im.bytes, mimeType: im.mimeType })),
        { pageSize, orientation, marginPts }
      );
      setPdfBytes(out);
      onFileProcessed('sanvix-images.pdf', out.length, images.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to build PDF from images.');
    } finally {
      setIsBuilding(false);
    }
  };

  return (
    <ToolLayout
      toolId="images-to-pdf"
      title="Images to PDF"
      description="Combine JPG, JPEG, and PNG images into a multi-page PDF with custom page size and orientation."
      onBack={onBack}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <FileDropzone
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          multiple
          compact={images.length > 0}
          title={images.length > 0 ? 'Add more images' : 'Drop JPG, PNG, or WEBP images to combine into a PDF'}
          subtitle="Reorder images in any sequence before generating your PDF."
          buttonLabel={images.length > 0 ? 'Add More Images' : 'Select Images'}
          onFilesSelected={(files) => void addImages(files)}
        />

        {images.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="i2p-size" className="block text-xs font-semibold text-slate-700 mb-1">
                  Page Size
                </label>
                <select
                  id="i2p-size"
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value as 'a4' | 'letter' | 'fit')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="a4">A4</option>
                  <option value="letter">US Letter</option>
                  <option value="fit">Fit to Image</option>
                </select>
              </div>

              <div>
                <label htmlFor="i2p-orient" className="block text-xs font-semibold text-slate-700 mb-1">
                  Orientation
                </label>
                <select
                  id="i2p-orient"
                  disabled={pageSize === 'fit'}
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:opacity-50"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>

              <div>
                <label htmlFor="i2p-margin" className="block text-xs font-semibold text-slate-700 mb-1">
                  Page Margin
                </label>
                <select
                  id="i2p-margin"
                  value={marginPts}
                  onChange={(e) => setMarginPts(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value={0}>None (Full Bleed)</option>
                  <option value={24}>Standard (24 pt)</option>
                  <option value={48}>Wide (48 pt)</option>
                </select>
              </div>
            </div>

            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {images.map((im, idx) => (
                <li key={im.id} className="p-3 flex items-center justify-between gap-3 bg-white">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-tabular text-xs font-semibold text-slate-500 w-5">
                      {idx + 1}.
                    </span>
                    <img
                      src={im.previewUrl}
                      alt={im.name}
                      className="w-11 h-11 object-cover rounded border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{im.name}</p>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {formatFileSize(im.bytes.length)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Move ${im.name} up`}
                      disabled={idx === 0}
                      onClick={() => moveImage(idx, -1)}
                      className="p-1.5 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${im.name} down`}
                      disabled={idx === images.length - 1}
                      onClick={() => moveImage(idx, 1)}
                      className="p-1.5 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${im.name}`}
                      onClick={() => removeImage(im.id)}
                      className="p-1.5 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={isBuilding}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isBuilding && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isBuilding ? 'Creating PDF...' : 'Create PDF from Images'}</span>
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
                <p className="text-sm font-semibold text-emerald-950">PDF Created Successfully</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  {images.length} page(s) · {formatFileSize(pdfBytes.length)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: 'sanvix-images.pdf',
                  mimeType: 'application/pdf',
                  bytes: pdfBytes,
                  sourceLabel: 'Images to PDF',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(pdfBytes, 'sanvix-images.pdf', 'application/pdf')}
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
