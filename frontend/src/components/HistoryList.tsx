import type { HistoryEntry } from "../lib/history";
import { useI18n } from "../lib/i18n";
import Icon from "./Icon";
import { RiskBadge } from "./badges";

// Stored only in this browser: verdict + defanged site names, never message text.
export default function HistoryList({ entries, onClear }: { entries: HistoryEntry[]; onClear: () => void }) {
  const { t, time } = useI18n();
  return (
    <section className="card p-5 sm:p-6" aria-labelledby="history-title">
      <div className="flex items-center gap-2">
        <h2 id="history-title" className="title-bar text-lg font-semibold">{t("Recent checks")}</h2>
        {entries.length > 0 && (
          <button onClick={onClear} className="btn btn-ghost btn-sm ms-auto hover:text-danger">
            <Icon name="trash" className="h-4 w-4" /> {t("Clear")}
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">{t("saved only on this computer, without message text")}</p>
      {entries.length === 0 ? (
        <div className="mt-4 flex flex-col items-center gap-2 rounded-md border border-dashed border-line-strong px-4 py-8 text-center">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-sunken text-subtle"><Icon name="history" /></span>
          <p className="text-sm font-medium text-ink">{t("No checks yet")}</p>
          <p className="max-w-[36ch] text-xs text-muted">{t("Your verdicts appear here after your first check, so you can compare them later.")}</p>
        </div>
      ) : (
        <ul className="stagger mt-3 divide-y divide-line">
          {entries.slice(0, 8).map((e) => (
            <li key={e.id} className="flex min-h-11 items-center gap-3 py-2 text-sm">
              <RiskBadge level={e.risk} />
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted" dir="ltr">
                {e.hosts.length ? e.hosts.map((h) => t(h)).join(", ") : t("nothing found")}
              </span>
              <span className="shrink-0 text-xs text-subtle">{time(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
