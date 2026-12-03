import {
  FileText,
  FileOutput,
  Combine,
  Scissors,
  PenLine,
  Minimize2,
  Image,
  Images,
  RotateCw,
  Trash2,
  FilePlus2,
  LayoutGrid,
  FileSpreadsheet,
  Presentation,
  RefreshCw,
  Scaling,
  UserSquare2,
  Maximize2,
  Shrink,
  FileDown,
  ScanLine,
  Wrench,
  ScanText,
  Globe,
  Archive,
  Hash,
  Stamp,
  Crop,
  ClipboardList,
  Unlock,
  Lock,
  PenTool,
  EyeOff,
  GitCompare,
  Sparkles,
  Languages,
  FileCode2,
} from 'lucide-react';
import type { ToolId } from '../types/pdf';

interface ToolIconProps {
  toolId: ToolId;
  size?: 'sm' | 'md';
}

const ICON_TONES: Record<ToolId, string> = {
  'pdf-to-word': 'bg-blue-50 text-blue-700 border-blue-100',
  'word-to-pdf': 'bg-indigo-50 text-indigo-700 border-indigo-100',
  'pdf-to-excel': 'bg-emerald-50 text-emerald-700 border-emerald-100',
  'excel-to-pdf': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'pdf-to-pptx': 'bg-orange-50 text-orange-700 border-orange-100',
  'pptx-to-pdf': 'bg-amber-50 text-amber-700 border-amber-200',
  'merge-pdf': 'bg-rose-50 text-rose-700 border-rose-100',
  'split-pdf': 'bg-amber-50 text-amber-700 border-amber-100',
  'edit-pdf': 'bg-rose-50 text-rose-700 border-rose-200',
  'compress-pdf': 'bg-emerald-50 text-emerald-700 border-emerald-100',
  'pdf-to-images': 'bg-teal-50 text-teal-700 border-teal-100',
  'images-to-pdf': 'bg-sky-50 text-sky-700 border-sky-100',
  'rotate-pdf': 'bg-violet-50 text-violet-700 border-violet-100',
  'delete-pages': 'bg-red-50 text-red-700 border-red-100',
  'extract-pages': 'bg-cyan-50 text-cyan-700 border-cyan-100',
  'organize-pages': 'bg-slate-100 text-slate-800 border-slate-200',
  'png-to-jpg': 'bg-sky-50 text-sky-700 border-sky-100',
  'jpg-to-png': 'bg-teal-50 text-teal-700 border-teal-100',
  'image-resize': 'bg-indigo-50 text-indigo-700 border-indigo-100',
  'passport-photo': 'bg-rose-50 text-rose-700 border-rose-200',
  'image-compress': 'bg-emerald-50 text-emerald-700 border-emerald-100',
  'image-upscale': 'bg-violet-50 text-violet-700 border-violet-100',
  'image-downscale': 'bg-cyan-50 text-cyan-700 border-cyan-100',
  'scan-to-pdf': 'bg-rose-50 text-rose-700 border-rose-100',
  'repair-pdf': 'bg-amber-50 text-amber-700 border-amber-200',
  'ocr-pdf': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'html-to-pdf': 'bg-sky-50 text-sky-700 border-sky-200',
  'pdf-to-pdfa': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'add-page-numbers': 'bg-violet-50 text-violet-700 border-violet-100',
  'add-watermark': 'bg-rose-50 text-rose-700 border-rose-100',
  'crop-pdf': 'bg-amber-50 text-amber-700 border-amber-100',
  'pdf-forms': 'bg-cyan-50 text-cyan-700 border-cyan-200',
  'unlock-pdf': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'protect-pdf': 'bg-slate-100 text-slate-800 border-slate-300',
  'sign-pdf': 'bg-blue-50 text-blue-700 border-blue-200',
  'redact-pdf': 'bg-red-50 text-red-700 border-red-200',
  'compare-pdf': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'ai-summarizer': 'bg-rose-50 text-rose-700 border-rose-200',
  'translate-pdf': 'bg-violet-50 text-violet-700 border-violet-200',
  'pdf-to-markdown': 'bg-slate-100 text-slate-800 border-slate-200',
};

export function ToolIcon({ toolId, size = 'md' }: ToolIconProps) {
  const cls = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  const boxCls = size === 'sm' ? 'w-8 h-8 rounded-lg' : 'w-11 h-11 rounded-xl';
  const tone = ICON_TONES[toolId] || 'bg-slate-100 text-slate-700 border-slate-200';

  const renderSvg = () => {
    switch (toolId) {
      case 'pdf-to-word':
        return <FileText className={cls} />;
      case 'word-to-pdf':
        return <FileOutput className={cls} />;
      case 'pdf-to-excel':
        return <FileSpreadsheet className={cls} />;
      case 'excel-to-pdf':
        return <FileDown className={cls} />;
      case 'pdf-to-pptx':
      case 'pptx-to-pdf':
        return <Presentation className={cls} />;
      case 'merge-pdf':
        return <Combine className={cls} />;
      case 'split-pdf':
        return <Scissors className={cls} />;
      case 'edit-pdf':
        return <PenLine className={cls} />;
      case 'compress-pdf':
        return <Minimize2 className={cls} />;
      case 'pdf-to-images':
        return <Image className={cls} />;
      case 'images-to-pdf':
        return <Images className={cls} />;
      case 'rotate-pdf':
        return <RotateCw className={cls} />;
      case 'delete-pages':
        return <Trash2 className={cls} />;
      case 'extract-pages':
        return <FilePlus2 className={cls} />;
      case 'organize-pages':
        return <LayoutGrid className={cls} />;
      case 'png-to-jpg':
      case 'jpg-to-png':
        return <RefreshCw className={cls} />;
      case 'image-resize':
        return <Scaling className={cls} />;
      case 'passport-photo':
        return <UserSquare2 className={cls} />;
      case 'image-compress':
        return <Shrink className={cls} />;
      case 'image-upscale':
        return <Maximize2 className={cls} />;
      case 'image-downscale':
        return <Minimize2 className={cls} />;
      case 'scan-to-pdf':
        return <ScanLine className={cls} />;
      case 'repair-pdf':
        return <Wrench className={cls} />;
      case 'ocr-pdf':
        return <ScanText className={cls} />;
      case 'html-to-pdf':
        return <Globe className={cls} />;
      case 'pdf-to-pdfa':
        return <Archive className={cls} />;
      case 'add-page-numbers':
        return <Hash className={cls} />;
      case 'add-watermark':
        return <Stamp className={cls} />;
      case 'crop-pdf':
        return <Crop className={cls} />;
      case 'pdf-forms':
        return <ClipboardList className={cls} />;
      case 'unlock-pdf':
        return <Unlock className={cls} />;
      case 'protect-pdf':
        return <Lock className={cls} />;
      case 'sign-pdf':
        return <PenTool className={cls} />;
      case 'redact-pdf':
        return <EyeOff className={cls} />;
      case 'compare-pdf':
        return <GitCompare className={cls} />;
      case 'ai-summarizer':
        return <Sparkles className={cls} />;
      case 'translate-pdf':
        return <Languages className={cls} />;
      case 'pdf-to-markdown':
        return <FileCode2 className={cls} />;
    }
  };

  return (
    <div
      className={`${boxCls} border flex items-center justify-center shrink-0 ${tone}`}
      aria-hidden="true"
    >
      {renderSvg()}
    </div>
  );
}
