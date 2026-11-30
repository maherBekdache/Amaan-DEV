import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { localizeMessage, localizeSignal, type Lang } from "@amaan/localize";
import type { AnalyzedItem, Signal } from "../types";
import { AR } from "./i18n.ar";

// English / Arabic for the web app. Strings are written in English in the code and looked up in
// i18n.ar.ts; a missing entry shows the English text, never a blank. {name} placeholders are filled
// from `vars`. The analysis texts that come from the rules are translated by @amaan/localize
// (packages/core/src/localize.ts), shared with the phone app.

export type { Lang };
type Vars = Record<string, string | number>;

const KEY = "amaan.lang";

function fill(text: string, vars?: Vars): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

export function translate(lang: Lang, text: string, vars?: Vars): string {
  return fill(lang === "ar" ? AR[text] ?? text : text, vars);
}

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (text: string, vars?: Vars) => string;
  sig: (s: Signal) => Signal;
  msg: (text: string) => string;
  summary: (item: AnalyzedItem) => string;
  time: (iso: string) => string;
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    /* storage blocked */
  }
  return navigator.language?.toLowerCase().startsWith("ar") ? "ar" : "en";
}

const Ctx = createContext<I18n | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* a remembered choice is only a convenience */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = lang === "ar" ? "أمان" : "Amaan";
  }, [lang]);

  const value = useMemo<I18n>(() => ({
    lang,
    setLang,
    t: (text, vars) => translate(lang, text, vars),
    sig: (s) => localizeSignal(s, lang),
    msg: (text) => localizeMessage(text, lang),
    // An item's summary is usually one of its signal titles: translate it through that signal.
    summary: (item) => {
      const s = item.signals.find((x) => x.title === item.summary);
      return s ? localizeSignal(s, lang).title : localizeMessage(item.summary, lang);
    },
    time: (iso) => new Date(iso).toLocaleTimeString(lang === "ar" ? "ar-LB" : undefined),
  }), [lang, setLang]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside LangProvider");
  return v;
}

/** English | العربية switch for the header. */
export function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <div role="group" aria-label="Language / اللغة" className="flex shrink-0 rounded-full border border-line bg-surface p-0.5 text-xs font-medium">
      {(["en", "ar"] as const).map((l) => (
        <button
          key={l}
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          lang={l}
          className={`min-h-10 rounded-full px-3 ${lang === l ? "bg-primary text-on-primary shadow-sm" : "text-muted hover:bg-sunken hover:text-ink"}`}
        >
          {l === "en" ? "English" : "العربية"}
        </button>
      ))}
    </div>
  );
}
