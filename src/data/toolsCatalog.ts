import type { ToolCategory, ToolDefinition } from '../types/pdf';

export const PDF_TOOLS: ToolDefinition[] = [
  // Document Conversion (6)
  {
    id: 'pdf-to-word',
    title: 'PDF to Word',
    description: 'Convert PDF pages into editable DOCX documents while preserving layout, tables, images, and Urdu RTL text.',
    category: 'document-conversion',
    accepts: '.pdf,application/pdf',
    keywords: ['docx', 'doc', 'word', 'convert', 'urdu', 'rtl', 'document'],
  },
  {
    id: 'word-to-pdf',
    title: 'Word to PDF',
    description: 'Convert DOCX Word files into crisp PDFs preserving margins, tables, images, and Urdu Nastaleeq direction.',
    category: 'document-conversion',
    accepts: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    keywords: ['docx', 'doc', 'word', 'convert', 'nastaleeq', 'urdu'],
  },
  {
    id: 'pdf-to-excel',
    title: 'PDF to Excel',
    description: 'Extract PDF tables into separate or combined XLSX spreadsheets with multi-page detection and Urdu RTL support.',
    category: 'document-conversion',
    accepts: '.pdf,application/pdf',
    keywords: ['xlsx', 'xls', 'excel', 'spreadsheet', 'table', 'csv', 'extract'],
  },
  {
    id: 'excel-to-pdf',
    title: 'Excel to PDF',
    description: 'Convert XLSX workbooks to PDF with worksheet selection, paper size, orientation, fit-to-width scaling, and RTL.',
    category: 'document-conversion',
    accepts: '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel',
    keywords: ['xlsx', 'xls', 'excel', 'workbook', 'sheet', 'spreadsheet'],
  },
  {
    id: 'pdf-to-pptx',
    title: 'PDF to PowerPoint',
    description: 'Convert PDF pages into editable PowerPoint (.pptx) slides or exact visual image-based slide decks.',
    category: 'document-conversion',
    accepts: '.pdf,application/pdf',
    keywords: ['ppt', 'pptx', 'powerpoint', 'slides', 'presentation', 'deck'],
  },
  {
    id: 'pptx-to-pdf',
    title: 'PowerPoint to PDF',
    description: 'Convert PPTX presentations to PDF preserving slide layouts, shapes, tables, images, and English/Urdu RTL text.',
    category: 'document-conversion',
    accepts: '.pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint',
    keywords: ['ppt', 'pptx', 'powerpoint', 'slides', 'presentation'],
  },

  // PDF Management (10)
  {
    id: 'edit-pdf',
    title: 'Edit PDF',
    description: 'Click existing PDF text to edit or delete in-place, add new English or Urdu Nastaleeq text, and run OCR on scans.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['editor', 'text', 'modify', 'ocr', 'urdu', 'nastaleeq', 'replace'],
  },
  {
    id: 'merge-pdf',
    title: 'Merge PDF',
    description: 'Combine multiple PDF documents into a single unified file with drag-and-drop sequence ordering.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['combine', 'join', 'append', 'unite', 'merge'],
  },
  {
    id: 'split-pdf',
    title: 'Split PDF',
    description: 'Divide a multi-page PDF by custom page ranges, selected pages, or separate single-page files.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['cut', 'separate', 'divide', 'range', 'split'],
  },
  {
    id: 'compress-pdf',
    title: 'Compress PDF',
    description: 'Reduce PDF file size using Low, Medium, or High optimization while keeping text sharp and readable.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['shrink', 'reduce size', 'optimize', 'smaller', 'compress'],
  },
  {
    id: 'pdf-to-images',
    title: 'PDF to Images',
    description: 'Export selected or all PDF pages as high-resolution PNG or JPG images individually or as a ZIP bundle.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['png', 'jpg', 'jpeg', 'export images', 'render', 'pages to images'],
  },
  {
    id: 'images-to-pdf',
    title: 'Images to PDF',
    description: 'Turn JPG, JPEG, and PNG images into a clean multi-page PDF with custom page size and orientation.',
    category: 'pdf-management',
    accepts: '.jpg,.jpeg,.png,image/jpeg,image/png',
    keywords: ['jpg to pdf', 'png to pdf', 'photo to pdf', 'pictures'],
  },
  {
    id: 'rotate-pdf',
    title: 'Rotate PDF',
    description: 'Rotate individual pages or entire documents by 90°, 180°, or 270° with live visual page previews.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['turn', 'orientation', 'landscape', 'portrait', '90', '180'],
  },
  {
    id: 'delete-pages',
    title: 'Delete PDF Pages',
    description: 'Select unwanted pages from a visual thumbnail grid and remove them cleanly from your PDF.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['remove pages', 'drop pages', 'delete'],
  },
  {
    id: 'extract-pages',
    title: 'Extract PDF Pages',
    description: 'Pick specific pages from a PDF document and save them as a standalone PDF file.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['save pages', 'export pages', 'extract'],
  },
  {
    id: 'organize-pages',
    title: 'Organize PDF Pages',
    description: 'Reorder pages with drag-and-drop, rotate, delete, or extract pages while previewing the final order.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['reorder', 'rearrange', 'sort pages', 'organize'],
  },

  // Image Tools (7)
  {
    id: 'png-to-jpg',
    title: 'PNG to JPG',
    description: 'Convert PNG images to JPG in batches with quality control, custom transparency fill, and optional resizing.',
    category: 'image-tools',
    accepts: '.png,image/png',
    keywords: ['png', 'jpg', 'jpeg', 'convert image'],
  },
  {
    id: 'jpg-to-png',
    title: 'JPG to PNG',
    description: 'Convert JPG and JPEG photos into lossless PNG files individually or in batches with optional resizing.',
    category: 'image-tools',
    accepts: '.jpg,.jpeg,image/jpeg',
    keywords: ['jpg', 'jpeg', 'png', 'convert image'],
  },
  {
    id: 'image-resize',
    title: 'Custom Image Resize',
    description: 'Resize PNG, JPG, and WEBP images by exact pixel dimensions or percentage with aspect ratio lock.',
    category: 'image-tools',
    accepts: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    keywords: ['image resize', 'resize image', 'dimensions', 'pixels', 'width', 'height', 'scale'],
  },
  {
    id: 'passport-photo',
    title: 'Passport Size Photo Maker',
    description: 'Crop photos to Pakistan, UK, EU, US, Canada, UAE, or custom mm/in sizes with DPI control and print sheets.',
    category: 'image-tools',
    accepts: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    keywords: ['passport', 'visa', 'id photo', '35x45', '2x2', 'crop', 'print sheet'],
  },
  {
    id: 'image-compress',
    title: 'Image Compression',
    description: 'Shrink JPG, PNG, and WEBP file sizes using presets, quality sliders, or an exact target KB size.',
    category: 'image-tools',
    accepts: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    keywords: ['compress image', 'reduce kb', 'target kb', 'shrink photo', 'optimize'],
  },
  {
    id: 'image-upscale',
    title: 'Image Upscaler',
    description: 'Increase image resolution using sharp Lanczos3/Bicubic resampling or optional AI Super-Resolution.',
    category: 'image-tools',
    accepts: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    keywords: ['upscale', 'enlarge', 'super resolution', 'hd', 'enhance'],
  },
  {
    id: 'image-downscale',
    title: 'Image Downscaler',
    description: 'Scale down oversized photos cleanly by percentage or target dimensions for fast sharing and web uploads.',
    category: 'image-tools',
    accepts: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    keywords: ['downscale', 'shrink', 'smaller resolution', 'scale down'],
  },

  // Missing Organize / Optimize / Convert / Edit Tools (9)
  {
    id: 'scan-to-pdf',
    title: 'Scan to PDF',
    description: 'Capture documents from your camera or upload scanned images with contrast enhancement filters into a multi-page PDF.',
    category: 'pdf-management',
    accepts: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
    keywords: ['scan', 'camera', 'scanner', 'document scan', 'b&w', 'receipt'],
  },
  {
    id: 'repair-pdf',
    title: 'Repair PDF',
    description: 'Recover pages and rebuild broken cross-reference tables inside damaged or unreadable PDF files.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['fix pdf', 'corrupt', 'damaged', 'recover', 'repair', 'xref'],
  },
  {
    id: 'ocr-pdf',
    title: 'OCR PDF',
    description: 'Recognize text from scanned PDFs in English and Urdu, exporting selectable searchable PDFs or plain text.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['ocr', 'optical character recognition', 'scanned', 'searchable pdf', 'urdu ocr', 'english'],
  },
  {
    id: 'html-to-pdf',
    title: 'HTML to PDF',
    description: 'Convert HTML files or web markup snippets into paginated PDF documents preserving layout, tables, and CSS.',
    category: 'document-conversion',
    accepts: '.html,.htm,text/html',
    keywords: ['html', 'htm', 'webpage', 'markup', 'css', 'convert html'],
  },
  {
    id: 'pdf-to-pdfa',
    title: 'PDF to PDF/A',
    description: 'Convert PDFs into ISO archival PDF/A-2b format with embedded fonts, ICC color profile, and compliance validation.',
    category: 'document-conversion',
    accepts: '.pdf,application/pdf',
    keywords: ['pdfa', 'pdf/a', 'archive', 'iso', 'compliance', 'long-term'],
  },
  {
    id: 'add-page-numbers',
    title: 'Add Page Numbers',
    description: 'Insert customizable page numbers onto PDF pages with position, font, size, starting number, and range controls.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['page numbers', 'numbering', 'footer', 'header', 'pagination'],
  },
  {
    id: 'add-watermark',
    title: 'Add Watermark',
    description: 'Stamp text or image watermarks onto PDF pages with live positioning, opacity, rotation angle, and page range.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['watermark', 'stamp', 'logo', 'confidential', 'draft', 'opacity'],
  },
  {
    id: 'crop-pdf',
    title: 'Crop PDF',
    description: 'Trim page margins visually or by exact dimensions and apply the crop box to one or all PDF pages.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['crop', 'trim', 'margins', 'cropbox', 'resize page'],
  },
  {
    id: 'pdf-forms',
    title: 'PDF Forms',
    description: 'Fill interactive PDF AcroForm text fields, checkboxes, radio groups, and dropdowns while preserving layout.',
    category: 'pdf-management',
    accepts: '.pdf,application/pdf',
    keywords: ['forms', 'acroform', 'fill form', 'checkbox', 'fields', 'flatten'],
  },

  // PDF Security (5)
  {
    id: 'unlock-pdf',
    title: 'Unlock PDF',
    description: 'Remove password protection and printing/copying restrictions from PDFs you are authorized to unlock.',
    category: 'pdf-security',
    accepts: '.pdf,application/pdf',
    keywords: ['unlock', 'decrypt', 'remove password', 'restrictions', 'security'],
  },
  {
    id: 'protect-pdf',
    title: 'Protect PDF',
    description: 'Encrypt PDFs with user or owner passwords and configure permissions for printing, copying, and editing.',
    category: 'pdf-security',
    accepts: '.pdf,application/pdf',
    keywords: ['protect', 'encrypt', 'password', 'lock pdf', 'permissions', 'security'],
  },
  {
    id: 'sign-pdf',
    title: 'Sign PDF',
    description: 'Draw or upload a visual signature image and place it onto PDF pages (distinct from PKCS#12 cryptographic certs).',
    category: 'pdf-security',
    accepts: '.pdf,application/pdf',
    keywords: ['sign', 'signature', 'esign', 'draw signature', 'autograph'],
  },
  {
    id: 'redact-pdf',
    title: 'Redact PDF',
    description: 'Permanently strip sensitive text inside selected regions from PDF content streams and mask the area cleanly.',
    category: 'pdf-security',
    accepts: '.pdf,application/pdf',
    keywords: ['redact', 'sanitize', 'blackout', 'remove sensitive', 'privacy', 'pii'],
  },
  {
    id: 'compare-pdf',
    title: 'Compare PDF',
    description: 'Compare two PDF documents side-by-side to highlight added, removed, and visually changed page content.',
    category: 'pdf-security',
    accepts: '.pdf,application/pdf',
    keywords: ['compare', 'diff', 'differences', 'side by side', 'changes'],
  },

  // PDF Intelligence (3)
  {
    id: 'ai-summarizer',
    title: 'AI Summarizer',
    description: 'Generate structured executive summaries, bullet key points, and takeaways from uploaded PDF documents.',
    category: 'pdf-intelligence',
    accepts: '.pdf,application/pdf',
    keywords: ['ai', 'summary', 'summarize', 'key points', 'tldr', 'digest'],
  },
  {
    id: 'translate-pdf',
    title: 'Translate PDF',
    description: 'Translate PDF document text into Urdu, English, Arabic, Spanish, French, or other languages with PDF/TXT export.',
    category: 'pdf-intelligence',
    accepts: '.pdf,application/pdf',
    keywords: ['translate', 'translation', 'urdu', 'english', 'multilingual', 'ai'],
  },
  {
    id: 'pdf-to-markdown',
    title: 'PDF to Markdown',
    description: 'Convert PDF documents into clean Markdown (.md) preserving headings, lists, links, and table layouts.',
    category: 'pdf-intelligence',
    accepts: '.pdf,application/pdf',
    keywords: ['markdown', 'md', 'export markdown', 'headings', 'tables', 'llm'],
  },
];

export function filterTools(
  tools: ToolDefinition[],
  category: ToolCategory,
  searchQuery: string
): ToolDefinition[] {
  const normalized = searchQuery.trim().toLowerCase();
  const tokens = normalized.split(/\s+/).filter(Boolean);

  return tools.filter((tool) => {
    const matchesCategory = category === 'all' || tool.category === category;
    if (!matchesCategory) return false;
    if (tokens.length === 0) return true;

    const haystack = [
      tool.title,
      tool.description,
      tool.id.replace(/-/g, ' '),
      ...(tool.keywords ?? []),
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((tok) => haystack.includes(tok));
  });
}

export function getToolById(id: string): ToolDefinition | undefined {
  return PDF_TOOLS.find((t) => t.id === id);
}

export interface HeaderCategoryGroup {
  id:
    | 'organize'
    | 'optimize'
    | 'convert-to'
    | 'convert-from'
    | 'edit'
    | 'security'
    | 'image-tools'
    | 'ai-tools';
  label: string;
  subtitle: string;
  toolIds: ToolDefinition['id'][];
  includesAiAssistant?: boolean;
}

export const HEADER_CATEGORY_GROUPS: HeaderCategoryGroup[] = [
  {
    id: 'organize',
    label: 'Organize PDF',
    subtitle: 'Merge, split, delete, extract, scan, and rearrange PDF pages in any order.',
    toolIds: ['merge-pdf', 'split-pdf', 'delete-pages', 'extract-pages', 'organize-pages', 'scan-to-pdf'],
  },
  {
    id: 'optimize',
    label: 'Optimize PDF',
    subtitle: 'Compress PDFs, repair damaged files, and run English & Urdu OCR.',
    toolIds: ['compress-pdf', 'repair-pdf', 'ocr-pdf'],
  },
  {
    id: 'convert-to',
    label: 'Convert to PDF',
    subtitle: 'Turn Word, Excel, PowerPoint, HTML, and image files into crisp PDFs.',
    toolIds: ['images-to-pdf', 'word-to-pdf', 'pptx-to-pdf', 'excel-to-pdf', 'html-to-pdf'],
  },
  {
    id: 'convert-from',
    label: 'Convert from PDF',
    subtitle: 'Export PDFs to Word, Excel, PowerPoint, images, or archival PDF/A.',
    toolIds: ['pdf-to-images', 'pdf-to-word', 'pdf-to-pptx', 'pdf-to-excel', 'pdf-to-pdfa'],
  },
  {
    id: 'edit',
    label: 'Edit PDF',
    subtitle: 'Rotate, number, watermark, crop, edit text in-place, and fill PDF forms.',
    toolIds: ['rotate-pdf', 'add-page-numbers', 'add-watermark', 'crop-pdf', 'edit-pdf', 'pdf-forms'],
  },
  {
    id: 'security',
    label: 'PDF Security',
    subtitle: 'Unlock, password-protect, visually sign, permanently redact, and compare PDFs.',
    toolIds: ['unlock-pdf', 'protect-pdf', 'sign-pdf', 'redact-pdf', 'compare-pdf'],
  },
  {
    id: 'image-tools',
    label: 'Image Tools',
    subtitle: 'Convert PNG/JPG, resize, compress to target KB, upscale, and make passport photos.',
    toolIds: [
      'png-to-jpg',
      'jpg-to-png',
      'image-resize',
      'passport-photo',
      'image-compress',
      'image-upscale',
      'image-downscale',
    ],
  },
  {
    id: 'ai-tools',
    label: 'PDF Intelligence',
    subtitle: 'AI summaries, multilingual document translation, Markdown export, and voice assistant.',
    toolIds: ['ai-summarizer', 'translate-pdf', 'pdf-to-markdown'],
    includesAiAssistant: true,
  },
];

export function getToolsByIds(ids: ToolDefinition['id'][]): ToolDefinition[] {
  return ids
    .map((id) => PDF_TOOLS.find((tool) => tool.id === id))
    .filter((tool): tool is ToolDefinition => Boolean(tool));
}

