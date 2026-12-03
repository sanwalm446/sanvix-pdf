import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Languages,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { AppSettings } from '../../types/pdf';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  extractEditableTextBlocks,
  loadPdfJsDocument,
} from '../../utils/pdfClientOps';
import type { PdfSummaryOutput } from '../../server/pdfIntelligence';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface AiIntelligenceToolsProps {
  mode: 'ai-summarizer' | 'translate-pdf';
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

const TARGET_LANGUAGES = [
  'Urdu',
  'English',
  'Arabic',
  'Spanish',
  'French',
  'German',
  'Hindi',
  'Turkish',
  'Chinese (Simplified)',
];

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function AiIntelligenceTools({
  mode,
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: AiIntelligenceToolsProps) {
  const [file, setFile] = useState<File | null>(null);
  const [pageTexts, setPageTexts] = useState<Array<{ pageNumber: number; text: string }>>([]);
  const [pageCount, setPageCount] = useState(0);
  const [geminiReady, setGeminiReady] = useState<boolean | null>(null);

  // Summarizer state
  const [summaryStyle, setSummaryStyle] = useState<'concise' | 'detailed' | 'bullets'>('concise');
  const [summaryLang, setSummaryLang] = useState('');
  const [summaryResult, setSummaryResult] = useState<PdfSummaryOutput | null>(null);

  // Translator state
  const [targetLanguage, setTargetLanguage] = useState('Urdu');
  const [translatedPages, setTranslatedPages] = useState<
    Array<{ pageNumber: number; translatedText: string }>
  >([]);
  const [translatedPdfBytes, setTranslatedPdfBytes] = useState<Uint8Array | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void fetch('/api/health')
      .then((r) => r.json())
      .then((data: { geminiConfigured?: boolean }) => {
        setGeminiReady(Boolean(data?.geminiConfigured));
      })
      .catch(() => setGeminiReady(null));
  }, []);

  const loadPdf = async (f: File) => {
    setErrorMsg(null);
    setSummaryResult(null);
    setTranslatedPages([]);
    setTranslatedPdfBytes(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const doc = await loadPdfJsDocument(buf);
      try {
        const extracted: Array<{ pageNumber: number; text: string }> = [];
        for (let p = 1; p <= doc.numPages; p++) {
          const blocks = await extractEditableTextBlocks(doc, p);
          extracted.push({
            pageNumber: p,
            text: blocks.map((b) => b.originalText).join('\n'),
          });
        }
        setPageTexts(extracted);
        setPageCount(doc.numPages);
        setFile(f);
      } finally {
        await doc.cleanup().catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read PDF document.');
    }
  };

  useEffect(() => {
    if (initialFile) void loadPdf(initialFile);
  }, [initialFile]);

  const handleRunSummarize = async () => {
    if (!file) return;
    const combined = pageTexts
      .map((p) => `[Page ${p.pageNumber}]\n${p.text}`)
      .join('\n\n')
      .trim();
    if (!combined) {
      setErrorMsg('No extractable text found in this PDF. Run OCR PDF first on scanned pages.');
      return;
    }

    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: combined,
          filename: file.name,
          style: summaryStyle,
          outputLanguage: summaryLang.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { summary?: PdfSummaryOutput; error?: string };
      if (!res.ok || !json.summary) {
        throw new Error(json.error || `Failed to summarize PDF (HTTP ${res.status}).`);
      }
      setSummaryResult(json.summary);
      onFileProcessed(`${file.name.replace(/\.pdf$/i, '')}-summary.md`, JSON.stringify(json.summary).length, pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Summarization failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRunTranslate = async () => {
    if (!file) return;
    if (!pageTexts.some((p) => p.text.trim().length > 0)) {
      setErrorMsg('No extractable text found in this PDF. Run OCR PDF first on scanned pages.');
      return;
    }
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pages: pageTexts,
          targetLanguage,
          urduFont: settings.urduFont,
          customNastaleeqFontBase64: settings.customNastaleeqFontBase64 ?? null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        translatedPages?: Array<{ pageNumber: number; translatedText: string }>;
        pdfBase64?: string;
        error?: string;
      };
      if (!res.ok || !json.translatedPages || !json.pdfBase64) {
        throw new Error(json.error || `PDF translation failed (HTTP ${res.status}).`);
      }
      const outBytes = decodeBase64ToBytes(json.pdfBase64);
      setTranslatedPages(json.translatedPages);
      setTranslatedPdfBytes(outBytes);
      const outName = `${file.name.replace(/\.pdf$/i, '')}-${targetLanguage.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
      onFileProcessed(outName, outBytes.length, pageCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const summaryMarkdown = summaryResult
    ? [
        `# ${summaryResult.title}`,
        `> Detected Language: ${summaryResult.languageDetected}`,
        '',
        '## Executive Summary',
        summaryResult.executiveSummary,
        '',
        '## Key Points',
        ...summaryResult.keyPoints.map((pt) => `- ${pt}`),
        '',
        '## Topics Covered',
        ...summaryResult.topics.map((t) => `- ${t}`),
        ...(summaryResult.actionItems.length > 0
          ? ['', '## Action Items', ...summaryResult.actionItems.map((a) => `- ${a}`)]
          : []),
      ].join('\n')
    : '';

  const isRtlTarget = targetLanguage === 'Urdu' || targetLanguage === 'Arabic';
  const translatedTxt = translatedPages
    .map((p) => `--- Page ${p.pageNumber} ---\n${p.translatedText}`)
    .join('\n\n');
  const translatedPdfName = file
    ? `${file.name.replace(/\.pdf$/i, '')}-${targetLanguage.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`
    : 'translated.pdf';

  return (
    <ToolLayout
      toolId={mode}
      title={mode === 'ai-summarizer' ? 'AI Summarizer' : 'Translate PDF'}
      description={
        mode === 'ai-summarizer'
          ? 'Summarize uploaded PDF documents into structured key points, topics, and action items.'
          : 'Translate PDF document text into Urdu, English, Arabic, Spanish, French, or other languages and export a formatted PDF or TXT.'
      }
      onBack={onBack}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {geminiReady === false && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              <strong>GEMINI_API_KEY Required:</strong> Add <code className="font-mono">GEMINI_API_KEY</code> in AI Studio Settings &rarr; Secrets to run AI summarization and translation.
            </span>
          </div>
        )}

        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={
            file
              ? `${file.name} (${pageCount} page${pageCount === 1 ? '' : 's'})`
              : mode === 'ai-summarizer'
              ? 'Select a PDF to summarize'
              : 'Select a PDF to translate'
          }
          subtitle="Extracts document text accurately before running AI analysis."
          buttonLabel={file ? 'Change PDF File' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (files[0]) void loadPdf(files[0]);
          }}
        />

        {file && mode === 'ai-summarizer' && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="summary-style" className="block text-xs font-semibold text-slate-700 mb-1">
                  Summary Style
                </label>
                <select
                  id="summary-style"
                  value={summaryStyle}
                  onChange={(e) => setSummaryStyle(e.target.value as 'concise' | 'detailed' | 'bullets')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="concise">Concise Executive Summary</option>
                  <option value="detailed">Detailed Multi-Paragraph Digest</option>
                  <option value="bullets">Bullet Key Points Focus</option>
                </select>
              </div>
              <div>
                <label htmlFor="summary-lang" className="block text-xs font-semibold text-slate-700 mb-1">
                  Output Language (Optional)
                </label>
                <input
                  id="summary-lang"
                  type="text"
                  value={summaryLang}
                  onChange={(e) => setSummaryLang(e.target.value)}
                  placeholder="Match source document (or e.g. Urdu, English)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRunSummarize()}
              disabled={isProcessing}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isProcessing ? 'Summarizing PDF...' : 'Generate AI Summary'}</span>
            </button>
          </div>
        )}

        {file && mode === 'translate-pdf' && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label htmlFor="target-lang" className="block text-xs font-semibold text-slate-700 mb-1">
                  Target Language
                </label>
                <select
                  id="target-lang"
                  value={targetLanguage}
                  onChange={(e) => setTargetLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {TARGET_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void handleRunTranslate()}
                disabled={isProcessing}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Languages className="w-4 h-4" />}
                <span>{isProcessing ? 'Translating PDF...' : `Translate to ${targetLanguage}`}</span>
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {summaryResult && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <span className="text-xs font-semibold text-rose-700 uppercase tracking-wide">
                  Detected: {summaryResult.languageDetected}
                </span>
                <h2 className="font-display text-xl font-bold text-slate-900 mt-1">
                  {summaryResult.title}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(summaryMarkdown);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    } catch {
                      setErrorMsg('Clipboard access was denied. Use "Download .md" instead.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Summary'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const bytes = new TextEncoder().encode(summaryMarkdown);
                    downloadBytes(
                      bytes,
                      `${file?.name.replace(/\.pdf$/i, '') || 'document'}-summary.md`,
                      'text/markdown;charset=utf-8'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .md</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Executive Summary</h3>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {summaryResult.executiveSummary}
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Key Points</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                {summaryResult.keyPoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>

            {summaryResult.actionItems.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Action Items</h3>
                <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700">
                  {summaryResult.actionItems.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {translatedPages.length > 0 && translatedPdfBytes && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="text-sm font-semibold text-emerald-950">
                    Translated to {targetLanguage}
                  </p>
                  <p className="font-mono-tabular text-xs text-emerald-800">
                    {translatedPages.length} page(s) · {formatFileSize(translatedPdfBytes.length)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadBytes(
                      new TextEncoder().encode(translatedTxt),
                      translatedPdfName.replace(/\.pdf$/, '.txt'),
                      'text/plain;charset=utf-8'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .txt</span>
                </button>
                <ShareOutputButton
                  payload={{
                    filename: translatedPdfName,
                    mimeType: 'application/pdf',
                    bytes: translatedPdfBytes,
                    sourceLabel: 'Translate PDF',
                  }}
                />
                <button
                  type="button"
                  onClick={() => downloadBytes(translatedPdfBytes, translatedPdfName, 'application/pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Translated PDF</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
              {translatedPages.map((p) => (
                <div key={p.pageNumber} className="p-4 space-y-2">
                  <p className="text-xs font-semibold text-slate-500">Page {p.pageNumber}</p>
                  <p
                    dir={isRtlTarget ? 'rtl' : 'ltr'}
                    className={`text-sm text-slate-800 whitespace-pre-wrap leading-relaxed ${
                      isRtlTarget ? 'text-right' : 'text-left'
                    }`}
                  >
                    {p.translatedText}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
