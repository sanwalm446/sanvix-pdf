import type { ToolId, UiLanguage } from '../types/pdf';
import type { HeaderCategoryGroup } from '../data/toolsCatalog';

export interface UiStrings {
  nav: {
    allTools: string;
    convertPdf: string;
    editPdf: string;
    imageTools: string;
    aiAssistant: string;
    search: string;
    searchTools: string;
    signInWithGmail: string;
    signOut: string;
    admin: string;
    adminAnalytics: string;
    editPdfCta: string;
    viewAllTools: (count: number) => string;
    searchAllTools: string;
    about: string;
    helpAndSupport: string;
    helpShort: string;
    settings: string;
  };
  dashboard: {
    heroTitle: string;
    heroSubtitle: string;
    badgeToolsCount: (count: number) => string;
    badgeUrduReady: string;
    badgeAiSharing: string;
    dropTitle: string;
    dropSubtitle: string;
    selectFiles: string;
    chooseToolFor: (kind: 'pdf' | 'image') => string;
    askAiAssistant: string;
    shareFile: string;
    allToolsHeading: (count: number) => string;
    allToolsSubtitle: string;
    searchPlaceholder: string;
    allToolsTab: string;
    toolsCountLabel: (count: number) => string;
    noToolsFound: (query: string) => string;
    clearSearchShowAll: (count: number) => string;
    assistantCardTitle: string;
    assistantCardDesc: string;
    recentFiles: string;
    clearAll: string;
    recentEmpty: string;
    colFileName: string;
    colToolUsed: string;
    colSize: string;
    colProcessed: string;
    colAction: string;
    remove: string;
  };
  toolLayout: {
    backToDashboard: string;
    share: string;
  };
  footer: {
    copyright: (year: number) => string;
    analyticsNotice: string;
  };
  settings: {
    pageTitle: string;
    pageSubtitle: string;
    interfaceLanguageHeading: string;
    interfaceLanguageDesc: string;
    interfaceLanguageLabel: string;
    englishOption: string;
    englishHint: string;
    urduOption: string;
    urduHint: string;
    urduFontActiveBadge: string;
    urduFontHeading: string;
    urduFontDesc: string;
    preferredUrduFont: string;
    fontOptJameel: string;
    fontOptNotoNastaliq: string;
    fontOptNotoNaskh: string;
    livePreviewLabel: string;
    customFontTitle: string;
    customFontActive: (name: string) => string;
    customFontHostInstalled: string;
    customFontFallback: (name: string) => string;
    uploadTtf: string;
    processingDefaultsHeading: string;
    defaultCompression: string;
    compressionLow: string;
    compressionMedium: string;
    compressionHigh: string;
    defaultImageFormat: string;
    imageFormatPng: string;
    imageFormatJpg: string;
    voiceHeading: string;
    voiceDesc: string;
    voiceAutoSpeakLabel: string;
    voiceAutoSpeakDesc: string;
    voiceReadyNote: string;
    privacyHeading: string;
    keepRecentLabel: string;
    keepRecentDesc: string;
    analyticsNoticeLabel: string;
    analyticsNoticeBody: string;
    clearRecentBtn: string;
    notices: {
      languageEn: string;
      languageUr: string;
      invalidFont: string;
      loadedFont: (name: string) => string;
      voiceEnabled: string;
      voiceMuted: string;
      urduFontUpdated: string;
      removedCustomFont: string;
      compressionSaved: string;
      imageFormatSaved: string;
      historyUpdated: string;
      historyCleared: string;
    };
  };
  about: {
    title: string;
    subtitle: string;
    exploreAll: (count: number) => string;
  };
  help: {
    badge: string;
    title: string;
    subtitle: string;
    openEditPdf: string;
    configureUrduSettings: string;
  };
}

const EN_STRINGS: UiStrings = {
  nav: {
    allTools: 'All PDF Tools',
    convertPdf: 'Convert PDF',
    editPdf: 'Edit PDF',
    imageTools: 'Image Tools',
    aiAssistant: 'AI Assistant',
    search: 'Search',
    searchTools: 'Search Tools',
    signInWithGmail: 'Sign in with Gmail',
    signOut: 'Sign out',
    admin: 'Admin',
    adminAnalytics: 'Admin Analytics',
    editPdfCta: 'Edit PDF',
    viewAllTools: (count) => `View all ${count} tools`,
    searchAllTools: 'Search all tools',
    about: 'About',
    helpAndSupport: 'Help & Support',
    helpShort: 'Help',
    settings: 'Settings',
  },
  dashboard: {
    heroTitle: 'Every tool you need to work with PDFs in one place',
    heroSubtitle:
      'Convert, edit, merge, split, compress, and organize your PDF, Word, Excel, PowerPoint, and image files with English and Urdu Nastaleeq support.',
    badgeToolsCount: (count) => `${count} Document & Image Tools`,
    badgeUrduReady: 'Urdu Nastaleeq RTL & Bilingual Ready',
    badgeAiSharing: 'AI Assistant & Native Sharing',
    dropTitle: 'Drop a PDF, Word, Excel, PowerPoint, HTML, or image file here',
    dropSubtitle:
      'Automatically opens the matching converter or lets you choose Edit, Merge, Compress, Share, or AI Assistant.',
    selectFiles: 'Select Files',
    chooseToolFor: (kind) => `Choose a tool to open with this ${kind === 'image' ? 'image' : 'PDF'}:`,
    askAiAssistant: 'Ask AI Assistant',
    shareFile: 'Share File',
    allToolsHeading: (count) => `All Tools (${count})`,
    allToolsSubtitle: 'Browse by workflow or search across all PDF, Office, and image tools.',
    searchPlaceholder: 'Search tools…',
    allToolsTab: 'All Tools',
    toolsCountLabel: (count) => `${count} ${count === 1 ? 'tool' : 'tools'}`,
    noToolsFound: (query) => `No tools found${query ? ` for “${query}”` : ''}.`,
    clearSearchShowAll: (count) => `Clear search & show all ${count} tools`,
    assistantCardTitle: 'Sanvix AI Assistant',
    assistantCardDesc:
      'Run multi-step PDF edits, conversions, summaries, and Q&A using natural language instructions.',
    recentFiles: 'Recent Files',
    clearAll: 'Clear All',
    recentEmpty:
      'Your recently processed documents will appear here locally for reference. Files are never stored permanently on any server.',
    colFileName: 'File Name',
    colToolUsed: 'Tool Used',
    colSize: 'Size',
    colProcessed: 'Processed',
    colAction: 'Action',
    remove: 'Remove',
  },
  toolLayout: {
    backToDashboard: 'Back to Dashboard',
    share: 'Share',
  },
  footer: {
    copyright: (year) => `© ${year} Sanvix PDF. Built for English and Urdu PDF workflows.`,
    analyticsNotice:
      'Analytics notice: Privacy-safe aggregate visit and tool-run counts are recorded to improve reliability; uploaded documents are never stored permanently.',
  },
  settings: {
    pageTitle: 'Settings',
    pageSubtitle:
      'Switch interface language, customize Urdu Nastaleeq font rendering, default compression level, and local privacy controls.',
    interfaceLanguageHeading: 'Interface Language / انٹرفیس کی زبان',
    interfaceLanguageDesc:
      'Switch the Sanvix PDF user interface between English and Urdu. Urdu mode applies the Nastaleeq-friendly font-urdu typography and RTL layout for clear readability.',
    interfaceLanguageLabel: 'Display Language',
    englishOption: 'English',
    englishHint: 'Standard left-to-right English interface',
    urduOption: 'اردو (Urdu)',
    urduHint: 'Applies font-urdu Nastaleeq readability & RTL layout',
    urduFontActiveBadge: 'font-urdu active for Urdu readability',
    urduFontHeading: 'Urdu Typography & Nastaleeq Font',
    urduFontDesc:
      'Sanvix PDF uses HarfBuzz OpenType shaping and Unicode BiDi ordering for authentic Nastaleeq Urdu rendering.',
    preferredUrduFont: 'Preferred Urdu Font',
    fontOptJameel: 'Jameel Noori Nastaleeq (with Noto Nastaliq fallback)',
    fontOptNotoNastaliq: 'Noto Nastaliq Urdu',
    fontOptNotoNaskh: 'Noto Naskh Arabic',
    livePreviewLabel: 'Live Urdu + English BiDi Preview',
    customFontTitle: 'Custom Jameel Noori Nastaleeq Font File (.ttf)',
    customFontActive: (name) => `Active custom font: ${name}`,
    customFontHostInstalled: 'Jameel Noori Nastaleeq is installed on the host.',
    customFontFallback: (name) =>
      `Bundled fallback active: ${name}. Attach your licensed .ttf to embed Jameel Noori directly.`,
    uploadTtf: 'Upload .TTF Font',
    processingDefaultsHeading: 'Processing Defaults',
    defaultCompression: 'Default Compression Level',
    compressionLow: 'Low (High Quality)',
    compressionMedium: 'Medium (Balanced)',
    compressionHigh: 'High (Smallest File)',
    defaultImageFormat: 'Default Image Export Format',
    imageFormatPng: 'PNG (Lossless)',
    imageFormatJpg: 'JPG (Compact)',
    voiceHeading: 'AI Assistant Voice & Conversation',
    voiceDesc:
      'Control spoken audio playback for the AI Assistant. Both text and continuous voice work immediately with no profile image required.',
    voiceAutoSpeakLabel: 'Speak AI Assistant Replies Aloud',
    voiceAutoSpeakDesc:
      'Automatically reads assistant responses aloud in English, Urdu, or Roman Urdu during conversations.',
    voiceReadyNote: 'Built-in AI visual indicator active — no custom image upload needed.',
    privacyHeading: 'Privacy & Local History',
    keepRecentLabel: 'Keep Recent Files Log',
    keepRecentDesc:
      'Stores file names and tool activity in your browser only. Document contents are never stored on any server.',
    analyticsNoticeLabel: 'Usage Analytics Notice:',
    analyticsNoticeBody:
      'Sanvix PDF logs aggregate session visits, signed-in account counts, and tool success/failure counts for service health and admin diagnostics. Document contents, text edits, and file uploads are never saved to analytics.',
    clearRecentBtn: 'Clear Recent Files History',
    notices: {
      languageEn: 'Interface language switched to English.',
      languageUr: 'انٹرفیس کی زبان اردو میں تبدیل کر دی گئی ہے (font-urdu فعال)۔',
      invalidFont: 'Please upload a valid .ttf or .otf font file.',
      loadedFont: (name) => `Loaded custom font "${name}" for PDF embedding.`,
      voiceEnabled: 'AI Assistant spoken responses enabled.',
      voiceMuted: 'AI Assistant spoken responses muted.',
      urduFontUpdated: 'Urdu font preference updated.',
      removedCustomFont: 'Removed custom TTF font.',
      compressionSaved: 'Default compression level saved.',
      imageFormatSaved: 'Default image format saved.',
      historyUpdated: 'History preference updated.',
      historyCleared: 'Recent files history cleared.',
    },
  },
  about: {
    title: 'About Sanvix PDF',
    subtitle:
      'Sanvix PDF is a dedicated document workspace built for accurate PDF editing, multi-format conversion, and reliable English and Urdu Nastaleeq publishing.',
    exploreAll: (count) => `Explore All ${count} Tools`,
  },
  help: {
    badge: 'Help & Support',
    title: 'Guides & Frequently Asked Questions',
    subtitle:
      'Everything you need to know about editing existing PDFs, Urdu Nastaleeq rendering, and document conversions.',
    openEditPdf: 'Open Edit PDF',
    configureUrduSettings: 'Configure Urdu Font Settings',
  },
};

const UR_STRINGS: UiStrings = {
  nav: {
    allTools: 'تمام پی ڈی ایف ٹولز',
    convertPdf: 'پی ڈی ایف تبدیل کریں',
    editPdf: 'پی ڈی ایف ایڈٹ کریں',
    imageTools: 'تصویری ٹولز',
    aiAssistant: 'اے آئی اسسٹنٹ',
    search: 'تلاش',
    searchTools: 'ٹولز تلاش کریں',
    signInWithGmail: 'جی میل سے سائن ان کریں',
    signOut: 'سائن آؤٹ',
    admin: 'ایڈمن',
    adminAnalytics: 'ایڈمن اینالیٹکس',
    editPdfCta: 'پی ڈی ایف ایڈٹ کریں',
    viewAllTools: (count) => `تمام ${count} ٹولز دیکھیں`,
    searchAllTools: 'تمام ٹولز تلاش کریں',
    about: 'ہمارے بارے میں',
    helpAndSupport: 'مدد اور رہنمائی',
    helpShort: 'مدد',
    settings: 'ترتیبات',
  },
  dashboard: {
    heroTitle: 'پی ڈی ایف دستاویزات کے لیے ہر ضروری ٹول ایک ہی جگہ',
    heroSubtitle:
      'انگریزی اور اردو نستعلیق سپورٹ کے ساتھ پی ڈی ایف، ورڈ، ایکسل، پاورپوائنٹ اور تصویری فائلوں کو باآسانی تبدیل، ایڈٹ، ضم، تقسیم اور منظم کریں۔',
    badgeToolsCount: (count) => `${count} دستاویزی اور تصویری ٹولز`,
    badgeUrduReady: 'اردو نستعلیق اور دو لسانی سپورٹ',
    badgeAiSharing: 'اے آئی اسسٹنٹ اور فوری شیئرنگ',
    dropTitle: 'یہاں پی ڈی ایف، ورڈ، ایکسل، پاورپوائنٹ، ایچ ٹی ایم ایل یا تصویر ڈراپ کریں',
    dropSubtitle:
      'متعلقہ کنورٹر خودکار کھل جائے گا یا آپ ایڈٹ، ضم، کمپریس، شیئر یا اے آئی اسسٹنٹ منتخب کر سکتے ہیں۔',
    selectFiles: 'فائلیں منتخب کریں',
    chooseToolFor: (kind) =>
      `اس ${kind === 'image' ? 'تصویر' : 'پی ڈی ایف'} کے لیے ٹول منتخب کریں:`,
    askAiAssistant: 'اے آئی اسسٹنٹ سے پوچھیں',
    shareFile: 'فائل شیئر کریں',
    allToolsHeading: (count) => `تمام ٹولز (${count})`,
    allToolsSubtitle: 'ورک فلو کے مطابق براؤز کریں یا تمام پی ڈی ایف، آفس اور تصویری ٹولز میں تلاش کریں۔',
    searchPlaceholder: 'ٹولز تلاش کریں…',
    allToolsTab: 'تمام ٹولز',
    toolsCountLabel: (count) => `${count} ٹولز`,
    noToolsFound: (query) => `${query ? `“${query}” کے لیے ` : ''}کوئی ٹول نہیں ملا۔`,
    clearSearchShowAll: (count) => `تلاش صاف کریں اور تمام ${count} ٹولز دکھائیں`,
    assistantCardTitle: 'سانوکس اے آئی اسسٹنٹ',
    assistantCardDesc:
      'قدرتی زبان کی ہدایات کے ذریعے پی ڈی ایف ایڈیٹنگ، کنورژن، خلاصہ اور سوال و جواب چلائیں۔',
    recentFiles: 'حالیہ فائلیں',
    clearAll: 'سب صاف کریں',
    recentEmpty:
      'آپ کی حالیہ پراسیس شدہ دستاویزات یہاں مقامی طور پر نظر آئیں گی۔ فائلیں کسی سرور پر مستقل محفوظ نہیں ہوتیں۔',
    colFileName: 'فائل کا نام',
    colToolUsed: 'استعمال شدہ ٹول',
    colSize: 'سائز',
    colProcessed: 'وقت',
    colAction: 'عمل',
    remove: 'ہٹائیں',
  },
  toolLayout: {
    backToDashboard: 'ڈیش بورڈ پر واپس جائیں',
    share: 'شیئر کریں',
  },
  footer: {
    copyright: (year) => `© ${year} سانوکس پی ڈی ایف۔ انگریزی اور اردو پی ڈی ایف ورک فلو کے لیے تیار کردہ۔`,
    analyticsNotice:
      'تجزیاتی اطلاع: کارکردگی بہتر بنانے کے لیے صرف مجموعی وزٹ اور ٹول استعمال کی تعداد محفوظ کی جاتی ہے؛ اپلوڈ کی گئی دستاویزات کبھی محفوظ نہیں کی جاتیں۔',
  },
  settings: {
    pageTitle: 'ترتیبات',
    pageSubtitle:
      'انٹرفیس کی زبان تبدیل کریں، اردو نستعلیق فونٹ، ڈیفالٹ کمپریشن اور پرائیویسی ترجیحات منظم کریں۔',
    interfaceLanguageHeading: 'انٹرفیس کی زبان / Interface Language',
    interfaceLanguageDesc:
      'سانوکس پی ڈی ایف کا انٹرفیس انگریزی اور اردو کے درمیان تبدیل کریں۔ اردو موڈ میں بہتر خواندگی کے لیے font-urdu نستعلیق فونٹ اور دائیں سے بائیں ترتیب لاگو ہوتی ہے۔',
    interfaceLanguageLabel: 'ڈسپلے کی زبان',
    englishOption: 'English',
    englishHint: 'معیاری بائیں سے دائیں انگریزی انٹرفیس',
    urduOption: 'اردو (Urdu)',
    urduHint: 'بہتر خواندگی کے لیے font-urdu اور دائیں سے بائیں ترتیب',
    urduFontActiveBadge: 'بہتر اردو خواندگی کے لیے font-urdu فعال ہے',
    urduFontHeading: 'اردو ٹائپوگرافی اور نستعلیق فونٹ',
    urduFontDesc:
      'سانوکس پی ڈی ایف مستند اردو نستعلیق رینڈرنگ کے لیے HarfBuzz اوپن ٹائپ شیپنگ اور یونی کوڈ BiDi استعمال کرتا ہے۔',
    preferredUrduFont: 'پسندیدہ اردو فونٹ',
    fontOptJameel: 'جمیل نوری نستعلیق (نوٹو نستعلیق متبادل کے ساتھ)',
    fontOptNotoNastaliq: 'نوٹو نستعلیق اردو',
    fontOptNotoNaskh: 'نوٹو نسخ عربی',
    livePreviewLabel: 'لائیو اردو + انگریزی پیش نظارہ',
    customFontTitle: 'کسٹم جمیل نوری نستعلیق فونٹ فائل (.ttf)',
    customFontActive: (name) => `فعال کسٹم فونٹ: ${name}`,
    customFontHostInstalled: 'سسٹم پر جمیل نوری نستعلیق انسٹال ہے۔',
    customFontFallback: (name) =>
      `بنڈل متبادل فعال ہے: ${name}۔ براہِ راست ایمبیڈنگ کے لیے اپنی لائسنس یافتہ .ttf فائل اپلوڈ کریں۔`,
    uploadTtf: '.TTF فونٹ اپلوڈ کریں',
    processingDefaultsHeading: 'پراسیسنگ کی بنیادی ترجیحات',
    defaultCompression: 'ڈیفالٹ کمپریشن لیول',
    compressionLow: 'کم (اعلیٰ معیار)',
    compressionMedium: 'درمیانہ (متوازن)',
    compressionHigh: 'زیادہ (سب سے چھوٹا سائز)',
    defaultImageFormat: 'ڈیفالٹ تصویری فارمیٹ',
    imageFormatPng: 'PNG (بغیر نقصان)',
    imageFormatJpg: 'JPG (مختصر سائز)',
    voiceHeading: 'اے آئی اسسٹنٹ آواز اور گفتگو',
    voiceDesc:
      'اے آئی اسسٹنٹ کی صوتی آواز کو کنٹرول کریں۔ ٹیکسٹ اور مسلسل وائس گفتگو بغیر کسی پروفائل تصویر کے فوری کام کرتی ہے۔',
    voiceAutoSpeakLabel: 'اے آئی اسسٹنٹ کے جوابات بلند آواز میں سنائیں',
    voiceAutoSpeakDesc:
      'گفتگو کے دوران جوابات خودکار طور پر انگریزی، اردو یا رومن اردو میں پڑھ کر سناتا ہے۔',
    voiceReadyNote: 'بلٹ ان اے آئی وائس انڈیکیٹر فعال ہے — کسی تصویر اپلوڈ کی ضرورت نہیں۔',
    privacyHeading: 'پرائیویسی اور مقامی ہسٹری',
    keepRecentLabel: 'حالیہ فائلوں کا ریکارڈ رکھیں',
    keepRecentDesc:
      'فائلوں کے نام اور سرگرمی صرف آپ کے براؤزر میں محفوظ رہتی ہے۔ دستاویزات سرور پر محفوظ نہیں ہوتیں۔',
    analyticsNoticeLabel: 'استعمال کے اعدادوشمار کی اطلاع:',
    analyticsNoticeBody:
      'سانوکس پی ڈی ایف سروس کی بہتری کے لیے صرف مجموعی سیشنز اور ٹول کامیابی/ناکامی کی تعداد ریکارڈ کرتا ہے۔ اپلوڈ کی گئی فائلیں یا متن کبھی محفوظ نہیں کیے جاتے۔',
    clearRecentBtn: 'حالیہ فائلوں کی ہسٹری صاف کریں',
    notices: {
      languageEn: 'Interface language switched to English.',
      languageUr: 'انٹرفیس کی زبان اردو میں تبدیل کر دی گئی ہے (font-urdu فعال)۔',
      invalidFont: 'براہِ کرم درست .ttf یا .otf فونٹ فائل اپلوڈ کریں۔',
      loadedFont: (name) => `پی ڈی ایف ایمبیڈنگ کے لیے کسٹم فونٹ "${name}" لوڈ ہو گیا۔`,
      voiceEnabled: 'اے آئی اسسٹنٹ کی صوتی آواز آن کر دی گئی ہے۔',
      voiceMuted: 'اے آئی اسسٹنٹ کی صوتی آواز میوٹ کر دی گئی ہے۔',
      urduFontUpdated: 'اردو فونٹ کی ترجیح محفوظ کر لی گئی۔',
      removedCustomFont: 'کسٹم TTF فونٹ ہٹا دیا گیا۔',
      compressionSaved: 'ڈیفالٹ کمپریشن لیول محفوظ ہو گیا۔',
      imageFormatSaved: 'ڈیفالٹ تصویری فارمیٹ محفوظ ہو گیا۔',
      historyUpdated: 'ہسٹری کی ترجیح اپڈیٹ ہو گئی۔',
      historyCleared: 'حالیہ فائلوں کی ہسٹری صاف کر دی گئی۔',
    },
  },
  about: {
    title: 'سانوکس پی ڈی ایف کے بارے میں',
    subtitle:
      'سانوکس پی ڈی ایف درست پی ڈی ایف ایڈیٹنگ، ملٹی فارمیٹ کنورژن، اور انگریزی و اردو نستعلیق اشاعت کے لیے تیار کردہ مکمل ورک اسپیس ہے۔',
    exploreAll: (count) => `تمام ${count} ٹولز دیکھیں`,
  },
  help: {
    badge: 'مدد اور رہنمائی',
    title: 'رہنما اصول اور عام سوالات',
    subtitle:
      'پی ڈی ایف ایڈیٹنگ، اردو نستعلیق رینڈرنگ اور دستاویزات کی تبدیلی سے متعلق تمام معلومات۔',
    openEditPdf: 'پی ڈی ایف ایڈیٹر کھولیں',
    configureUrduSettings: 'اردو فونٹ کی ترتیبات کھولیں',
  },
};

const URDU_GROUP_LABELS: Record<HeaderCategoryGroup['id'], { label: string; subtitle: string }> = {
  organize: {
    label: 'پی ڈی ایف منظم کریں',
    subtitle: 'پی ڈی ایف صفحات کو کسی بھی ترتیب میں ضم، تقسیم، حذف، اخذ، اسکین اور منظم کریں۔',
  },
  optimize: {
    label: 'پی ڈی ایف بہتر بنائیں',
    subtitle: 'پی ڈی ایف فائل کا سائز کم کریں، خراب فائلیں مرمت کریں، اور انگریزی و اردو OCR چلائیں۔',
  },
  'convert-to': {
    label: 'پی ڈی ایف میں تبدیل کریں',
    subtitle: 'ورڈ، ایکسل، پاورپوائنٹ، ایچ ٹی ایم ایل اور تصاویر کو صاف پی ڈی ایف میں بدلیں۔',
  },
  'convert-from': {
    label: 'پی ڈی ایف سے تبدیل کریں',
    subtitle: 'پی ڈی ایف کو ورڈ، ایکسل، پاورپوائنٹ، تصاویر یا آرکائیول PDF/A میں برآمد کریں۔',
  },
  edit: {
    label: 'پی ڈی ایف ایڈٹ کریں',
    subtitle: 'صفحات گھمائیں، نمبر لگائیں، واٹر مارک، کراپ، براہِ راست متن ایڈٹ اور فارم بھریں۔',
  },
  security: {
    label: 'پی ڈی ایف سیکیورٹی',
    subtitle: 'ان لاک، پاس ورڈ پروٹیکشن، بصری دستخط، مستقل ریڈیکشن اور دو پی ڈی ایف کا موازنہ۔',
  },
  'image-tools': {
    label: 'تصویری ٹولز',
    subtitle: 'PNG/JPG تبدیلی، ری سائز، ہدف KB کمپریشن، اپ اسکیل اور پاسپورٹ سائز فوٹو بنائیں۔',
  },
  'ai-tools': {
    label: 'پی ڈی ایف انٹیلی جنس',
    subtitle: 'اے آئی خلاصہ، کثیر لسانی ترجمہ، مارک ڈاؤن ایکسپورٹ اور وائس اسسٹنٹ۔',
  },
};

const URDU_TOOL_TITLES: Record<ToolId, string> = {
  'pdf-to-word': 'پی ڈی ایف سے ورڈ',
  'word-to-pdf': 'ورڈ سے پی ڈی ایف',
  'pdf-to-excel': 'پی ڈی ایف سے ایکسل',
  'excel-to-pdf': 'ایکسل سے پی ڈی ایف',
  'pdf-to-pptx': 'پی ڈی ایف سے پاورپوائنٹ',
  'pptx-to-pdf': 'پاورپوائنٹ سے پی ڈی ایف',
  'edit-pdf': 'پی ڈی ایف ایڈٹ کریں',
  'merge-pdf': 'پی ڈی ایف ضم کریں',
  'split-pdf': 'پی ڈی ایف تقسیم کریں',
  'compress-pdf': 'پی ڈی ایف کمپریس کریں',
  'pdf-to-images': 'پی ڈی ایف سے تصاویر',
  'images-to-pdf': 'تصاویر سے پی ڈی ایف',
  'rotate-pdf': 'پی ڈی ایف گھمائیں',
  'delete-pages': 'صفحات حذف کریں',
  'extract-pages': 'صفحات اخذ کریں',
  'organize-pages': 'صفحات منظم کریں',
  'png-to-jpg': 'PNG سے JPG',
  'jpg-to-png': 'JPG سے PNG',
  'image-resize': 'کسٹم امیج ری سائز',
  'passport-photo': 'پاسپورٹ سائز فوٹو میکر',
  'image-compress': 'امیج کمپریشن',
  'image-upscale': 'امیج اپ اسکیلر',
  'image-downscale': 'امیج ڈاؤن اسکیلر',
  'scan-to-pdf': 'اسکین سے پی ڈی ایف',
  'repair-pdf': 'پی ڈی ایف مرمت کریں',
  'ocr-pdf': 'او سی آر پی ڈی ایف (OCR)',
  'html-to-pdf': 'ایچ ٹی ایم ایل سے پی ڈی ایف',
  'pdf-to-pdfa': 'پی ڈی ایف سے PDF/A',
  'add-page-numbers': 'صفحہ نمبر شامل کریں',
  'add-watermark': 'واٹر مارک شامل کریں',
  'crop-pdf': 'پی ڈی ایف کراپ کریں',
  'pdf-forms': 'پی ڈی ایف فارمز',
  'unlock-pdf': 'پی ڈی ایف ان لاک کریں',
  'protect-pdf': 'پی ڈی ایف محفوظ کریں',
  'sign-pdf': 'پی ڈی ایف پر دستخط کریں',
  'redact-pdf': 'حساس متن حذف کریں',
  'compare-pdf': 'پی ڈی ایف کا موازنہ کریں',
  'ai-summarizer': 'اے آئی خلاصہ ساز',
  'translate-pdf': 'پی ڈی ایف ترجمہ کریں',
  'pdf-to-markdown': 'پی ڈی ایف سے مارک ڈاؤن',
};

export function getUiStrings(lang: UiLanguage): UiStrings {
  return lang === 'ur' ? UR_STRINGS : EN_STRINGS;
}

export function getLocalizedToolTitle(
  toolId: ToolId,
  fallbackEnglish: string,
  lang: UiLanguage
): string {
  return lang === 'ur' ? URDU_TOOL_TITLES[toolId] ?? fallbackEnglish : fallbackEnglish;
}

export function getLocalizedGroupMeta(
  group: HeaderCategoryGroup,
  lang: UiLanguage
): { label: string; subtitle: string } {
  if (lang === 'ur') {
    return URDU_GROUP_LABELS[group.id] ?? { label: group.label, subtitle: group.subtitle };
  }
  return { label: group.label, subtitle: group.subtitle };
}

export { URDU_TOOL_TITLES, URDU_GROUP_LABELS };
