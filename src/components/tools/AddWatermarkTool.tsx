import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Stamp } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes, getPdfPageCount } from '../../utils/pdfClientOps';
import { addWatermarkToPdf, type WatermarkPosition } from '../../utils/pdfExtras';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface AddWatermarkToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function AddWatermarkTool({
  initialFile,
  onBack,
  onFileProcessed,
}: AddWatermarkToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);

  const [kind, setKind] = useState<'text' | 'image'>('text');
  const [text, setText] = useState('CONFIDENTIAL');
  const [fontSize, setFontSize] = useState(44);
  const [colorHex, setColorHex] = useState('#be123c');
  const [imageFile, setImageFile] = useState<{ name: string; bytes: Uint8Array; mime: string } | null>(null);
  const [imageScalePct, setImageScalePct] = useState(35);
  const [opacity, setOpacity] = useState(0.32);
  const [rotationDeg, setRotationDeg] = useState(45);
  const [position, setPosition] = useState<WatermarkPosition>('center');
  const [pageRangeStr, setPageRangeStr] = useState('');

  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [stampedCount, setStampedCount] = useState(0);

  const loadFile = async (f: File) => {
    setErrorMsg(null);
    setOutBytes(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const count = await getPdfPageCount(buf);
      setBytes(buf);
      setPageCount(count);
      setFile(f);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read PDF.');
    }
  };

  useEffect(() => {
    if (initialFile) void loadFile(initialFile);
  }, [initialFile]);

  const handleApply = async () => {
    if (!bytes || !file) return;
    setIsApplying(true);
    setErrorMsg(null);
    try {
      const res = await addWatermarkToPdf(bytes, {
        kind,
        text,
        fontSize,
        colorHex,
        imageBytes: imageFile?.bytes,
        imageMimeType: imageFile?.mime,
        imageScalePct,
        opacity,
        rotationDeg,
        position,
        pageRangeStr,
      });
      setOutBytes(res.bytes);
      setStampedCount(res.watermarkedPages.length);
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-watermarked.pdf`;
      onFileProcessed(outName, res.bytes.length, res.watermarkedPages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply watermark.');
    } finally {
      setIsApplying(false);
    }
  };

  const outName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}-watermarked.pdf` : 'watermarked.pdf';

  return (
    <ToolLayout
      toolId="add-watermark"
      title="Add Watermark"
      description="Stamp text or image watermarks onto PDF pages with position, opacity, rotation, and page range controls."
      onBack={onBack}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a PDF to watermark'}
          subtitle="Apply diagonal text stamps, logos, opacity blending, and custom page ranges."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
        />

        {file && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900">
                {file.name} <span className="text-slate-500 font-normal">({pageCount} pages)</span>
              </p>
              <div className="inline-flex rounded-lg border border-slate-200 p-1 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setKind('text')}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    kind === 'text' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Text Watermark
                </button>
                <button
                  type="button"
                  onClick={() => setKind('image')}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                    kind === 'image' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Image Watermark
                </button>
              </div>
            </div>

            {kind === 'text' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="wm-text" className="block text-xs font-semibold text-slate-700 mb-1">
                    Watermark Text
                  </label>
                  <input
                    id="wm-text"
                    type="text"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wm-size" className="block text-xs font-semibold text-slate-700 mb-1">
                    Font Size (pt)
                  </label>
                  <input
                    id="wm-size"
                    type="number"
                    min={12}
                    max={120}
                    value={fontSize}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setFontSize(Math.max(6, Math.min(200, n)));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wm-color" className="block text-xs font-semibold text-slate-700 mb-1">
                    Ink Color
                  </label>
                  <input
                    id="wm-color"
                    type="color"
                    value={colorHex}
                    onChange={(e) => setColorHex(e.target.value)}
                    className="h-9 w-full rounded border border-slate-300 cursor-pointer"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label htmlFor="wm-image-input" className="block text-xs font-semibold text-slate-700 mb-1">
                    Upload Watermark PNG / JPG / WEBP
                  </label>
                  <input
                    id="wm-image-input"
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    onChange={async (e) => {
                      const inputEl = e.currentTarget;
                      const f = inputEl.files?.[0];
                      inputEl.value = '';
                      if (!f) return;
                      try {
                        const buf = new Uint8Array(await f.arrayBuffer());
                        const lower = f.name.toLowerCase();
                        setImageFile({
                          name: f.name,
                          bytes: buf,
                          mime:
                            f.type ||
                            (lower.endsWith('.png')
                              ? 'image/png'
                              : lower.endsWith('.webp')
                              ? 'image/webp'
                              : 'image/jpeg'),
                        });
                        setErrorMsg(null);
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : 'Unable to read watermark image file.'
                        );
                      }
                    }}
                    className="w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-800 file:font-semibold cursor-pointer"
                  />
                  {imageFile && (
                    <p className="text-xs text-emerald-700 mt-1">Loaded: {imageFile.name}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="wm-img-scale" className="block text-xs font-semibold text-slate-700 mb-1">
                    Image Width (% of page): {imageScalePct}%
                  </label>
                  <input
                    id="wm-img-scale"
                    type="range"
                    min={10}
                    max={90}
                    value={imageScalePct}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setImageScalePct(n);
                    }}
                    className="w-full accent-rose-700"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label htmlFor="wm-pos" className="block text-xs font-semibold text-slate-700 mb-1">
                  Placement
                </label>
                <select
                  id="wm-pos"
                  value={position}
                  onChange={(e) => setPosition(e.target.value as WatermarkPosition)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="center">Center</option>
                  <option value="tile">Tiled Grid</option>
                  <option value="top-left">Top Left</option>
                  <option value="top-right">Top Right</option>
                  <option value="bottom-left">Bottom Left</option>
                  <option value="bottom-right">Bottom Right</option>
                </select>
              </div>
              <div>
                <label htmlFor="wm-opacity" className="block text-xs font-semibold text-slate-700 mb-1">
                  Opacity: {Math.round(opacity * 100)}%
                </label>
                <input
                  id="wm-opacity"
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setOpacity(n);
                  }}
                  className="w-full accent-rose-700 mt-2"
                />
              </div>
              <div>
                <label htmlFor="wm-rot" className="block text-xs font-semibold text-slate-700 mb-1">
                  Rotation: {rotationDeg}°
                </label>
                <input
                  id="wm-rot"
                  type="range"
                  min={-90}
                  max={90}
                  step={5}
                  value={rotationDeg}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setRotationDeg(n);
                  }}
                  className="w-full accent-rose-700 mt-2"
                />
              </div>
              <div>
                <label htmlFor="wm-range" className="block text-xs font-semibold text-slate-700 mb-1">
                  Page Range (blank = all)
                </label>
                <input
                  id="wm-range"
                  type="text"
                  placeholder={`1-${pageCount}`}
                  value={pageRangeStr}
                  onChange={(e) => setPageRangeStr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={isApplying}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isApplying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Stamp className="w-4 h-4" />}
              <span>{isApplying ? 'Stamping Watermark...' : 'Apply Watermark'}</span>
            </button>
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
                <p className="text-sm font-semibold text-emerald-950">Watermark Applied</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  Stamped {stampedCount} page(s) · {formatFileSize(outBytes.length)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: outName,
                  mimeType: 'application/pdf',
                  bytes: outBytes,
                  sourceLabel: 'Add Watermark',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(outBytes, outName, 'application/pdf')}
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
