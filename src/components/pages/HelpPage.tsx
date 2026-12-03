import { HelpCircle } from 'lucide-react';
import { useUiLanguage } from '../UiLanguageContext';

interface HelpPageProps {
  onOpenSettings: () => void;
  onOpenEditor: () => void;
}

const FAQS = [
  {
    q: 'How does Edit Existing Text differ from Add New Text?',
    a: 'In Edit Existing Text mode, clicking a word or line opens an inline editor at that exact location and modifies or removes the underlying PDF text operator. Add New Text is a separate mode for inserting brand-new text anywhere on the page.',
  },
  {
    q: 'Why does Sanvix PDF ask to run OCR on some PDFs?',
    a: 'Scanned PDFs contain page images without a selectable text layer. When a page has no embedded text, Sanvix PDF detects this automatically and lets you run English + Urdu OCR to recognize editable lines.',
  },
  {
    q: 'How do I get Jameel Noori Nastaleeq when editing or converting Urdu documents?',
    a: 'Sanvix PDF prioritizes Jameel Noori Nastaleeq when installed on your device or uploaded as a licensed TTF file in Settings. When unavailable, it falls back seamlessly to Noto Nastaliq Urdu with full HarfBuzz OpenType shaping.',
  },
  {
    q: 'What happens if an existing PDF uses a subsetted font?',
    a: 'If your new text uses characters not included in the PDF’s original subsetted font (such as adding Urdu letters into an English PDF), Sanvix PDF removes the old text from the content stream and renders the replacement cleanly using an embedded Unicode/Nastaleeq font, reporting the action in the summary.',
  },
  {
    q: 'Are my uploaded documents saved on a server?',
    a: 'No. Client-side tools run entirely in your browser, and server-side conversions process files in isolated memory/temporary storage that is wiped immediately after your file is returned.',
  },
];

export function HelpPage({ onOpenSettings, onOpenEditor }: HelpPageProps) {
  const { strings } = useUiLanguage();

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-8">
      <div className="space-y-2 border-b border-slate-200 pb-6">
        <div className="flex items-center gap-2.5 text-rose-700">
          <HelpCircle className="w-5 h-5" aria-hidden="true" />
          <span className="text-sm font-semibold">{strings.help.badge}</span>
        </div>
        <h1 className="font-display text-3xl font-bold text-slate-900">
          {strings.help.title}
        </h1>
        <p className="text-sm text-slate-600">{strings.help.subtitle}</p>
      </div>

      <div className="space-y-4">
        {FAQS.map((item) => (
          <div key={item.q} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h2 className="font-display text-base font-semibold text-slate-900">{item.q}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{item.a}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 pt-2">
        <button
          type="button"
          onClick={onOpenEditor}
          className="px-4 py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
        >
          {strings.help.openEditPdf}
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-lg cursor-pointer"
        >
          {strings.help.configureUrduSettings}
        </button>
      </div>
    </main>
  );
}
