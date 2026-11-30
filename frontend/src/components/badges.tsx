import { useI18n } from "../lib/i18n";
import type { EvidenceLabel, RiskLevel, Severity } from "../types";

// Small pieces shared by every result view. The label names follow the project
// rule: "Automated check" / "Reported by others" / "Verified" stay distinct.

const RISK_STYLE: Record<RiskLevel, string> = {
  Low: "bg-success-soft text-success-ink border-success/30",
  Medium: "bg-warning-soft text-warning-ink border-warning/30",
  High: "bg-danger-soft text-danger-ink border-danger/30",
};

const LABEL: Record<EvidenceLabel, [string, string]> = {
  automated_indicator: ["Automated check", "bg-sunken text-muted"],
  community_report: ["Reported by others", "bg-saffron-soft text-saffron"],
  verified: ["Verified", "bg-success-soft text-success-ink"],
};

export const SEVERITY_DOT: Record<Severity, string> = {
  high: "bg-danger", medium: "bg-warning", low: "bg-saffron", good: "bg-success", info: "bg-sea",
};

export function RiskBadge({ level }: { level: RiskLevel }) {
  const { t } = useI18n();
  return (
    <span className={`badge shrink-0 border ${RISK_STYLE[level]}`}>
      {t(`${level} risk`)}
    </span>
  );
}

export function LabelChip({ label }: { label: EvidenceLabel }) {
  const { t } = useI18n();
  const [text, cls] = LABEL[label];
  return <span className={`badge ${cls}`}>{t(text)}</span>;
}
