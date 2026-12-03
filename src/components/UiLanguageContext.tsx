import { createContext, useContext, type ReactNode } from 'react';
import type { UiLanguage } from '../types/pdf';
import { getUiStrings, type UiStrings } from '../utils/uiTranslations';

interface UiLanguageContextValue {
  language: UiLanguage;
  isUrdu: boolean;
  strings: UiStrings;
}

const DEFAULT_VALUE: UiLanguageContextValue = {
  language: 'en',
  isUrdu: false,
  strings: getUiStrings('en'),
};

const UiLanguageContext = createContext<UiLanguageContextValue>(DEFAULT_VALUE);

export function UiLanguageProvider({
  language,
  children,
}: {
  language: UiLanguage;
  children: ReactNode;
}) {
  const value: UiLanguageContextValue = {
    language,
    isUrdu: language === 'ur',
    strings: getUiStrings(language),
  };

  return <UiLanguageContext.Provider value={value}>{children}</UiLanguageContext.Provider>;
}

export function useUiLanguage(): UiLanguageContextValue {
  return useContext(UiLanguageContext);
}
