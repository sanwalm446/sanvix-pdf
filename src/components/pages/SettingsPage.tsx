import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Globe, Sparkles, Trash2, Upload, Volume2 } from 'lucide-react';
import type {
  AppSettings,
  CompressionLevel,
  UiLanguage,
  UrduFontPreference,
} from '../../types/pdf';
import { arrayBufferToBase64 } from '../../utils/settingsStorage';
import { getUiStrings } from '../../utils/uiTranslations';

interface SettingsPageProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onClearRecent: () => void;
}

export function SettingsPage({
  settings,
  onUpdateSettings,
  onClearRecent,
}: SettingsPageProps) {
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const [serverFonts, setServerFonts] = useState<{
    jameelNooriSystemInstalled: boolean;
    notoNastaliqAvailable: boolean;
    notoNaskhAvailable: boolean;
  } | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const isUrdu = settings.uiLanguage === 'ur';
  const t = getUiStrings(settings.uiLanguage).settings;

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => {
        if (data?.fonts) setServerFonts(data.fonts);
      })
      .catch(() => {
        // Ignore transient health check errors
      });
  }, []);

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 3500);
  };

  const handleLanguageChange = (nextLang: UiLanguage) => {
    if (nextLang === settings.uiLanguage) return;
    onUpdateSettings({
      ...settings,
      uiLanguage: nextLang,
    });
    const nextStrings = getUiStrings(nextLang).settings.notices;
    flashSaved(nextLang === 'ur' ? nextStrings.languageUr : nextStrings.languageEn);
  };

  const handleUploadCustomFont = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(ttf|otf)$/i.test(file.name)) {
      flashSaved(t.notices.invalidFont);
      return;
    }
    const buf = await file.arrayBuffer();
    const b64 = arrayBufferToBase64(buf);
    onUpdateSettings({
      ...settings,
      urduFont: 'jameel-noori-nastaleeq',
      customNastaleeqFontName: file.name,
      customNastaleeqFontBase64: b64,
    });
    flashSaved(t.notices.loadedFont(file.name));
  };

  return (
    <main
      dir={isUrdu ? 'rtl' : 'ltr'}
      className={`max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-8 ${
        isUrdu ? 'font-urdu' : ''
      }`}
    >
      <div className={`${isUrdu ? 'space-y-2.5' : 'space-y-1.5'} border-b border-slate-200 pb-6`}>
        <h1 className="font-display text-3xl font-bold text-slate-900">{t.pageTitle}</h1>
        <p className="text-sm text-slate-600">{t.pageSubtitle}</p>
      </div>

      {savedNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-2 text-sm text-emerald-900"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Interface Language Toggle (English / Urdu) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {t.interfaceLanguageHeading}
              </h2>
            </div>
            <p className="text-sm text-slate-600">{t.interfaceLanguageDesc}</p>
          </div>
          {isUrdu && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 shrink-0">
              {t.urduFontActiveBadge}
            </span>
          )}
        </div>

        <div
          role="radiogroup"
          aria-label={t.interfaceLanguageLabel}
          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          <button
            type="button"
            role="radio"
            aria-checked={settings.uiLanguage === 'en'}
            onClick={() => handleLanguageChange('en')}
            className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
              settings.uiLanguage === 'en'
                ? 'border-rose-700 bg-rose-50/70 ring-1 ring-rose-700'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">{t.englishOption}</span>
              <span
                className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                  settings.uiLanguage === 'en' ? 'border-rose-700' : 'border-slate-300'
                }`}
              >
                {settings.uiLanguage === 'en' && (
                  <span className="w-2 h-2 rounded-full bg-rose-700" />
                )}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">{t.englishHint}</p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={settings.uiLanguage === 'ur'}
            onClick={() => handleLanguageChange('ur')}
            className={`text-right rounded-xl border p-4 transition-colors cursor-pointer font-urdu ${
              settings.uiLanguage === 'ur'
                ? 'border-rose-700 bg-rose-50/70 ring-1 ring-rose-700'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2" dir="rtl">
              <span className="text-base font-semibold text-slate-900">{t.urduOption}</span>
              <span
                className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                  settings.uiLanguage === 'ur' ? 'border-rose-700' : 'border-slate-300'
                }`}
              >
                {settings.uiLanguage === 'ur' && (
                  <span className="w-2 h-2 rounded-full bg-rose-700" />
                )}
              </span>
            </div>
            <p dir="rtl" className="text-xs text-slate-600 mt-1">
              {t.urduHint}
            </p>
          </button>
        </div>
      </section>

      {/* Urdu Typography & Jameel Noori Nastaleeq */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">{t.urduFontHeading}</h2>
          <p className="text-sm text-slate-600 mt-1">{t.urduFontDesc}</p>
        </div>

        <div>
          <label
            htmlFor="settings-urdu-font"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            {t.preferredUrduFont}
          </label>
          <select
            id="settings-urdu-font"
            value={settings.urduFont}
            onChange={(e) => {
              onUpdateSettings({
                ...settings,
                urduFont: e.target.value as UrduFontPreference,
              });
              flashSaved(t.notices.urduFontUpdated);
            }}
            className="w-full sm:w-96 rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="jameel-noori-nastaleeq">{t.fontOptJameel}</option>
            <option value="noto-nastaliq-urdu">{t.fontOptNotoNastaliq}</option>
            <option value="noto-naskh-arabic">{t.fontOptNotoNaskh}</option>
          </select>
        </div>

        {/* Live Urdu Nastaleeq Preview */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
          <p className="text-xs font-medium text-slate-500">{t.livePreviewLabel}</p>
          <p
            dir="rtl"
            style={{
              fontFamily:
                settings.urduFont === 'noto-naskh-arabic'
                  ? '"Sanvix Naskh", "Noto Naskh Arabic", sans-serif'
                  : settings.urduFont === 'noto-nastaliq-urdu'
                  ? '"Sanvix Nastaliq", "Noto Nastaliq Urdu", serif'
                  : '"Jameel Noori Nastaleeq", "Sanvix Nastaliq", "Noto Nastaliq Urdu", serif',
            }}
            className="text-xl text-slate-900 leading-loose"
          >
            سانوکس پی ڈی ایف — اردو نستعلیق اور Sanvix PDF دستاویزات کی درست ترتیب۔
          </p>
        </div>

        {/* Optional Licensed Jameel Noori TTF Upload */}
        <div className="border-t border-slate-200 pt-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-slate-900">{t.customFontTitle}</p>
              <p className="text-xs text-slate-600 mt-0.5">
                {settings.customNastaleeqFontName
                  ? t.customFontActive(settings.customNastaleeqFontName)
                  : serverFonts?.jameelNooriSystemInstalled
                  ? t.customFontHostInstalled
                  : t.customFontFallback(
                      serverFonts?.notoNastaliqAvailable
                        ? 'Noto Nastaliq Urdu (OpenType)'
                        : 'Noto Naskh Arabic'
                    )}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fontInputRef}
                type="file"
                accept=".ttf,.otf"
                className="sr-only"
                onChange={(e) => {
                  void handleUploadCustomFont(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fontInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t.uploadTtf}</span>
              </button>

              {settings.customNastaleeqFontName && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({
                      ...settings,
                      customNastaleeqFontName: null,
                      customNastaleeqFontBase64: null,
                    });
                    flashSaved(t.notices.removedCustomFont);
                  }}
                  className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                  aria-label="Remove custom font"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Default Processing Preferences */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          {t.processingDefaultsHeading}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="settings-compression"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.defaultCompression}
            </label>
            <select
              id="settings-compression"
              value={settings.defaultCompression}
              onChange={(e) => {
                onUpdateSettings({
                  ...settings,
                  defaultCompression: e.target.value as CompressionLevel,
                });
                flashSaved(t.notices.compressionSaved);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="low">{t.compressionLow}</option>
              <option value="medium">{t.compressionMedium}</option>
              <option value="high">{t.compressionHigh}</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-img-fmt"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {t.defaultImageFormat}
            </label>
            <select
              id="settings-img-fmt"
              value={settings.defaultImageFormat}
              onChange={(e) => {
                onUpdateSettings({
                  ...settings,
                  defaultImageFormat: e.target.value as 'png' | 'jpg',
                });
                flashSaved(t.notices.imageFormatSaved);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="png">{t.imageFormatPng}</option>
              <option value="jpg">{t.imageFormatJpg}</option>
            </select>
          </div>
        </div>
      </section>

      {/* AI Assistant Voice & Conversation */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-rose-700" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">{t.voiceHeading}</h2>
            <p className="text-sm text-slate-600 mt-1">{t.voiceDesc}</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div className="flex items-start gap-2.5">
            <Volume2 className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-slate-900">{t.voiceAutoSpeakLabel}</p>
              <p className="text-xs text-slate-600">{t.voiceAutoSpeakDesc}</p>
            </div>
          </div>

          <input
            type="checkbox"
            aria-label={t.voiceAutoSpeakLabel}
            checked={!settings.assistantVoiceMuted}
            onChange={(e) => {
              const speakEnabled = e.target.checked;
              onUpdateSettings({ ...settings, assistantVoiceMuted: !speakEnabled });
              flashSaved(speakEnabled ? t.notices.voiceEnabled : t.notices.voiceMuted);
            }}
            className="w-4 h-4 accent-rose-700 cursor-pointer shrink-0"
          />
        </div>

        <p className="text-xs text-slate-500 border-t border-slate-100 pt-3">{t.voiceReadyNote}</p>
      </section>

      {/* Privacy & History */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-900">{t.privacyHeading}</h2>

        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900">{t.keepRecentLabel}</p>
            <p className="text-xs text-slate-600">{t.keepRecentDesc}</p>
          </div>

          <input
            type="checkbox"
            aria-label={t.keepRecentLabel}
            checked={settings.saveRecentHistory}
            onChange={(e) => {
              onUpdateSettings({ ...settings, saveRecentHistory: e.target.checked });
              flashSaved(t.notices.historyUpdated);
            }}
            className="w-4 h-4 accent-rose-700 cursor-pointer"
          />
        </div>

        <div className="pt-3 border-t border-slate-100 space-y-3">
          <p className="text-xs text-slate-500 leading-relaxed">
            <strong>{t.analyticsNoticeLabel}</strong> {t.analyticsNoticeBody}
          </p>
          <button
            type="button"
            onClick={() => {
              onClearRecent();
              flashSaved(t.notices.historyCleared);
            }}
            className="px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg cursor-pointer"
          >
            {t.clearRecentBtn}
          </button>
        </div>
      </section>
    </main>
  );
}

