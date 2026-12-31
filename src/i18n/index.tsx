/**
 * Centralized localization for the desktop window.
 *
 * Persian is the default and the layout is RTL-first; English is a complete secondary
 * locale that flips the document to LTR. The choice is stored per-device in localStorage
 * and applied to `<html lang/dir>` so native form controls, scrollbars and text direction
 * all follow the selected language. Components must render text through `useI18n().t` —
 * hardcoded UI strings are what produced the inconsistent mixed-language screens this
 * redesign replaces.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { fa } from './fa';
import { en } from './en';

export type Locale = 'fa' | 'en';
export type TFunction = (key: string, params?: Record<string, string | number>) => string;

const catalogs: Record<Locale, Record<string, string>> = { fa, en };
export const LOCALE_STORAGE_KEY = 'menuvex-locale';

/** The stored locale without React (error formatting in plain helpers reads this). */
export function storedLocale(): Locale {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY) === 'en' ? 'en' : 'fa';
  } catch {
    return 'fa';
  }
}

export function translate(
  locale: Locale,
  key: string,
  params?: Record<string, string | number>,
): string {
  const template = catalogs[locale][key] ?? catalogs.fa[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** True when a catalog entry exists — used by the error describer to detect unmapped codes. */
export function hasMessage(locale: Locale, key: string): boolean {
  return key in catalogs[locale] || key in catalogs.fa;
}

export function localeTag(locale: Locale): string {
  return locale === 'fa' ? 'fa-IR' : 'en-US';
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: TFunction;
  dir: 'rtl' | 'ltr';
  formatNumber: (value: number) => string;
  formatDateTime: (value: Date | number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => storedLocale());

  useEffect(() => {
    document.documentElement.lang = locale === 'fa' ? 'fa' : 'en';
    document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      /* storage unavailable (preview) — locale still applies to this session */
    }
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const tag = localeTag(locale);
    return {
      locale,
      setLocale,
      dir: locale === 'fa' ? 'rtl' : 'ltr',
      t: (key, params) => translate(locale, key, params),
      formatNumber: (n) => n.toLocaleString(tag),
      formatDateTime: (v) => new Date(v).toLocaleString(tag),
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside <I18nProvider>');
  }
  return ctx;
}
