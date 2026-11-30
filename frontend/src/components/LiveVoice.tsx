import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, detectVoiceClone, scamIntent, transcribePhrase } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { startLiveMic, type LiveMic } from "../lib/liveMic";
import type { CloneCheck, CloneDetection, ScamIntent } from "../types";
import Icon from "./Icon";
import { IntentView } from "./IntentCard";
import SpeechModelPicker from "./SpeechModelPicker";
import VoiceCloneChart from "./VoiceCloneChart";

interface Props {
  onClose: () => void;
  onFinish: (transcript: string, clone: CloneCheck) => void;
  speechModels: string[];
  speechModel: string;
  setSpeechModel: (m: string) => void;
}

/** Live mode: speak, see the transcript phrase by phrase and the AI's scam estimate update as you talk. */
export default function LiveVoice({ onClose, onFinish, speechModels, speechModel, setSpeechModel }: Props) {
  const { t, lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;
  const [listening, setListening] = useState(false);
  const [starting, setStarting] = useState(false);
  const [phrases, setPhrases] = useState<string[]>([]);
  const [pending, setPending] = useState(0); // phrases waiting for the speech model
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [intent, setIntent] = useState<ScamIntent | null>(null);
  const [intentError, setIntentError] = useState<string | null>(null);
  const [intentBusy, setIntentBusy] = useState(false);
  const [clone, setClone] = useState<CloneCheck>({});

  const mic = useRef<LiveMic | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve()); // phrases are transcribed one at a time, in order
  const alive = useRef(true);
  const cloneOffset = useRef(0);
  const queuedClone = useRef<{ wav: Blob; end: number } | null>(null);
  const cloneRequest = useRef<AbortController | null>(null);
  const analyzing = useRef(false);
  const latest = useRef(""); // newest transcript the intent should reflect
  const analyzed = useRef("");

  const transcript = phrases.join(" ");
  const model = useRef(speechModel); // read when each phrase is sent, so a switch applies to the next phrase
  model.current = speechModel;

  // At most one intent request at a time; when it returns, analyze again if more was said meanwhile.
  const analyze = useCallback(async () => {
    if (analyzing.current || !latest.current || latest.current === analyzed.current) return;
    analyzing.current = true;
    setIntentBusy(true);
    const text = latest.current;
    try {
      const r = await scamIntent(text, langRef.current);
      if (!alive.current) return;
      analyzed.current = text;
      setIntent(r);
      setIntentError(null);
    } catch (e) {
      if (alive.current) setIntentError(e instanceof ApiError ? e.message : t("The intent check failed."));
      analyzed.current = text; // don't retry the same text in a loop
    } finally {
      analyzing.current = false;
      if (alive.current) setIntentBusy(false);
    }
    if (alive.current) void analyze();
  }, []);

  useEffect(() => {
    latest.current = transcript;
    void analyze();
  }, [transcript, analyze]);

  const onPhrase = useCallback((wav: Blob) => {
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        const text = await transcribePhrase(wav, model.current);
        if (alive.current && text) setPhrases((p) => [...p, text]);
      } catch (e) {
        if (alive.current) setError(e instanceof ApiError ? e.message : t("A phrase could not be transcribed."));
      } finally {
        if (alive.current) setPending((n) => n - 1);
      }
    });
  }, []);

  const onCloneWindow = useCallback(async (wav: Blob, end: number) => {
    queuedClone.current = { wav, end: end + cloneOffset.current };
    if (cloneRequest.current || !alive.current) return;
    const controller = new AbortController();
    cloneRequest.current = controller;
    setClone((current) => ({ ...current, loading: true, error: undefined }));
    try {
      while (queuedClone.current && !controller.signal.aborted) {
        const clip = queuedClone.current;
        queuedClone.current = null;
        try {
          const result = await detectVoiceClone(clip.wav, "mic.wav", true, controller.signal);
          if (!controller.signal.aborted) {
            setClone((current) => ({ result: mergeCloneWindow(current.result, result, clip.end), loading: true }));
          }
        } catch (e) {
          if (!controller.signal.aborted) {
            const error = e instanceof ApiError ? e.message : t("Clone detection could not check this audio.");
            setClone((current) => ({ ...current, error }));
          }
        }
      }
    } finally {
      cloneRequest.current = null;
      if (!controller.signal.aborted) setClone((current) => ({ ...current, loading: false }));
    }
  }, []);

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const activeMic = await startLiveMic(onPhrase, setLevel, onCloneWindow);
      if (alive.current) {
        mic.current = activeMic;
        setListening(true);
      } else activeMic.stop(false);
    } catch {
      if (alive.current) setError(t("Microphone not available. Allow microphone access for this page in the browser and try again."));
    } finally {
      if (alive.current) setStarting(false);
    }
  };

  const stop = () => {
    cloneOffset.current += mic.current?.stop() ?? 0;
    mic.current = null;
    setListening(false);
    setLevel(0);
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      mic.current?.stop(false);
      cloneRequest.current?.abort();
    };
  }, []);

  const reset = () => {
    setPhrases([]);
    setIntent(null);
    setIntentError(null);
    setClone({});
    cloneOffset.current = 0;
    latest.current = "";
    analyzed.current = "";
  };

  return (
    <section className="space-y-4">
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><span className="grid h-9 w-9 place-items-center rounded-md bg-saffron-soft text-saffron"><Icon name="live" className="h-5 w-5" /></span> {t("Live voice check")}</h2>
          {listening && (
            <span className="flex items-center gap-2 text-xs text-danger-ink">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" /> {t("Listening")}
            </span>
          )}
          <button onClick={onClose} className="btn btn-ghost btn-sm ms-auto">
            <Icon name="close" className="h-4 w-4" /> {t("Close")}
          </button>
        </div>

        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunken">
          <div className="h-full rounded-full bg-primary transition-[width] duration-75" style={{ width: `${level * 100}%` }} />
        </div>

        <div dir="auto" className="mt-3 min-h-28 rounded-xl bg-surface-2 p-3 text-[15px] leading-relaxed">
          {phrases.length === 0 && !pending ? (
            <span className="text-subtle">
              {t(listening ? "Speak… each phrase appears here after a short pause." : "Press Start and speak (Arabic, Arabizi or English).")}
            </span>
          ) : (
            phrases.map((p, i) => <span key={i}>{p} </span>)
          )}
          {pending > 0 && <span className="text-subtle">…</span>}
        </div>

        <div className="mt-3"><VoiceCloneChart {...clone} live /></div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {listening ? (
            <button onClick={stop} className="btn btn-danger">
              <span className="h-3 w-3 rounded-sm bg-current" aria-hidden /> {t("Stop")}
            </button>
          ) : (
            <button onClick={start} disabled={starting} className="btn btn-primary">
              <Icon name="mic" className="h-4 w-4" /> {t(phrases.length ? "Continue" : "Start")}
            </button>
          )}
          <button
            disabled={!transcript || starting || listening || pending > 0 || clone.loading}
            onClick={() => onFinish(transcript, clone)}
            className="btn btn-secondary text-sm"
          >
            {t("Run the full Amaan check")}
          </button>
          <button
            disabled={(!transcript && !clone.result && !clone.error) || starting || listening || pending > 0 || clone.loading || intentBusy}
            onClick={reset}
            className="btn btn-ghost"
          >
            {t("Clear")}
          </button>
        </div>
        <div className="mt-3">
          <SpeechModelPicker models={speechModels} value={speechModel} onChange={setSpeechModel} />
        </div>
        {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}
        <p className="mt-2 text-xs text-subtle">
          {t("Transcription and clone detection run locally on this computer.")}
        </p>
      </div>

      <IntentView
        res={intent}
        error={intentError}
        loading={!intent && !intentError && intentBusy}
        updating={!!intent && intentBusy}
        idleNote="The scam estimate appears after the first phrase and updates as you talk."
      />
    </section>
  );
}

function mergeCloneWindow(previous: CloneDetection | undefined, result: CloneDetection, end: number): CloneDetection {
  const updates = result.windows.map((window) => ({
    start: end - result.duration + window.start, end: end - result.duration + window.end, score: window.score,
  }));
  const windows = [...(previous?.windows ?? []), ...updates].filter((window) => window.end > end - 30);
  const scores = windows.flatMap((window) => window.score === null ? [] : [window.score]).slice(-3);
  let verdict = result.verdict;
  if (scores.some((score) => score < result.threshold - result.margin)) verdict = "LIKELY FAKE";
  else if (scores.length >= 2 && scores.every((score) => score > result.threshold + result.margin)) verdict = "LIKELY REAL";
  else if (scores.length) verdict = "UNCERTAIN";
  return { ...result, duration: end, windows, verdict };
}
