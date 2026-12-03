import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Hash, Loader2 } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes, getPdfPageCount } from '../../utils/pdfClientOps';
import { addPageNumbersToPdf, type PageNumberPosition } from '../../utils/pdfExtras';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface AddPageNumbersToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

const POSITIONS: Array<{ id: PageNumberPosition; label: string }> = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

export function AddPageNumbersTool({
  initialFile,
  onBack,
  onFileProcessed,
}: AddPageNumbersToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);

  const [position, setPosition] = useState<PageNumberPosition>('bottom-center');
  const [format, setFormat] = useState<'n' | 'page-n' | 'page-n-of-total' | 'n-slash-total'>('page-n-of-total');
  const [fontFamily, setFontFamily] = useState<'helvetica' | 'times' | 'courier'>('helvetica');
  const [fontSize, setFontSize] = useState(11);
  const [startNumber, setStartNumber] = useState(1);
  const [marginPts, setMarginPts] = useState(24);
  const [colorHex, setColorHex] = useState('#0f172a');
  const [pageRangeStr, setPageRangeStr] = useState('');

  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outBytes, setOutBytes] = useState<Uint8Array | null>(null);
  const [numberedCount, setNumberedCount] = useState(0);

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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read PDF file.');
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
      const res = await addPageNumbersToPdf(bytes, {
        position,
        format,
        fontFamily,
        fontSize,
        startNumber,
        marginPts,
        colorHex,
        pageRangeStr,
      });
      setOutBytes(res.bytes);
      setNumberedCount(res.numberedPages.length);
      const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-numbered.pdf`;
      onFileProcessed(outName, res.bytes.length, res.numberedPages.length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add page numbers.');
    } finally {
      setIsApplying(false);
    }
  };

  const outName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}-numbered.pdf` : 'numbered.pdf';

  return (
    <ToolLayout
      toolId="add-page-numbers"
      title="Add Page Numbers"
      description="Stamp customizable page numbers with position, font, size, color, starting number, and page range controls."
      onBack={onBack}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a PDF to add page numbers'}
          subtitle="Choose header or footer anchor positions, numbering style, and optional page ranges."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
        />

        {file && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
                {file.name} <span className="text-slate-500 font-normal">({pageCount} pages)</span>
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">Anchor Position</p>
              <div className="grid grid-cols-3 gap-2 max-w-md">
                {POSITIONS.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => setPosition(pos.id)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                      position === pos.id
                        ? 'bg-rose-700 text-white border-rose-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="pn-format" className="block text-xs font-semibold text-slate-700 mb-1">
                  Format
                </label>
                <select
                  id="pn-format"
                  value={format}
                  onChange={(e) =>
                    setFormat(e.target.value as 'n' | 'page-n' | 'page-n-of-total' | 'n-slash-total')
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="page-n-of-total">Page 1 of {pageCount}</option>
                  <option value="page-n">Page 1</option>
                  <option value="n">1</option>
                  <option value="n-slash-total">1 / {pageCount}</option>
                </select>
              </div>
              <div>
                <label htmlFor="pn-font" className="block text-xs font-semibold text-slate-700 mb-1">
                  Font Family
                </label>
                <select
                  id="pn-font"
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value as 'helvetica' | 'times' | 'courier')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="helvetica">Helvetica (Sans)</option>
                  <option value="times">Times Roman (Serif)</option>
                  <option value="courier">Courier (Mono)</option>
                </select>
              </div>
              <div>
                <label htmlFor="pn-size" className="block text-xs font-semibold text-slate-700 mb-1">
                  Font Size (pt)
                </label>
                <input
                  id="pn-size"
                  type="number"
                  min={7}
                  max={48}
                  value={fontSize}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setFontSize(Math.max(1, Math.min(72, n)));
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="pn-start" className="block text-xs font-semibold text-slate-700 mb-1">
                  Starting Number
                </label>
                <input
                  id="pn-start"
                  type="number"
                  min={1}
                  value={startNumber}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setStartNumber(Math.max(1, n));
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="pn-range" className="block text-xs font-semibold text-slate-700 mb-1">
                  Page Range (blank = all)
                </label>
                <input
                  id="pn-range"
                  type="text"
                  placeholder={`e.g. 2-${pageCount}`}
                  value={pageRangeStr}
                  onChange={(e) => setPageRangeStr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="pn-color" className="block text-xs font-semibold text-slate-700 mb-1">
                  Color &amp; Margin ({marginPts}pt)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="pn-color"
                    type="color"
                    value={colorHex}
                    onChange={(e) => setColorHex(e.target.value)}
                    className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
                  />
                  <input
                    type="number"
                    aria-label="Margin points"
                    min={8}
                    max={120}
                    value={marginPts}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setMarginPts(Math.max(0, Math.min(200, n)));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={isApplying}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isApplying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Hash className="w-4 h-4" />}
              <span>{isApplying ? 'Applying Numbers...' : 'Add Page Numbers'}</span>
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
                <p className="text-sm font-semibold text-emerald-950">Page Numbers Applied</p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  Numbered {numberedCount} page(s) · {formatFileSize(outBytes.length)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: outName,
                  mimeType: 'application/pdf',
                  bytes: outBytes,
                  sourceLabel: 'Add Page Numbers',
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
