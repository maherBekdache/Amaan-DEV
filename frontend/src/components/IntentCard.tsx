import { useI18n } from "../lib/i18n";
import Icon from "./Icon";
import type { ScamIntent } from "../types";

// The scam percentage. Colour, words and number come from ONE value: the verdict the server already
// reconciled with the AI's own summary (backend/amaan/ai/consistency.py). Bands: 0-34 / 35-69 / 70-100.
// Used by the AI card (voice notes) and by live mode.

const VERDICT: Record<string, [string, string, string]> = {
  scam: ["Likely a scam", "text-danger-ink", "bg-danger"],
  suspicious: ["Suspicious", "text-warning-ink", "bg-warning"],
  not_scam: ["Probably not a scam", "text-success-ink", "bg-success"],
};

const verdictFor = (p: number) => (p >= 70 ? "scam" : p >= 35 ? "suspicious" : "not_scam");

const TYPE: Record<string, string> = {
  verification_code: "asks for a code",
  money_request: "asks for money",
  fake_prize: "fake prize",
  fake_bank_or_transfer: "fake bank / transfer",
  parcel_or_customs: "parcel or customs fee",
  investment_or_crypto: "investment / crypto",
  impersonation: "pretends to be someone",
  threat_or_urgency: "threats / pressure",
  other: "other",
};

export function ScamTypeChip({ type }: { type?: string | null }) {
  const { t } = useI18n();
  if (!type || type === "none") return null;
  return <span className="badge bg-sunken text-muted">{t(TYPE[type] ?? type)}</span>;
}

/** Big percentage, verdict word and bar. */
export function ScamMeter({ p, verdict }: { p: number; verdict?: string | null }) {
  const { t } = useI18n();
  const look = VERDICT[verdict ?? verdictFor(p)] ?? VERDICT[verdictFor(p)];
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <span className={`font-display text-3xl font-semibold ${look[1]}`} dir="ltr">{p}%</span>
        <span className={`font-semibold ${look[1]}`}>{t(look[0])}</span>
        <span className="text-xs text-muted">{t("chance it's a scam")}</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-sunken" role="meter" aria-valuenow={p}
        aria-valuemin={0} aria-valuemax={100} aria-label={t("Scam estimate")}>
        <div className={`h-full rounded-full ${look[2]}`} style={{ width: `${Math.max(p, 2)}%` }} />
      </div>
    </div>
  );
}

/** Live mode: the fast estimate that updates as the person talks. `updating`: a newer one is on its way. */
export function IntentView({ res, error, loading, updating = false, idleNote }: {
  res: ScamIntent | null;
  error: string | null;
  loading: boolean;
  updating?: boolean;
  idleNote?: string;
}) {
  const { t } = useI18n();
  const p = res?.available ? res.scam_probability ?? 0 : null;

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-md bg-saffron-soft text-saffron"><Icon name="ai" className="h-5 w-5" /></span>
        <h3 className="text-lg font-semibold">{t("Live scam estimate")}</h3>
        {res?.available && <ScamTypeChip type={res.scam_type} />}
        <span className="ms-auto flex items-center gap-1.5 text-xs text-muted" dir="ltr">
          {updating && <span className="h-3 w-3 animate-spin rounded-full border-2 border-saffron border-t-transparent" />}
          {res?.available ? `${res.model} · ${(res.elapsed_ms / 1000).toFixed(1)} s` : ""}
        </span>
      </div>

      {!res && !error && !loading && idleNote && <p className="mt-2 text-sm text-muted">{t(idleNote)}</p>}
      {loading && (
        <div className="mt-4 space-y-3" aria-busy="true">
          <div className="skeleton h-8 w-32" />
          <div className="skeleton h-4 w-full" />
          <p className="text-sm text-muted">{t("Analyzing what the speaker wants…")}</p>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}
      {res && !res.available && <p className="mt-2 text-sm text-muted">{res.message}</p>}
      {p !== null && (
        <div className="mt-3 space-y-3 text-sm">
          <ScamMeter p={p} verdict={res?.verdict} />
          {res?.summary && <p dir="auto" className="break-words">{res.summary}</p>}
          {res && res.reasons.length > 0 && (
            <ul className="ms-5 list-disc text-ink">
              {res.reasons.map((r, i) => <li key={i} dir="auto">{r}</li>)}
            </ul>
          )}
        </div>
      )}
      <p className="mt-4 border-t border-line pt-3 text-xs text-subtle">
        {t("A quick estimate from the words so far. “Run the full Amaan check” adds the voice check and every other check.")}
      </p>
    </div>
  );
}
