import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Lock, Shield, Unlock } from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import { downloadBytes } from '../../utils/pdfClientOps';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface ProtectUnlockPdfToolProps {
  mode: 'protect-pdf' | 'unlock-pdf';
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function ProtectUnlockPdfTool({
  mode,
  initialFile,
  onBack,
  onFileProcessed,
}: ProtectUnlockPdfToolProps) {
  const isProtect = mode === 'protect-pdf';
  const [file, setFile] = useState<File | null>(null);

  // Protect state
  const [userPassword, setUserPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(false);
  const [allowModify, setAllowModify] = useState(false);

  // Unlock state
  const [unlockPassword, setUnlockPassword] = useState('');
  const [authorized, setAuthorized] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    bytes: Uint8Array;
    filename: string;
    detail: string;
    pageCount: number;
  } | null>(null);

  useEffect(() => {
    setFile(initialFile ?? null);
    setResult(null);
    setErrorMsg(null);
  }, [initialFile, mode]);

  const handleSubmit = async () => {
    if (!file) return;
    if (isProtect && !userPassword && !ownerPassword) {
      setErrorMsg('Enter a Document Open Password, Permissions Password, or both.');
      return;
    }
    if (!isProtect && !authorized) {
      setErrorMsg('Please confirm ownership or explicit authorization before unlocking.');
      return;
    }

    setIsProcessing(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const form = new FormData();
      form.append('file', file);

      if (isProtect) {
        form.append('userPassword', userPassword);
        form.append('ownerPassword', ownerPassword);
        form.append('allowPrint', String(allowPrint));
        form.append('allowCopy', String(allowCopy));
        form.append('allowModify', String(allowModify));

        const res = await fetch('/api/protect-pdf', {
          method: 'POST',
          body: form,
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || 'Failed to protect PDF.');
        }
        const metaHdr = res.headers.get('X-Sanvix-Protect-Meta');
        let meta: { pageCount: number; permissionsApplied: string[] } = {
          pageCount: 1,
          permissionsApplied: [],
        };
        if (metaHdr) {
          try {
            meta = JSON.parse(atob(metaHdr));
          } catch {
            // keep fallback metadata
          }
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-protected.pdf`;
        setResult({
          bytes,
          filename: outName,
          pageCount: meta.pageCount,
          detail: meta.permissionsApplied.join(' · '),
        });
        onFileProcessed(outName, bytes.length, meta.pageCount);
      } else {
        form.append('password', unlockPassword);
        form.append('authorized', String(authorized));

        const res = await fetch('/api/unlock-pdf', {
          method: 'POST',
          body: form,
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || 'Failed to unlock PDF.');
        }
        const metaHdr = res.headers.get('X-Sanvix-Unlock-Meta');
        let meta: { pageCount: number; hadEncryption: boolean } = {
          pageCount: 1,
          hadEncryption: true,
        };
        if (metaHdr) {
          try {
            meta = JSON.parse(atob(metaHdr));
          } catch {
            // keep fallback metadata
          }
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        const outName = `${file.name.replace(/\.pdf$/i, '') || 'document'}-unlocked.pdf`;
        setResult({
          bytes,
          filename: outName,
          pageCount: meta.pageCount,
          detail: meta.hadEncryption
            ? 'Password & permission restrictions removed with authorization.'
            : 'Document re-saved cleanly without restrictions.',
        });
        onFileProcessed(outName, bytes.length, meta.pageCount);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Security operation failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <ToolLayout
      toolId={mode}
      title={isProtect ? 'Protect PDF' : 'Unlock PDF'}
      description={
        isProtect
          ? 'Encrypt PDFs with password protection and granular permissions for printing, copying, and editing.'
          : 'Remove password protection and restrictions from PDF documents you are authorized to unlock.'
      }
      onBack={onBack}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={
            file
              ? file.name
              : isProtect
              ? 'Select a PDF to encrypt with a password'
              : 'Select a protected PDF to unlock'
          }
          subtitle={
            isProtect
              ? 'Uses 128-bit PDF encryption with open/owner password and permission flags.'
              : 'Requires valid password and explicit owner authorization. Unknown passwords are never bypassed.'
          }
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (!files[0]) return;
            setFile(files[0]);
            setResult(null);
            setErrorMsg(null);
          }}
        />

        {file && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            {isProtect ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="prot-user-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                      Document Open Password
                    </label>
                    <input
                      id="prot-user-pw"
                      type="password"
                      value={userPassword}
                      onChange={(e) => setUserPassword(e.target.value)}
                      placeholder="Required to open PDF"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="prot-owner-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                      Permissions / Owner Password
                    </label>
                    <input
                      id="prot-owner-pw"
                      type="password"
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder="Optional owner permissions lock"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <p className="text-xs font-semibold text-slate-700">Allowed Permissions</p>
                  <div className="flex flex-wrap gap-5 text-sm text-slate-700">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowPrint}
                        onChange={(e) => setAllowPrint(e.target.checked)}
                        className="rounded border-slate-300 accent-rose-700"
                      />
                      <span>Allow Printing</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowCopy}
                        onChange={(e) => setAllowCopy(e.target.checked)}
                        className="rounded border-slate-300 accent-rose-700"
                      />
                      <span>Allow Copying Text</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowModify}
                        onChange={(e) => setAllowModify(e.target.checked)}
                        className="rounded border-slate-300 accent-rose-700"
                      />
                      <span>Allow Editing &amp; Forms</span>
                    </label>
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-700">
                  <Shield className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  <span>
                    Authorized unlock only: enter the valid open/owner password for password-protected documents. Sanvix PDF never attempts to crack or bypass unknown open passwords.
                  </span>
                </div>

                <div>
                  <label htmlFor="unlock-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                    PDF Password (required if encrypted with an open password)
                  </label>
                  <input
                    id="unlock-pw"
                    type="password"
                    value={unlockPassword}
                    onChange={(e) => setUnlockPassword(e.target.value)}
                    placeholder="Enter authorized PDF password"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={authorized}
                    onChange={(e) => setAuthorized(e.target.checked)}
                    className="rounded border-slate-300 accent-rose-700 mt-0.5"
                  />
                  <span>
                    I confirm that I own this PDF document or have explicit authorization to remove its security restrictions.
                  </span>
                </label>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={isProcessing}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isProcessing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isProtect ? (
                <Lock className="w-4 h-4" />
              ) : (
                <Unlock className="w-4 h-4" />
              )}
              <span>
                {isProcessing
                  ? isProtect
                    ? 'Encrypting PDF...'
                    : 'Unlocking PDF...'
                  : isProtect
                  ? 'Protect PDF'
                  : 'Unlock PDF'}
              </span>
            </button>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {result && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              <div>
                <p className="text-sm font-semibold text-emerald-950">
                  {isProtect ? 'PDF Protected Successfully' : 'PDF Unlocked Successfully'}
                </p>
                <p className="font-mono-tabular text-xs text-emerald-800">
                  {result.pageCount} page(s) · {formatFileSize(result.bytes.length)} · {result.detail}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareOutputButton
                payload={{
                  filename: result.filename,
                  mimeType: 'application/pdf',
                  bytes: result.bytes,
                  sourceLabel: isProtect ? 'Protect PDF' : 'Unlock PDF',
                }}
              />
              <button
                type="button"
                onClick={() => downloadBytes(result.bytes, result.filename, 'application/pdf')}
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
