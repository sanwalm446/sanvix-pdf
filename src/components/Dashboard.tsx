import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { ArrowRight, Clock, FileText, Search, Share2, Sparkles, Trash2, X } from 'lucide-react';
import {
  filterTools,
  getToolsByIds,
  HEADER_CATEGORY_GROUPS,
  type HeaderCategoryGroup,
  PDF_TOOLS,
} from '../data/toolsCatalog';
import { formatFileSize } from '../utils/pdfLogic';
import { browserFileToSharePayload } from '../utils/shareLogic';
import { getLocalizedGroupMeta, getLocalizedToolTitle } from '../utils/uiTranslations';
import type { RecentFileEntry, ToolDefinition, ToolId } from '../types/pdf';
import { FileDropzone } from './FileDropzone';
import { ToolIcon } from './ToolIcon';
import { useShareFile } from './ShareContext';
import { useUiLanguage } from './UiLanguageContext';

interface DashboardProps {
  recentFiles: RecentFileEntry[];
  onSelectTool: (toolId: ToolId, initialFiles?: File[]) => void;
  onOpenAssistant: (initialFiles?: File[]) => void;
  onRemoveRecent: (id: string) => void;
  onClearRecent: () => void;
  focusToolsTrigger?: number;
}

type DashboardCategoryFilter = 'all' | HeaderCategoryGroup['id'];

const CARD_VARIANTS = {
  rest: { y: 0, scale: 1 },
  hover: {
    y: -4,
    scale: 1.015,
    transition: { type: 'spring' as const, stiffness: 420, damping: 28 },
  },
  tap: {
    y: -1,
    scale: 0.985,
    transition: { type: 'spring' as const, stiffness: 500, damping: 32 },
  },
};

const ICON_VARIANTS = {
  rest: { scale: 1, rotate: 0 },
  hover: {
    scale: 1.1,
    rotate: -6,
    transition: { type: 'spring' as const, stiffness: 460, damping: 22 },
  },
  tap: {
    scale: 0.96,
    rotate: 0,
    transition: { type: 'spring' as const, stiffness: 500, damping: 26 },
  },
};

const ARROW_VARIANTS = {
  rest: { x: 0, opacity: 0.75 },
  hover: {
    x: 4,
    opacity: 1,
    transition: { type: 'spring' as const, stiffness: 450, damping: 25 },
  },
  tap: {
    x: 2,
    opacity: 1,
  },
};

const PDF_QUICK_ACTIONS: ToolId[] = [
  'edit-pdf',
  'pdf-to-word',
  'pdf-to-excel',
  'pdf-to-pptx',
  'compress-pdf',
  'split-pdf',
  'pdf-to-images',
  'organize-pages',
];

const IMAGE_QUICK_ACTIONS: ToolId[] = [
  'passport-photo',
  'image-compress',
  'image-resize',
  'png-to-jpg',
  'jpg-to-png',
  'image-upscale',
  'image-downscale',
  'images-to-pdf',
];

export function Dashboard({
  recentFiles,
  onSelectTool,
  onOpenAssistant,
  onRemoveRecent,
  onClearRecent,
  focusToolsTrigger = 0,
}: DashboardProps) {
  const { openShareModal } = useShareFile();
  const { language, isUrdu, strings } = useUiLanguage();
  const [categoryFilter, setCategoryFilter] = useState<DashboardCategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDashboardFiles, setPendingDashboardFiles] = useState<{
    kind: 'pdf' | 'image';
    files: File[];
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusToolsTrigger > 0) {
      requestAnimationFrame(() => {
        document.getElementById('all-tools')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        searchInputRef.current?.focus({ preventScroll: true });
      });
    }
  }, [focusToolsTrigger]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filterTabs = useMemo<Array<{ id: DashboardCategoryFilter; label: string }>>(
    () => [
      { id: 'all', label: strings.dashboard.allToolsTab },
      ...HEADER_CATEGORY_GROUPS.map((group) => ({
        id: group.id as DashboardCategoryFilter,
        label: getLocalizedGroupMeta(group, language).label,
      })),
    ],
    [language, strings.dashboard.allToolsTab]
  );

  const visibleTools = useMemo(() => {
    const queryFiltered = !normalizedQuery
      ? PDF_TOOLS
      : PDF_TOOLS.filter((tool) => {
          const matchesEnglish = filterTools([tool], 'all', normalizedQuery).length > 0;
          if (matchesEnglish) return true;
          const urduTitle = getLocalizedToolTitle(tool.id, tool.title, 'ur').toLowerCase();
          return normalizedQuery
            .split(/\s+/)
            .filter(Boolean)
            .every((tok) => urduTitle.includes(tok));
        });

    if (categoryFilter === 'all') {
      return queryFiltered;
    }
    const group = HEADER_CATEGORY_GROUPS.find((g) => g.id === categoryFilter);
    if (!group) return queryFiltered;
    const allowedIds = new Set(group.toolIds);
    return queryFiltered.filter((tool) => allowedIds.has(tool.id));
  }, [categoryFilter, normalizedQuery]);

  const toolGroups = useMemo(
    () => HEADER_CATEGORY_GROUPS.filter((g) => !g.includesAiAssistant),
    []
  );

  const handleDashboardFiles = (files: File[]) => {
    const first = files[0];
    if (!first) return;
    const lower = first.name.toLowerCase();

    if (lower.endsWith('.docx')) {
      onSelectTool('word-to-pdf', files);
      return;
    }
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      onSelectTool('excel-to-pdf', files);
      return;
    }
    if (lower.endsWith('.pptx') || lower.endsWith('.ppt')) {
      onSelectTool('pptx-to-pdf', files);
      return;
    }
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      onSelectTool('html-to-pdf', files);
      return;
    }
    if (
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp')
    ) {
      setPendingDashboardFiles({ kind: 'image', files });
      return;
    }
    if (files.length > 1 && files.every((f) => f.name.toLowerCase().endsWith('.pdf'))) {
      onSelectTool('merge-pdf', files);
      return;
    }
    setPendingDashboardFiles({ kind: 'pdf', files });
  };

  const renderToolCard = (tool: ToolDefinition) => (
    <motion.button
      key={tool.id}
      type="button"
      initial="rest"
      animate="rest"
      whileHover="hover"
      whileTap="tap"
      variants={CARD_VARIANTS}
      onClick={() => onSelectTool(tool.id)}
      className="group text-start bg-white border border-slate-200 hover:border-rose-300 hover:shadow-md hover:shadow-slate-900/5 rounded-xl p-5 transition-colors duration-150 flex flex-col justify-between cursor-pointer will-change-transform"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <motion.div variants={ICON_VARIANTS} className="inline-flex origin-center">
            <ToolIcon toolId={tool.id} />
          </motion.div>
          <motion.span
            variants={ARROW_VARIANTS}
            className="inline-flex shrink-0 mt-1 text-slate-300 group-hover:text-rose-700 transition-colors"
            aria-hidden="true"
          >
            <ArrowRight className="w-4 h-4 rtl:rotate-180" />
          </motion.span>
        </div>
        <h3 className="mt-4 font-display text-base font-semibold text-slate-900 group-hover:text-rose-800 transition-colors">
          {getLocalizedToolTitle(tool.id, tool.title, language)}
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{tool.description}</p>
      </div>
    </motion.button>
  );

  return (
    <MotionConfig reducedMotion="user">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-12">
        {/* Hero + Smart Upload Zone */}
        <section className="space-y-8">
          <div className={`max-w-3xl mx-auto text-center ${isUrdu ? 'space-y-5' : 'space-y-3'}`}>
            <h1
              className={`font-display font-bold tracking-tight text-slate-900 ${
                isUrdu ? 'text-2xl sm:text-4xl' : 'text-3xl sm:text-5xl'
              }`}
              style={{ textWrap: 'balance' }}
            >
              {strings.dashboard.heroTitle}
            </h1>
            <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
              {strings.dashboard.heroSubtitle}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-slate-500 pt-1">
              <span>{strings.dashboard.badgeToolsCount(PDF_TOOLS.length)}</span>
              <span aria-hidden="true">·</span>
              <span>{strings.dashboard.badgeUrduReady}</span>
              <span aria-hidden="true">·</span>
              <span>{strings.dashboard.badgeAiSharing}</span>
            </div>
          </div>

          <div className="max-w-3xl mx-auto">
            {!pendingDashboardFiles ? (
              <FileDropzone
                accept=".pdf,.docx,.xlsx,.xls,.pptx,.ppt,.html,.htm,.png,.jpg,.jpeg,.webp"
                multiple
                title={strings.dashboard.dropTitle}
                subtitle={strings.dashboard.dropSubtitle}
                buttonLabel={strings.dashboard.selectFiles}
                onFilesSelected={handleDashboardFiles}
              />
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {pendingDashboardFiles.files.length === 1
                          ? pendingDashboardFiles.files[0].name
                          : `${pendingDashboardFiles.files.length} files selected (${pendingDashboardFiles.files[0].name})`}
                      </p>
                      <p className="font-mono-tabular text-xs text-slate-500">
                        {formatFileSize(
                          pendingDashboardFiles.files.reduce((sum, f) => sum + f.size, 0)
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDashboardFiles(null)}
                    aria-label="Clear selected file"
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-slate-600">
                    {strings.dashboard.chooseToolFor(pendingDashboardFiles.kind)}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const files = pendingDashboardFiles.files;
                        setPendingDashboardFiles(null);
                        onOpenAssistant(files);
                      }}
                      className="px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {strings.dashboard.askAiAssistant}
                    </button>
                    {(pendingDashboardFiles.kind === 'image'
                      ? IMAGE_QUICK_ACTIONS
                      : PDF_QUICK_ACTIONS
                    ).map((toolId) => {
                      const def = PDF_TOOLS.find((t) => t.id === toolId);
                      const label = getLocalizedToolTitle(toolId, def?.title ?? toolId, language);
                      return (
                        <button
                          key={toolId}
                          type="button"
                          onClick={() => {
                            const files = pendingDashboardFiles.files;
                            setPendingDashboardFiles(null);
                            onSelectTool(toolId, files);
                          }}
                          className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            toolId === 'edit-pdf' || toolId === 'passport-photo'
                              ? 'bg-rose-700 hover:bg-rose-800 text-white'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                    {pendingDashboardFiles.files.length === 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const file = pendingDashboardFiles.files[0];
                          if (!file) return;
                          void browserFileToSharePayload(file, 'Selected File').then((payload) => {
                            openShareModal(payload);
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5 text-rose-700" aria-hidden="true" />
                        <span>{strings.dashboard.shareFile}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* PDF & Image Tools Grid + Search */}
        <section id="all-tools" className="space-y-6 scroll-mt-20">
          <div className="space-y-4 border-b border-slate-200 pb-5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                  {strings.dashboard.allToolsHeading(PDF_TOOLS.length)}
                </h2>
                <p className="text-sm text-slate-600 mt-0.5">{strings.dashboard.allToolsSubtitle}</p>
              </div>

              <div className="relative w-full md:w-80">
                <Search
                  className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                    isUrdu ? 'right-3.5' : 'left-3.5'
                  }`}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  id="tool-search-input"
                  type="text"
                  role="searchbox"
                  aria-label={strings.nav.searchTools}
                  placeholder={strings.dashboard.searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={`w-full py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-rose-600 focus:outline-none shadow-xs ${
                    isUrdu ? 'pr-10 pl-9' : 'pl-10 pr-9'
                  }`}
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className={`absolute top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer ${
                      isUrdu ? 'left-2.5' : 'right-2.5'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Filter tools by category"
              className="flex flex-wrap items-center gap-1.5"
            >
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={categoryFilter === tab.id}
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                    categoryFilter === tab.id
                      ? 'bg-rose-700 text-white border-rose-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {visibleTools.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                {strings.dashboard.noToolsFound(searchQuery.trim())}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('all');
                }}
                className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
              >
                {strings.dashboard.clearSearchShowAll(PDF_TOOLS.length)}
              </button>
            </div>
          ) : categoryFilter === 'all' && !normalizedQuery ? (
            <div className="space-y-10">
              {toolGroups.map((group) => {
                const groupTools = getToolsByIds(group.toolIds);
                const groupMeta = getLocalizedGroupMeta(group, language);
                return (
                  <div key={group.id} className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-bold text-slate-900">
                          {groupMeta.label}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">{groupMeta.subtitle}</p>
                      </div>
                      <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap shrink-0">
                        {strings.dashboard.toolsCountLabel(groupTools.length)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {groupTools.map(renderToolCard)}
                    </div>
                  </div>
                );
              })}

              {/* PDF Intelligence & AI Tools Workspace */}
              {(() => {
                const aiGroup = HEADER_CATEGORY_GROUPS.find((g) => g.includesAiAssistant);
                const aiTools = aiGroup ? getToolsByIds(aiGroup.toolIds) : [];
                const aiMeta = aiGroup ? getLocalizedGroupMeta(aiGroup, language) : null;
                return (
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-bold text-slate-900">
                          {aiMeta?.label ?? 'PDF Intelligence'}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {aiMeta?.subtitle ??
                            'AI summaries, multilingual document translation, Markdown export, and assistant workflows.'}
                        </p>
                      </div>
                      <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap shrink-0">
                        {strings.dashboard.toolsCountLabel(aiTools.length + 1)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {aiTools.map(renderToolCard)}
                      <motion.button
                        type="button"
                        initial="rest"
                        animate="rest"
                        whileHover="hover"
                        whileTap="tap"
                        variants={CARD_VARIANTS}
                        onClick={() => onOpenAssistant()}
                        className="group text-start bg-white border border-slate-200 hover:border-rose-300 hover:shadow-md hover:shadow-slate-900/5 rounded-xl p-5 transition-colors duration-150 flex flex-col justify-between cursor-pointer will-change-transform"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <motion.div
                              variants={ICON_VARIANTS}
                              className="w-11 h-11 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 flex items-center justify-center shrink-0 origin-center"
                            >
                              <Sparkles className="w-5 h-5" aria-hidden="true" />
                            </motion.div>
                            <motion.span
                              variants={ARROW_VARIANTS}
                              className="inline-flex shrink-0 mt-1 text-slate-300 group-hover:text-rose-700 transition-colors"
                              aria-hidden="true"
                            >
                              <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                            </motion.span>
                          </div>
                          <h4 className="mt-4 font-display text-base font-semibold text-slate-900 group-hover:text-rose-800 transition-colors">
                            {strings.dashboard.assistantCardTitle}
                          </h4>
                          <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                            {strings.dashboard.assistantCardDesc}
                          </p>
                        </div>
                      </motion.button>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {visibleTools.map(renderToolCard)}
              {categoryFilter === 'ai-tools' && !normalizedQuery && (
                <motion.button
                  type="button"
                  initial="rest"
                  animate="rest"
                  whileHover="hover"
                  whileTap="tap"
                  variants={CARD_VARIANTS}
                  onClick={() => onOpenAssistant()}
                  className="group text-start bg-white border border-slate-200 hover:border-rose-300 hover:shadow-md hover:shadow-slate-900/5 rounded-xl p-5 transition-colors duration-150 flex flex-col justify-between cursor-pointer will-change-transform"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <motion.div
                        variants={ICON_VARIANTS}
                        className="w-11 h-11 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 flex items-center justify-center shrink-0 origin-center"
                      >
                        <Sparkles className="w-5 h-5" aria-hidden="true" />
                      </motion.div>
                      <motion.span
                        variants={ARROW_VARIANTS}
                        className="inline-flex shrink-0 mt-1 text-slate-300 group-hover:text-rose-700 transition-colors"
                        aria-hidden="true"
                      >
                        <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                      </motion.span>
                    </div>
                    <h4 className="mt-4 font-display text-base font-semibold text-slate-900 group-hover:text-rose-800 transition-colors">
                      {strings.dashboard.assistantCardTitle}
                    </h4>
                    <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                      {strings.dashboard.assistantCardDesc}
                    </p>
                  </div>
                </motion.button>
              )}
            </div>
          )}
        </section>

        {/* Recent Files */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {strings.dashboard.recentFiles}
              </h2>
            </div>

            {recentFiles.length > 0 && (
              <button
                type="button"
                onClick={onClearRecent}
                className="text-xs font-medium text-slate-600 hover:text-red-700 transition-colors cursor-pointer"
              >
                {strings.dashboard.clearAll}
              </button>
            )}
          </div>

          {recentFiles.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-8 text-center">
              <p className="text-sm text-slate-600">{strings.dashboard.recentEmpty}</p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-start border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4 text-start">{strings.dashboard.colFileName}</th>
                      <th className="py-2.5 px-4 text-start">{strings.dashboard.colToolUsed}</th>
                      <th className="py-2.5 px-4 text-end">{strings.dashboard.colSize}</th>
                      <th className="py-2.5 px-4 text-end">{strings.dashboard.colProcessed}</th>
                      <th className="py-2.5 px-4 text-end">{strings.dashboard.colAction}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {recentFiles.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 font-medium text-slate-900 max-w-[240px] truncate">
                          {entry.name}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <button
                            type="button"
                            onClick={() => onSelectTool(entry.toolId)}
                            className="text-slate-700 hover:text-rose-700 hover:underline cursor-pointer"
                          >
                            {getLocalizedToolTitle(entry.toolId, entry.toolTitle, language)}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-end font-mono-tabular text-xs text-slate-600">
                          {formatFileSize(entry.size)}
                        </td>
                        <td className="py-3 px-4 text-end font-mono-tabular text-xs text-slate-500">
                          {new Date(entry.processedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3 px-4 text-end">
                          <button
                            type="button"
                            onClick={() => onRemoveRecent(entry.id)}
                            aria-label={`Remove ${entry.name} from recent files`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-500 hover:text-red-700 rounded hover:bg-red-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{strings.dashboard.remove}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </main>
    </MotionConfig>
  );
}
