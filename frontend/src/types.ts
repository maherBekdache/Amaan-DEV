// Mirrors backend/amaan/schemas.py

export type RiskLevel = "Low" | "Medium" | "High";
export type EvidenceLabel = "automated_indicator" | "community_report" | "verified";
export type Severity = "info" | "good" | "low" | "medium" | "high";
export type InputType = "text" | "image" | "camera" | "voice";
export type ItemKind = "url" | "wifi" | "tel" | "sms" | "mailto" | "geo" | "text";
export type ItemSource = "text" | "html_link" | "uri_list" | "qr";
export type UrlVetStatus = "ok" | "unavailable" | "timeout" | "rate_limited" | "rejected" | "error" | "skipped";

export interface Signal {
  id: string;
  title: string;
  detail: string;
  severity: Severity;
  label: EvidenceLabel;
  source: string;
}

export interface UrlVetResult {
  status: UrlVetStatus;
  message: string;
  verdict: string | null;
  final_score: number | null;
  trust_score: number | null;
  risk_score: number | null;
  bad_reasons: string[];
  good_reasons: string[];
  neutral_reasons: string[];
  final_url: string | null;
  redirect_chain: string[];
  threat_listed: boolean;
  threat_sources: string[];
  incomplete: boolean;
  elapsed_ms: number | null;
  mock: boolean;
}

export interface ExpansionHop {
  url: string;
  status: number | null;
  via: string | null;
}

export interface Download {
  content_type: string;
  size: number;
  sha256: string;
  filename: string;
  complete: boolean;
}

/** What Amaan's expansion worker saw when it followed the link (no browser, scripts not run). */
export interface Expansion {
  status: "ok" | "unavailable" | "error";
  message: string;
  hops: ExpansionHop[];
  final_url: string | null;
  stopped: string;
  title: string;
  asks_for: string[];
  human_check: boolean;
  download: Download | null;
  elapsed_ms: number;
}

/** What the browser sandbox (L6) saw: a real browser ran the page in a disposable container. */
export interface BrowserView extends Expansion {
  clickfix: boolean;
  copies_text: boolean;
  fake_window: string[];
  login_frames: string[];
  screenshot: string;
  chrome_sandbox: boolean | null;
}

export interface SourceResult {
  source: string;
  kind: string;
  status: "ok" | "not_configured" | "timeout" | "rate_limited" | "error";
  verdict: "malicious" | "suspicious" | "clean" | "unknown";
  detail: string;
  community: boolean;
}

export interface AnalyzedItem {
  id: number;
  kind: ItemKind;
  source: ItemSource;
  display: string;
  host: string | null;
  host_ascii: string | null;
  details: Record<string, string>;
  urlvet: UrlVetResult | null;
  expansion?: Expansion | null;
  browser?: BrowserView | null;
  sources: SourceResult[];
  signals: Signal[];
  risk_level: RiskLevel;
  summary: string;
  lookups?: Lookup[];
}

export interface Lookup {
  id: string;
  name: string;
  about: string;
  href: string;
}

export interface Evidence {
  input_type: InputType;
  analyzed_at: string;
  items: AnalyzedItem[];
  signals: Signal[];
  risk_level: RiskLevel;
  complete: boolean;
  explanation: string;
  warnings: string[];
  stats: Record<string, number | string>;
  transcript?: string | null; // voice notes: what the speech model heard
  clone?: CloneDetection | null; // voice notes checked on the server (WhatsApp): the cloned-voice check
  ai?: AIOpinion | null; // voice notes checked on the server (WhatsApp): the AI card
}

export interface CloneWindow {
  start: number;
  end: number;
  score: number | null;
}

export interface CloneDetection {
  verdict: "LIKELY REAL" | "LIKELY FAKE" | "UNCERTAIN" | "TOO SHORT" | "NO SPEECH";
  duration: number;
  threshold: number;
  margin: number;
  windows: CloneWindow[];
}

export interface CloneCheck {
  result?: CloneDetection;
  loading?: boolean;
  error?: string;
}

export interface ScamIntent {
  available: boolean;
  provider: string;
  model: string;
  scam_probability: number | null; // 0-100
  verdict: "scam" | "suspicious" | "not_scam" | null;
  scam_type: string | null;
  reasons: string[];
  summary: string;
  elapsed_ms: number;
  message: string;
}

export interface Health {
  status: string;
  version: string;
  urlvet: { reachable: boolean; mock: boolean; base_url: string; latency_ms: number };
  qr_decoders: Record<string, boolean>;
  ai?: { available: boolean; model: string | null; provider: string | null };
  expander?: { enabled: boolean; reachable: boolean };
  browser?: { enabled: boolean; reachable: boolean };
  stt?: { enabled: boolean; reachable: boolean; ready: boolean; model?: string | null; models?: string[] };
}

export interface Pairing {
  enabled: boolean;
  server?: string;
  token?: string;
  pair_uri?: string;
  message?: string;
}

export interface AIOpinion {
  available: boolean;
  provider: string;
  model: string;
  risk: "low" | "medium" | "high" | null;
  summary: string;
  red_flags: string[];
  advice: string;
  scam_verdict?: "scam" | "suspicious" | "not_scam" | null; // voice notes: same answer, scam estimate
  scam_probability?: number | null; // voice notes: 0-100, inside the band of scam_verdict
  scam_type?: string | null;
  read_message: boolean;
  voice_checked?: boolean; // the AI was given the cloned-voice check
  page_checked: boolean;
  page_note: string;
  elapsed_ms: number;
  message: string;
}

export interface ImportFinding {
  index: number;
  date: string;
  time: string;
  sender: string;
  text: string;
  attachment: string | null;
  evidence: Evidence;
}

export interface ImportReport {
  title: string;
  risk_level: RiskLevel;
  messages_total: number;
  messages_checked: number;
  links_found: number;
  links_checked: number;
  images_checked: number;
  voice_checked?: number;
  findings: ImportFinding[];
  warnings: string[];
}

export type WaState = "idle" | "connecting" | "qr" | "connected";

export interface WaStatus {
  enabled: boolean;
  state?: WaState;
  qr?: string | null; // data: URL generated locally by the bridge
  me?: { id: string | null; name: string | null } | null;
  error?: string | null;
  selected?: number;
  mode?: "unknown" | "manual";
  checked_total?: number;
}

export interface WaChat {
  id: string;
  name: string;
  isGroup: boolean;
  saved: boolean; // in the phone's contacts
  calledRecently: boolean;
  auto: boolean; // watched automatically because it's an unknown number
  selected: boolean; // watched right now
}

export interface WaPolicy {
  mode: "unknown" | "manual";
  include: string[];
  exclude: string[];
}

export interface WaAlert {
  id: number;
  received_at: string;
  chat_name: string;
  sender: string;
  kind: "text" | "image" | "voice" | "call" | "video_call" | "missed_call";
  text: string;
  evidence: Evidence;
  call_id?: string | null;
}

export interface ArabiziWord {
  src: string;
  out: string;
  source: "lexicon" | "rules" | "english";
  alternatives: string[];
}

export interface ArabiziResult {
  arabic: string;
  parts: { text: string; word: number | null }[];
  words: ArabiziWord[];
  engine: "ai" | "rules";
  ai_available: boolean;
  flags: string[];
  uncertain: { word: string; guess: string; confidence: number }[];
  confidence: number | null;
}

export type ArabiziEngine = "auto" | "ai" | "rules";
