import { FileCheck2, Languages, Lock, Layers } from 'lucide-react';
import { PDF_TOOLS } from '../../data/toolsCatalog';
import { useUiLanguage } from '../UiLanguageContext';

interface AboutPageProps {
  onBackToTools: () => void;
}

export function AboutPage({ onBackToTools }: AboutPageProps) {
  const { strings } = useUiLanguage();

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-10">
      <div className="space-y-3 border-b border-slate-200 pb-6">
        <h1 className="font-display text-3xl font-bold text-slate-900">{strings.about.title}</h1>
        <p className="text-base text-slate-600 max-w-2xl leading-relaxed">
          {strings.about.subtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-2.5">
          <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-100 text-rose-700 flex items-center justify-center">
            <FileCheck2 className="w-5 h-5" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            In-Place PDF Content Editing
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Edit or delete existing words and lines directly at their original coordinates inside the PDF content stream—preserving page dimensions, embedded fonts, and surrounding layout.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-2.5">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center">
            <Languages className="w-5 h-5" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Urdu Nastaleeq & BiDi Shaping
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Built with HarfBuzz OpenType shaping and Unicode Bidirectional reordering so Urdu ligatures, diagonal Nastaleeq baselines, and mixed Urdu-English lines render cleanly.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-2.5">
          <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center">
            <Layers className="w-5 h-5" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            {PDF_TOOLS.length} Integrated Document &amp; Image Workflows
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Convert between PDF, Word, Excel, PowerPoint, and HTML, merge, split, compress, OCR, sign, redact, protect, compare, and create passport-size print sheets in one place.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-2.5">
          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Zero Persistent Document Storage &amp; Privacy-Safe Analytics
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Page merging, splitting, rotation, and image conversions run directly in your browser. Server-assisted conversions discard file buffers immediately after returning your download. Sanvix PDF records only privacy-safe aggregate visit and tool-operation counts (never document contents or personal files).
          </p>
        </div>
      </div>

      <div>
        <button
          type="button"
          onClick={onBackToTools}
          className="px-5 py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
        >
          {strings.about.exploreAll(PDF_TOOLS.length)}
        </button>
      </div>
    </main>
  );
}
