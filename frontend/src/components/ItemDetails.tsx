import { useState } from "react";
import { useI18n } from "../lib/i18n";
import { useToast } from "../lib/toast";
import Icon from "./Icon";
import type { AnalyzedItem, Signal, SourceResult } from "../types";
import { LabelChip, RiskBadge, SEVERITY_DOT } from "./badges";

// Technical details for one found item (shown under "Show technical details").
// Security: every string from the backend is rendered as plain text by React.
// Links are shown defanged and are never clickable.

const KIND_TEXT: Record<string, string> = {
  url: "Link", wifi: "Wi-Fi", tel: "Phone call", sms: "SMS", mailto: "E-mail", geo: "Location", text: "Text",
};
const SOURCE_TEXT: Record<string, string> = {
  text: "found in text", html_link: "link target", uri_list: "dropped link", qr: "from QR code",
};

function SignalRow({ s: raw }: { s: Signal }) {
  const { t, sig } = useI18n();
  const s = sig(raw);
  return (
    <li className="flex gap-2 py-1.5">
      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${SEVERITY_DOT[s.severity]}`} title={s.severity} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium" dir="auto">{s.title}</span>
          <LabelChip label={s.label} />
          <span className="text-xs text-subtle">{t("via {source}", { source: s.source === "urlvet" ? "URL.vet" : s.source === "amaan" ? t("Amaan") : s.source === "ai" ? t("AI") : s.source })}</span>
        </div>
        {s.detail && <p className="text-sm text-muted" dir="auto">{s.detail}</p>}
      </div>
    </li>
  );
}

function ScoreBar({ score }: { score: number }) {
  const { t } = useI18n();
  const color = score < 30 ? "bg-danger" : score < 65 ? "bg-warning" : "bg-success";
  return (
    <div className="h-2 w-40 max-w-full overflow-hidden rounded-full bg-sunken" title={t("{score}/100 (higher is safer)", { score })}>
      <div className={`h-full ${color}`} style={{ width: `${Math.max(3, score)}%` }} />
    </div>
  );
}

function Reasons({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <div>
      <p className={`text-xs font-semibold uppercase tracking-wide ${tone}`}>{t(title)}</p>
      <ul className="ms-4 list-disc text-sm text-ink" dir="ltr">
        {items.map((r, i) => <li key={i}>{r}</li>)}
      </ul>
    </div>
  );
}

const VERDICT_CHIP: Record<string, [string, string]> = {
  malicious: ["Flagged", "bg-danger-soft text-danger-ink"],
  suspicious: ["Suspicious", "bg-warning-soft text-warning-ink"],
  clean: ["Nothing found", "bg-success-soft text-success-ink"],
  unknown: ["No data", "bg-sunken text-muted"],
};

function chip(r: SourceResult): [string, string] {
  if (r.status === "ok") return VERDICT_CHIP[r.verdict];
  if (r.status === "not_configured") return ["Not set up", "bg-surface-2 text-subtle"];
  if (r.status === "rate_limited") return ["Limit reached", "bg-sunken text-muted"];
  return ["Couldn't check", "bg-sunken text-muted"];
}

/** Multi-source results, VirusTotal-style: one row per source. */
function Sources({ sources }: { sources: SourceResult[] }) {
  const { t } = useI18n();
  if (!sources.length) return null;
  const checked = sources.filter((r) => r.status === "ok");
  const flagged = checked.filter((r) => r.verdict === "malicious" || r.verdict === "suspicious");
  return (
    <div className="rounded-md border border-line bg-surface-2 p-3">
      <p className="text-sm font-semibold">
        {t("Security sources: {n} of {total} flagged it", { n: flagged.length, total: checked.length })}
        <span className="ms-2 text-xs font-normal text-muted">{t("(each source sees only the link)")}</span>
      </p>
      <div className="-mx-3 overflow-x-auto px-3">
      <table className="data-table mt-2 min-w-[420px]">
        <thead><tr><th>{t("Source")}</th><th>{t("Result")}</th><th>{t("Details")}</th></tr></thead>
        <tbody>
          {sources.map((r) => {
            const [text, cls] = chip(r);
            return (
              <tr key={r.source}>
                <td className="font-medium">{r.source}</td>
                <td><span className={`badge ${cls}`}>{t(text)}</span></td>
                <td className="text-xs text-muted" dir="ltr">{r.detail}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

/** Other sites' own rating of each link. Opened only when the user clicks one. */
export function Lookups({ items }: { items: AnalyzedItem[] }) {
  const { t } = useI18n();
  const links = items.filter((i) => i.lookups?.length).slice(0, 3);
  if (!links.length) return null;
  return (
    <div className="card p-5 sm:p-6">
      <h3 className="title-bar text-lg font-semibold">{t("Check it yourself on other sites")}</h3>
      <p className="mb-3 mt-1 max-w-[70ch] text-sm text-muted">
        {t("Each opens that site's rating of the link in a new tab. The site sees the link (not your message); the link itself is never opened.")}
      </p>
      {links.map((it) => (
        <div key={it.id} className="mb-2 last:mb-0">
          {links.length > 1 && <p className="mb-1 break-all font-mono text-xs text-muted" dir="ltr">{it.display}</p>}
          <ul className="stagger grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {it.lookups!.map((l) => (
              <li key={l.id}>
                <a href={l.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
                  className="row-card block min-h-11 px-3 py-2 text-sm">
                  <span className="flex items-center gap-1.5 font-medium text-primary-ink">{l.name} <Icon name="external" className="h-3.5 w-3.5" /></span>
                  <span className="block text-xs text-muted">{t(l.about)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function ItemCard({ item }: { item: AnalyzedItem }) {
  const { t, summary } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(item.risk_level !== "Low");
  const [copied, setCopied] = useState(false);
  const uv = item.urlvet;
  return (
    <div className="row-card">
      <button className="flex w-full flex-wrap items-start gap-x-3 gap-y-1 p-3 text-start sm:flex-nowrap" onClick={() => setOpen(!open)} aria-expanded={open}>
        <RiskBadge level={item.risk_level} />
        <div className="min-w-0 flex-1">
          <p className="break-all font-mono text-sm" dir="ltr">{item.display}</p>
          {item.host && item.host_ascii && item.host !== item.host_ascii && (
            <p className="text-xs text-muted">{t("Shown as {shown}, real address {real}", { shown: item.host, real: item.host_ascii })}</p>
          )}
          <p className="text-sm text-muted" dir="auto">{summary(item)}</p>
        </div>
        <span className="flex shrink-0 items-center gap-1 text-xs text-subtle">
          {t(KIND_TEXT[item.kind])} · {t(SOURCE_TEXT[item.source])}
          <Icon name="chevron" className={`h-4 w-4 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-line p-3">
          {Object.keys(item.details).length > 0 && (
            <table className="text-sm">
              <tbody>
                {Object.entries(item.details).map(([k, v]) => (
                  <tr key={k}>
                    <td className="pe-3 align-top capitalize text-muted">{t(k)}</td>
                    <td className="break-all" dir="auto">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {uv && (
            <div className="rounded-md border border-line bg-surface-2 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-semibold">URL.vet</span>
                {uv.mock && (
                  <span className="badge bg-saffron-soft text-saffron">{t("MOCK: fake result")}</span>
                )}
                {uv.status === "ok" ? (
                  <>
                    <span className="text-sm">{uv.verdict ?? t("No verdict")}</span>
                    {uv.final_score !== null && <ScoreBar score={uv.final_score} />}
                    {uv.final_score !== null && (
                      <span className="text-xs text-muted">
                        {t("score {s}/100 · trust {tr} · risk {r}", { s: uv.final_score, tr: uv.trust_score ?? "?", r: uv.risk_score ?? "?" })}
                      </span>
                    )}
                    {uv.incomplete && <span className="text-xs text-warning-ink">{t("some checks did not finish")}</span>}
                  </>
                ) : (
                  <span className="text-sm text-warning-ink">{t(uv.message)}</span>
                )}
                {uv.elapsed_ms !== null && <span className="ms-auto text-xs text-subtle" dir="ltr">{(uv.elapsed_ms / 1000).toFixed(1)} s</span>}
              </div>
              {uv.status === "ok" && (
                <div className="mt-2 space-y-2">
                  <Reasons title="Red flags" items={uv.bad_reasons} tone="text-danger-ink" />
                  <Reasons title="Good signs" items={uv.good_reasons} tone="text-success-ink" />
                  <Reasons title="Notes" items={uv.neutral_reasons} tone="text-muted" />
                  {uv.redirect_chain.length > 1 && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t("Where it really goes")}</p>
                      <ol className="ms-4 list-decimal break-all font-mono text-xs text-ink" dir="ltr">
                        {uv.redirect_chain.map((u, i) => <li key={i}>{u}</li>)}
                      </ol>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {item.browser?.screenshot && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                {t("What the page looks like (opened in Amaan's browser sandbox, not on your device)")}
              </p>
              <img src={item.browser.screenshot} alt={t("Screenshot of the page, taken inside the sandbox")}
                className="mt-1 max-h-96 max-w-full rounded-lg border border-line-strong" />
              <p className="text-xs text-muted">{t("A picture only. Do not type anything into the real page.")}</p>
            </div>
          )}

          {item.expansion?.status === "ok" && item.expansion.hops.length > 1 &&
            !(uv?.status === "ok" && uv.redirect_chain.length > 1) && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                {t("Where it really goes (followed in Amaan's sandbox, scripts not run)")}
              </p>
              <ol className="ms-4 list-decimal break-all font-mono text-xs text-ink" dir="ltr">
                {item.expansion.hops.map((h, i) => (
                  <li key={i}>{h.url}{h.via ? <span className="font-sans text-subtle"> ({h.via})</span> : null}</li>
                ))}
              </ol>
              {item.expansion.stopped && item.expansion.stopped !== "final page" && (
                <p className="text-xs text-muted">{t("Stopped: {why}", { why: t(item.expansion.stopped) })}</p>
              )}
            </div>
          )}

          <Sources sources={item.sources ?? []} />

          {item.signals.length > 0 && (
            <ul className="divide-y divide-line">
              {item.signals.map((s, i) => <SignalRow key={i} s={s} />)}
            </ul>
          )}

          {item.kind === "url" && (
            <button
              className="btn btn-ghost btn-sm text-primary-ink"
              onClick={() => {
                navigator.clipboard?.writeText(item.display).then(() => {
                  setCopied(true);
                  toast(t("Copied (defanged)"));
                }, () => {});
              }}
            >
              <span key={String(copied)} className="animate-pop"><Icon name={copied ? "check" : "copy"} className="h-4 w-4" /></span>
              {t(copied ? "Copied (defanged)" : "Copy defanged link")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
