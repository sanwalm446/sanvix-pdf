import { useRef, useState } from 'react';
import { Upload, AlertCircle } from 'lucide-react';

interface FileDropzoneProps {
  accept: string;
  multiple?: boolean;
  title: string;
  subtitle: string;
  buttonLabel?: string;
  onFilesSelected: (files: File[]) => void;
  sampleActionLabel?: string;
  onLoadSample?: () => void;
  compact?: boolean;
}

export function FileDropzone({
  accept,
  multiple = false,
  title,
  subtitle,
  buttonLabel = 'Select File',
  onFilesSelected,
  sampleActionLabel,
  onLoadSample,
  compact = false,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const validateAndEmit = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const arr = Array.from(fileList);

    const acceptedExts = accept
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.startsWith('.'));

    const validFiles = arr.filter((file) => {
      if (acceptedExts.length === 0) return true;
      const lowerName = file.name.toLowerCase();
      return acceptedExts.some((ext) => lowerName.endsWith(ext));
    });

    if (validFiles.length === 0) {
      setErrorMsg(`Unsupported file format. Accepted: ${acceptedExts.join(', ')}`);
      return;
    }

    onFilesSelected(multiple ? validFiles : [validFiles[0]]);
  };

  return (
    <div className="w-full">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          validateAndEmit(e.dataTransfer.files);
        }}
        className={`w-full rounded-2xl border-2 border-dashed transition-colors ${
          compact ? 'p-6' : 'p-8 sm:p-10'
        } text-center ${
          isDragging
            ? 'border-rose-600 bg-rose-50/70'
            : 'border-slate-300 bg-white hover:border-slate-400'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          onChange={(e) => {
            validateAndEmit(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="mx-auto w-12 h-12 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 flex items-center justify-center mb-4">
          <Upload className="w-6 h-6" aria-hidden="true" />
        </div>

        <h3 className="font-display text-lg font-semibold text-slate-900">{title}</h3>
        <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">{subtitle}</p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="px-5 py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {buttonLabel}
          </button>

          {sampleActionLabel && onLoadSample && (
            <button
              type="button"
              onClick={onLoadSample}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {sampleActionLabel}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
