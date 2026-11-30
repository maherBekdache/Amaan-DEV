// English / Arabic for the phone app. Strings are written in English in the code and looked up in
// i18n.ar.ts (a missing entry shows the English text). The analysis texts produced by the rules are
// translated by @amaan/core's localize (shared with the web app). The choice is remembered.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { localizeMessage, localizeSignal, type Lang, type Signal } from "@amaan/core";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AR } from "./i18n.ar";

type Vars = Record<string, string | number>;
const KEY = "amaan.lang";

const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;

interface I18n {
  lang: Lang;
  rtl: boolean;
  setLang: (l: Lang) => void;
  t: (text: string, vars?: Vars) => string;
  sig: (s: Signal) => Signal;
  msg: (text: string) => string;
}

const Ctx = createContext<I18n | null>(null);

function deviceLang(): Lang {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("ar") ? "ar" : "en";
  } catch {
    return "en";
  }
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(deviceLang);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => (v === "ar" || v === "en") && setLangState(v), () => {});
  }, []);
  const value = useMemo<I18n>(() => ({
    lang,
    rtl: lang === "ar",
    setLang: (l) => {
      setLangState(l);
      AsyncStorage.setItem(KEY, l).catch(() => {});
    },
    t: (text, vars) => fill(lang === "ar" ? AR[text] ?? text : text, vars),
    sig: (s) => localizeSignal(s, lang),
    msg: (text) => localizeMessage(text, lang),
  }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside LangProvider");
  return v;
}
