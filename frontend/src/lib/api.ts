import type {
  AIOpinion, ArabiziEngine, ArabiziResult, CloneDetection, Evidence, Health, ImportReport, Pairing, ScamIntent, WaAlert, WaChat, WaPolicy, WaStatus,
} from "../types";

import type { Lang } from "./i18n";

// Same origin only: the backend serves this app (CSP connect-src 'self').

export class ApiError extends Error {}

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T;
  let detail = `Request failed (HTTP ${res.status})`;
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") detail = body.detail;
  } catch {
    /* not JSON */
  }
  throw new ApiError(detail);
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "omit", ...init }).catch(() => {
    throw new ApiError("Amaan's backend is not running.");
  });
  return handle<T>(res);
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function analyzeText(input: { text: string; html?: string; uri_list?: string }): Promise<Evidence> {
  return call<Evidence>("/analyze/text", json("POST", input));
}

export function analyzeImage(file: Blob, source: "image" | "camera", name = "upload.png"): Promise<Evidence> {
  const form = new FormData();
  form.append("file", file, name);
  form.append("source", source);
  return call<Evidence>("/analyze/image", { method: "POST", body: form });
}

export function analyzeVoice(file: File, model = ""): Promise<Evidence> {
  const form = new FormData();
  form.append("file", file, file.name || "voice.ogg");
  form.append("model", model);
  return call<Evidence>("/analyze/voice", { method: "POST", body: form });
}

export function detectVoiceClone(audio: Blob, name: string, live = false, signal?: AbortSignal): Promise<CloneDetection> {
  const form = new FormData();
  form.append("file", audio, name);
  form.append("live", String(live));
  return call<CloneDetection>("/analyze/voice/clone", { method: "POST", body: form, signal });
}

export const getHealth = (): Promise<Health | null> => call<Health>("/health").catch(() => null);

export const getPairing = (): Promise<Pairing> => call<Pairing>("/phone/pairing");

export function importChat(file: File, lang: Lang = "en"): Promise<ImportReport> {
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("lang", lang);
  return call<ImportReport>("/import/chat", { method: "POST", body: form });
}

export const wa = {
  status: () => call<WaStatus>("/whatsapp/status"),
  link: () => call<WaStatus>("/whatsapp/link", { method: "POST" }),
  logout: () => call<WaStatus>("/whatsapp/logout", { method: "POST" }),
  chats: () => call<{ chats: WaChat[] } & WaPolicy>("/whatsapp/chats"),
  setPolicy: (policy: WaPolicy) => call<{ selected: number } & WaPolicy>("/whatsapp/selection", json("PUT", policy)),
  addNumber: (number: string) => call<{ id: string; selected: number }>("/whatsapp/chats", json("POST", { number })),
  alerts: () => call<WaAlert[]>("/whatsapp/alerts"),
  clearAlerts: () => call<{ cleared: boolean }>("/whatsapp/alerts", { method: "DELETE" }),
};

/** Live mode: one spoken phrase -> its text ("" when nobody spoke). */
export async function transcribePhrase(wav: Blob, model = ""): Promise<string> {
  const form = new FormData();
  form.append("file", wav, "phrase.wav");
  form.append("model", model);
  return (await call<{ text: string }>("/analyze/transcribe", { method: "POST", body: form })).text;
}

/** Live mode only: a fast scam estimate from the words said so far. */
export function scamIntent(text: string, lang: Lang = "en"): Promise<ScamIntent> {
  return call<ScamIntent>("/ai/intent", json("POST", { text, lang }));
}

/** The AI card. For a voice note (evidence.input_type "voice") it also gives the scam percentage,
 *  and it is told the cloned-voice result. */
export function explain(evidence: Evidence, text?: string, lang: Lang = "en", clone?: CloneDetection | null): Promise<AIOpinion> {
  return call<AIOpinion>("/ai/explain", json("POST", { evidence, text, open_page: true, lang, clone: clone ?? null }));
}

export function arabizi(text: string, engine: ArabiziEngine = "auto", signal?: AbortSignal): Promise<ArabiziResult> {
  const safeEngine: ArabiziEngine = engine === "ai" || engine === "rules" ? engine : "auto";
  return call<ArabiziResult>("/analyze/arabizi", { ...json("POST", { text, engine: safeEngine }), signal });
}
