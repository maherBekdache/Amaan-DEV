// WhatsApp on the phone:
//  1. Check an exported chat: analyzed on the phone, only links go to the computer.
//  2. Live alerts: the computer's WhatsApp watcher (start-whatsapp.bat) flags messages
//     and calls from unknown numbers; the paired phone shows them.
import { topReasons, type Result, type RiskLevel, type Signal } from "@amaan/core";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useI18n } from "./i18n";
import { whatsappLive, type Pairing, type WaAlert, type WaLive } from "./server";
import { Button, C, Card, Chip, FadeIn, LOOK, RiskPill, s } from "./ui";
import { analyzeChat, defangText, pickChat, type ChatFinding, type ChatReport } from "./whatsapp";

const POLL_MS = 15_000;

export default function WhatsAppTab({ pairing }: { pairing: Pairing | null }) {
  return (
    <View style={{ gap: 14 }}>
      <ChatCheck pairing={pairing} />
      <LiveAlerts pairing={pairing} />
    </View>
  );
}

function ChatCheck({ pairing }: { pairing: Pairing | null }) {
  const { t, msg } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ChatReport | null>(null);

  async function run() {
    setError(null);
    setReport(null);
    try {
      const ex = await pickChat();
      if (!ex) return;
      setBusy(t("Reading the chat…"));
      setReport(await analyzeChat(ex, pairing, (m) => setBusy(msg(m))));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Card>
        <Text style={s.h2}>{t("Check a WhatsApp chat")}</Text>
        <Text style={s.muted}>
          {t("In WhatsApp open the chat → tap the name → Export chat → save it to Files. Choose “Attach media” to also scan photos for QR codes. Then pick the file here.")}
        </Text>
        <Button title={busy ? t("Checking…") : t("Pick exported chat")} icon="📄" disabled={!!busy} onPress={run} style={{ flexGrow: 0 }} />
        {busy && (
          <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <ActivityIndicator />
            <Text style={s.muted}>{busy}</Text>
          </View>
        )}
        {error && <Text style={s.note}>⚠️ {msg(error)}</Text>}
      </Card>
      {report && <FadeIn><Report r={report} /></FadeIn>}
    </>
  );
}

function Report({ r }: { r: ChatReport }) {
  const { t, msg } = useI18n();
  const look = LOOK[r.riskLevel];
  const flagged = r.findings.length;
  return (
    <View style={{ gap: 12 }}>
      <View style={[s.verdict, { backgroundColor: look.bg, borderColor: look.border }]}>
        <Text style={[s.verdictTitle, { color: look.fg }]}>
          {look.icon} {flagged ? t("{n} suspicious message(s)", { n: flagged }) : t("No warning signs found")}
        </Text>
        <Text style={{ color: look.fg }}>
          {t("{title}: {m} messages, {l} links ({c} checked online), {p} photos scanned.", {
            title: r.title, m: r.messagesTotal, l: r.linksFound, c: r.linksChecked, p: r.imagesChecked,
          })}
        </Text>
      </View>
      {r.notes.map((n) => <Text key={n} style={s.note}>ℹ️ {msg(n)}</Text>)}
      {r.findings.map((f) => <FindingCard key={f.key} f={f} />)}
    </View>
  );
}

function Reasons({ reasons }: { reasons: Signal[] }) {
  const { sig: tr } = useI18n();
  return (
    <>
      {reasons.map(tr).map((sig) => (
        <View key={sig.id + sig.title} style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <Text style={{ color: C.ink, fontSize: 14 }}>• {sig.title}</Text>
          <Chip label={sig.label} />
        </View>
      ))}
    </>
  );
}

function Head({ level, who, when }: { level: RiskLevel; who: string; when: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <RiskPill level={level} />
      <Text style={{ fontWeight: "700", color: C.ink, flexShrink: 1 }}>{who}</Text>
      <View style={{ flex: 1 }} />
      <Text style={s.muted}>{when}</Text>
    </View>
  );
}

function FindingCard({ f }: { f: ChatFinding }) {
  const { t } = useI18n();
  return (
    <Card>
      <Head level={f.result.riskLevel} who={f.sender || t("Photo")} when={[f.date, f.time].filter(Boolean).join(" ")} />
      <Text style={s.mono} selectable>{defangText(f.text)}</Text>
      <Reasons reasons={topReasons(f.result, 3)} />
    </Card>
  );
}

function LiveAlerts({ pairing }: { pairing: Pairing | null }) {
  const { t, msg } = useI18n();
  const [live, setLive] = useState<WaLive | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pairing) return;
    let stop = false;
    const load = () => whatsappLive(pairing)
      .then((l) => { if (!stop) { setLive(l); setError(null); } })
      .catch((e) => { if (!stop) setError(e instanceof Error ? e.message : String(e)); });
    load();
    const t = setInterval(load, POLL_MS); // only while this screen is open
    return () => { stop = true; clearInterval(t); };
  }, [pairing]);

  return (
    <Card>
      <Text style={s.h2}>{t("Live alerts from your computer")}</Text>
      {!pairing ? (
        <Text style={s.muted}>{t("Connect to your computer (top of the screen) to see messages, voice notes and calls its WhatsApp watcher flagged.")}</Text>
      ) : error ? (
        <Text style={s.note}>⚠️ {msg(error)}</Text>
      ) : !live ? (
        <ActivityIndicator color={C.brand} />
      ) : (
        <>
          <Text style={s.muted}>{statusText(live.status, t)}</Text>
          {live.alerts.length === 0 && live.status.state === "connected" && <Text style={s.muted}>{t("Nothing suspicious so far.")}</Text>}
          {live.alerts.map((a) => <AlertRow key={a.id} a={a} />)}
        </>
      )}
    </Card>
  );
}

type T = (text: string, vars?: Record<string, string | number>) => string;

function statusText(st: WaLive["status"], t: T): string {
  if (!st.enabled) return t("WhatsApp watching is off. On the computer, start Amaan with start-whatsapp.bat (or start-everything.bat).");
  if (st.state !== "connected") return t("WhatsApp isn't linked yet. On the computer: Amaan → WhatsApp tab → Link WhatsApp.");
  const who = st.mode === "unknown" ? t("unknown numbers and callers") : t("{n} chosen chats", { n: st.selected ?? 0 });
  return t("Watching {who} · {n} messages checked. Updates every 15 s while this screen is open.", { who, n: st.checked_total ?? 0 });
}

const CALLS: Record<string, string> = { call: "📞 Call", video_call: "📹 Video call", missed_call: "📞 Called and hung up: don't call back" };

function alertLine(a: WaAlert, t: T): string {
  if (CALLS[a.kind]) return t(CALLS[a.kind]);
  if (a.kind === "voice") {
    // Voice notes are transcribed and analyzed on the computer; show the AI's scam estimate with the words.
    const p = a.evidence.ai?.scam_probability;
    return a.text ? `🎤 ${p != null ? `${p}% · ` : ""}${defangText(a.text)}` : `🎤 ${t("Voice note (not transcribed)")}`;
  }
  return defangText(a.text);
}

function AlertRow({ a }: { a: WaAlert }) {
  const { t, lang } = useI18n();
  const ev = a.evidence;
  const asResult = { signals: ev.signals, items: ev.items.map((i) => ({ signals: i.signals })) } as unknown as Result;
  return (
    <View style={s.item}>
      <Head level={ev.risk_level} who={a.chat_name || a.sender || t("Unknown")}
        when={new Date(a.received_at).toLocaleTimeString(lang === "ar" ? "ar-LB" : [], { hour: "2-digit", minute: "2-digit" })} />
      <Text style={[s.mono, a.kind === "voice" && { fontFamily: undefined, writingDirection: "auto", textAlign: "auto" }]} selectable>{alertLine(a, t)}</Text>
      {a.kind === "voice" && !!ev.ai?.summary && <Text style={s.muted}>{ev.ai.summary}</Text>}
      <Reasons reasons={topReasons(asResult, 3)} />
    </View>
  );
}
