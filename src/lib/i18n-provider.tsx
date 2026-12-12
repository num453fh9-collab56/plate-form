"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { createExternalStore } from "./external-store";
import type { Dict } from "./i18n";

export interface Language {
  code: string;
  label: string;
  native: string;
  dir: "ltr" | "rtl";
}

export const LANGUAGES = [
  { code: "EN", label: "English", native: "English", dir: "ltr" },
  { code: "ZH", label: "Chinese", native: "中文", dir: "ltr" },
] as const satisfies readonly Language[];

export type Lang = (typeof LANGUAGES)[number]["code"];

const STORAGE_KEY = "wv_lang";

const CODES = new Set<string>(LANGUAGES.map((entry) => entry.code));

function isLang(value: unknown): value is Lang {
  return typeof value === "string" && CODES.has(value);
}

function readLang(): Lang {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isLang(raw) ? raw : "EN";
  } catch {
    return "EN";
  }
}

function persistLang(lang: Lang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage unavailable */
  }
}

const langStore = createExternalStore<Lang>(readLang, "EN");

interface LanguagePreferences {
  lang: Lang;
  setLang: (lang: Lang) => void;
  dictionary?: Dict;
}

const I18nContext = createContext<LanguagePreferences | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore(
    langStore.subscribe,
    langStore.getSnapshot,
    langStore.getServerSnapshot,
  );

  useEffect(() => {
    const entry = LANGUAGES.find((item) => item.code === lang);
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang.toLowerCase();
      document.documentElement.dir = entry?.dir ?? "ltr";
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    langStore.set(next);
    persistLang(next);
  }, []);

  const [chinese, setChinese] = useState<Dict>();
  useEffect(() => {
    if (lang !== "ZH" || chinese) return;
    let cancelled = false;
    void import("./i18n-zh").then(({ default: dictionary }) => {
      if (!cancelled) setChinese(dictionary);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [lang, chinese]);

  const dictionary = lang === "ZH" ? chinese : undefined;
  const value = useMemo(() => ({ lang, setLang, dictionary }), [lang, setLang, dictionary]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useLanguagePreferences(): LanguagePreferences {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return context;
}
