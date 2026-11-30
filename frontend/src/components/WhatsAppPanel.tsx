import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, wa } from "../lib/api";
import { useI18n } from "../lib/i18n";
import Icon, { type IconName } from "./Icon";
import Reveal from "./Reveal";
import type { ImportReport, WaAlert, WaChat, WaPolicy, WaStatus } from "../types";
import { RiskBadge } from "./badges";
import Verdict from "./Verdict";

interface Props {
  report: ImportReport | null;
  importing: boolean;
  onImport: (file: File) => void;
}

/** WhatsApp tab: (1) import an exported chat, (2) watch selected chats live. */
export default function WhatsAppPanel({ report, importing, onImport }: Props) {
  return (
    <div className="space-y-5">
      <Reveal><ImportCard report={report} importing={importing} onImport={onImport} /></Reveal>
      <Reveal><LiveCard /></Reveal>
    </div>
  );
}

// --- 1. Import an exported chat (no WhatsApp connection at all) -----------------

function ImportCard({ report, importing, onImport }: Props) {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="title-bar text-lg font-semibold">{t("Check a whole chat")}</h2>
      <p className="mt-1 text-sm text-muted">
        {t("In WhatsApp on your phone: open the chat → ⋮ (or the contact name on iPhone) → More → Export chat → send the file to this computer. Then upload it here, or drop it anywhere on this page.")}
      </p>
      <p className="mt-1 text-sm text-muted">
        {t("Choose “Include media” to check photos (QR codes) and voice notes too: each voice note is transcribed, checked for a cloned voice and analyzed by the AI.")}
      </p>
      <button
        disabled={importing}
        onClick={() => fileRef.current?.click()}
        className="btn btn-primary btn-lg mt-4 w-full sm:w-auto"
        aria-busy={importing}
      >
        <Icon name={importing ? "loader" : "upload"} className={`h-5 w-5 ${importing ? "animate-spin" : ""}`} />
        {importing ? t("Checking the chat…") : t("Upload exported chat (.txt or .zip)")}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".txt,.zip,text/plain,application/zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImport(f);
          e.target.value = "";
        }}
      />
      <p className="mt-2 text-xs text-subtle">{t("Safest option: no WhatsApp login. The file is analyzed in memory and not kept.")}</p>
      {report && <ImportResult report={report} />}
    </section>
  );
}

function ImportResult({ report }: { report: ImportReport }) {
  const { t, msg } = useI18n();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="mt-4 space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <RiskBadge level={report.risk_level} />
        <span className="font-semibold" dir="auto">{report.title}</span>
        <span className="text-sm text-muted">
          {t("{m} messages · {l} links ({c} sandbox-checked) · {p} photos scanned · {v} voice notes checked", {
            m: report.messages_total, l: report.links_found, c: report.links_checked, p: report.images_checked,
            v: report.voice_checked ?? 0,
          })}
        </span>
      </div>
      {report.warnings.map((w, i) => (
        <p key={i} dir="auto" className="flex gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-ink"><Icon name="warning" className="mt-0.5 h-4 w-4" /> {msg(w)}</p>
      ))}
      {report.findings.length === 0 ? (
        <p className="flex items-center gap-2 rounded-md border border-success/30 bg-success-soft px-3 py-2.5 text-sm text-success-ink"><Icon name="ok" className="h-4 w-4" /> {t("No suspicious messages found in this chat.")}</p>
      ) : (
        <ul className="space-y-2">
          {report.findings.map((f, i) => (
            <li key={i} className="row-card">
              <button className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-3 text-start sm:flex-nowrap"
                onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                <RiskBadge level={f.evidence.risk_level} />
                <span className="shrink-0 text-sm font-medium" dir="auto">{f.sender || t(f.attachment ? "Attachment" : "Photo")}</span>
                <span dir="auto" className="order-last min-w-0 basis-full truncate text-sm text-muted sm:order-none sm:basis-auto sm:flex-1">{f.text}</span>
                <span className="ms-auto flex shrink-0 items-center gap-1 text-xs text-subtle" dir="ltr">{f.date} {f.time} <Icon name="chevron" className={`h-4 w-4 transition-transform duration-300 ${open === i ? "rotate-180" : ""}`} /></span>
              </button>
              {open === i && (
                <div className="border-t border-line p-3">
                  <Verdict ev={f.evidence} checked={f.evidence.transcript ? null : { kind: "text", text: f.text }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- 2. Live: link WhatsApp, choose chats, see alerts --------------------------

function LiveCard() {
  const { t } = useI18n();
  const [status, setStatus] = useState<WaStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => wa.status().then(setStatus, () => setStatus({ enabled: false })), []);
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, [refresh]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("Something went wrong."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-5 sm:p-6">
      <h2 className="title-bar text-lg font-semibold">{t("Watch chats live")}</h2>
      <p className="mt-1 text-sm text-muted">
        {t("Link WhatsApp like WhatsApp Web, then choose which chats Amaan should watch. New links, photos and voice notes in those chats are checked automatically (voice notes are transcribed, checked for a cloned voice and analyzed by the AI), and calls from unknown numbers are reported (WhatsApp does not share call audio with linked devices). Amaan never replies, never marks messages as read and never saves chats.")}
      </p>
      <p className="mt-3 flex gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning-ink">
        <Icon name="warning" className="mt-0.5 h-4 w-4" /> {t("This uses an unofficial WhatsApp connection. WhatsApp may block numbers that use it. Use a test number, not your main one.")}
      </p>
      {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}

      <div className="mt-4">
        {!status ? null : !status.enabled ? (
          <p className="text-sm text-muted">
            {t("Live watching is off. To turn it on, close Amaan with stop.bat and start it with start-whatsapp.bat.")}
          </p>
        ) : status.state === "connected" ? (
          <Connected status={status} onLogout={() => act(wa.logout)} busy={busy} />
        ) : status.state === "qr" && status.qr ? (
          <div className="flex flex-wrap items-center gap-5">
            <img src={status.qr} alt={t("WhatsApp pairing QR code")} className="h-48 w-48 rounded-lg border sm:h-56 sm:w-56" />
            <ol className="list-decimal space-y-1 ps-5 text-sm">
              <li>{t("Open WhatsApp on the phone (test number).")}</li>
              <li>{t("Settings (or ⋮) → Linked devices → Link a device.")}</li>
              <li>{t("Point the phone at this QR code.")}</li>
            </ol>
          </div>
        ) : status.state === "connecting" ? (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm">
              <Icon name="loader" className="h-4 w-4 animate-spin text-primary" />
              {t("Connecting to WhatsApp… (up to a minute)")}
            </p>
            {status.error && <p className="text-sm text-warning-ink">{t(status.error)}</p>}
            <button
              disabled={busy}
              onClick={() => act(wa.logout)}
              className="text-sm text-muted underline hover:text-danger-ink"
              title={t("Clears the saved WhatsApp login so you can scan a new QR code")}
            >
              {t("Stuck? Start over (link again with a new QR)")}
            </button>
          </div>
        ) : (
          <div>
            {status.error && <p className="mb-2 text-sm text-muted">{t(status.error)}</p>}
            <button disabled={busy} onClick={() => act(wa.link)} className="btn btn-primary">
              {t("Link WhatsApp")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function Connected({ status, onLogout, busy }: { status: WaStatus; onLogout: () => void; busy: boolean }) {
  const { t } = useI18n();
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="h-2.5 w-2.5 rounded-full bg-success" />
        <span className="text-sm">
          {status.me?.name ? t("Linked as {name}", { name: status.me.name }) : t("Linked")} ·{" "}
          {status.mode === "manual" ? t("watching {n} chosen chat(s)", { n: status.selected ?? 0 }) : t("watching unknown numbers")} ·{" "}
          {t("{n} message(s) checked", { n: status.checked_total ?? 0 })}
        </span>
        <button disabled={busy} onClick={onLogout} className="ms-auto text-sm text-muted hover:text-danger-ink">
          {t("Unlink WhatsApp")}
        </button>
      </div>
      <ChatPicker />
      <Alerts />
    </div>
  );
}

function ChatPicker() {
  const { t } = useI18n();
  const [chats, setChats] = useState<WaChat[]>([]);
  const [policy, setPolicy] = useState<WaPolicy>({ mode: "unknown", include: [], exclude: [] });
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");
  const [number, setNumber] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const load = useCallback(async () => {
    const res = await wa.chats();
    setChats(res.chats);
    if (!dirtyRef.current) setPolicy({ mode: res.mode, include: res.include, exclude: res.exclude });
  }, []);
  useEffect(() => {
    load().catch(() => {});
    const id = setInterval(() => load().catch(() => {}), 10_000); // new chats and callers appear by themselves
    return () => clearInterval(id);
  }, [load]);

  // What the user sees while editing (before Save): same rules as the bridge.
  const watched = (c: WaChat) =>
    policy.exclude.includes(c.id) ? false
      : policy.include.includes(c.id) ? true
      : policy.mode === "unknown" && !c.saved && !c.isGroup;

  const change = (p: WaPolicy) => {
    setPolicy(p);
    setDirty(true);
    setSaved(false);
  };
  const toggle = (c: WaChat) => {
    const inc = policy.include.filter((x) => x !== c.id);
    const exc = policy.exclude.filter((x) => x !== c.id);
    const auto = policy.mode === "unknown" && !c.saved && !c.isGroup;
    if (watched(c)) change({ ...policy, include: inc, exclude: auto ? [...exc, c.id] : exc });
    else change({ ...policy, include: auto ? inc : [...inc, c.id], exclude: exc });
  };
  const save = async () => {
    await wa.setPolicy(policy);
    setDirty(false);
    setSaved(true);
    await load();
  };
  const addNumber = async () => {
    setAddError(null);
    try {
      await wa.addNumber(number);
      setNumber("");
      setDirty(false);
      await load();
    } catch (e) {
      setAddError(e instanceof ApiError ? e.message : t("Could not add this number."));
    }
  };

  const watchedCount = chats.filter(watched).length;
  const shown = useMemo(() => {
    const q = query.toLowerCase();
    const digits = query.replace(/[^\d]/g, "");
    return chats
      // keep rows the user just changed visible, so an untick can be undone
      .filter((c) => showAll || watched(c) || c.calledRecently || policy.exclude.includes(c.id) || policy.include.includes(c.id))
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (digits && c.id.startsWith(digits)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chats, query, showAll, policy]);

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-semibold">{t("Which chats to watch")}</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {([
            ["unknown", "Unknown numbers (recommended)", "Every number that isn't saved in your contacts, and unknown callers. New ones are added automatically."],
            ["manual", "Only chats I pick", "Nothing is watched unless you tick it below."],
          ] as const).map(([mode, title, desc]) => (
            <label key={mode} className={`cursor-pointer rounded-xl border p-3 text-sm transition hover:border-primary hover:shadow-sm ${policy.mode === mode ? "border-primary bg-primary-soft" : "border-line"}`}>
              <input type="radio" name="wa-mode" className="me-2 accent-[var(--primary)]" checked={policy.mode === mode}
                     onChange={() => change({ ...policy, mode })} />
              <b>{t(title)}</b>
              <p className="mt-1 text-xs text-muted">{t(desc)}</p>
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">{t("Watching {n} of {total} chats", { n: watchedCount, total: chats.length })}</span>
        <button onClick={() => setShowAll(!showAll)} className="text-sm text-primary-ink hover:underline">
          {t(showAll ? "Show only watched" : "Show all chats")}
        </button>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search…")} aria-label={t("Search…")}
               className="w-full rounded-lg border border-line-strong px-3 py-1.5 text-sm sm:ms-auto sm:w-40" />
        <button onClick={save} disabled={!dirty} className="btn btn-primary btn-sm">
          {saved && !dirty && <Icon name="check" className="animate-pop h-4 w-4" />}{t(saved && !dirty ? "Saved" : "Save")}
        </button>
      </div>

      {chats.length === 0 ? (
        <p className="text-sm text-muted">{t("Loading your chats… (this takes up to a minute right after linking)")}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted">{t("No unknown numbers yet. They'll appear here as soon as one messages or calls you.")}</p>
      ) : (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {shown.map((c) => (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
                <input type="checkbox" checked={watched(c)} onChange={() => toggle(c)} className="h-4 w-4 accent-[var(--primary)]" />
                <span dir="auto" className="flex-1 truncate">{c.name}</span>
                {c.calledRecently && <span className="badge bg-warning-soft text-warning-ink"><Icon name="call" className="h-3 w-3" /> {t("called you")}</span>}
                {!c.saved && !c.isGroup && <span className="hidden rounded bg-sunken px-1.5 text-xs text-muted sm:inline">{t("not in contacts")}</span>}
                {c.isGroup && <span className="text-xs text-subtle">{t("group")}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">{t("Watch a specific number:")}</span>
        <input value={number} onChange={(e) => setNumber(e.target.value)} dir="ltr"
               onKeyDown={(e) => e.key === "Enter" && number.trim() && addNumber()}
               placeholder="+961 70 123 456" className="w-44 rounded-lg border border-line-strong px-3 py-1" />
        <button onClick={addNumber} disabled={!number.trim()} className="btn btn-secondary btn-sm">{t("Add")}</button>
        {addError && <span className="text-danger-ink">{addError}</span>}
      </div>
      <p className="text-xs text-subtle">{t("Only watched chats are ever read. Saved contacts (family, friends) stay private unless you tick them.")}</p>
    </div>
  );
}

const ALERT_ICON: Record<string, IconName> = {
  missed_call: "call", call: "call", video_call: "video", voice: "mic", image: "camera", text: "message",
};

function alertLine(a: WaAlert, t: (s: string) => string): string {
  if (a.kind === "missed_call") return t("Called and hung up: don't call back");
  if (a.kind === "call" || a.kind === "video_call") return a.kind === "video_call" ? t("Video call") : t("Called you");
  if (a.kind === "voice") {
    const p = a.evidence.ai?.scam_probability;
    return a.text ? `${p != null ? `${p}% · ` : ""}“${a.text}”` : t("Voice note (not transcribed)");
  }
  if (a.kind === "image") return t("Photo with a QR code");
  return a.text;
}

function Alerts() {
  const { t, time } = useI18n();
  const [alerts, setAlerts] = useState<WaAlert[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    const load = () => wa.alerts().then(setAlerts, () => {});
    load();
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, []);

  return (
    <div>
      <div className="mb-2 flex items-center">
        <h3 className="font-semibold">{t("Suspicious messages")}</h3>
        {alerts.length > 0 && (
          <button onClick={() => wa.clearAlerts().then(() => setAlerts([]))} className="ms-auto text-xs text-muted hover:text-danger-ink">
            {t("Clear")}
          </button>
        )}
      </div>
      {alerts.length === 0 ? (
        <p className="text-sm text-muted">{t("Nothing suspicious yet. New messages in the watched chats are checked automatically.")}</p>
      ) : (
        <ul className="space-y-2">
          {alerts.map((a) => (
            <li key={a.id} className="row-card">
              <button className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-3 text-start sm:flex-nowrap"
                onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
                <RiskBadge level={a.evidence.risk_level} />
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sunken text-muted"><Icon name={ALERT_ICON[a.kind] ?? "message"} className="h-4 w-4" /></span>
                <span dir="auto" className="shrink-0 text-sm font-medium">{a.chat_name}</span>
                <span dir="auto" className="order-last min-w-0 basis-full truncate text-sm text-muted sm:order-none sm:basis-auto sm:flex-1">
                  {alertLine(a, t)}
                </span>
                <span className="ms-auto shrink-0 text-xs text-subtle">{time(a.received_at)}</span>
              </button>
              {open === a.id && (
                <div className="border-t border-line p-3">
                  <Verdict ev={a.evidence} checked={a.text && a.kind !== "voice" ? { kind: "text", text: a.text } : null} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-subtle">{t("Kept in memory only, until Amaan restarts.")}</p>
    </div>
  );
}
