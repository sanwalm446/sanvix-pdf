import { useEffect, useState } from 'react';
import { Header } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { AboutPage } from './components/pages/AboutPage';
import { HelpPage } from './components/pages/HelpPage';
import { SettingsPage } from './components/pages/SettingsPage';
import { AdminAnalyticsPage } from './components/pages/AdminAnalyticsPage';
import { PdfEditorTool } from './components/tools/PdfEditorTool';
import { PdfToWordTool } from './components/tools/PdfToWordTool';
import { WordToPdfTool } from './components/tools/WordToPdfTool';
import { PdfToExcelTool } from './components/tools/PdfToExcelTool';
import { ExcelToPdfTool } from './components/tools/ExcelToPdfTool';
import { PdfToPptxTool } from './components/tools/PdfToPptxTool';
import { PptxToPdfTool } from './components/tools/PptxToPdfTool';
import { MergePdfTool } from './components/tools/MergePdfTool';
import { SplitPdfTool } from './components/tools/SplitPdfTool';
import { CompressPdfTool } from './components/tools/CompressPdfTool';
import { PdfToImagesTool } from './components/tools/PdfToImagesTool';
import { ImagesToPdfTool } from './components/tools/ImagesToPdfTool';
import { RotatePdfTool } from './components/tools/RotatePdfTool';
import { DeleteExtractPagesTool } from './components/tools/DeleteExtractPagesTool';
import { OrganizePagesTool } from './components/tools/OrganizePagesTool';
import { ImageConvertTool } from './components/tools/ImageConvertTool';
import { ImageResizeCompressScaleTool } from './components/tools/ImageResizeCompressScaleTool';
import { PassportPhotoTool } from './components/tools/PassportPhotoTool';
import { ScanToPdfTool } from './components/tools/ScanToPdfTool';
import { RepairPdfTool } from './components/tools/RepairPdfTool';
import { OcrPdfTool } from './components/tools/OcrPdfTool';
import { HtmlToPdfTool } from './components/tools/HtmlToPdfTool';
import { PdfToPdfaTool } from './components/tools/PdfToPdfaTool';
import { AddPageNumbersTool } from './components/tools/AddPageNumbersTool';
import { AddWatermarkTool } from './components/tools/AddWatermarkTool';
import { CropPdfTool } from './components/tools/CropPdfTool';
import { PdfFormsTool } from './components/tools/PdfFormsTool';
import { ProtectUnlockPdfTool } from './components/tools/ProtectUnlockPdfTool';
import { SignPdfTool } from './components/tools/SignPdfTool';
import { RedactPdfTool } from './components/tools/RedactPdfTool';
import { ComparePdfTool } from './components/tools/ComparePdfTool';
import { PdfToMarkdownTool } from './components/tools/PdfToMarkdownTool';
import { AiIntelligenceTools } from './components/tools/AiIntelligenceTools';
import { AiAssistantWorkspace } from './components/assistant/AiAssistantWorkspace';
import { AuthProvider, useAuth } from './components/AuthProvider';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ShareProvider, useShareFile } from './components/ShareContext';
import { UiLanguageProvider, useUiLanguage } from './components/UiLanguageContext';
import type { AppSettings, NavSection, RecentFileEntry, ToolId } from './types/pdf';
import { loadSettings, saveSettings } from './utils/settingsStorage';
import {
  clearRecentFiles,
  getRecentFiles,
  recordRecentFile,
  removeRecentFile,
} from './utils/recentFiles';

function getInitialNavFromUrl(): NavSection {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  if (path === '/admin' || params.get('view') === 'admin' || params.get('page') === 'admin') {
    return 'admin';
  }
  return 'home';
}

function AppContent({
  settings,
  onUpdateSettings,
}: {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
}) {
  const { recordClientToolEvent } = useAuth();
  const { setWorkspaceFile } = useShareFile();
  const { isUrdu, strings } = useUiLanguage();

  const [activeNav, setActiveNav] = useState<NavSection>(() => getInitialNavFromUrl());
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<File[] | undefined>(undefined);
  const [focusToolsTrigger, setFocusToolsTrigger] = useState(0);

  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>(() => getRecentFiles());

  // Clear previous tool's registered share file whenever switching tools or returning home
  useEffect(() => {
    setWorkspaceFile(null);
  }, [activeTool, activeNav, setWorkspaceFile]);

  const handleNavigate = (nav: NavSection) => {
    setActiveTool(null);
    setQueuedFiles(undefined);
    setActiveNav(nav);
    if (typeof window !== 'undefined' && window.location.pathname === '/admin' && nav !== 'admin') {
      window.history.replaceState({}, '', '/');
    }
    if (nav === 'tools') {
      requestAnimationFrame(() => {
        document.getElementById('all-tools')?.scrollIntoView({ behavior: 'smooth' });
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectTool = (toolId: ToolId, initialFiles?: File[]) => {
    setQueuedFiles(initialFiles);
    setActiveTool(toolId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSearchTools = () => {
    setActiveTool(null);
    setQueuedFiles(undefined);
    setActiveNav('tools');
    if (typeof window !== 'undefined' && window.location.pathname === '/admin') {
      window.history.replaceState({}, '', '/');
    }
    setFocusToolsTrigger((n) => n + 1);
  };

  const handleBackToDashboard = () => {
    setActiveTool(null);
    setQueuedFiles(undefined);
    setActiveNav('home');
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (
        window.location.pathname.toLowerCase() === '/admin' ||
        params.get('view') === 'admin' ||
        params.get('page') === 'admin'
      ) {
        window.history.replaceState({}, '', '/');
      }
    }
  };

  const handleOpenAssistant = (initialFiles?: File[]) => {
    setActiveTool(null);
    setQueuedFiles(initialFiles);
    setActiveNav('assistant');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUpdateSettings = (next: AppSettings) => {
    onUpdateSettings(next);
  };

  const handleRecordProcessed = (
    toolId: ToolId,
    name: string,
    size: number,
    pageCount?: number
  ) => {
    const updated = recordRecentFile({
      name,
      size,
      toolId,
      pageCount,
      enabled: settings.saveRecentHistory,
    });
    setRecentFiles(updated);
    void recordClientToolEvent(toolId, true);
  };

  const handleRemoveRecent = (id: string) => {
    setRecentFiles(removeRecentFile(id));
  };

  const handleClearRecent = () => {
    setRecentFiles(clearRecentFiles());
  };

  const renderActiveTool = () => {
    switch (activeTool) {
      case 'edit-pdf':
        return (
          <PdfEditorTool
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('edit-pdf', name, size, pages)
            }
          />
        );
      case 'pdf-to-word':
        return (
          <PdfToWordTool
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pdf-to-word', name, size, pages)
            }
          />
        );
      case 'word-to-pdf':
        return (
          <WordToPdfTool
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('word-to-pdf', name, size, pages)
            }
          />
        );
      case 'pdf-to-excel':
        return (
          <PdfToExcelTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pdf-to-excel', name, size, pages)
            }
          />
        );
      case 'excel-to-pdf':
        return (
          <ExcelToPdfTool
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('excel-to-pdf', name, size, pages)
            }
          />
        );
      case 'pdf-to-pptx':
        return (
          <PdfToPptxTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pdf-to-pptx', name, size, pages)
            }
          />
        );
      case 'pptx-to-pdf':
        return (
          <PptxToPdfTool
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pptx-to-pdf', name, size, pages)
            }
          />
        );
      case 'merge-pdf':
        return (
          <MergePdfTool
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('merge-pdf', name, size, pages)
            }
          />
        );
      case 'split-pdf':
        return (
          <SplitPdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('split-pdf', name, size, pages)
            }
          />
        );
      case 'compress-pdf':
        return (
          <CompressPdfTool
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('compress-pdf', name, size)
            }
          />
        );
      case 'pdf-to-images':
        return (
          <PdfToImagesTool
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pdf-to-images', name, size, pages)
            }
          />
        );
      case 'images-to-pdf':
        return (
          <ImagesToPdfTool
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('images-to-pdf', name, size, pages)
            }
          />
        );
      case 'rotate-pdf':
        return (
          <RotatePdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('rotate-pdf', name, size, pages)
            }
          />
        );
      case 'delete-pages':
        return (
          <DeleteExtractPagesTool
            key="delete-pages"
            mode="delete"
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('delete-pages', name, size, pages)
            }
          />
        );
      case 'extract-pages':
        return (
          <DeleteExtractPagesTool
            key="extract-pages"
            mode="extract"
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('extract-pages', name, size, pages)
            }
          />
        );
      case 'organize-pages':
        return (
          <OrganizePagesTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('organize-pages', name, size, pages)
            }
          />
        );
      case 'png-to-jpg':
        return (
          <ImageConvertTool
            key="png-to-jpg"
            mode="png-to-jpg"
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('png-to-jpg', name, size)
            }
          />
        );
      case 'jpg-to-png':
        return (
          <ImageConvertTool
            key="jpg-to-png"
            mode="jpg-to-png"
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('jpg-to-png', name, size)
            }
          />
        );
      case 'image-resize':
        return (
          <ImageResizeCompressScaleTool
            key="image-resize"
            mode="image-resize"
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('image-resize', name, size)
            }
          />
        );
      case 'image-compress':
        return (
          <ImageResizeCompressScaleTool
            key="image-compress"
            mode="image-compress"
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('image-compress', name, size)
            }
          />
        );
      case 'image-upscale':
        return (
          <ImageResizeCompressScaleTool
            key="image-upscale"
            mode="image-upscale"
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('image-upscale', name, size)
            }
          />
        );
      case 'image-downscale':
        return (
          <ImageResizeCompressScaleTool
            key="image-downscale"
            mode="image-downscale"
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('image-downscale', name, size)
            }
          />
        );
      case 'passport-photo':
        return (
          <PassportPhotoTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size) =>
              handleRecordProcessed('passport-photo', name, size)
            }
          />
        );
      case 'scan-to-pdf':
        return (
          <ScanToPdfTool
            initialFiles={queuedFiles}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('scan-to-pdf', name, size, pages)
            }
          />
        );
      case 'repair-pdf':
        return (
          <RepairPdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('repair-pdf', name, size, pages)
            }
          />
        );
      case 'ocr-pdf':
        return (
          <OcrPdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('ocr-pdf', name, size, pages)
            }
          />
        );
      case 'html-to-pdf':
        return (
          <HtmlToPdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('html-to-pdf', name, size, pages)
            }
          />
        );
      case 'pdf-to-pdfa':
        return (
          <PdfToPdfaTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pdf-to-pdfa', name, size, pages)
            }
          />
        );
      case 'add-page-numbers':
        return (
          <AddPageNumbersTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('add-page-numbers', name, size, pages)
            }
          />
        );
      case 'add-watermark':
        return (
          <AddWatermarkTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('add-watermark', name, size, pages)
            }
          />
        );
      case 'crop-pdf':
        return (
          <CropPdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('crop-pdf', name, size, pages)
            }
          />
        );
      case 'pdf-forms':
        return (
          <PdfFormsTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pdf-forms', name, size, pages)
            }
          />
        );
      case 'unlock-pdf':
        return (
          <ProtectUnlockPdfTool
            key="unlock-pdf"
            mode="unlock-pdf"
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('unlock-pdf', name, size, pages)
            }
          />
        );
      case 'protect-pdf':
        return (
          <ProtectUnlockPdfTool
            key="protect-pdf"
            mode="protect-pdf"
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('protect-pdf', name, size, pages)
            }
          />
        );
      case 'sign-pdf':
        return (
          <SignPdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('sign-pdf', name, size, pages)
            }
          />
        );
      case 'redact-pdf':
        return (
          <RedactPdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('redact-pdf', name, size, pages)
            }
          />
        );
      case 'compare-pdf':
        return (
          <ComparePdfTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('compare-pdf', name, size, pages)
            }
          />
        );
      case 'ai-summarizer':
        return (
          <AiIntelligenceTools
            key="ai-summarizer"
            mode="ai-summarizer"
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('ai-summarizer', name, size, pages)
            }
          />
        );
      case 'translate-pdf':
        return (
          <AiIntelligenceTools
            key="translate-pdf"
            mode="translate-pdf"
            initialFile={queuedFiles?.[0]}
            settings={settings}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('translate-pdf', name, size, pages)
            }
          />
        );
      case 'pdf-to-markdown':
        return (
          <PdfToMarkdownTool
            initialFile={queuedFiles?.[0]}
            onBack={handleBackToDashboard}
            onFileProcessed={(name, size, pages) =>
              handleRecordProcessed('pdf-to-markdown', name, size, pages)
            }
          />
        );
      default:
        return null;
    }
  };

  return (
    <div
      dir={isUrdu ? 'rtl' : 'ltr'}
      className={`min-h-screen flex flex-col bg-slate-50 text-slate-900 ${
        isUrdu ? 'font-urdu' : ''
      }`}
    >
      <Header
        activeNav={activeNav}
        activeTool={activeTool}
        onNavigate={handleNavigate}
        onSelectTool={(toolId) => handleSelectTool(toolId)}
        onSearchTools={handleSearchTools}
        onOpenEditor={() => handleSelectTool('edit-pdf')}
      />

      <div className="flex-1">
        {activeTool ? (
          renderActiveTool()
        ) : activeNav === 'assistant' ? (
          <AiAssistantWorkspace
            initialFiles={queuedFiles}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onReturnToDocument={(activePdfFile) => {
              if (activePdfFile) {
                handleSelectTool('edit-pdf', [activePdfFile]);
              } else {
                handleNavigate('tools');
              }
            }}
            onOpenTool={handleSelectTool}
            onOpenAdmin={() => handleNavigate('admin')}
            onFileProcessed={handleRecordProcessed}
          />
        ) : activeNav === 'admin' ? (
          <AdminAnalyticsPage onBackToDashboard={handleBackToDashboard} />
        ) : activeNav === 'about' ? (
          <AboutPage onBackToTools={() => handleNavigate('tools')} />
        ) : activeNav === 'help' ? (
          <HelpPage
            onOpenSettings={() => handleNavigate('settings')}
            onOpenEditor={() => handleSelectTool('edit-pdf')}
          />
        ) : activeNav === 'settings' ? (
          <SettingsPage
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onClearRecent={handleClearRecent}
          />
        ) : (
          <Dashboard
            recentFiles={recentFiles}
            onSelectTool={handleSelectTool}
            onOpenAssistant={handleOpenAssistant}
            onRemoveRecent={handleRemoveRecent}
            onClearRecent={handleClearRecent}
            focusToolsTrigger={focusToolsTrigger}
          />
        )}
      </div>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className={`space-y-1 text-center ${isUrdu ? 'sm:text-right' : 'sm:text-left'}`}>
            <p>{strings.footer.copyright(new Date().getFullYear())}</p>
            <p className="text-[11px] text-slate-400">{strings.footer.analyticsNotice}</p>
          </div>
          <div className="flex items-center gap-5 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigate('about')}
              className="hover:text-slate-900 cursor-pointer"
            >
              {strings.nav.about}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('help')}
              className="hover:text-slate-900 cursor-pointer"
            >
              {strings.nav.helpAndSupport}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              className="hover:text-slate-900 cursor-pointer"
            >
              {strings.nav.settings}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  useEffect(() => {
    const isUrdu = settings.uiLanguage === 'ur';
    document.documentElement.lang = isUrdu ? 'ur' : 'en';
    document.documentElement.dir = isUrdu ? 'rtl' : 'ltr';
    document.body.classList.toggle('font-urdu', isUrdu);
  }, [settings.uiLanguage]);

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  return (
    <ErrorBoundary>
      <AuthProvider>
        <ShareProvider>
          <UiLanguageProvider language={settings.uiLanguage}>
            <AppContent settings={settings} onUpdateSettings={handleUpdateSettings} />
          </UiLanguageProvider>
        </ShareProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
