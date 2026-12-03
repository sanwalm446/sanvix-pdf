import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  Loader2,
} from 'lucide-react';
import { formatFileSize } from '../../utils/pdfLogic';
import {
  downloadBytes,
  extractEditableTextBlocks,
  loadPdfJsDocument,
} from '../../utils/pdfClientOps';
import { extractPdfMarkdownFromPages, type PageMarkdownInput } from '../../utils/pdfExtras';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';
import { ShareOutputButton } from '../ShareOutputButton';

interface PdfToMarkdownToolProps {
  initialFile?: File;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

export function PdfToMarkdownTool({ initialFile, onBack, onFileProcessed }: PdfToMarkdownToolProps) {
  const [file, setFile] = useState<File | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState('');
  const [stats, setStats] = useState<{
    pages: number;
    headings: number;
    tables: number;
    links: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const convertFile = async (f: File) => {
    setFile(f);
    setErrorMsg(null);
    setIsConverting(true);
    setMarkdown('');
    setStats(null);
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const doc = await loadPdfJsDocument(buf);
      try {
        const pagesInput: PageMarkdownInput[] = [];

        for (let p = 1; p <= doc.numPages; p++) {
          const blocks = await extractEditableTextBlocks(doc, p);
          const page = await doc.getPage(p);
          const annotations = await page.getAnnotations().catch(() => []);
          const links = annotations
            .filter(
              (a): a is { subtype: string; url: string; title?: string } =>
                Boolean(a) && a.subtype === 'Link' && typeof a.url === 'string'
            )
            .map((a) => ({ text: a.title || a.url, url: a.url }));

          pagesInput.push({ pageNumber: p, blocks, links });
        }

        const result = extractPdfMarkdownFromPages(pagesInput);
        const finalMd = result.markdown || '<!-- No extractable text found. Run OCR PDF for scanned documents. -->';
        setMarkdown(finalMd);
        setStats({
          pages: doc.numPages,
          headings: result.headingCount,
          tables: result.tableCount,
          links: result.linkCount,
        });

        const outName = `${f.name.replace(/\.pdf$/i, '') || 'document'}.md`;
        const outBytes = new TextEncoder().encode(finalMd);
        onFileProcessed(outName, outBytes.length, doc.numPages);
      } finally {
        await doc.cleanup().catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF to Markdown conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  useEffect(() => {
    if (initialFile) void convertFile(initialFile);
  }, [initialFile]);

  const handleCopy = async () => {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('Clipboard access was denied. Use "Download .md" instead.');
    }
  };

  const outName = file ? `${file.name.replace(/\.pdf$/i, '') || 'document'}.md` : 'document.md';
  const mdBytes = markdown ? new TextEncoder().encode(markdown) : null;

  return (
    <ToolLayout
      toolId="pdf-to-markdown"
      title="PDF to Markdown"
      description="Convert PDF documents into clean Markdown (.md) preserving headings, bullet lists, tables, and hyperlinks."
      onBack={onBack}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <FileDropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          title={file ? file.name : 'Select a PDF document to convert to Markdown'}
          subtitle="Structured headings, multi-column tables, lists, and PDF links are extracted automatically."
          buttonLabel={file ? 'Convert Another PDF' : 'Select PDF File'}
          onFilesSelected={(files) => {
            if (files[0]) void convertFile(files[0]);
          }}
        />

        {isConverting && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 flex items-center justify-center gap-3 text-sm text-slate-700">
            <Loader2 className="w-5 h-5 animate-spin text-rose-700" />
            <span>Converting PDF layout to Markdown…</span>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {markdown && stats && mdBytes && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="text-sm font-semibold text-emerald-950">Markdown Ready</p>
                  <p className="font-mono-tabular text-xs text-emerald-800">
                    {stats.pages} page(s) · {stats.headings} heading(s) · {stats.tables} table(s) · {stats.links} link(s) · {formatFileSize(mdBytes.length)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Markdown'}</span>
                </button>
                <ShareOutputButton
                  payload={{
                    filename: outName,
                    mimeType: 'text/markdown;charset=utf-8',
                    bytes: mdBytes,
                    sourceLabel: 'PDF to Markdown',
                  }}
                />
                <button
                  type="button"
                  onClick={() => downloadBytes(mdBytes, outName, 'text/markdown;charset=utf-8')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download .md</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-2 text-xs font-semibold text-slate-700">
                <FileCode2 className="w-4 h-4 text-rose-700" />
                <span>Markdown Output ({outName})</span>
              </div>
              <textarea
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                rows={16}
                aria-label="Generated Markdown output"
                className="w-full p-4 font-mono text-xs text-slate-800 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
