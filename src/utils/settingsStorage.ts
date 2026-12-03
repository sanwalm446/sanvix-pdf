import type { AppSettings } from '../types/pdf';

const SETTINGS_KEY = 'sanvix_pdf_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  uiLanguage: 'en',
  urduFont: 'jameel-noori-nastaleeq',
  customNastaleeqFontName: null,
  customNastaleeqFontBase64: null,
  defaultCompression: 'medium',
  saveRecentHistory: true,
  defaultImageFormat: 'png',
  assistantAvatarDataUrl: null,
  assistantVoiceMuted: false,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      uiLanguage: parsed.uiLanguage === 'ur' ? 'ur' : 'en',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Handle storage quota limits cleanly if custom font is very large
    const compact: AppSettings = {
      ...settings,
      customNastaleeqFontBase64: null,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(compact));
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
