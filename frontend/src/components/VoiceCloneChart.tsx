import { useI18n } from "../lib/i18n";
import type { CloneCheck, CloneDetection } from "../types";

const VERDICTS = {
  "LIKELY REAL": ["Likely natural", "bg-success-soft text-success-ink"],
  "LIKELY FAKE": ["Likely synthetic", "bg-danger-soft text-danger-ink"],
  UNCERTAIN: ["Uncertain", "bg-warning-soft text-warning-ink"],
  "TOO SHORT": ["Too short", "bg-sunken text-ink"],
  "NO SPEECH": ["No speech", "bg-sunken text-ink"],
} as const;

export default function VoiceCloneChart({ result, loading, error, live = false }: CloneCheck & { live?: boolean }) {
  const { t } = useI18n();
  const verdict = result && VERDICTS[result.verdict];
  return (
    <section className="rounded-xl border border-line bg-surface p-4 text-ink">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold">{t("Voice clone detection")}</h3>
        {verdict && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${verdict[1]}`}>{t(verdict[0])}</span>}
        {loading && <span role="status" className="text-xs text-muted">{t("Checking audio…")}</span>}
      </div>
      {error && <p role="status" className="mt-2 text-sm text-danger-ink">{error}</p>}
      {result?.windows.length ? (
        <ScoreBars result={result} live={live} />
      ) : result?.verdict === "TOO SHORT" ? (
        <p className="mt-2 text-sm text-muted">{t("At least one second of audio is needed.")}</p>
      ) : live && !error && !loading && !result ? (
        <p className="mt-2 text-sm text-muted">{t("The first score appears after about four seconds of recording.")}</p>
      ) : null}
    </section>
  );
}

function ScoreBars({ result, live }: { result: CloneDetection; live: boolean }) {
  const { t } = useI18n();
  const { duration, threshold, margin, windows } = result;
  const left = 18, top = 8, width = 604, height = 108;
  const start = live ? Math.max(0, duration - 30) : 0;
  const span = Math.max(duration - start, 1);
  const scores = windows.flatMap((window) => window.score === null ? [] : [window.score]);
  const min = Math.min(threshold - 6, ...scores);
  const max = Math.max(threshold + 6, ...scores);
  const y = (score: number) => top + (max - score) / (max - min) * height;
  const x = (time: number) => left + (time - start) / span * width;
  const baseline = y(threshold);
  const barWidth = Math.min(20, width / windows.length * 0.7);
  return (
    <>
      {/* A time axis reads left to right in both languages. */}
      <svg viewBox="0 0 640 142" role="img" direction="ltr" aria-label={t("Voice clone scores by time, with a dashed detection threshold")}
        className="mt-2 w-full rounded-lg bg-surface-2">
        <rect x={left} y={y(threshold + margin)} width={width} height={y(threshold - margin) - y(threshold + margin)} className="fill-warning-soft" />
        <line x1={left} x2={left + width} y1={baseline} y2={baseline} strokeDasharray="5 4" className="stroke-muted" />
        {windows.filter((w) => w.end > start).map(({ start: from, end, score }) => {
          const right = x(end);
          const barTop = score === null ? baseline - 2 : Math.min(baseline, y(score));
          const barHeight = score === null ? 4 : Math.max(2, Math.abs(baseline - y(score)));
          const color = score === null ? "fill-line-strong" : score < threshold - margin ? "fill-danger"
            : score > threshold + margin ? "fill-success" : "fill-warning";
          return (
            <rect key={end} x={Math.max(left, right - barWidth)} y={barTop} width={Math.min(barWidth, right - left)}
              height={barHeight} rx={1} className={color}>
              <title>{`${from.toFixed(1)}–${end.toFixed(1)} s · ${score === null ? t("silence skipped") : score.toFixed(2)}`}</title>
            </rect>
          );
        })}
        <text x={left} y={134} className="fill-muted text-xs">{start.toFixed(0)} s</text>
        <text x={left + width} y={134} textAnchor="end" className="fill-muted text-xs">{duration.toFixed(1)} s</text>
      </svg>
      <p className="mt-2 text-xs text-muted">
        {t("Higher scores sound more natural. The dashed line marks the threshold ({x}).", { x: threshold.toFixed(2) })}
      </p>
    </>
  );
}
