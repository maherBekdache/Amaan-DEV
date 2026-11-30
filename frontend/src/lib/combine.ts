import type { AIOpinion, CloneDetection, Evidence, RiskLevel, Signal } from "../types";

// One verdict from every check (owner's decision D21, same rules as backend/amaan/scoring/combine.py):
// the rules decide first; the AI card and the cloned-voice check can only RAISE the level, never
// lower it, and each raise is listed as its own reason ("Automated check").

const RANK: Record<RiskLevel, number> = { Low: 0, Medium: 1, High: 2 };
const LEVEL: Partial<Record<Signal["severity"], RiskLevel>> = { high: "High", medium: "Medium" };

export const worst = (...levels: RiskLevel[]): RiskLevel =>
  levels.reduce<RiskLevel>((a, b) => (RANK[b] > RANK[a] ? b : a), "Low");

const ai = (id: string, title: string, detail: string, severity: "high" | "medium"): Signal =>
  ({ id, title, detail, severity, label: "automated_indicator", source: "ai" });

/** The AI card as a reason. Voice notes carry a percentage; other checks a risk level. */
export function aiSignal(op: AIOpinion | null | undefined): Signal | null {
  if (!op?.available) return null;
  const detail = op.summary || op.red_flags.join("; ");
  if (op.scam_probability != null) {
    const p = op.scam_probability;
    if (op.scam_verdict === "scam") return ai("ai_scam_intent", `AI: this sounds like a scam (${p}%)`, detail, "high");
    if (op.scam_verdict === "suspicious") return ai("ai_scam_intent", `AI: suspicious, check before you act (${p}%)`, detail, "medium");
    return null;
  }
  if (op.risk === "high") return ai("ai_summary", "AI summary: this looks dangerous", detail, "high");
  if (op.risk === "medium") return ai("ai_summary", "AI summary: be careful", detail, "medium");
  return null;
}

export function cloneSignal(clone: CloneDetection | null | undefined): Signal | null {
  if (clone?.verdict !== "LIKELY FAKE") return null;
  return {
    id: "voice_clone", title: "The voice may be AI-generated (cloned)",
    detail: "Amaan's voice check found signs of a synthetic voice. A cloned voice can sound like someone you know: "
      + "call that person on their usual number before you do what it asks.",
    severity: "medium", label: "automated_indicator", source: "voice",
  };
}

/** The extra reasons (not already in the evidence, e.g. added by the server for WhatsApp) and the final level. */
export function combine(ev: Evidence, ...extra: (Signal | null)[]): { level: RiskLevel; added: Signal[] } {
  const have = new Set(ev.signals.map((s) => s.id));
  const added = extra.filter((s): s is Signal => !!s && !have.has(s.id));
  const level = worst(ev.risk_level, ...added.map((s) => LEVEL[s.severity] ?? "Low"));
  return { level, added };
}
