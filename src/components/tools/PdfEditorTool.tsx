import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertCircle,
  AlertTriangle,
  Bold,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  FileUp,
  Info,
  Loader2,
  MousePointerClick,
  Plus,
  RefreshCw,
  Replace,
  RotateCcw,
  Save,
  ScanText,
  Search,
  ShieldAlert,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AddedTextElement,
  AppSettings,
  EditDiagnostic,
  EditableTextBlock,
  EditableWordSpan,
  EditorFontFamily,
  ExistingTextEdit,
  OcrLanguageOption,
  PdfMetadataInfo,
  PdfPageAnalysis,
  TextAlignment,
} from '../../types/pdf';
import {
  containsUrduOrArabic,
  detectTextDirection,
  formatFileSize,
  replaceAllOccurrences,
} from '../../utils/pdfLogic';
import {
  findWordSpanAtViewportPoint,
  mergeNativeAndOcrBlocks,
  replaceWordSpanInLineText,
} from '../../utils/ocrEngineLogic';
import { ShareOutputButton } from '../ShareOutputButton';
import {
  captureViewportCropDataUrl,
  downloadBytes,
  extractPageCompositionAndText,
  extractPdfMetadata,
  loadPdfJsDocument,
  type PdfJsDocument,
  renderPageForHighDpiOcr,
  renderPdfPageToCanvas,
  runOcrOnCanvas,
  runOcrOnPageRegion,
} from '../../utils/pdfClientOps';
import { createSampleEnglishPdf } from '../../utils/sampleDocuments';
import { FileDropzone } from '../FileDropzone';
import { ToolLayout } from '../ToolLayout';

interface PdfEditorToolProps {
  initialFile?: File;
  settings: AppSettings;
  onBack: () => void;
  onFileProcessed: (name: string, size: number, pageCount?: number) => void;
}

type EditorMode = 'edit-existing' | 'add-text';

function fontCssForFamily(family: EditorFontFamily): string {
  switch (family) {
    case 'jameel-noori-nastaleeq':
      return '"Jameel Noori Nastaleeq", "Sanvix Nastaliq", "Noto Nastaliq Urdu", serif';
    case 'noto-nastaliq-urdu':
      return '"Sanvix Nastaliq", "Noto Nastaliq Urdu", serif';
    case 'noto-naskh-arabic':
      return '"Sanvix Naskh", "Noto Naskh Arabic", sans-serif';
    case 'times':
      return 'Georgia, "Times New Roman", serif';
    case 'courier':
      return '"JetBrains Mono", "Courier New", monospace';
    default:
      return '"Plus Jakarta Sans", Arial, sans-serif';
  }
}

export function PdfEditorTool({
  initialFile,
  settings,
  onBack,
  onFileProcessed,
}: PdfEditorToolProps) {
  const [fileName, setFileName] = useState<string>('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.25);

  const [mode, setMode] = useState<EditorMode>('edit-existing');
  const [blocksByPage, setBlocksByPage] = useState<Record<number, EditableTextBlock[]>>({});
  const [pageAnalysisByPage, setPageAnalysisByPage] = useState<Record<number, PdfPageAnalysis>>({});
  const [editsByBlockId, setEditsByBlockId] = useState<Record<string, ExistingTextEdit>>({});
  const [additions, setAdditions] = useState<AddedTextElement[]>([]);

  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [activeDraftEdit, setActiveDraftEdit] = useState<ExistingTextEdit | null>(null);
  const [selectedWordSpan, setSelectedWordSpan] = useState<EditableWordSpan | null>(null);
  const [editScope, setEditScope] = useState<'word' | 'line'>('line');
  const [wordDraftValue, setWordDraftValue] = useState<string>('');
  const [activeCropDataUrl, setActiveCropDataUrl] = useState<string | null>(null);
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(null);
  const [verifiedLowConfIds, setVerifiedLowConfIds] = useState<Record<string, boolean>>({});
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguageOption>('eng+urd');
  const [isReOcrSelection, setIsReOcrSelection] = useState(false);

  const [activeAddId, setActiveAddId] = useState<string | null>(null);

  // Active formatting toolbar controls
  const [fontSize, setFontSize] = useState<number>(13);
  const [fontFamily, setFontFamily] = useState<EditorFontFamily>(settings.urduFont);
  const [bold, setBold] = useState<boolean>(false);
  const [alignment, setAlignment] = useState<TextAlignment>('left');
  const [direction, setDirection] = useState<'auto' | 'rtl' | 'ltr'>('auto');
  const [colorHex, setColorHex] = useState<string>('#0f172a');

  // Metadata, Find & Replace, and OCR search/copy panel state
  const [metadata, setMetadata] = useState<PdfMetadataInfo | null>(null);
  const [showMetadataPanel, setShowMetadataPanel] = useState(false);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [findMatchIdx, setFindMatchIdx] = useState(0);
  const [extractedSearchQuery, setExtractedSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [pageDims, setPageDims] = useState<{
    width: number;
    height: number;
    pdfWidth: number;
    pdfHeight: number;
  }>({ width: 0, height: 0, pdfWidth: 595, pdfHeight: 842 });

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<EditDiagnostic[]>([]);
  const [savedPdfBytes, setSavedPdfBytes] = useState<Uint8Array | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const blockRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pdfDocRef = useRef<PdfJsDocument | null>(null);

  useEffect(() => {
    return () => {
      const active = pdfDocRef.current;
      pdfDocRef.current = null;
      if (active) {
        void active.cleanup().catch(() => undefined);
      }
    };
  }, []);

  const loadBytesIntoEditor = useCallback(async (bytes: Uint8Array, name: string) => {
    setIsLoadingDoc(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setDiagnostics([]);
    setActiveBlockId(null);
    setActiveDraftEdit(null);
    setSelectedWordSpan(null);
    setActiveCropDataUrl(null);
    setHighlightedBlockId(null);
    setVerifiedLowConfIds({});
    setActiveAddId(null);
    setEditsByBlockId({});
    setAdditions([]);
    setBlocksByPage({});
    setPageAnalysisByPage({});
    setSavedPdfBytes(null);
    setMetadata(null);

    const previousDoc = pdfDocRef.current;
    pdfDocRef.current = null;
    if (previousDoc) {
      void previousDoc.cleanup().catch(() => undefined);
    }

    try {
      const doc = await loadPdfJsDocument(bytes);
      const docMeta = await extractPdfMetadata(doc);
      pdfDocRef.current = doc;
      setPdfBytes(bytes);
      setFileName(name);
      setPdfDoc(doc);
      setNumPages(doc.numPages);
      setCurrentPage(1);
      setMetadata(docMeta);
    } catch (err) {
      setPdfDoc(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open PDF file.');
    } finally {
      setIsLoadingDoc(false);
    }
  }, []);

  useEffect(() => {
    if (initialFile) {
      initialFile
        .arrayBuffer()
        .then((buf) => void loadBytesIntoEditor(new Uint8Array(buf), initialFile.name))
        .catch(() => setErrorMsg('Could not read the selected PDF file.'));
    }
  }, [initialFile, loadBytesIntoEditor]);

  // Render active page + inspect page composition (searchable vs scanned vs corrupt encoding vs hybrid)
  useEffect(() => {
    let cancelled = false;
    if (!pdfDoc || !canvasRef.current) return;

    const renderPage = async () => {
      try {
        const dims = await renderPdfPageToCanvas(pdfDoc, currentPage, canvasRef.current!, zoom);
        if (cancelled) return;
        setPageDims(dims);

        if (!blocksByPage[currentPage] || !pageAnalysisByPage[currentPage]) {
          const { analysis, blocks } = await extractPageCompositionAndText(pdfDoc, currentPage);
          if (cancelled) return;
          setPageAnalysisByPage((prev) => ({ ...prev, [currentPage]: analysis }));
          setBlocksByPage((prev) => (prev[currentPage] ? prev : { ...prev, [currentPage]: blocks }));
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to render PDF page.');
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, zoom, blocksByPage, pageAnalysisByPage]);

  // Refresh crop preview whenever activeBlockId or zoom changes
  useEffect(() => {
    if (!activeBlockId || !canvasRef.current) {
      setActiveCropDataUrl(null);
      return;
    }
    const blk = (blocksByPage[currentPage] ?? []).find((b) => b.id === activeBlockId);
    if (!blk) return;
    const vx = blk.vx ?? blk.x;
    const vy = blk.vy ?? Math.max(0, pageDims.pdfHeight - blk.y - blk.fontSize);
    const vw = blk.vWidth ?? blk.width;
    const vh = blk.vHeight ?? Math.max(blk.height, blk.fontSize * 1.25);
    const crop = captureViewportCropDataUrl(canvasRef.current, vx, vy, vw, vh, zoom);
    setActiveCropDataUrl(crop);
  }, [activeBlockId, blocksByPage, currentPage, pageDims.pdfHeight, zoom]);

  // Focus inline input when clicking an existing text block
  useEffect(() => {
    if (activeBlockId && inlineInputRef.current) {
      inlineInputRef.current.focus();
    }
  }, [activeBlockId]);

  const currentBlocks = blocksByPage[currentPage] ?? [];
  const currentAnalysis = pageAnalysisByPage[currentPage] ?? null;
  const currentAdditions = additions.filter((a) => a.pageNumber === currentPage);
  const pendingEditCount = Object.values(editsByBlockId).filter(
    (e) => e.newText !== e.originalText
  ).length;
  const pendingAddCount = additions.filter((a) => a.text.trim().length > 0).length;

  const buildDefaultEditForBlock = useCallback(
    (block: EditableTextBlock, overrideNewText?: string): ExistingTextEdit => {
      const targetText = overrideNewText ?? block.originalText;
      const isUrdu = block.dir === 'rtl' || containsUrduOrArabic(targetText);
      const resolvedFontFamily: EditorFontFamily = isUrdu
        ? block.fontFamilyHint &&
          (block.fontFamilyHint === 'noto-nastaliq-urdu' ||
            block.fontFamilyHint === 'noto-naskh-arabic' ||
            block.fontFamilyHint === 'jameel-noori-nastaleeq')
          ? block.fontFamilyHint
          : settings.urduFont
        : block.fontFamilyHint ?? 'helvetica';

      const exactSize = Math.max(6, Number(block.fontSize.toFixed(1)));
      const resolvedColor = block.colorHex ?? '#0f172a';
      const resolvedBold = Boolean(block.bold);

      return {
        blockId: block.id,
        pageNumber: block.pageNumber,
        originalText: block.originalText,
        newText: targetText,
        x: block.x,
        y: block.y,
        width: block.width,
        height: block.height,
        fontSize: exactSize,
        fontFamily: resolvedFontFamily,
        alignment: isUrdu ? 'right' : 'left',
        direction: isUrdu ? 'rtl' : 'ltr',
        colorHex: resolvedColor,
        bold: resolvedBold,
        isOcr: block.isOcr,
        verifiedOcr: !block.lowConfidence,
      };
    },
    [settings.urduFont]
  );

  const hasEditChangedFromOriginal = (edit: ExistingTextEdit, block?: EditableTextBlock): boolean => {
    if (edit.newText !== edit.originalText) return true;
    if (!block) return false;
    const baseline = buildDefaultEditForBlock(block);
    return (
      Math.abs(edit.fontSize - baseline.fontSize) > 0.2 ||
      edit.fontFamily !== baseline.fontFamily ||
      Boolean(edit.bold) !== Boolean(baseline.bold) ||
      edit.colorHex.toLowerCase() !== baseline.colorHex.toLowerCase()
    );
  };

  const handleSelectExistingBlock = (
    block: EditableTextBlock,
    clickedViewportPt?: { vx: number; vy: number }
  ) => {
    if (mode !== 'edit-existing') return;
    setActiveAddId(null);
    setActiveBlockId(block.id);
    setHighlightedBlockId(block.id);

    const existing = editsByBlockId[block.id];
    const resolved = existing ?? buildDefaultEditForBlock(block);
    setActiveDraftEdit(resolved);

    // Detect exact clicked word if multi-word line was clicked at a canvas point
    const matchedWord =
      clickedViewportPt && block.words && block.words.length > 1
        ? findWordSpanAtViewportPoint(block, clickedViewportPt.vx, clickedViewportPt.vy)
        : null;
    if (matchedWord && !existing) {
      setSelectedWordSpan(matchedWord);
      setEditScope('word');
      setWordDraftValue(matchedWord.text);
    } else {
      setSelectedWordSpan(matchedWord);
      setEditScope('line');
      setWordDraftValue(matchedWord?.text ?? '');
    }

    setFontSize(resolved.fontSize);
    setFontFamily(resolved.fontFamily);
    setBold(Boolean(resolved.bold));
    setAlignment(resolved.alignment);
    setDirection(resolved.direction);
    setColorHex(resolved.colorHex);
  };

  const updateActiveEdit = (patch: Partial<ExistingTextEdit>) => {
    if (!activeBlockId) return;
    const block = currentBlocks.find((b) => b.id === activeBlockId);
    const base = activeDraftEdit?.blockId === activeBlockId
      ? activeDraftEdit
      : editsByBlockId[activeBlockId] ?? (block ? buildDefaultEditForBlock(block) : null);
    if (!base) return;

    const updated: ExistingTextEdit = { ...base, ...patch };
    if (patch.newText !== undefined && patch.newText !== updated.originalText) {
      updated.verifiedOcr = true;
      setVerifiedLowConfIds((prev) => ({ ...prev, [activeBlockId]: true }));
    }

    if (patch.newText !== undefined && containsUrduOrArabic(patch.newText)) {
      if (
        updated.fontFamily === 'helvetica' ||
        updated.fontFamily === 'times' ||
        updated.fontFamily === 'courier'
      ) {
        updated.fontFamily = settings.urduFont;
        updated.direction = 'rtl';
        updated.alignment = 'right';
        setFontFamily(settings.urduFont);
        setDirection('rtl');
        setAlignment('right');
      }
    }

    setActiveDraftEdit(updated);
    if (hasEditChangedFromOriginal(updated, block)) {
      setEditsByBlockId((prev) => ({ ...prev, [activeBlockId]: updated }));
    } else {
      setEditsByBlockId((prev) => {
        if (!prev[activeBlockId]) return prev;
        const copy = { ...prev };
        delete copy[activeBlockId];
        return copy;
      });
    }
  };

  const handleDeleteActiveExistingText = () => {
    if (!activeBlockId) return;
    updateActiveEdit({ newText: '', verifiedOcr: true });
    setActiveBlockId(null);
    setActiveDraftEdit(null);
    setSelectedWordSpan(null);
  };

  const handleRevertBlockEdit = (blockId: string) => {
    setEditsByBlockId((prev) => {
      const copy = { ...prev };
      delete copy[blockId];
      return copy;
    });
    if (activeBlockId === blockId) {
      setActiveBlockId(null);
      setActiveDraftEdit(null);
      setSelectedWordSpan(null);
    }
  };

  const handleCanvasClickForNewText = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'add-text') {
      if (activeBlockId) {
        setActiveBlockId(null);
        setActiveDraftEdit(null);
        setSelectedWordSpan(null);
      }
      setHighlightedBlockId(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const pdfX = clickX / zoom;
    const pdfY = pageDims.pdfHeight - clickY / zoom;

    const newId = `add-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newEl: AddedTextElement = {
      id: newId,
      pageNumber: currentPage,
      text: '',
      x: Math.max(12, Math.min(pageDims.pdfWidth - 40, pdfX)),
      y: Math.max(20, Math.min(pageDims.pdfHeight - 20, pdfY)),
      fontSize,
      fontFamily,
      alignment,
      direction,
      colorHex,
      bold,
    };

    setAdditions((prev) => [...prev, newEl]);
    setActiveAddId(newId);
    setActiveBlockId(null);
  };

  const updateActiveAddition = (patch: Partial<AddedTextElement>) => {
    if (!activeAddId) return;
    setAdditions((prev) =>
      prev.map((item) => {
        if (item.id !== activeAddId) return item;
        const next = { ...item, ...patch };
        if (patch.text !== undefined && containsUrduOrArabic(patch.text)) {
          if (
            next.fontFamily === 'helvetica' ||
            next.fontFamily === 'times' ||
            next.fontFamily === 'courier'
          ) {
            next.fontFamily = settings.urduFont;
            next.direction = 'rtl';
            next.alignment = 'right';
            setFontFamily(settings.urduFont);
            setDirection('rtl');
            setAlignment('right');
          }
        }
        return next;
      })
    );
  };

  const handleToolbarStyleChange = (patch: {
    fontSize?: number;
    fontFamily?: EditorFontFamily;
    alignment?: TextAlignment;
    direction?: 'auto' | 'rtl' | 'ltr';
    colorHex?: string;
    bold?: boolean;
  }) => {
    if (patch.fontSize !== undefined) setFontSize(patch.fontSize);
    if (patch.fontFamily !== undefined) setFontFamily(patch.fontFamily);
    if (patch.alignment !== undefined) setAlignment(patch.alignment);
    if (patch.direction !== undefined) setDirection(patch.direction);
    if (patch.colorHex !== undefined) setColorHex(patch.colorHex);
    if (patch.bold !== undefined) setBold(patch.bold);

    if (activeBlockId) {
      updateActiveEdit(patch);
    } else if (activeAddId) {
      updateActiveAddition(patch);
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setErrorMsg('Clipboard access was blocked by the browser.');
    }
  };

  const ensureAllPagesExtracted = async (): Promise<Record<number, EditableTextBlock[]>> => {
    if (!pdfDoc) return blocksByPage;
    const next = { ...blocksByPage };
    const nextAnalyses = { ...pageAnalysisByPage };
    let changed = false;
    let analysesChanged = false;
    for (let p = 1; p <= numPages; p++) {
      if (!next[p] || !nextAnalyses[p]) {
        const res = await extractPageCompositionAndText(pdfDoc, p);
        if (!next[p]) {
          next[p] = res.blocks;
          changed = true;
        }
        if (!nextAnalyses[p]) {
          nextAnalyses[p] = res.analysis;
          analysesChanged = true;
        }
      }
    }
    if (changed) setBlocksByPage(next);
    if (analysesChanged) setPageAnalysisByPage(nextAnalyses);
    return next;
  };

  const computeFindMatches = (
    map: Record<number, EditableTextBlock[]>,
    query: string,
    caseSensitive: boolean
  ): EditableTextBlock[] => {
    if (!query) return [];
    const needle = caseSensitive ? query : query.toLowerCase();
    const hits: EditableTextBlock[] = [];
    for (let p = 1; p <= Math.max(numPages, 1); p++) {
      for (const blk of map[p] ?? []) {
        const text = editsByBlockId[blk.id]?.newText ?? blk.originalText;
        const hay = caseSensitive ? text : text.toLowerCase();
        if (hay.includes(needle)) hits.push(blk);
      }
    }
    return hits;
  };

  const findMatches = computeFindMatches(blocksByPage, findQuery, matchCase);

  const handleFindNext = async () => {
    if (!findQuery) return;
    try {
      const allMap = await ensureAllPagesExtracted();
      const matches = computeFindMatches(allMap, findQuery, matchCase);
      if (matches.length === 0) {
        setErrorMsg(`No matches found for "${findQuery}".`);
        return;
      }
      setErrorMsg(null);
      const nextIdx = findMatchIdx % matches.length;
      const target = matches[nextIdx];
      setFindMatchIdx((nextIdx + 1) % matches.length);
      setMode('edit-existing');
      if (target.pageNumber !== currentPage) {
        setCurrentPage(target.pageNumber);
      }
      handleSelectExistingBlock(target);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to search across PDF pages.');
    }
  };

  const handleReplaceCurrent = () => {
    if (!findQuery) return;
    const target =
      (activeBlockId && currentBlocks.find((b) => b.id === activeBlockId)) ||
      findMatches[0];
    if (!target) {
      setErrorMsg(`No match selected to replace "${findQuery}".`);
      return;
    }
    const existing = editsByBlockId[target.id] ?? buildDefaultEditForBlock(target);
    const { text: updatedText, count } = replaceAllOccurrences(
      existing.newText,
      findQuery,
      replaceValue,
      matchCase
    );
    if (count === 0) return;
    const nextEdit: ExistingTextEdit = { ...existing, newText: updatedText, verifiedOcr: true };
    setEditsByBlockId((prev) => ({
      ...prev,
      [target.id]: nextEdit,
    }));
    if (activeBlockId === target.id) {
      setActiveDraftEdit(nextEdit);
    }
    setSuccessMsg(`Replaced "${findQuery}" on Page ${target.pageNumber} preserving original formatting.`);
  };

  const handleReplaceAll = async () => {
    if (!findQuery) return;
    setErrorMsg(null);
    try {
      const allMap = await ensureAllPagesExtracted();
      const matches = computeFindMatches(allMap, findQuery, matchCase);
      if (matches.length === 0) {
        setErrorMsg(`No occurrences of "${findQuery}" were found in this PDF.`);
        return;
      }

      let totalReplacements = 0;
      const updates: Record<string, ExistingTextEdit> = {};
      for (const blk of matches) {
        const existing = editsByBlockId[blk.id] ?? buildDefaultEditForBlock(blk);
        const { text: updatedText, count } = replaceAllOccurrences(
          existing.newText,
          findQuery,
          replaceValue,
          matchCase
        );
        if (count > 0) {
          updates[blk.id] = { ...existing, newText: updatedText, verifiedOcr: true };
          totalReplacements += count;
        }
      }

      if (totalReplacements > 0) {
        setEditsByBlockId((prev) => ({ ...prev, ...updates }));
        setSuccessMsg(
          `Prepared ${totalReplacements} replacement(s) across ${Object.keys(updates).length} line(s) while preserving original styles. Click "Save Changes" to write into the PDF.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to search and replace across pages.');
    }
  };

  const handleRunOcr = async () => {
    if (!pdfDoc) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setOcrProgress(1);
    try {
      const { canvas: ocrCanvas, pdfWidth, pdfHeight, viewportToPdfPoint } =
        await renderPageForHighDpiOcr(pdfDoc, currentPage);
      const ocrBlocks = await runOcrOnCanvas(
        ocrCanvas,
        currentPage,
        pdfWidth,
        pdfHeight,
        ocrLanguage,
        (pct) => setOcrProgress(pct),
        undefined,
        viewportToPdfPoint
      );

      const analysis = pageAnalysisByPage[currentPage];
      const existingNative = (blocksByPage[currentPage] ?? []).filter((b) => !b.isOcr);

      let nextBlocks: EditableTextBlock[];
      if (existingNative.length > 0 && analysis?.kind !== 'embedded-fonts-corrupt') {
        // Hybrid or searchable page: preserve all valid native text blocks and append only non-overlapping OCR regions
        nextBlocks = mergeNativeAndOcrBlocks(existingNative, ocrBlocks, pdfHeight);
      } else {
        nextBlocks = ocrBlocks;
      }

      setBlocksByPage((prev) => ({
        ...prev,
        [currentPage]: nextBlocks,
      }));
      setActiveBlockId(null);
      setActiveDraftEdit(null);
      setSelectedWordSpan(null);

      const lowCount = nextBlocks.filter((b) => b.lowConfidence).length;
      if (nextBlocks.length === 0) {
        setErrorMsg('OCR completed, but no readable English or Urdu text was detected on this page.');
      } else if (existingNative.length > 0 && analysis?.kind !== 'embedded-fonts-corrupt') {
        const addedOcrCount = nextBlocks.filter((b) => b.isOcr).length;
        setSuccessMsg(
          `Preserved ${existingNative.length} native text line(s) and added ${addedOcrCount} OCR region(s) from embedded images on Page ${currentPage}.${lowCount > 0 ? ` ${lowCount} line(s) have low confidence—please review crop preview before editing.` : ''}`
        );
      } else {
        setSuccessMsg(
          `OCR (${ocrLanguage}) recognized ${ocrBlocks.length} block(s) on Page ${currentPage}.${lowCount > 0 ? ` ${lowCount} low-confidence block(s) flagged for review before saving.` : ''}`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OCR processing failed.');
    } finally {
      setOcrProgress(null);
    }
  };

  const handleReOcrSelectedRegion = async () => {
    if (!pdfDoc || !activeBlockId) return;
    const block = currentBlocks.find((b) => b.id === activeBlockId);
    if (!block) return;

    const vx = block.vx ?? block.x;
    const vy = block.vy ?? Math.max(0, pageDims.pdfHeight - block.y - block.fontSize);
    const vWidth = block.vWidth ?? block.width;
    const vHeight = block.vHeight ?? Math.max(block.height, block.fontSize * 1.25);

    setIsReOcrSelection(true);
    setErrorMsg(null);
    try {
      const { text, confidence } = await runOcrOnPageRegion(
        pdfDoc,
        currentPage,
        { vx, vy, vWidth, vHeight },
        ocrLanguage
      );
      if (!text) {
        setErrorMsg('Selection OCR could not recognize clear text. Try switching OCR language or editing manually from the crop preview.');
        return;
      }
      updateActiveEdit({
        newText: text,
        verifiedOcr: confidence >= 72,
      });
      if (confidence >= 72) {
        setVerifiedLowConfIds((prev) => ({ ...prev, [block.id]: true }));
      }
      setSuccessMsg(`Re-recognized selection (${confidence}% confidence): "${text}"`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to re-run OCR on selection.');
    } finally {
      setIsReOcrSelection(false);
    }
  };

  const handleSaveChanges = async () => {
    if (!pdfBytes) return;

    const effectiveEdits = Object.values(editsByBlockId).filter((e) => {
      const blk = blocksByPage[e.pageNumber]?.find((b) => b.id === e.blockId);
      return hasEditChangedFromOriginal(e, blk);
    });
    const effectiveAdds = additions.filter((a) => a.text.trim().length > 0);

    if (effectiveEdits.length === 0 && effectiveAdds.length === 0) {
      setErrorMsg('No text changes to save yet. Click existing text to edit it, or switch to Add New Text.');
      return;
    }

    // Prevent saving unverified low-confidence OCR blocks (e.g. if only style was tweaked on bad OCR text)
    const unverifiedLowConf = effectiveEdits.find((e) => {
      const blk = blocksByPage[e.pageNumber]?.find((b) => b.id === e.blockId);
      return (
        blk?.lowConfidence &&
        e.newText === e.originalText &&
        !e.verifiedOcr &&
        !verifiedLowConfIds[e.blockId]
      );
    });
    if (unverifiedLowConf) {
      setErrorMsg(
        `Low-confidence OCR text ("${unverifiedLowConf.originalText}") must be reviewed or edited against the original image preview before saving to the PDF.`
      );
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const formData = new FormData();
      const blobCopy = new Uint8Array(pdfBytes.byteLength);
      blobCopy.set(pdfBytes);
      formData.append('file', new Blob([blobCopy.buffer], { type: 'application/pdf' }), fileName);
      formData.append('edits', JSON.stringify(effectiveEdits));
      formData.append('additions', JSON.stringify(effectiveAdds));
      if (settings.customNastaleeqFontBase64) {
        formData.append('customNastaleeqFontBase64', settings.customNastaleeqFontBase64);
      }

      const response = await fetch('/api/edit-pdf', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to save PDF edits.');
      }

      const diagHeader = response.headers.get('X-Sanvix-Diagnostics');
      let parsedDiagnostics: EditDiagnostic[] = [];
      if (diagHeader) {
        try {
          parsedDiagnostics = JSON.parse(decodeURIComponent(diagHeader));
        } catch {
          // ignore malformed diagnostics header
        }
      }

      const outArr = new Uint8Array(await response.arrayBuffer());
      await loadBytesIntoEditor(outArr, fileName);
      setSavedPdfBytes(outArr);
      setDiagnostics(parsedDiagnostics);
      setSuccessMsg(
        `Saved ${effectiveEdits.length} inline edit(s) and ${effectiveAdds.length} added text element(s) into the PDF.`
      );
      onFileProcessed(fileName, outArr.length, numPages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save PDF edits.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadPdf = () => {
    const bytesToDownload = savedPdfBytes ?? pdfBytes;
    if (!bytesToDownload) return;
    const outName = fileName.replace(/\.pdf$/i, '') + '-edited.pdf';
    downloadBytes(bytesToDownload, outName, 'application/pdf');
  };

  const handleLoadSample = async () => {
    try {
      const sample = await createSampleEnglishPdf();
      await loadBytesIntoEditor(sample.bytes, sample.name);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load sample PDF.');
    }
  };

  return (
    <ToolLayout
      toolId="edit-pdf"
      title="Edit PDF"
      description="Click directly on existing text to edit or delete in-place, or switch to Add New Text for English and Urdu Nastaleeq."
      onBack={onBack}
      actions={
        pdfBytes && (
          <>
            <button
              type="button"
              onClick={() => {
                const active = pdfDocRef.current;
                pdfDocRef.current = null;
                if (active) {
                  void active.cleanup().catch(() => undefined);
                }
                setPdfBytes(null);
                setPdfDoc(null);
                setFileName('');
                setEditsByBlockId({});
                setAdditions([]);
                setBlocksByPage({});
                setPageAnalysisByPage({});
                setSavedPdfBytes(null);
                setMetadata(null);
                setDiagnostics([]);
                setActiveBlockId(null);
                setActiveDraftEdit(null);
                setSelectedWordSpan(null);
                setHighlightedBlockId(null);
                setVerifiedLowConfIds({});
                setActiveAddId(null);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              <span>Open Another PDF</span>
            </button>
            <button
              type="button"
              onClick={handleSaveChanges}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>Save Changes</span>
            </button>
            <ShareOutputButton
              payload={{
                filename: fileName.replace(/\.pdf$/i, '') + '-edited.pdf',
                mimeType: 'application/pdf',
                bytes: savedPdfBytes ?? pdfBytes,
                sourceLabel: 'Edit PDF',
              }}
            />
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
          </>
        )
      }
    >
      {!pdfBytes ? (
        <div className="max-w-2xl mx-auto py-4 space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            title="Upload a PDF to edit text directly"
            subtitle="Edit existing sentences in place, delete lines, add Urdu Nastaleeq text, or run OCR on scanned pages."
            buttonLabel="Select PDF File"
            sampleActionLabel="Try with Sample PDF"
            onLoadSample={handleLoadSample}
            onFilesSelected={(files) => {
              const f = files[0];
              if (f) {
                f.arrayBuffer()
                  .then((b) => void loadBytesIntoEditor(new Uint8Array(b), f.name))
                  .catch(() => setErrorMsg('Could not read the selected PDF file.'));
              }
            }}
          />
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Primary Editor Toolbar */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-3">
            {/* Explicit Mode Switcher: Edit Existing Text vs Add New Text */}
            <div className="flex items-center gap-2 flex-wrap">
              <div
                role="group"
                aria-label="Editor Mode"
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMode('edit-existing');
                    setActiveAddId(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'edit-existing'
                      ? 'bg-white text-rose-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MousePointerClick className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edit Existing Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('add-text');
                    setActiveBlockId(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'add-text'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add New Text</span>
                </button>
              </div>

              <div className="h-6 w-px bg-slate-200 hidden sm:block" />

              {/* Font Family */}
              <label className="sr-only" htmlFor="editor-font-family">
                Font Family
              </label>
              <select
                id="editor-font-family"
                value={fontFamily}
                onChange={(e) =>
                  handleToolbarStyleChange({ fontFamily: e.target.value as EditorFontFamily })
                }
                className="text-xs font-medium bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800"
              >
                <option value="helvetica">Sans (Helvetica / Unicode)</option>
                <option value="times">Serif (Times)</option>
                <option value="courier">Monospace (Courier)</option>
                <option value="jameel-noori-nastaleeq">Jameel Noori Nastaleeq (Urdu)</option>
                <option value="noto-nastaliq-urdu">Noto Nastaliq Urdu</option>
                <option value="noto-naskh-arabic">Noto Naskh Arabic</option>
              </select>

              {/* Font Size (dynamically includes fractional/custom extracted PDF sizes) */}
              <label className="sr-only" htmlFor="editor-font-size">
                Font Size
              </label>
              <select
                id="editor-font-size"
                value={fontSize}
                onChange={(e) => handleToolbarStyleChange({ fontSize: Number(e.target.value) })}
                className="font-mono-tabular text-xs font-medium bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-slate-800"
              >
                {Array.from(
                  new Set([9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, fontSize])
                )
                  .sort((a, b) => a - b)
                  .map((sz) => (
                    <option key={sz} value={sz}>
                      {sz} pt
                    </option>
                  ))}
              </select>

              {/* Bold Toggle */}
              <button
                type="button"
                aria-label="Toggle Bold"
                aria-pressed={bold}
                onClick={() => handleToolbarStyleChange({ bold: !bold })}
                className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
                  bold
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Bold className="w-3.5 h-3.5" />
              </button>

              {/* Alignment */}
              <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  aria-label="Align Left"
                  onClick={() => handleToolbarStyleChange({ alignment: 'left' })}
                  className={`p-1.5 cursor-pointer ${
                    alignment === 'left' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Align Center"
                  onClick={() => handleToolbarStyleChange({ alignment: 'center' })}
                  className={`p-1.5 cursor-pointer ${
                    alignment === 'center' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <AlignCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Align Right"
                  onClick={() => handleToolbarStyleChange({ alignment: 'right' })}
                  className={`p-1.5 cursor-pointer ${
                    alignment === 'right' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <AlignRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Text Direction */}
              <label className="sr-only" htmlFor="editor-text-dir">
                Text Direction
              </label>
              <select
                id="editor-text-dir"
                value={direction}
                onChange={(e) =>
                  handleToolbarStyleChange({
                    direction: e.target.value as 'auto' | 'rtl' | 'ltr',
                  })
                }
                className="text-xs font-medium bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-slate-800"
              >
                <option value="auto">Dir: Auto</option>
                <option value="rtl">RTL (Urdu)</option>
                <option value="ltr">LTR (English)</option>
              </select>

              {/* Color */}
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 px-1">
                <span className="sr-only">Text Color</span>
                <input
                  type="color"
                  aria-label="Text Color"
                  value={colorHex}
                  onChange={(e) => handleToolbarStyleChange({ colorHex: e.target.value })}
                  className="w-6 h-6 rounded border border-slate-200 cursor-pointer"
                />
              </label>

              <div className="h-6 w-px bg-slate-200 hidden sm:block" />

              <button
                type="button"
                aria-pressed={showFindReplace}
                onClick={() => setShowFindReplace((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
                  showFindReplace
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Replace className="w-3.5 h-3.5" />
                <span>Find &amp; Replace</span>
              </button>

              <button
                type="button"
                aria-pressed={showMetadataPanel}
                onClick={() => setShowMetadataPanel((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
                  showMetadataPanel
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Document Info</span>
              </button>
            </div>

            {/* Page Navigation & Zoom */}
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  aria-label="Previous Page"
                  disabled={currentPage <= 1}
                  onClick={() => {
                    setActiveBlockId(null);
                    setActiveAddId(null);
                    setCurrentPage((p) => Math.max(1, p - 1));
                  }}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-mono-tabular text-xs font-medium text-slate-700 px-1.5">
                  Page {currentPage} / {numPages || 1}
                </span>
                <button
                  type="button"
                  aria-label="Next Page"
                  disabled={currentPage >= numPages}
                  onClick={() => {
                    setActiveBlockId(null);
                    setActiveAddId(null);
                    setCurrentPage((p) => Math.min(numPages, p + 1));
                  }}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  aria-label="Zoom Out"
                  onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.2).toFixed(2))))}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="font-mono-tabular text-xs font-medium text-slate-700 w-11 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom In"
                  onClick={() => setZoom((z) => Math.min(2, Number((z + 0.2).toFixed(2))))}
                  className="p-1 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Find & Replace Bar */}
          {showFindReplace && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[170px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Find text in PDF"
                  placeholder="Find text…"
                  value={findQuery}
                  onChange={(e) => {
                    setFindQuery(e.target.value);
                    setFindMatchIdx(0);
                  }}
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
                />
              </div>
              <input
                type="text"
                aria-label="Replace with text"
                placeholder="Replace with…"
                value={replaceValue}
                onChange={(e) => setReplaceValue(e.target.value)}
                className="flex-1 min-w-[170px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer px-1">
                <input
                  type="checkbox"
                  checked={matchCase}
                  onChange={(e) => setMatchCase(e.target.checked)}
                  className="accent-rose-700"
                />
                <span>Match case</span>
              </label>
              {findQuery.trim() && (
                <span className="font-mono-tabular text-[11px] text-slate-500 px-1">
                  {findMatches.length} match{findMatches.length === 1 ? '' : 'es'}
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleFindNext()}
                disabled={!findQuery}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-xs font-medium text-slate-800 cursor-pointer"
              >
                Find Next
              </button>
              <button
                type="button"
                onClick={handleReplaceCurrent}
                disabled={!findQuery}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-xs font-medium text-slate-800 cursor-pointer"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={() => void handleReplaceAll()}
                disabled={!findQuery}
                className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
              >
                Replace All
              </button>
              <button
                type="button"
                aria-label="Close Find and Replace"
                onClick={() => setShowFindReplace(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* PDF Document Metadata Panel */}
          {showMetadataPanel && metadata && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  PDF Document Metadata
                </h2>
                <button
                  type="button"
                  aria-label="Close Document Info"
                  onClick={() => setShowMetadataPanel(false)}
                  className="p-1 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">Title</dt>
                  <dd className="font-semibold text-slate-900 mt-0.5 truncate" title={metadata.title || 'Not specified'}>
                    {metadata.title || 'Not specified'}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">Author</dt>
                  <dd className="font-semibold text-slate-900 mt-0.5 truncate" title={metadata.author || 'Not specified'}>
                    {metadata.author || 'Not specified'}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">Created Date</dt>
                  <dd className="font-mono-tabular font-medium text-slate-900 mt-0.5 truncate">
                    {metadata.creationDate || 'Not specified'}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">Modified Date</dt>
                  <dd className="font-mono-tabular font-medium text-slate-900 mt-0.5 truncate">
                    {metadata.modificationDate || 'Not specified'}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">Creator App</dt>
                  <dd className="font-medium text-slate-900 mt-0.5 truncate">
                    {metadata.creator || 'Not specified'}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">PDF Producer</dt>
                  <dd className="font-medium text-slate-900 mt-0.5 truncate">
                    {metadata.producer || 'Not specified'}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">PDF Version</dt>
                  <dd className="font-mono-tabular font-medium text-slate-900 mt-0.5">
                    {metadata.pdfFormatVersion || '1.7'}
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">Total Pages</dt>
                  <dd className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                    {metadata.pageCount}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {/* Mode Guidance & Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 px-1">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              {mode === 'edit-existing' ? (
                <span>
                  <strong>Edit Existing Text mode:</strong> Click directly on any word or line on the page to edit or delete it in place.
                </span>
              ) : (
                <span>
                  <strong>Add New Text mode:</strong> Click anywhere on the PDF page to insert new English or Urdu Nastaleeq text.
                </span>
              )}
            </div>

            <div className="font-mono-tabular flex items-center gap-3 text-slate-700">
              <span>{fileName}</span>
              <span aria-hidden="true">·</span>
              <span>{formatFileSize(pdfBytes.length)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {pendingEditCount} edit(s), {pendingAddCount} added
              </span>
            </div>
          </div>

          {/* Smart Page Classification Banner (Scanned / Corrupt Embedded Fonts / Hybrid) */}
          {!isLoadingDoc &&
            currentAnalysis &&
            (currentAnalysis.kind === 'scanned-image' ||
              currentAnalysis.kind === 'embedded-fonts-corrupt' ||
              currentAnalysis.kind === 'hybrid') && (
              <div
                className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                  currentAnalysis.kind === 'hybrid'
                    ? 'border-sky-200 bg-sky-50'
                    : 'border-amber-200 bg-amber-50'
                }`}
              >
                <div className="flex items-start gap-2.5 text-sm">
                  {currentAnalysis.kind === 'embedded-fonts-corrupt' ? (
                    <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <ScanText
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        currentAnalysis.kind === 'hybrid' ? 'text-sky-700' : 'text-amber-700'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <p
                      className={`font-semibold ${
                        currentAnalysis.kind === 'hybrid' ? 'text-sky-950' : 'text-amber-950'
                      }`}
                    >
                      {currentAnalysis.kind === 'embedded-fonts-corrupt'
                        ? 'Custom / Unmapped Font Encoding Detected'
                        : currentAnalysis.kind === 'hybrid'
                        ? 'Hybrid PDF Page (Native Text + Embedded Image)'
                        : 'Scanned Image Page Detected'}
                    </p>
                    <p
                      className={`text-xs mt-0.5 ${
                        currentAnalysis.kind === 'hybrid' ? 'text-sky-800' : 'text-amber-800'
                      }`}
                    >
                      {currentAnalysis.summary}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label htmlFor="banner-ocr-lang" className="sr-only">
                    OCR Language
                  </label>
                  <select
                    id="banner-ocr-lang"
                    value={ocrLanguage}
                    onChange={(e) => setOcrLanguage(e.target.value as OcrLanguageOption)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  >
                    <option value="eng+urd">Urdu + English</option>
                    <option value="urd">Urdu / Nastaleeq</option>
                    <option value="eng">English Only</option>
                  </select>
                  <button
                    type="button"
                    disabled={ocrProgress !== null}
                    onClick={handleRunOcr}
                    className={`px-3.5 py-2 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                      currentAnalysis.kind === 'hybrid'
                        ? 'bg-sky-700 hover:bg-sky-800'
                        : 'bg-amber-700 hover:bg-amber-800'
                    }`}
                  >
                    {ocrProgress !== null
                      ? `Running OCR (${ocrProgress}%)...`
                      : currentAnalysis.kind === 'hybrid'
                      ? 'Scan Embedded Images (OCR)'
                      : 'Run High-DPI OCR'}
                  </button>
                </div>
              </div>
            )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 space-y-2 text-sm text-emerald-900">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
              {diagnostics.length > 0 && (
                <ul className="text-xs text-emerald-800 space-y-1 pl-6 list-disc">
                  {diagnostics.map((d, idx) => (
                    <li key={`${d.blockId}-${idx}`}>{d.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Main Interactive Page Canvas + Inline Editing Layer */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-6 items-start">
            <div className="rounded-xl border border-slate-200 bg-slate-100 p-4 sm:p-6 overflow-auto flex justify-center">
              <div
                data-testid="pdf-editor-stage"
                onClick={handleCanvasClickForNewText}
                style={{
                  width: pageDims.width ? `${Math.floor(pageDims.width)}px` : 'auto',
                  height: pageDims.height ? `${Math.floor(pageDims.height)}px` : 'auto',
                }}
                className={`relative bg-white shadow-sm select-none ${
                  mode === 'add-text' ? 'cursor-crosshair' : 'cursor-default'
                }`}
              >
                <canvas ref={canvasRef} className="block" />

                {/* Existing Text Selectable / Inline-Editable Layer */}
                {currentBlocks.map((block) => {
                  const isActive = activeBlockId === block.id;
                  const savedEdit = editsByBlockId[block.id];
                  const edit =
                    isActive && activeDraftEdit?.blockId === block.id
                      ? activeDraftEdit
                      : savedEdit;
                  const isModified = Boolean(
                    savedEdit && hasEditChangedFromOriginal(savedEdit, block)
                  );
                  const isDeleted = Boolean(savedEdit && savedEdit.newText === '');
                  const isHighlighted = highlightedBlockId === block.id && !isActive;

                  const baseVx = block.vx ?? block.x;
                  const baseVy =
                    block.vy ?? Math.max(0, pageDims.pdfHeight - block.y - block.fontSize * 0.92);
                  const baseVw = block.vWidth ?? block.width;
                  const baseVh = block.vHeight ?? Math.max(block.height, block.fontSize * 1.2);

                  const left = baseVx * zoom;
                  const top = baseVy * zoom;
                  const width = Math.max(baseVw * zoom + 4, 22);
                  const height = Math.max(baseVh * zoom + 2, block.fontSize * zoom * 1.15);

                  const displayValue = edit ? edit.newText : block.originalText;
                  const effectiveDir =
                    edit?.direction && edit.direction !== 'auto'
                      ? edit.direction
                      : detectTextDirection(displayValue || block.originalText);

                  const effectiveFontSize = (edit?.fontSize ?? block.fontSize) * zoom;
                  const effectiveBold = edit?.bold ?? block.bold;
                  const isFindHit =
                    findQuery.trim().length > 0 &&
                    (matchCase
                      ? displayValue.includes(findQuery)
                      : displayValue.toLowerCase().includes(findQuery.toLowerCase()));

                  return (
                    <div
                      key={block.id}
                      ref={(el) => {
                        blockRefs.current[block.id] = el;
                      }}
                      data-block-id={block.id}
                      style={{
                        left: `${left}px`,
                        top: `${top}px`,
                        minWidth: `${width}px`,
                        minHeight: `${height}px`,
                      }}
                      onClick={(e) => {
                        if (mode !== 'edit-existing') return;
                        e.stopPropagation();
                        const stageEl = e.currentTarget.parentElement;
                        const stageRect = stageEl?.getBoundingClientRect();
                        const clickedPt = stageRect
                          ? {
                              vx: (e.clientX - stageRect.left) / zoom,
                              vy: (e.clientY - stageRect.top) / zoom,
                            }
                          : undefined;
                        handleSelectExistingBlock(block, clickedPt);
                      }}
                      className={`absolute transition-colors ${
                        mode === 'edit-existing' ? 'cursor-text' : 'pointer-events-none'
                      } ${
                        isActive
                          ? 'z-20 ring-2 ring-rose-600 bg-white'
                          : isModified
                          ? 'z-10 bg-white ring-1 ring-amber-500/70'
                          : isHighlighted
                          ? 'z-10 bg-sky-400/20 ring-2 ring-sky-600'
                          : isFindHit
                          ? 'z-10 bg-amber-300/35 ring-2 ring-amber-500'
                          : block.lowConfidence && !verifiedLowConfIds[block.id]
                          ? 'outline outline-1 outline-dashed outline-amber-500/70 hover:bg-amber-400/15'
                          : 'hover:bg-rose-500/10 hover:outline hover:outline-1 hover:outline-rose-500/50'
                      }`}
                    >
                      {isActive ? (
                        <input
                          ref={inlineInputRef}
                          type="text"
                          aria-label={`Edit text: ${block.originalText}`}
                          dir={effectiveDir}
                          value={displayValue}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateActiveEdit({ newText: val });
                            if (selectedWordSpan && val === block.originalText) {
                              setWordDraftValue(selectedWordSpan.text);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              handleRevertBlockEdit(block.id);
                            } else if (e.key === 'Enter') {
                              setActiveBlockId(null);
                              setActiveDraftEdit(null);
                            }
                          }}
                          style={{
                            fontSize: `${effectiveFontSize}px`,
                            fontFamily: fontCssForFamily(
                              edit?.fontFamily ?? block.fontFamilyHint ?? fontFamily
                            ),
                            fontWeight: effectiveBold ? 700 : 400,
                            color: edit?.colorHex ?? block.colorHex ?? colorHex,
                            textAlign: edit?.alignment ?? (effectiveDir === 'rtl' ? 'right' : 'left'),
                            width: `${Math.max(width + 36, displayValue.length * effectiveFontSize * 0.65)}px`,
                            lineHeight: effectiveDir === 'rtl' ? 1.7 : 1.2,
                          }}
                          className="bg-white border-0 outline-none px-0.5 py-0 m-0"
                        />
                      ) : isModified ? (
                        <span
                          dir={effectiveDir}
                          style={{
                            fontSize: `${effectiveFontSize}px`,
                            fontFamily: fontCssForFamily(
                              edit?.fontFamily ?? block.fontFamilyHint ?? fontFamily
                            ),
                            fontWeight: effectiveBold ? 700 : 400,
                            color: edit?.colorHex ?? block.colorHex ?? colorHex,
                            textAlign: edit?.alignment ?? (effectiveDir === 'rtl' ? 'right' : 'left'),
                            lineHeight: effectiveDir === 'rtl' ? 1.7 : 1.2,
                          }}
                          className={`block px-0.5 whitespace-pre ${
                            isDeleted ? 'line-through text-red-500 opacity-70 bg-white/95' : ''
                          }`}
                        >
                          {isDeleted ? block.originalText : displayValue}
                        </span>
                      ) : (
                        <span className="sr-only">{block.originalText}</span>
                      )}
                    </div>
                  );
                })}

                {/* Separate Added Text Elements Layer */}
                {currentAdditions.map((add) => {
                  const isActive = activeAddId === add.id;
                  const left = add.x * zoom;
                  const top = (pageDims.pdfHeight - add.y - add.fontSize * 0.9) * zoom;
                  const effectiveDir =
                    add.direction === 'auto' ? detectTextDirection(add.text) : add.direction;

                  return (
                    <div
                      key={add.id}
                      style={{ left: `${left}px`, top: `${top}px` }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveAddId(add.id);
                        setActiveBlockId(null);
                      }}
                      className={`absolute z-20 ${
                        isActive ? 'ring-2 ring-slate-900 bg-white/95 rounded' : 'ring-1 ring-slate-400/60 bg-white/80 rounded'
                      }`}
                    >
                      <input
                        type="text"
                        autoFocus={isActive}
                        placeholder="Type English or اردو..."
                        aria-label="Added text element"
                        dir={effectiveDir}
                        value={add.text}
                        onChange={(e) => {
                          setActiveAddId(add.id);
                          updateActiveAddition({ text: e.target.value });
                        }}
                        style={{
                          fontSize: `${add.fontSize * zoom}px`,
                          fontFamily: fontCssForFamily(add.fontFamily),
                          fontWeight: add.bold ? 700 : 400,
                          color: add.colorHex,
                          textAlign: add.alignment,
                          minWidth: '170px',
                          lineHeight: effectiveDir === 'rtl' ? 1.7 : 1.2,
                        }}
                        className="bg-transparent border-0 outline-none px-1.5 py-0.5"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Inspector Sidebar: Active Selection & Change List */}
            <aside className="rounded-xl border border-slate-200 bg-white p-4 space-y-5">
              {activeBlockId && activeDraftEdit ? (() => {
                const activeBlock = currentBlocks.find((b) => b.id === activeBlockId);
                const draft = editsByBlockId[activeBlockId] ?? activeDraftEdit;
                const hasLowConf = Boolean(activeBlock?.lowConfidence && !verifiedLowConfIds[activeBlockId]);
                const effectiveDir =
                  draft.direction === 'auto'
                    ? detectTextDirection(draft.newText || draft.originalText)
                    : draft.direction;

                return (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-semibold text-slate-900">
                        Editing Existing Text
                      </h2>
                      <div className="flex items-center gap-2">
                        {editsByBlockId[activeBlockId] && (
                          <button
                            type="button"
                            onClick={() => handleRevertBlockEdit(activeBlockId)}
                            className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Revert</span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Close block editor"
                          onClick={() => {
                            setActiveBlockId(null);
                            setActiveDraftEdit(null);
                            setSelectedWordSpan(null);
                          }}
                          className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Original PDF Image Crop Preview for Visual Verification */}
                    {activeCropDataUrl && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>Original PDF Preview</span>
                          {activeBlock?.isOcr && typeof activeBlock.confidence === 'number' && (
                            <span
                              className={`font-mono-tabular font-semibold ${
                                activeBlock.lowConfidence ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              OCR {activeBlock.confidence}%
                            </span>
                          )}
                        </div>
                        <img
                          src={activeCropDataUrl}
                          alt={`Original PDF preview for ${draft.originalText}`}
                          className="max-h-16 w-auto object-contain rounded border border-slate-200 bg-white mx-auto"
                        />
                      </div>
                    )}

                    {/* Low-Confidence OCR Guard */}
                    {hasLowConf && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-2">
                        <div className="flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                          <span>
                            Low-confidence OCR ({activeBlock?.confidence ?? 0}%). Verify or correct text against the original preview above before saving.
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isReOcrSelection}
                            onClick={() => void handleReOcrSelectedRegion()}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-amber-300 hover:bg-amber-100 font-semibold text-amber-900 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${isReOcrSelection ? 'animate-spin' : ''}`} />
                            <span>{isReOcrSelection ? 'Scanning...' : 'Re-run OCR on Box'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setVerifiedLowConfIds((prev) => ({ ...prev, [activeBlockId]: true }));
                              updateActiveEdit({ verifiedOcr: true });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>Confirm Text</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Word vs Full-Line Scope Switcher when clicking inside a multi-word line */}
                    {activeBlock?.words && activeBlock.words.length > 1 && selectedWordSpan && (
                      <div className="space-y-1.5">
                        <div
                          role="group"
                          aria-label="Edit Scope"
                          className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => setEditScope('word')}
                            className={`py-1 px-2 rounded-md font-semibold cursor-pointer ${
                              editScope === 'word'
                                ? 'bg-white text-rose-800 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Single Word
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditScope('line')}
                            className={`py-1 px-2 rounded-md font-semibold cursor-pointer ${
                              editScope === 'line'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Full Line
                          </button>
                        </div>

                        {editScope === 'word' && (
                          <div>
                            <label
                              htmlFor="inspector-word-input"
                              className="block text-[11px] font-medium text-slate-700 mb-1"
                            >
                              Replace word &ldquo;{selectedWordSpan.text}&rdquo;
                            </label>
                            <input
                              id="inspector-word-input"
                              type="text"
                              dir={detectTextDirection(wordDraftValue || selectedWordSpan.text)}
                              value={wordDraftValue}
                              onChange={(e) => {
                                const nextWord = e.target.value;
                                setWordDraftValue(nextWord);
                                const replacedLine = replaceWordSpanInLineText(
                                  draft.originalText,
                                  selectedWordSpan,
                                  nextWord
                                );
                                updateActiveEdit({ newText: replacedLine });
                              }}
                              style={{ fontFamily: fontCssForFamily(draft.fontFamily) }}
                              className="w-full rounded-lg border border-rose-300 px-3 py-1.5 text-sm text-slate-900 focus:border-rose-600 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="text-xs text-slate-500">
                      Original:{' '}
                      <span
                        dir={detectTextDirection(draft.originalText)}
                        className="text-slate-700"
                      >
                        {draft.originalText}
                      </span>
                    </div>

                    <div>
                      <label
                        htmlFor="inspector-edit-input"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Full Line Replacement Text
                      </label>
                      <textarea
                        id="inspector-edit-input"
                        rows={3}
                        dir={effectiveDir}
                        value={draft.newText}
                        onChange={(e) => updateActiveEdit({ newText: e.target.value })}
                        style={{
                          fontFamily: fontCssForFamily(draft.fontFamily),
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-rose-600 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      {!hasLowConf && activeBlock?.isOcr && (
                        <button
                          type="button"
                          disabled={isReOcrSelection}
                          onClick={() => void handleReOcrSelectedRegion()}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isReOcrSelection ? 'animate-spin' : ''}`} />
                          <span>Re-OCR</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleDeleteActiveExistingText}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Text</span>
                      </button>
                    </div>
                  </div>
                );
              })() : activeAddId ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold text-slate-900">
                      New Text Element
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setAdditions((prev) => prev.filter((a) => a.id !== activeAddId));
                        setActiveAddId(null);
                      }}
                      className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                  <p className="text-xs text-slate-600">
                    Type directly on the page or edit below. Urdu text automatically activates RTL Nastaleeq shaping.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-slate-800">
                    <Type className="w-4 h-4 text-rose-700" aria-hidden="true" />
                    <h2 className="font-display text-sm font-semibold">Page Text Inspector</h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {currentBlocks.length > 0
                      ? `${currentBlocks.length} block(s) ready on Page ${currentPage}. Click any word or line on the document to edit it without altering surrounding layout.`
                      : currentAnalysis?.summary ?? 'No selectable text lines detected on this page yet.'}
                  </p>
                </div>
              )}

              {/* OCR & Extracted Text Search / Copy */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-700">
                      OCR &amp; Extracted Page Text
                    </h3>
                    <p className="font-mono-tabular text-[10px] text-slate-500 mt-0.5">
                      Page {currentPage} ·{' '}
                      {currentAnalysis?.kind === 'searchable-text'
                        ? 'Searchable PDF Layer'
                        : currentAnalysis?.kind === 'embedded-fonts-corrupt'
                        ? 'Corrupt Font (Use OCR)'
                        : currentAnalysis?.kind === 'hybrid'
                        ? 'Hybrid (Native + Image)'
                        : currentAnalysis?.kind === 'scanned-image'
                        ? 'Scanned Image'
                        : 'Inspecting…'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={ocrProgress !== null}
                    onClick={handleRunOcr}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-1 rounded cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <ScanText className="w-3 h-3" />
                    <span>{ocrProgress !== null ? `${ocrProgress}%` : 'Run OCR'}</span>
                  </button>
                </div>

                {/* OCR Language Selection inside side panel */}
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="panel-ocr-lang" className="text-[11px] text-slate-600">
                    OCR Script:
                  </label>
                  <select
                    id="panel-ocr-lang"
                    value={ocrLanguage}
                    onChange={(e) => setOcrLanguage(e.target.value as OcrLanguageOption)}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800"
                  >
                    <option value="eng+urd">Urdu + English</option>
                    <option value="urd">Urdu / Nastaleeq</option>
                    <option value="eng">English Only</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      aria-label="Search extracted or OCR text"
                      placeholder="Search extracted text…"
                      value={extractedSearchQuery}
                      onChange={(e) => setExtractedSearchQuery(e.target.value)}
                      className="w-full pl-7 pr-6 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
                    />
                    {extractedSearchQuery && (
                      <button
                        type="button"
                        aria-label="Clear extracted text search"
                        onClick={() => setExtractedSearchQuery('')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={currentBlocks.length === 0}
                    onClick={() =>
                      void handleCopyText(
                        currentBlocks
                          .map((b) => editsByBlockId[b.id]?.newText ?? b.originalText)
                          .join('\n'),
                        'copy-all-page'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-[11px] font-medium text-slate-700 cursor-pointer shrink-0"
                  >
                    {copiedId === 'copy-all-page' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-700" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy All</span>
                      </>
                    )}
                  </button>
                </div>

                {currentBlocks.length > 0 && (() => {
                  const filteredBlocks = currentBlocks.filter((blk) => {
                    if (!extractedSearchQuery.trim()) return true;
                    const text = editsByBlockId[blk.id]?.newText ?? blk.originalText;
                    return text.toLowerCase().includes(extractedSearchQuery.trim().toLowerCase());
                  });
                  return (
                    <>
                      {extractedSearchQuery.trim() && (
                        <p className="font-mono-tabular text-[10px] text-slate-500">
                          {filteredBlocks.length} matching line(s) on Page {currentPage}
                        </p>
                      )}
                      <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                        {filteredBlocks.map((blk) => {
                          const text = editsByBlockId[blk.id]?.newText ?? blk.originalText;
                          const lineDir = blk.dir ?? detectTextDirection(text);
                          const isHi = highlightedBlockId === blk.id;
                          return (
                            <li
                              key={blk.id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-[11px] transition-colors ${
                                isHi
                                  ? 'border-sky-400 bg-sky-50'
                                  : blk.lowConfidence && !verifiedLowConfIds[blk.id]
                                  ? 'border-amber-200 bg-amber-50/50'
                                  : 'border-slate-100 bg-slate-50/70'
                              }`}
                            >
                              <button
                                type="button"
                                dir={lineDir}
                                onClick={() => {
                                  // Highlight and jump to corresponding block on the PDF WITHOUT creating a fake edit
                                  setHighlightedBlockId(blk.id);
                                  setMode('edit-existing');
                                  handleSelectExistingBlock(blk);
                                  blockRefs.current[blk.id]?.scrollIntoView({
                                    behavior: 'smooth',
                                    block: 'center',
                                    inline: 'nearest',
                                  });
                                }}
                                className={`text-slate-700 hover:text-rose-800 truncate flex-1 cursor-pointer ${
                                  lineDir === 'rtl' ? 'text-right' : 'text-left'
                                }`}
                                title={text}
                              >
                                {blk.isOcr ? (
                                  <span
                                    className={`inline-block font-mono-tabular text-[10px] mr-1 ${
                                      blk.lowConfidence ? 'text-amber-700' : 'text-sky-700'
                                    }`}
                                  >
                                    [OCR{typeof blk.confidence === 'number' ? ` ${blk.confidence}%` : ''}]
                                  </span>
                                ) : null}
                                {text}
                              </button>
                              <button
                                type="button"
                                aria-label={`Copy text line: ${text}`}
                                onClick={() => void handleCopyText(text, blk.id)}
                                className="p-1 rounded text-slate-400 hover:text-slate-800 shrink-0 cursor-pointer"
                              >
                                {copiedId === blk.id ? (
                                  <Check className="w-3 h-3 text-emerald-700" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  );
                })()}
              </div>

              {/* Pending Modifications Queue */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-700">
                  Pending Changes ({pendingEditCount + pendingAddCount})
                </h3>

                {pendingEditCount === 0 && pendingAddCount === 0 ? (
                  <p className="text-xs text-slate-500">
                    Edits appear here only after you modify or delete text.
                  </p>
                ) : (
                  <ul className="space-y-2 max-h-64 overflow-y-auto">
                    {Object.values(editsByBlockId)
                      .filter((ed) => {
                        const blk = blocksByPage[ed.pageNumber]?.find((b) => b.id === ed.blockId);
                        return hasEditChangedFromOriginal(ed, blk);
                      })
                      .map((ed) => (
                        <li
                          key={ed.blockId}
                          className="rounded-lg border border-slate-200 p-2.5 text-xs space-y-1 bg-slate-50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-tabular text-[11px] text-slate-500">
                              Page {ed.pageNumber} · {ed.newText === '' ? 'Delete' : 'Inline Edit'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRevertBlockEdit(ed.blockId)}
                              className="text-slate-500 hover:text-red-700 cursor-pointer"
                            >
                              Undo
                            </button>
                          </div>
                          <p className="text-slate-800 font-medium truncate">
                            {ed.newText === '' ? `Removed "${ed.originalText}"` : ed.newText}
                          </p>
                        </li>
                      ))}
                    {additions
                      .filter((a) => a.text.trim())
                      .map((ad) => (
                        <li
                          key={ad.id}
                          className="rounded-lg border border-slate-200 p-2.5 text-xs space-y-1 bg-slate-50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-tabular text-[11px] text-slate-500">
                              Page {ad.pageNumber} · Added Text
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setAdditions((prev) => prev.filter((item) => item.id !== ad.id))
                              }
                              className="text-slate-500 hover:text-red-700 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                          <p className="text-slate-800 font-medium truncate">{ad.text}</p>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            </aside>
          </div>
        </div>
      )}
    </ToolLayout>
  );
}
