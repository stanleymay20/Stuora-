import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { de, en, type MessageKey } from './messages';

export type Language = 'de' | 'en';
/** BCP 47 tag for dates and numbers in the app language (not the browser's). */
export const localeTag = (language: Language) => (language === 'de' ? 'de-DE' : 'en-GB');
export const LANGUAGE_KEY = 'gismate:language';
const catalogues: Record<Language, Record<MessageKey, string>> = { de, en };

/** The device's preferred language: German if it starts with "de", otherwise English. */
export function deviceLanguage(): Language {
  try { return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('de') ? 'de' : 'en'; }
  catch { return 'en'; }
}
const isLanguage = (value: unknown): value is Language => value === 'de' || value === 'en';

/** On the web the stored choice is read synchronously, so the first frame is already in the right language. */
export function initialLanguage(): Language {
  if (Platform.OS === 'web') {
    try { const stored = globalThis.localStorage?.getItem(LANGUAGE_KEY); if (isLanguage(stored)) return stored; } catch { /* private mode */ }
  }
  return deviceLanguage();
}

export function translate(language: Language, key: MessageKey, vars: Record<string, string | number> = {}): string {
  return catalogues[language][key].replace(/\{(\w+)\}/g, (match, name: string) => name in vars ? String(vars[name]) : match);
}

/**
 * Some pure modules (photo upload, group files, email-link notice, journey planner) return fixed
 * English sentences. Shown through this, a sentence that matches an English catalogue entry
 * appears in the current language; anything else (user content, server text) is returned unchanged.
 */
let english: Map<string, MessageKey> | null = null;
export function translateKnown(language: Language, text: string): string {
  if (language === 'en' || !text) return text;
  english ??= new Map((Object.keys(catalogues.en) as MessageKey[]).map(key => [catalogues.en[key], key] as const).reverse());
  const key = english.get(text);
  return key ? catalogues[language][key] : text;
}

type LanguageContextValue = {
  language: Language;
  setLanguage: (next: Language) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
};
const LanguageContext = createContext<LanguageContextValue>({
  language: 'en', setLanguage: () => undefined, t: (key, vars) => translate('en', key, vars),
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);
  useEffect(() => {
    // Native: restore the stored choice (the device language applies until then).
    if (Platform.OS === 'web') return;
    let active = true;
    AsyncStorage.getItem(LANGUAGE_KEY).then(stored => { if (active && isLanguage(stored)) setLanguageState(stored); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    // WCAG 3.1.1: the page language follows the interface language.
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = language;
  }, [language]);
  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    void AsyncStorage.setItem(LANGUAGE_KEY, next).catch(() => undefined);   // remembered on this device
  }, []);
  const value = useMemo<LanguageContextValue>(() => ({
    language, setLanguage, t: (key, vars) => translate(language, key, vars),
  }), [language, setLanguage]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export const useLanguage = () => useContext(LanguageContext);
