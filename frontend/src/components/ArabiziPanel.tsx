import { useEffect, useMemo, useState } from "react";
import { ApiError, arabizi } from "../lib/api";
import { useI18n } from "../lib/i18n";
import Icon from "./Icon";
import type { ArabiziEngine, ArabiziResult } from "../types";

const SAMPLES = [
  "Yerfa3 Ye7ke yel3ab",
  "mar7aba kifak bade eb3atlak el file bas ma 3ende internet hala2",
  "fi meshkle bel internet w ma 3am yechteghil el app",
  "ra7 3al jam3a mbere7",
];

const LOOK: Record<string, string> = {
  lexicon: "hover:bg-primary-soft",
  rules: "underline decoration-warning decoration-dotted decoration-2 underline-offset-8 hover:bg-warning-soft",
  english: "text-muted hover:bg-sunken",
};

function loadEngine(): ArabiziEngine {
  try {
    const v = localStorage.getItem("amaan.arabiziEngine");
    return v === "ai" || v === "rules" ? v : "auto";
  } catch {
    return "auto";
  }
}

/** Arabizi -> Arabic letters, live as you type. AI model or rules; with rules, click a word for other spellings. */
export default function ArabiziPanel() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [engine, setEngineState] = useState<ArabiziEngine>(loadEngine);
  const [res, setRes] = useState<ArabiziResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const setEngine = (e: ArabiziEngine) => {
    setEngineState(e);
    try {
      localStorage.setItem("amaan.arabiziEngine", e);
    } catch {
      /* a remembered choice is only a convenience */
    }
  };

  useEffect(() => {
    if (!text.trim()) {
      setRes(null);
      setError(null);
      return;
    }
    const ctl = new AbortController();
    const id = setTimeout(() => {
      arabizi(text, engine, ctl.signal)
        .then((r) => {
          setRes(r);
          setPicked({});
          setOpen(null);
          setError(null);
        })
        .catch((e) => {
          if (!ctl.signal.aborted) setError(e instanceof ApiError ? e.message : t("Conversion failed."));
        });
    }, 250);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [text, engine]);

  const output = useMemo(
    () => res?.parts.map((p) => (p.word === null ? p.text : picked[p.word] ?? p.text)).join("") ?? "",
    [res, picked],
  );
  const shownEngine = res?.engine ?? (engine === "rules" ? "rules" : "ai");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard blocked: the text can still be selected by hand */
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="card p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <div className="flex gap-1 rounded-md bg-sunken p-1" role="group">
            {(["ai", "rules"] as const).map((e) => (
              <button
                key={e}
                onClick={() => setEngine(e)}
                disabled={e === "ai" && res !== null && !res.ai_available}
                aria-pressed={shownEngine === e} className={`min-h-9 rounded-sm px-3 py-1 font-medium ${shownEngine === e ? "bg-surface shadow-sm" : "text-muted hover:text-ink"} disabled:opacity-40`}
              >
                {t(e === "ai" ? "AI model" : "Rules")}
              </button>
            ))}
          </div>
          {res && !res.ai_available && <span className="text-xs text-subtle">{t("AI model not installed")}</span>}
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="yerfa3 ye7ke yel3ab"
          rows={4}
          dir="ltr"
          spellCheck={false}
          className="field resize-y text-base"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {SAMPLES.map((s) => (
            <button
              key={s}
              onClick={() => setText(s)}
              className="chip accent-primary min-h-9 px-3 text-xs" dir="ltr"
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-danger/30 bg-danger-soft p-4 text-danger-ink">{error}</div>}

      {res && (
        <div className="card animate-in p-5 sm:p-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h3 className="title-bar text-lg font-semibold">{t("Arabic")}</h3>
            {res.engine === "rules" ? (
              <span className="flex items-center gap-3 text-xs text-muted">
                <span className="underline decoration-warning decoration-dotted decoration-2 underline-offset-4">
                  {t("spelled by rules")}
                </span>
                <span className="text-subtle">{t("English kept")}</span>
              </span>
            ) : (
              res.confidence !== null && (
                <span className="text-xs text-muted">{t("confidence {n}%", { n: Math.round(res.confidence * 100) })}</span>
              )
            )}
            <button
              onClick={copy}
              className="btn btn-secondary btn-sm ms-auto"
            >
              {t(copied ? "Copied" : "Copy")}
            </button>
          </div>

          <p dir="rtl" lang="ar" className="text-2xl leading-[2.6rem]">
            {res.parts.map((p, i) => {
              if (p.word === null) return <span key={i}>{p.text}</span>;
              const w = res.words[p.word];
              const shown = picked[p.word] ?? p.text;
              const choices = [w.out, ...w.alternatives].filter((c) => c !== shown);
              return (
                <span key={i} className="relative inline-block">
                  <button
                    onClick={() => setOpen(open === p.word ? null : p.word)}
                    title={w.src}
                    className={`rounded px-0.5 ${LOOK[w.source] ?? ""} ${open === p.word ? "bg-primary-soft" : ""}`}
                  >
                    {shown}
                  </button>
                  {open === p.word && choices.length > 0 && (
                    <span className="absolute right-0 top-full z-10 mt-1 flex min-w-max flex-col rounded-xl border border-line bg-surface p-1 text-lg shadow-lg">
                      <span dir="ltr" className="px-2 pb-1 text-left text-xs text-subtle">{w.src}</span>
                      {choices.map((c) => (
                        <button
                          key={c}
                          onClick={() => {
                            setPicked((old) => ({ ...old, [p.word as number]: c }));
                            setOpen(null);
                          }}
                          className="rounded-lg px-3 py-1 text-right hover:bg-primary-soft"
                        >
                          {c}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
              );
            })}
          </p>

          {(res.flags.length > 0 || res.uncertain.length > 0) && (
            <div className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-xs">
              {res.flags.map((f, i) => (
                <span key={i} className="flex items-center gap-1.5 text-warning-ink"><Icon name="warning" className="h-3.5 w-3.5" /> {f}</span>
              ))}
              {res.uncertain.map((u, i) => (
                <span key={i} className="text-muted">
                  “{u.word}”: {t(u.guess === "english" ? "kept as English" : "read as Arabizi")} ({Math.round(u.confidence * 100)}%)
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
