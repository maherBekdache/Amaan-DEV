// Result card and small building blocks. Links are only ever shown defanged
// (example[.]com) and never made tappable: the app never opens a checked link.
// It only opens other sites' rating pages (VirusTotal, …) when the user taps one.
import { lookupLinks, topReasons, type EvidenceLabel, type Item, type RiskLevel, type Severity, type Signal } from "@amaan/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, Linking, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { explainResult } from "./ai";
import type { Checked } from "./check";
import { useI18n } from "./i18n";
import type { AIOpinion, Pairing } from "./server";

export const C = {
  ink: "#0f172a", muted: "#64748b", line: "#e2e8f0", bg: "#f1f5f9", card: "#ffffff",
  brand: "#0f766e", brandDark: "#115e59", brandSoft: "#ccfbf1", brandTint: "#f0fdfa",
};

export const LOOK: Record<RiskLevel, { icon: string; title: string; advice: string; bg: string; border: string; fg: string; badge: string }> = {
  High: {
    icon: "⛔", title: "Dangerous", advice: "Don't open it, don't scan it, and never share codes, passwords or card details.",
    bg: "#fef2f2", border: "#fca5a5", fg: "#7f1d1d", badge: "#dc2626",
  },
  Medium: {
    icon: "⚠️", title: "Be careful", advice: "Check with the sender another way (call them) before you open anything or pay.",
    bg: "#fffbeb", border: "#fcd34d", fg: "#78350f", badge: "#d97706",
  },
  Low: {
    icon: "✅", title: "No warning signs found", advice: "Looks OK, but stay alert: never share verification codes with anyone.",
    bg: "#ecfdf5", border: "#6ee7b7", fg: "#064e3b", badge: "#059669",
  },
};
const DOT: Record<Severity, string> = { high: "#ef4444", medium: "#f59e0b", low: "#facc15", good: "#10b981", info: "#38bdf8" };
const LABEL: Record<EvidenceLabel, [string, string, string]> = {
  automated_indicator: ["Automated check", "#e2e8f0", "#334155"],
  community_report: ["Reported by others", "#e9d5ff", "#581c87"],
  verified: ["Verified", "#a7f3d0", "#064e3b"],
};
const KIND: Record<string, string> = { url: "Link", wifi: "Wi-Fi", tel: "Phone call", sms: "SMS", mailto: "E-mail", geo: "Location", text: "Text" };

// --- one verdict from every check (same rules as backend/amaan/scoring/combine.py, D21) ---
// The rules decide first; the AI can raise the level, never lower it, and the raise is listed as a reason.
const RANK: Record<RiskLevel, number> = { Low: 0, Medium: 1, High: 2 };

export function aiSignal(op: AIOpinion | null): Signal | null {
  if (!op?.available) return null;
  const base = { detail: op.summary, label: "automated_indicator" as const, source: "ai" };
  if (op.risk === "high") return { ...base, id: "ai_summary", title: "AI summary: this looks dangerous", severity: "high" };
  if (op.risk === "medium") return { ...base, id: "ai_summary", title: "AI summary: be careful", severity: "medium" };
  return null;
}

export function combined(level: RiskLevel, extra: Signal | null): RiskLevel {
  const raised: RiskLevel | null = extra?.severity === "high" ? "High" : extra?.severity === "medium" ? "Medium" : null;
  return raised && RANK[raised] > RANK[level] ? raised : level;
}

// --- building blocks ---

export function Button({ title, onPress, kind = "primary", disabled, icon, style }: {
  title: string; onPress: () => void; kind?: "primary" | "plain" | "danger"; disabled?: boolean; icon?: string; style?: ViewStyle;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} onPress={onPress} disabled={disabled}
      style={(state) => {
        const { pressed } = state;
        const hovered = (state as { hovered?: boolean }).hovered; // web and iPad pointer
        return [
          s.btn,
          kind === "plain" && s.btnPlain,
          kind === "danger" && { backgroundColor: "#dc2626" },
          hovered && !disabled && (kind === "plain" ? s.btnPlainHover : s.btnHover),
          pressed && !disabled && { transform: [{ scale: 0.97 }], opacity: 0.9 },
          disabled && { opacity: 0.45 },
          style,
        ];
      }}>
      <Text style={[s.btnText, kind === "plain" && { color: C.ink }]} numberOfLines={2}>
        {icon ? `${icon}  ` : ""}{title}
      </Text>
    </Pressable>
  );
}

export const Card = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => <View style={[s.card, style]}>{children}</View>;

/** Fades and slides in when it first appears. */
export function FadeIn({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 420, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v, delay]);
  return (
    <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

export function Chip({ label }: { label: EvidenceLabel }) {
  const { t } = useI18n();
  const [text, bg, fg] = LABEL[label];
  return <Text style={[s.chip, { backgroundColor: bg, color: fg }]}>{t(text)}</Text>;
}

export function RiskPill({ level }: { level: RiskLevel }) {
  const { t } = useI18n();
  return <Text style={[s.pill, { backgroundColor: LOOK[level].badge }]}>{t(`${level} risk`)}</Text>;
}

export function ResultCard({ r, pairing }: { r: Checked; pairing: Pairing | null }) {
  const { t, sig, msg } = useI18n();
  const [op, setOp] = useState<AIOpinion | null>(null);
  const extra = aiSignal(op);
  const level = combined(r.riskLevel, extra);
  const look = LOOK[level];
  const reasons = [...(extra ? [extra] : []), ...topReasons(r)].slice(0, 6).map(sig);
  return (
    <View style={{ gap: 12 }}>
      <FadeIn>
        <View style={[s.verdict, { backgroundColor: look.bg, borderColor: look.border }]} accessibilityLiveRegion="polite">
          <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <View style={[s.verdictIcon, { borderColor: look.border }]}><Text style={{ fontSize: 26 }}>{look.icon}</Text></View>
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                <Text style={[s.verdictTitle, { color: look.fg }]}>{t(look.title)}</Text>
                <RiskPill level={level} />
              </View>
              <Text style={{ color: look.fg, fontSize: 15, fontWeight: "500" }}>{t(look.advice)}</Text>
            </View>
          </View>
          {level !== r.riskLevel && (
            <Text style={{ color: look.fg, fontSize: 12, opacity: 0.85 }}>
              {t("Raised from “{from}” by the AI below. The AI can raise a verdict, never lower it.", { from: t(LOOK[r.riskLevel].title) })}
            </Text>
          )}
        </View>
      </FadeIn>

      {r.serverNote && <Text style={s.note}>ℹ️ {msg(r.serverNote)}</Text>}
      {r.warnings.map((w) => <Text key={w} style={s.note}>ℹ️ {msg(w)}</Text>)}

      <FadeIn delay={90}>
        <Card>
          <Text style={s.h2}>{t("Why?")}</Text>
          {reasons.length === 0 && <Text style={s.muted}>{t("No warning signs in this message.")}</Text>}
          {reasons.map((x) => (
            <View key={x.id + x.title} style={s.reason}>
              <View style={[s.dot, { backgroundColor: DOT[x.severity] }]} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={s.reasonTitle}>{x.title}</Text>
                {!!x.detail && <Text style={s.muted}>{x.detail}</Text>}
                <View style={{ flexDirection: "row" }}><Chip label={x.label} /></View>
              </View>
            </View>
          ))}
        </Card>
      </FadeIn>

      {pairing && <FadeIn delay={180}><AISummary r={r} pairing={pairing} onResult={setOp} /></FadeIn>}

      {r.items.length > 0 && (
        <FadeIn delay={240}>
          <Card>
            <Text style={s.h2}>{t("What we found")}</Text>
            {r.items.map((it, i) => (
              <View key={i} style={s.item}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                  <Text style={s.itemKind}>{t(KIND[it.kind] ?? it.kind)}</Text>
                  <RiskPill level={it.riskLevel} />
                </View>
                <Text style={s.mono} selectable>{it.display}</Text>
                {it.kind === "url" && (
                  <Text style={s.muted}>{t(it.checked ? "Checked online (sandbox + safety lists)" : "Not checked online")}</Text>
                )}
                <Lookups item={it} />
              </View>
            ))}
          </Card>
        </FadeIn>
      )}
    </View>
  );
}

/** AI summary from the paired computer. Starts by itself; its level can raise the verdict. */
function AISummary({ r, pairing, onResult }: { r: Checked; pairing: Pairing; onResult: (op: AIOpinion | null) => void }) {
  const { t, lang, msg } = useI18n();
  const [op, setOp] = useState<AIOpinion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await explainResult(pairing, r, r.inputType ?? "text", lang);
      setOp(res);
      onResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setOp(null);
    onResult(null);
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, lang]);

  return (
    <Card style={{ backgroundColor: "#eef2ff", borderColor: "#c7d2fe" }}>
      <Text style={s.h2}>✨ {t("AI summary")}</Text>
      {!op && !busy && <Button title={t("Explain with AI")} kind="plain" onPress={run} />}
      {busy && (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <ActivityIndicator color="#4f46e5" />
          <Text style={[s.muted, { flex: 1 }]}>{t("Asking the AI on your computer…")}</Text>
        </View>
      )}
      {error && <Text style={s.note}>⚠️ {msg(error)}</Text>}
      {op && !op.available && <Text style={s.muted}>{op.message}</Text>}
      {op?.available && (
        <View style={{ gap: 6 }}>
          <Text style={{ color: C.ink, fontSize: 15, lineHeight: 22 }}>{op.summary}</Text>
          {op.red_flags.map((f) => <Text key={f} style={s.muted}>• {f}</Text>)}
          {!!op.advice && <Text style={{ color: C.ink, fontWeight: "600" }}>{op.advice}</Text>}
        </View>
      )}
      <Text style={[s.muted, { fontSize: 12 }]}>
        {t("Sends Amaan's findings to your computer's AI, not your message. An AI can be wrong. If it finds a risk, the verdict above is raised to match; it never lowers a warning.")}
      </Text>
    </Card>
  );
}

/** "Check it yourself": other sites' rating of this link, opened in the browser on tap. */
function Lookups({ item }: { item: Item }) {
  const { t, rtl } = useI18n();
  const [open, setOpen] = useState(false);
  if (item.kind !== "url" || !item.url || !item.hostAscii) return null;
  return (
    <View style={{ gap: 6, marginTop: 4 }}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={8}>
        <Text style={{ color: C.brand, fontWeight: "600" }}>{open ? "▾" : rtl ? "◂" : "▸"} {t("Check it yourself on other sites")}</Text>
      </Pressable>
      {open && (
        <>
          <Text style={[s.muted, { fontSize: 12 }]}>{t("Opens that site's rating in your browser. The site sees the link, not your message.")}</Text>
          {lookupLinks(item.url, item.hostAscii).map((l) => (
            <Pressable key={l.id} accessibilityRole="link" onPress={() => Linking.openURL(l.href)}
              style={({ pressed }) => [s.lookup, pressed && { opacity: 0.6, transform: [{ scale: 0.99 }] }]}>
              <Text style={{ color: C.brandDark, fontWeight: "600" }}>{l.name} ↗</Text>
              <Text style={[s.muted, { fontSize: 12 }]}>{t(l.about)}</Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}

const shadow = { shadowColor: "#0f172a", shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 };

export const s = StyleSheet.create({
  btn: {
    backgroundColor: C.brand, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, alignItems: "center",
    justifyContent: "center", flexGrow: 1, flexBasis: 0, minHeight: 50,
    shadowColor: "#0f766e", shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  btnHover: { backgroundColor: C.brandDark, transform: [{ translateY: -1 }] },
  btnPlain: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, shadowOpacity: 0, elevation: 0 },
  btnPlainHover: { borderColor: "#2dd4bf", backgroundColor: C.brandTint },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 16, textAlign: "center" },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 16, gap: 12, ...shadow },
  verdict: { borderWidth: 2, borderRadius: 20, padding: 16, gap: 8, ...shadow },
  verdictIcon: { width: 52, height: 52, borderRadius: 16, borderWidth: 2, backgroundColor: "#ffffffaa", alignItems: "center", justifyContent: "center" },
  verdictTitle: { fontSize: 22, fontWeight: "800" },
  pill: { color: "#fff", fontSize: 11, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  h2: { fontSize: 17, fontWeight: "800", color: C.ink },
  muted: { color: C.muted, fontSize: 14, lineHeight: 20 },
  note: { color: C.ink, backgroundColor: "#fef9c3", borderColor: "#fde68a", borderWidth: 1, padding: 10, borderRadius: 12, fontSize: 14 },
  reason: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  reasonTitle: { fontWeight: "700", color: C.ink, fontSize: 15 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
  chip: { fontSize: 11, fontWeight: "600", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden" },
  item: { gap: 4, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 },
  itemKind: { fontSize: 13, fontWeight: "700", color: C.muted },
  lookup: { borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: C.card },
  mono: { fontFamily: "monospace", color: C.ink, fontSize: 14, writingDirection: "ltr", textAlign: "left" },
});
