import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  MessageCircle,
  Share2,
  X,
} from 'lucide-react';
import { formatFileSize } from '../utils/pdfLogic';
import { downloadBytes } from '../utils/pdfClientOps';
import {
  buildWhatsAppConfirmationUrl,
  detectShareCapabilities,
  shareFileWithNavigator,
  type ShareableFilePayload,
  type ShareResult,
} from '../utils/shareLogic';

interface ShareFileModalProps {
  payload: ShareableFilePayload | null;
  onClose: () => void;
}

export function ShareFileModal({ payload, onClose }: ShareFileModalProps) {
  const [recipientHint, setRecipientHint] = useState('');
  const [note, setNote] = useState('');
  const [isSharing, setIsSharing] = useState(false);
  const [shareResult, setShareResult] = useState<ShareResult | null>(null);

  useEffect(() => {
    if (!payload) return;
    setNote(`Sharing ${payload.filename}`);
    setRecipientHint('');
    setShareResult(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [payload, onClose]);

  if (!payload) return null;

  const caps = detectShareCapabilities(
    typeof navigator !== 'undefined' ? navigator : undefined,
    payload
  );

  const handleNativeShare = async () => {
    setIsSharing(true);
    setShareResult(null);
    const result = await shareFileWithNavigator(payload, {
      title: payload.filename,
      text: recipientHint.trim()
        ? `For ${recipientHint.trim()}: ${note.trim() || payload.filename}`
        : note.trim(),
    });
    setShareResult(result);
    setIsSharing(false);
  };

  const handleDownloadForManualShare = () => {
    downloadBytes(payload.bytes, payload.filename, payload.mimeType);
    setShareResult({
      status: 'unsupported',
      message: `Downloaded "${payload.filename}". You can now attach it inside WhatsApp or your preferred app.`,
    });
  };

  const whatsappUrl = buildWhatsAppConfirmationUrl(payload.filename, note, recipientHint);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-rose-50 border border-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h2 id="share-modal-title" className="font-display text-base font-bold text-slate-900">
                Share File
              </h2>
              <p className="text-xs text-slate-500">
                Confirm details and choose your sharing destination
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-center gap-3">
          <FileText className="w-5 h-5 text-rose-700 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{payload.filename}</p>
            <p className="font-mono-tabular text-[11px] text-slate-500">
              {formatFileSize(payload.bytes.length)}
              {payload.sourceLabel ? ` · ${payload.sourceLabel}` : ''}
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="share-recipient-input" className="block text-xs font-semibold text-slate-700 mb-1">
              Recipient (optional name or phone for WhatsApp)
            </label>
            <input
              id="share-recipient-input"
              type="text"
              value={recipientHint}
              onChange={(e) => setRecipientHint(e.target.value)}
              placeholder="e.g. Ali or +923001234567"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-rose-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="share-note-input" className="block text-xs font-semibold text-slate-700 mb-1">
              Message Note
            </label>
            <input
              id="share-note-input"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-rose-600 focus:outline-none"
            />
          </div>
        </div>

        {shareResult && (
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 flex items-start gap-2 text-xs ${
              shareResult.status === 'shared'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : shareResult.status === 'cancelled'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            {shareResult.status === 'shared' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{shareResult.message}</span>
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          {caps.canShareFiles ? (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              disabled={isSharing}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>{isSharing ? 'Opening Share Sheet...' : 'Confirm & Open Share Sheet (WhatsApp & Apps)'}</span>
            </button>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
              <p className="text-xs text-amber-900 leading-relaxed">
                This browser does not support native file sharing directly from the web share sheet. Download the file first, then attach it manually in WhatsApp or your chosen app.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleDownloadForManualShare}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download File</span>
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleDownloadForManualShare}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Download &amp; Open WhatsApp</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {caps.canShareFiles && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleDownloadForManualShare}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Instead</span>
              </button>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Open WhatsApp Chat</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
