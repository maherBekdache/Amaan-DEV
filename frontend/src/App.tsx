import { useCallback, useEffect, useRef, useState } from "react";
import ArabiziPanel from "./components/ArabiziPanel";
import CameraScanner from "./components/CameraScanner";
import Examples, { loadExampleImage, type Example } from "./components/Examples";
import HistoryList from "./components/HistoryList";
import InputCard from "./components/InputCard";
import LiveVoice from "./components/LiveVoice";
import Icon from "./components/Icon";
import PhonePanel from "./components/PhonePanel";
import Reveal from "./components/Reveal";
import { Footer, Hero, Navbar, PageHeader, type Tab } from "./components/Shell";
import Verdict, { type Checked } from "./components/Verdict";
import VoiceCloneChart from "./components/VoiceCloneChart";
import WhatsAppPanel from "./components/WhatsAppPanel";
import { analyzeImage, analyzeText, analyzeVoice, ApiError, detectVoiceClone, getHealth, importChat } from "./lib/api";
import { fromDataTransfer, type Incoming } from "./lib/dropParse";
import { addToHistory, clearHistory, loadHistory, raiseInHistory, type HistoryEntry } from "./lib/history";
import { useI18n } from "./lib/i18n";
import type { Evidence, Health, ImportReport, RiskLevel } from "./types";

export default function App() {
  const { t, lang } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyNote, setBusyNote] = useState("");
  const [camera, setCamera] = useState(false);
  const [live, setLive] = useState(false);
  const [speechModel, setSpeechModelState] = useState<string>(() => {
    try {
      return localStorage.getItem("amaan.speechModel") ?? "";
    } catch {
      return "";
    }
  });
  const setSpeechModel = useCallback((m: string) => {
    setSpeechModelState(m);
    try {
      localStorage.setItem("amaan.speechModel", m);
    } catch {
      /* a remembered choice is only a convenience */
    }
  }, []);
  const [result, setResult] = useState<Evidence | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [health, setHealth] = useState<Health | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("check");
  const inputRef = useRef<HTMLDivElement>(null);
  const examplesRef = useRef<HTMLDivElement>(null);
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const cloneRequest = useRef<AbortController | null>(null);
  const speechModels = health?.stt?.models ?? [];
  // A remembered model that the speech server no longer offers falls back to its default.
  const activeModel = speechModels.includes(speechModel) ? speechModel : speechModels[0] ?? "";

  useEffect(() => {
    let alive = true;
    const tick = () => getHealth().then((h) => alive && setHealth(h));
    tick();
    const id = setInterval(tick, 15_000);
    return () => {
      alive = false;
      clearInterval(id);
      cloneRequest.current?.abort();
    };
  }, []);

  const showChecked = useCallback((c: Checked | null) => {
    cloneRequest.current?.abort();
    setChecked((old) => {
      for (const url of [old?.imageUrl, old?.audioUrl]) {
        if (url && url !== c?.imageUrl && url !== c?.audioUrl) URL.revokeObjectURL(url);
      }
      return c;
    });
  }, []);

  const run = useCallback(async (job: () => Promise<Evidence>, note = "") => {
    setBusy(true);
    setBusyNote(note);
    setError(null);
    setResult(null);
    try {
      const ev = await job();
      setResult(ev);
      setHistory(addToHistory(ev));
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("Something went wrong. Is Amaan still running?"));
    } finally {
      setBusy(false);
    }
  }, [t]);

  // The AI or the voice check raised the verdict after it was saved in the history.
  const onLevel = useCallback((level: RiskLevel) => {
    if (result) setHistory(raiseInHistory(result.analyzed_at, level));
  }, [result]);

  const checkImage = useCallback(
    (file: Blob, source: "image" | "camera", name: string) => {
      setCamera(false);
      setText(""); // the text box would otherwise still show the previous message
      showChecked({ kind: "image", imageUrl: URL.createObjectURL(file) });
      run(() => analyzeImage(file, source, name));
    },
    [run, showChecked],
  );

  const checkVoice = useCallback(
    (file: File) => {
      setText("");
      const audioUrl = URL.createObjectURL(file);
      const model = activeModel;
      showChecked({ kind: "voice", audioUrl, fileName: file.name, model, clone: { loading: true } });
      const controller = new AbortController();
      cloneRequest.current = controller;
      void detectVoiceClone(file, file.name || "voice.ogg", false, controller.signal).then(
        (result) => {
          setChecked((old) => old?.audioUrl === audioUrl ? { ...old, clone: { result } } : old);
        },
        (e: unknown) => {
          if (controller.signal.aborted) return;
          const error = e instanceof ApiError ? e.message : t("Clone detection could not check this voice note.");
          setChecked((old) => old?.audioUrl === audioUrl ? { ...old, clone: { error } } : old);
        },
      );
      run(async () => {
        const ev = await analyzeVoice(file, model);
        setChecked((old) => old?.audioUrl === audioUrl ? { ...old, text: ev.transcript ?? undefined } : old);
        return ev;
      }, t("Transcribing the voice note with the Lebanese speech model, then checking what it says…"));
    },
    [run, showChecked, activeModel, t],
  );

  const runImport = useCallback(async (file: File) => {
    setTab("whatsapp");
    setImporting(true);
    setReport(null);
    setError(null);
    try {
      setReport(await importChat(file, lang));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("Could not read this chat export."));
    } finally {
      setImporting(false);
    }
  }, [lang, t]);

  const handleInput = useCallback(
    (input: Incoming) => {
      if (busy || importing) return;
      if (input.kind === "chat_export") runImport(input.file);
      else if (input.kind === "image") {
        setTab("check");
        checkImage(input.file, "image", input.file.name);
      } else if (input.kind === "voice") {
        setTab("check");
        checkVoice(input.file);
      }
      else if (input.kind === "text") {
        const shown = input.text || input.uri_list || "";
        if (input.text) setText(input.text);
        showChecked({ kind: "text", text: shown });
        run(() => analyzeText({ text: input.text, html: input.html, uri_list: input.uri_list }));
      } else if (input.kind === "unsupported") setError(t(input.reason));
      else setError(t("Nothing to check was found in what you dropped or pasted."));
    },
    [busy, importing, checkImage, checkVoice, run, runImport, showChecked, t],
  );

  const pickExample = useCallback(
    async (e: Example) => {
      if (e.kind === "text") handleInput({ kind: "text", text: e.text });
      else checkImage(await loadExampleImage(e.file), "image", e.file);
    },
    [handleInput, checkImage],
  );

  // Ctrl+V anywhere (outside the text box) and drops outside the card.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      e.preventDefault();
      handleInput(fromDataTransfer(e.clipboardData));
    };
    const stop = (e: DragEvent) => e.preventDefault(); // never navigate to a dropped link
    window.addEventListener("paste", onPaste);
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, [handleInput]);

  // Section change: cross-fade where the browser supports view transitions, then back to the top.
  const go = (id: Tab) => {
    const change = () => {
      setTab(id);
      window.scrollTo({ top: 0 });
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(change);
    else change();
  };

  const toInput = () => {
    inputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => inputRef.current?.querySelector("textarea")?.focus({ preventScroll: true }), 400);
  };

  const errorBox = error && (
    <div role="alert" className="animate-in flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-danger-ink">
      <Icon name="warning" className="mt-0.5 h-5 w-5 text-danger" />
      <p>{error}</p>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:shadow-lg">
        {t("Skip to content")}
      </a>
      <Navbar tab={tab} go={go} health={health} />

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-8 pt-2 sm:px-6">
        {tab === "phone" ? (
          <div className="space-y-8">
            <PageHeader icon="phone" title="Amaan on your phone"
              intro="The phone app checks messages and QR codes on the phone. Only links are sent here, to this computer's sandbox and security sources." />
            <Reveal><PhonePanel /></Reveal>
          </div>
        ) : tab === "arabizi" ? (
          <div className="space-y-8">
            <PageHeader icon="languages" title="Arabizi → Arabic letters"
              intro="Type Lebanese Arabizi (Arabic written in Latin letters and numbers) and see it in Arabic letters as you type." />
            <Reveal><ArabiziPanel /></Reveal>
          </div>
        ) : tab === "whatsapp" ? (
          <div className="space-y-8">
            <PageHeader icon="message" title="WhatsApp"
              intro="Check a whole exported chat, including its photos and voice notes, or watch chats from unknown numbers live." />
            {errorBox}
            <WhatsAppPanel report={report} importing={importing} onImport={runImport} />
          </div>
        ) : (
          <div className="space-y-10">
            <Hero onStart={toInput} onExamples={() => examplesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })} />

            <section aria-labelledby="check-title" className="grid scroll-mt-24 grid-cols-12 gap-6 lg:gap-8">
              <h2 id="check-title" className="sr-only">{t("Check something")}</h2>
              <div ref={inputRef} className="col-span-12 scroll-mt-24 lg:col-span-7">
                <Reveal>
                  {live ? (
                    <LiveVoice
                      speechModels={speechModels}
                      speechModel={activeModel}
                      setSpeechModel={setSpeechModel}
                      onClose={() => setLive(false)}
                      onFinish={(transcript, clone) => {
                        setLive(false);
                        showChecked({ kind: "voice", text: transcript, fileName: "live recording", model: activeModel, clone, live: true });
                        // Same result as an uploaded voice note: a voice check of what was said.
                        run(async () => ({ ...(await analyzeText({ text: transcript })), input_type: "voice" as const, transcript }));
                      }}
                    />
                  ) : camera ? (
                    <CameraScanner onClose={() => setCamera(false)} onCapture={(frame) => checkImage(frame, "camera", "camera.png")} />
                  ) : (
                    <InputCard busy={busy} text={text} setText={setText} onInput={handleInput} onCamera={() => setCamera(true)}
                      speechModels={speechModels} speechModel={activeModel} setSpeechModel={setSpeechModel} onLive={() => {
                        showChecked(null);
                        setResult(null);
                        setError(null);
                        setLive(true);
                      }} />
                  )}
                </Reveal>
              </div>
              <aside className="col-span-12 space-y-6 lg:col-span-5">
                <div ref={examplesRef}><Reveal delay={80}><Examples disabled={busy} onPick={pickExample} /></Reveal></div>
                <Reveal delay={140}><HistoryList entries={history} onClear={() => setHistory(clearHistory())} /></Reveal>
              </aside>

              <div ref={resultRef} className="col-span-12 scroll-mt-24 space-y-4" aria-live="polite" aria-busy={busy}>
                {busy && <ResultSkeleton note={busyNote || t("Checking… links are tested in a safe sandbox, this can take up to 15 seconds.")} />}
                {errorBox}
                {!live && !result && checked?.clone && <VoiceCloneChart {...checked.clone} live={checked.live} />}
                {result && !busy && <Verdict ev={result} checked={checked} aiAuto={!!health?.ai?.available} onLevel={onLevel} />}
              </div>
            </section>
          </div>
        )}
      </main>

      <Footer go={go} />
    </div>
  );
}

/** Loading state: the shape of a result, shimmering, with what is happening in words. */
function ResultSkeleton({ note }: { note: string }) {
  return (
    <div className="card animate-in space-y-5 p-5 sm:p-6">
      <div className="flex items-center gap-4">
        <div className="skeleton h-14 w-14 rounded-md" />
        <div className="flex-1 space-y-2">
          <div className="skeleton h-6 w-40" />
          <div className="skeleton h-4 w-3/4" />
        </div>
      </div>
      <div className="space-y-2.5">
        <div className="skeleton h-4 w-full" />
        <div className="skeleton h-4 w-11/12" />
        <div className="skeleton h-4 w-2/3" />
      </div>
      <p className="text-sm text-muted">{note}</p>
    </div>
  );
}
