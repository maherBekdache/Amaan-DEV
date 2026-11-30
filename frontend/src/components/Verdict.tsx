import { useEffect, useState } from "react";
import { aiSignal, cloneSignal, combine } from "../lib/combine";
import { useI18n } from "../lib/i18n";
import type { AIOpinion, CloneCheck, Evidence, RiskLevel, Severity, Signal } from "../types";
import AIOpinionCard from "./AIOpinionCard";
import { speechModelLabel } from "./SpeechModelPicker";
import TraceView from "./TraceView";
import { useToast } from "../lib/toast";
import Icon from "./Icon";
import Reveal from "./Reveal";
import VoiceCloneChart from "./VoiceCloneChart";
import { LabelChip, SEVERITY_DOT } from "./badges";
import { ItemCard, Lookups } from "./ItemDetails";

// Plain-language result: ONE verdict from every check (rules first; the AI card and the
// cloned-voice check can raise it, never lower it), what to do, why (with evidence labels),
// and the technical details behind a toggle.

const LOOK: Record<RiskLevel, { icon: "danger" | "warning" | "ok"; title: string; advice: string; box: string; pill: string; ring: string }> = {
  High: {
    icon: "danger",
    title: "Dangerous",
    advice: "Don't open it, don't scan it, and never share codes, passwords or card details.",
    box: "border-danger/35 bg-danger-soft text-danger-ink",
    ring: "bg-danger text-white dark:text-bg",
    pill: "bg-danger text-white dark:text-bg",
  },
  Medium: {
    icon: "warning",
    title: "Be careful",
    advice: "Check with the sender another way (call them) before you open anything or pay.",
    box: "border-warning/35 bg-warning-soft text-warning-ink",
    ring: "bg-warning text-white dark:text-bg",
    pill: "bg-warning text-white dark:text-bg",
  },
  Low: {
    icon: "ok",
    title: "No warning signs found",
    advice: "Looks OK, but stay alert: never share verification codes with anyone.",
    box: "border-success/35 bg-success-soft text-success-ink",
    ring: "bg-success text-white dark:text-bg",
    pill: "bg-success text-white dark:text-bg",
  },
};

const ORDER: Severity[] = ["high", "medium", "low", "good", "info"];

function topReasons(ev: Evidence, added: Signal[]): Signal[] {
  const all = [...added, ...ev.signals, ...ev.items.flatMap((i) => i.signals)];
  const seen = new Set<string>();
  const sorted = all
    .filter((s) => s.severity !== "info")
    .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity))
    .filter((s) => (seen.has(s.title) ? false : (seen.add(s.title), true)));
  const out = sorted.slice(0, 5);
  return out.length ? out : all.filter((s) => s.severity === "info").slice(0, 3);
}

export interface Checked {
  kind: "text" | "image" | "voice";
  text?: string; // for a voice note: its transcript
  imageUrl?: string; // blob: URL of the user's own image (never a remote URL)
  audioUrl?: string; // blob: URL of the user's own voice note
  fileName?: string;
  model?: string; // speech model that made the transcript
  clone?: CloneCheck;
  live?: boolean;
}

export default function Verdict({ ev, checked, aiAuto = false, onLevel }: {
  ev: Evidence;
  checked: Checked | null;
  aiAuto?: boolean;
  onLevel?: (level: RiskLevel) => void; // the combined level, e.g. to update the history entry
}) {
  const { t, sig, msg } = useI18n();
  const [details, setDetails] = useState(false);
  const [trace, setTrace] = useState(false);
  const [opinion, setOpinion] = useState<AIOpinion | null>(null);

  useEffect(() => {
    setOpinion(null);
  }, [ev]);

  // Voice notes checked on the server (WhatsApp) already carry their transcript, AI card and clone check.
  const shown: Checked | null = checked?.kind === "voice" || !ev.transcript
    ? checked
    : { kind: "voice", text: ev.transcript, fileName: checked?.fileName };
  const voice = shown?.kind === "voice";
  const clone = checked?.clone?.result ?? ev.clone ?? null;
  const { level, added } = combine(ev, aiSignal(ev.ai ?? opinion), cloneSignal(clone));
  const look = LOOK[level];
  const reasons = topReasons(ev, added).map(sig);
  const raised = level !== ev.risk_level;

  useEffect(() => {
    onLevel?.(level);
  }, [level, onLevel]);

  return (
    <section className="space-y-4">
      <div key={level} className={`animate-in rounded-xl border p-5 shadow-md sm:p-6 ${look.box}`} role="status" aria-live="polite">
        <div className="flex items-start gap-4">
          <span className={`animate-pop grid h-12 w-12 shrink-0 place-items-center rounded-md shadow-sm sm:h-14 sm:w-14 ${look.ring}`} aria-hidden>
            <Icon name={look.icon} className="h-7 w-7" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-semibold leading-tight">{t(look.title)}</h2>
              <span className={`badge ${look.pill}`}>{t(`${level} risk`)}</span>
            </div>
            <p className="mt-1 max-w-[65ch] font-medium">{t(look.advice)}</p>
            {raised && (
              <p className="mt-1 text-xs opacity-80">
                {t("Raised from “{from}” by the AI or voice check below. The AI can raise a verdict, never lower it.",
                  { from: t(LOOK[ev.risk_level].title) })}
              </p>
            )}
          </div>
          {checked?.imageUrl && (
            <img src={checked.imageUrl} alt={t("What you checked")}
              className="h-16 w-16 shrink-0 rounded-md border border-line bg-surface object-contain sm:h-20 sm:w-20" />
          )}
        </div>
        {voice && shown ? (
          <Transcript checked={shown} />
        ) : shown?.text && (
          <div className="mt-4 rounded-md border border-line bg-surface px-3.5 py-2.5 text-sm text-ink">
            <p dir="auto" className="line-clamp-3 break-words">“{shown.text}”</p>
          </div>
        )}
      </div>

      {checked?.clone ? (
        <Reveal><VoiceCloneChart {...checked.clone} live={checked.live} /></Reveal>
      ) : ev.clone ? (
        <Reveal><VoiceCloneChart result={ev.clone} /></Reveal>
      ) : null}

      {ev.warnings.length > 0 && (
        <div className="space-y-1 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-ink">
          {ev.warnings.map((w, i) => (
            <p key={i} dir="auto" className="flex gap-2"><Icon name="warning" className="mt-0.5 h-4 w-4" /> {msg(w)}</p>
          ))}
        </div>
      )}

      {reasons.length > 0 ? (
        <Reveal className="card p-5 sm:p-6">
          <h3 className="title-bar mb-3 text-lg font-semibold">{t("Why?")}</h3>
          <ul className="stagger space-y-1">
            {reasons.map((s, i) => (
              <li key={i} className="-mx-2 flex gap-3 rounded-md px-2 py-2 transition-colors hover:bg-surface-2">
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${SEVERITY_DOT[s.severity]}`} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium" dir="auto">{s.title}</span>
                    <LabelChip label={s.label} />
                  </div>
                  {s.detail && <p dir="auto" className="max-w-[70ch] break-words text-sm text-muted">{s.detail}</p>}
                </div>
              </li>
            ))}
          </ul>
        </Reveal>
      ) : (
        <p className="text-sm text-muted" dir="auto">{msg(ev.explanation)}</p>
      )}

      <Reveal>
        <AIOpinionCard ev={ev} text={shown?.text} auto={aiAuto || !!ev.ai} clone={clone} given={ev.ai}
          waitForVoice={voice && !!checked?.clone?.loading} onResult={setOpinion} />
      </Reveal>

      <Reveal><Lookups items={ev.items} /></Reveal>

      {ev.items.length > 0 && (
        <Reveal>
          <button onClick={() => setDetails(!details)} aria-expanded={details} className="btn btn-ghost btn-sm text-primary-ink">
            {t(details ? "Hide technical details ({n} found)" : "Show technical details ({n} found)", { n: ev.items.length })}
            <Icon name="chevron" className={`h-4 w-4 transition-transform duration-300 ${details ? "rotate-180" : ""}`} />
          </button>
          {details && (
            <div className="mt-2 space-y-2">
              {ev.items.map((it) => <ItemCard key={it.id} item={it} />)}
              {ev.items.some((it) => it.kind === "url") && (
                <button onClick={() => setTrace(!trace)} aria-expanded={trace} className="btn btn-ghost btn-sm text-primary-ink">
                  {t(trace ? "Hide the path through Amaan's layers" : "Show the path through Amaan's layers")}
                  <Icon name="chevron" className={`h-4 w-4 transition-transform duration-300 ${trace ? "rotate-180" : ""}`} />
                </button>
              )}
              {trace && <TraceView ev={ev} />}
              <p className="break-words text-xs text-subtle" dir="ltr">
                {Object.entries(ev.stats).map(([k, v]) => `${k.replaceAll("_", " ")}: ${v}`).join(" · ")}
              </p>
            </div>
          )}
        </Reveal>
      )}
    </section>
  );
}

function Transcript({ checked }: { checked: Checked }) {
  const { t } = useI18n();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 space-y-2 rounded-md border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Icon name="mic" className="h-4 w-4 text-coral" /> {t("Transcript")}</span>
        {checked.fileName && <span className="min-w-0 truncate text-xs text-subtle">{t(checked.fileName)}</span>}
        {checked.model && (
          <span className="badge bg-sunken text-muted">{t(speechModelLabel(checked.model))}</span>
        )}
        {checked.text && (
          <button
            onClick={() =>
              navigator.clipboard?.writeText(checked.text ?? "").then(() => {
                setCopied(true);
                toast(t("Transcript copied"));
                setTimeout(() => setCopied(false), 1500);
              })
            }
            className="btn btn-secondary btn-sm ms-auto"
          >
            <span key={String(copied)} className="animate-pop"><Icon name={copied ? "check" : "copy"} className="h-4 w-4" /></span>
            {t(copied ? "Copied" : "Copy")}
          </button>
        )}
      </div>
      {checked.audioUrl && <audio controls src={checked.audioUrl} className="h-9 w-full" />}
      {checked.text ? (
        <p dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
          {checked.text}
        </p>
      ) : (
        <p className="text-sm text-muted">{t("No speech was heard.")}</p>
      )}
    </div>
  );
}
