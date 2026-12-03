import { Share2 } from 'lucide-react';
import type { ShareableFilePayload } from '../utils/shareLogic';
import { useShareFile } from './ShareContext';

interface ShareOutputButtonProps {
  payload: ShareableFilePayload;
  label?: string;
  className?: string;
}

export function ShareOutputButton({
  payload,
  label = 'Share',
  className = '',
}: ShareOutputButtonProps) {
  const { openShareModal } = useShareFile();

  return (
    <button
      type="button"
      onClick={() => openShareModal(payload)}
      aria-label={`Share ${payload.filename}`}
      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer ${className}`}
    >
      <Share2 className="w-3.5 h-3.5 text-rose-700" />
      {label ? <span>{label}</span> : null}
    </button>
  );
}
