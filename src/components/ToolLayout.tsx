import type { ReactNode } from 'react';
import { ArrowLeft, Share2 } from 'lucide-react';
import type { ToolId } from '../types/pdf';
import { ToolIcon } from './ToolIcon';
import { useShareFile } from './ShareContext';
import { useUiLanguage } from './UiLanguageContext';

interface ToolLayoutProps {
  toolId: ToolId;
  title: string;
  description: string;
  onBack: () => void;
  actions?: ReactNode;
  children: ReactNode;
}

export function ToolLayout({
  toolId,
  title,
  description,
  onBack,
  actions,
  children,
}: ToolLayoutProps) {
  const { workspaceFile, openShareModal } = useShareFile();
  const { strings } = useUiLanguage();

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="flex items-start gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={strings.toolLayout.backToDashboard}
            className="mt-0.5 inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 shrink-0 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </button>
          <ToolIcon toolId={toolId} />
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 truncate">
              {title}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">{description}</p>
          </div>
        </div>

        {(actions || workspaceFile) && (
          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            {actions}
            {workspaceFile && (
              <button
                type="button"
                onClick={() => openShareModal(workspaceFile)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-rose-700" />
                <span>{strings.toolLayout.share}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {children}
    </main>
  );
}
