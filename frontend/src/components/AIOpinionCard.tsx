import { useEffect, useState } from "react";
import { ApiError, explain } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { AIOpinion, CloneDetection, Evidence } from "../types";
import Icon from "./Icon";
import { ScamMeter, ScamTypeChip } from "./IntentCard";

const RISK: Record<string, [string, string]> = {
  high: ["AI thinks it's dangerous", "bg-danger-soft text-danger-ink"],
  medium: ["AI thinks you should be careful", "bg-warning-soft text-warning-ink"],
  low: ["AI sees no clear scam", "bg-success-soft text-success-ink"],
};

/** The AI card: ONE answer built from everything Amaan found (rules, security sources, the link
 *  sandbox, and for voice notes the transcript and the cloned-voice check). Voice notes also get
 *  the scam percentage in the same answer. Its level can raise the verdict above, never lower it.
 *
 *  given: an answer the server already made (WhatsApp voice notes); nothing is requested then.
 *  waitForVoice: the voice check is still running; the AI starts once it can include it. */
export default function AIOpinionCard({ ev, text, auto, clone, given, waitForVoice = false, onResult }: {
  ev: Evidence;
  text?: string;
  auto: boolean;
  clone?: CloneDetection | null;
  given?: AIOpinion | null;
  waitForVoice?: boolean;
  onResult?: (op: AIOpinion | null) => void;
}) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "done">(given ? "done" : "idle");
  const [op, setOp] = useState<AIOpinion | null>(given ?? null);
  const [error, setError] = useState<string | null>(null);
  const voice = ev.input_type === "voice";

  const run = async () => {
    setState("loading");
    setError(null);
    try {
      const r = await explain(ev, text, lang, clone);
      setOp(r);
      onResult?.(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("The AI summary failed."));
    } finally {
      setState("done");
    }
  };

  useEffect(() => {
    if (given) {
      setOp(given);
      setState("done");
      return;
    }
    setOp(null);
    onResult?.(null);
    setState("idle");
    if (auto && !waitForVoice) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev, auto, lang, given, waitForVoice]);

  const p = op?.available ? op.scam_probability : null;

  return (
    <div className="card overflow-hidden">
      <div className="h-1 bg-sea" aria-hidden />
      <div className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-md bg-sea-soft text-sea"><Icon name="sparkles" className="h-5 w-5" /></span>
        <h3 className="text-lg font-semibold">{t(voice ? "AI analysis of the voice note" : "AI summary")}</h3>
        {op?.available && p == null && op.risk && (
          <span className={`badge ${RISK[op.risk][1]}`}>{t(RISK[op.risk][0])}</span>
        )}
        {op?.available && <ScamTypeChip type={op.scam_type} />}
        <span className="ms-auto text-xs text-muted" dir="ltr">
          {op?.available ? `${op.model} · ${(op.elapsed_ms / 1000).toFixed(1)} s` : ""}
        </span>
      </div>

      {state === "idle" && !waitForVoice && (
        <button onClick={run} className="btn btn-secondary mt-3">
          <Icon name="sparkles" className="h-4 w-4 text-sea" /> {t("Explain with AI")}
        </button>
      )}
      {(state === "loading" || (state === "idle" && waitForVoice && auto)) && (
        <div className="mt-4 space-y-3" aria-busy="true">
          {voice && <div className="skeleton h-8 w-32" />}
          <div className="skeleton h-4 w-full" />
          <div className="skeleton h-4 w-11/12" />
          <div className="skeleton h-4 w-3/5" />
          <p className="text-sm text-muted">
            {t(waitForVoice ? "Waiting for the voice check, so the AI can take it into account…"
              : voice ? "Thinking about what the speaker wants and what every check found…"
              : "Thinking… (following the link in Amaan's sandbox first; can take up to 30 seconds)")}
          </p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
      {op && !op.available && <p className="mt-2 text-sm text-muted">{op.message}</p>}
      {op?.available && (
        <div className="animate-in mt-4 space-y-3">
          {p != null && <div className="pb-1"><ScamMeter p={p} verdict={op.scam_verdict} /></div>}
          <p className="max-w-[70ch] break-words" dir="auto">{op.summary}</p>
          {op.red_flags.length > 0 && (
            <ul className="space-y-1.5 text-sm text-ink" dir="auto">
              {op.red_flags.map((f, i) => (
                <li key={i} className="flex gap-2"><Icon name="warning" className="mt-0.5 h-4 w-4 text-warning" /> {f}</li>
              ))}
            </ul>
          )}
          {op.advice && (
            <p className="flex gap-2 rounded-md bg-sea-soft px-3 py-2.5 text-sm font-medium text-ink" dir="auto">
              <Icon name="info" className="mt-0.5 h-4 w-4 text-sea" /> {op.advice}
            </p>
          )}
          {op.page_note && <p className="text-xs text-muted">{t(op.page_note)}</p>}
          <Inputs op={op} voice={voice} />
        </div>
      )}
      <p className="mt-4 border-t border-line pt-3 text-xs text-subtle">
        {t("An AI can be wrong. If it finds a risk, the verdict above is raised to match; it never lowers a warning.")}
      </p>
      </div>
    </div>
  );
}

/** What this answer was based on, so the user knows what fed it. */
function Inputs({ op, voice }: { op: AIOpinion; voice: boolean }) {
  const { t } = useI18n();
  const parts = [t("Amaan's rules and security sources")];
  if (op.page_checked) parts.push(t("the link's page (sandbox)"));
  if (op.read_message) parts.push(t(voice ? "the transcript" : "the message"));
  if (op.voice_checked) parts.push(t("the voice clone check"));
  return (
    <p className="text-xs text-muted">
      {t("Based on: {list}.", { list: parts.join(t(", ")) })}
      {!op.read_message && " " + t("The AI did not read the message itself.")}
    </p>
  );
}
