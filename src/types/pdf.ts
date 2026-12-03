export type ToolId =
  | 'pdf-to-word'
  | 'word-to-pdf'
  | 'pdf-to-excel'
  | 'excel-to-pdf'
  | 'pdf-to-pptx'
  | 'pptx-to-pdf'
  | 'merge-pdf'
  | 'split-pdf'
  | 'edit-pdf'
  | 'compress-pdf'
  | 'pdf-to-images'
  | 'images-to-pdf'
  | 'rotate-pdf'
  | 'delete-pages'
  | 'extract-pages'
  | 'organize-pages'
  | 'png-to-jpg'
  | 'jpg-to-png'
  | 'image-resize'
  | 'passport-photo'
  | 'image-compress'
  | 'image-upscale'
  | 'image-downscale'
  | 'scan-to-pdf'
  | 'repair-pdf'
  | 'ocr-pdf'
  | 'html-to-pdf'
  | 'pdf-to-pdfa'
  | 'add-page-numbers'
  | 'add-watermark'
  | 'crop-pdf'
  | 'pdf-forms'
  | 'unlock-pdf'
  | 'protect-pdf'
  | 'sign-pdf'
  | 'redact-pdf'
  | 'compare-pdf'
  | 'ai-summarizer'
  | 'translate-pdf'
  | 'pdf-to-markdown';

export type NavSection = 'home' | 'tools' | 'assistant' | 'about' | 'help' | 'settings' | 'admin';

export type ToolCategory =
  | 'all'
  | 'document-conversion'
  | 'pdf-management'
  | 'pdf-security'
  | 'pdf-intelligence'
  | 'image-tools';

export interface ToolDefinition {
  id: ToolId;
  title: string;
  description: string;
  category: Exclude<ToolCategory, 'all'>;
  accepts: string;
  badgeText?: string;
  keywords?: string[];
}

export interface RecentFileEntry {
  id: string;
  name: string;
  size: number;
  toolId: ToolId;
  toolTitle: string;
  processedAt: number;
  pageCount?: number;
}

export type UiLanguage = 'en' | 'ur';

export type UrduFontPreference =
  | 'jameel-noori-nastaleeq'
  | 'noto-nastaliq-urdu'
  | 'noto-naskh-arabic';

export type CompressionLevel = 'low' | 'medium' | 'high';

export type PdfToExcelSheetMode = 'separate' | 'combined';

export type ExcelPaperSize = 'a4' | 'letter' | 'legal';
export type ExcelOrientation = 'portrait' | 'landscape';
export type ExcelMarginPreset = 'normal' | 'narrow' | 'wide';
export type ExcelScalingMode = 'actual' | 'fit-width' | 'fit-page';

export interface ExcelToPdfOptions {
  selectedSheets?: string[];
  paperSize: ExcelPaperSize;
  orientation: ExcelOrientation;
  margins: ExcelMarginPreset;
  scaling: ExcelScalingMode;
}

export interface ExcelWorksheetSummary {
  name: string;
  rowCount: number;
  columnCount: number;
  hasRtl: boolean;
}

export type PdfToPptxMode = 'editable' | 'image-based';

export type ImageOutputFormat = 'jpg' | 'png' | 'webp';
export type ImageResamplingKernel = 'lanczos3' | 'mitchell' | 'cubic' | 'nearest';

export type PassportPresetId =
  | 'pk-uk-eu-35x45'
  | 'us-in-2x2'
  | 'ca-50x70'
  | 'cn-33x48'
  | 'ae-sa-40x60'
  | 'custom';

export type PassportUnit = 'mm' | 'cm' | 'in';

export interface PassportPreset {
  id: PassportPresetId;
  label: string;
  country: string;
  width: number;
  height: number;
  unit: PassportUnit;
  notes: string;
}

export type PassportSheetPaper = 'a4' | '4x6' | '5x7';

export interface PassportSheetOptions {
  enabled: boolean;
  paper: PassportSheetPaper;
  copies: number;
  spacingMm: number;
}

export interface ImageCropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ProcessedImageItem {
  id: string;
  originalName: string;
  outputName: string;
  mimeType: string;
  bytes: Uint8Array;
  originalSize: number;
  outputSize: number;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  reductionPercent: number;
  previewUrl: string;
}

export interface AppSettings {
  uiLanguage: UiLanguage;
  urduFont: UrduFontPreference;
  customNastaleeqFontName: string | null;
  customNastaleeqFontBase64: string | null;
  defaultCompression: CompressionLevel;
  saveRecentHistory: boolean;
  defaultImageFormat: 'png' | 'jpg';
  assistantAvatarDataUrl?: string | null;
  assistantVoiceMuted: boolean;
}

export type OcrLanguageOption = 'eng+urd' | 'urd' | 'eng';

export type PdfPageKind =
  | 'searchable-text'
  | 'scanned-image'
  | 'hybrid'
  | 'embedded-fonts-corrupt'
  | 'empty';

export interface EditableWordSpan {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  vy: number;
  vWidth: number;
  vHeight: number;
  confidence?: number;
  startOffset: number;
  endOffset: number;
}

export interface PdfPageAnalysis {
  pageNumber: number;
  kind: PdfPageKind;
  hasValidTextLayer: boolean;
  hasImages: boolean;
  hasCorruptedEncoding: boolean;
  imageCoverageRatio: number;
  textItemCount: number;
  corruptItemRatio: number;
  embeddedFontNames: string[];
  summary: string;
}

export interface RawPdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  dir: 'ltr' | 'rtl' | 'ttb';
  fontFamilyHint?: EditorFontFamily;
  bold?: boolean;
  italic?: boolean;
  colorHex?: string;
  vx?: number;
  vy?: number;
  vWidth?: number;
  vHeight?: number;
  isInvisible?: boolean;
}

export interface EditableTextBlock {
  id: string;
  pageNumber: number; // 1-indexed
  originalText: string;
  x: number; // PDF user space left
  y: number; // PDF user space baseline
  width: number;
  height: number;
  vx?: number; // scale=1 visual top-down viewport left
  vy?: number; // scale=1 visual top-down viewport top
  vWidth?: number; // scale=1 visual width
  vHeight?: number; // scale=1 visual height
  fontSize: number;
  fontName: string;
  dir: 'rtl' | 'ltr';
  isOcr?: boolean;
  sourceKind?: 'native' | 'ocr';
  confidence?: number; // 0..100 for OCR blocks
  lowConfidence?: boolean;
  words?: EditableWordSpan[];
  fontFamilyHint?: EditorFontFamily;
  bold?: boolean;
  italic?: boolean;
  colorHex?: string;
}

export interface PdfMetadataInfo {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modificationDate?: string;
  pdfFormatVersion?: string;
  pageCount: number;
}

export type EditorFontFamily =
  | 'jameel-noori-nastaleeq'
  | 'noto-nastaliq-urdu'
  | 'noto-naskh-arabic'
  | 'helvetica'
  | 'times'
  | 'courier';

export type TextAlignment = 'left' | 'center' | 'right';

export interface ExistingTextEdit {
  blockId: string;
  pageNumber: number;
  originalText: string;
  newText: string; // empty string means delete existing text
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: EditorFontFamily;
  alignment: TextAlignment;
  direction: 'auto' | 'rtl' | 'ltr';
  colorHex: string;
  bold?: boolean;
  isOcr?: boolean;
  verifiedOcr?: boolean;
}

export interface AddedTextElement {
  id: string;
  pageNumber: number;
  text: string;
  x: number; // PDF user space
  y: number; // PDF user space baseline
  fontSize: number;
  fontFamily: EditorFontFamily;
  alignment: TextAlignment;
  direction: 'auto' | 'rtl' | 'ltr';
  colorHex: string;
  bold?: boolean;
}

export interface EditDiagnostic {
  blockId: string;
  status: 'stream-inline' | 'stream-replace-font' | 'overlay-fallback' | 'added';
  message: string;
}

export interface EditPdfResponseMeta {
  totalEditsApplied: number;
  totalAddedApplied: number;
  diagnostics: EditDiagnostic[];
}

export type AssistantAvatarState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type AssistantActionType =
  | 'none'
  | 'clarify'
  | 'confirm_destructive'
  | 'edit_text'
  | 'pdf_to_word'
  | 'word_to_pdf'
  | 'pdf_to_excel'
  | 'excel_to_pdf'
  | 'pdf_to_pptx'
  | 'pptx_to_pdf'
  | 'export_edited_pdf'
  | 'merge_pdfs'
  | 'split_pdf'
  | 'compress_pdf'
  | 'rotate_pdf'
  | 'delete_pages'
  | 'extract_pages'
  | 'organize_pages'
  | 'pdf_to_images'
  | 'png_to_jpg'
  | 'jpg_to_png'
  | 'image_resize'
  | 'passport_photo'
  | 'image_compress'
  | 'image_upscale'
  | 'image_downscale'
  | 'share_file'
  | 'search_tools'
  | 'open_tool'
  | 'open_admin_analytics';

export interface AssistantEditInstruction {
  searchText: string;
  replacementText: string;
  applyToAllMatches?: boolean;
  pageNumber?: number;
  targetBlockIds?: string[];
}

export interface AssistantActionPlan {
  assistantReply: string;
  spokenReply?: string;
  replyLanguage: 'ur' | 'en' | 'roman-ur';
  action: AssistantActionType;
  needsClarification?: boolean;
  clarificationQuestion?: string;
  requiresDestructiveConfirmation?: boolean;
  destructiveSummary?: string;
  targetFileNames?: string[];
  editInstruction?: AssistantEditInstruction;
  pageSpec?: string;
  splitMode?: 'ranges' | 'selected' | 'every-page';
  rotationAngle?: 90 | 180 | 270;
  compressionLevel?: CompressionLevel;
  pageOrder?: number[];
  imageFormat?: 'png' | 'jpg';
  excelSheetMode?: PdfToExcelSheetMode;
  pptxMode?: PdfToPptxMode;
  targetWidth?: number;
  targetHeight?: number;
  scalePercent?: number;
  targetSizeKb?: number;
  quality?: number;
  backgroundColor?: string;
  passportPreset?: PassportPresetId;
  passportDpi?: number;
  searchQuery?: string;
  targetToolId?: ToolId;
}

export interface AssistantArtifactOutput {
  id: string;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  size: number;
  label: string;
  kind: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'zip' | 'png' | 'jpg' | 'webp';
}

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  changeSummary?: string[];
  outputs?: AssistantArtifactOutput[];
  pendingConfirmation?: {
    summary: string;
    plan: AssistantActionPlan;
    resolved?: boolean;
  };
}
