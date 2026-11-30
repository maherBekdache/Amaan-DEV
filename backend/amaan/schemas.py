"""The common Evidence schema returned by every /analyze endpoint.

Design rule: a verdict is never just a score. Every risk level is backed by a
list of Signals, and each Signal states where it came from and what kind of
evidence it is (automated indicator vs. community report vs. verified).
"""

from datetime import datetime
from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field, FiniteFloat

from amaan.lookups import Lookup
from amaan.reputation.base import SourceResult


class RiskLevel(str, Enum):
    low = "Low"
    medium = "Medium"
    high = "High"


class EvidenceLabel(str, Enum):
    # Produced by an algorithm or heuristic (URL.vet checks, our local rules).
    automated_indicator = "automated_indicator"
    # Comes from people reporting the link (e.g. PhishTank via URL.vet).
    community_report = "community_report"
    # Confirmed against a curated, trusted source (e.g. the official-domain list).
    verified = "verified"


class Severity(str, Enum):
    info = "info"  # context only, does not move the risk level
    good = "good"  # lowers concern
    low = "low"
    medium = "medium"
    high = "high"


class Signal(BaseModel):
    id: str = Field(description="Stable machine id, e.g. 'punycode_host'")
    title: str
    detail: str = ""
    severity: Severity
    label: EvidenceLabel
    source: str = Field(description="'amaan' for our local rules, 'urlvet' for URL.vet")


class InputType(str, Enum):
    text = "text"
    image = "image"
    camera = "camera"
    voice = "voice"  # an uploaded voice note, checked through its transcript


class ItemKind(str, Enum):
    url = "url"
    wifi = "wifi"
    tel = "tel"
    sms = "sms"
    mailto = "mailto"
    geo = "geo"
    text = "text"


class ItemSource(str, Enum):
    text = "text"  # found in pasted / dropped plain text
    html_link = "html_link"  # an <a href> in dropped HTML
    uri_list = "uri_list"  # a dropped link (text/uri-list)
    qr = "qr"  # decoded from a QR code


class UrlVetStatus(str, Enum):
    ok = "ok"
    unavailable = "unavailable"  # connection refused / service down
    timeout = "timeout"
    rate_limited = "rate_limited"
    rejected = "rejected"  # URL.vet answered 400/422 for this URL
    error = "error"
    skipped = "skipped"  # not sent (limit reached, or not a URL)


class UrlVetResult(BaseModel):
    status: UrlVetStatus
    message: str = ""
    verdict: str | None = None  # Safe / Suspicious / Risky
    final_score: int | None = None  # 0-100, higher is safer
    trust_score: int | None = None
    risk_score: int | None = None
    bad_reasons: list[str] = []
    good_reasons: list[str] = []
    neutral_reasons: list[str] = []
    final_url: str | None = None  # where a shortener / redirect leads (defanged)
    redirect_chain: list[str] = []  # defanged
    threat_listed: bool = False
    threat_sources: list[str] = []
    incomplete: bool = False
    elapsed_ms: int | None = None
    mock: bool = False  # answered by devtools/mock_urlvet.py, not the real URL.vet


class ExpansionHop(BaseModel):
    url: str = Field(description="Defanged")
    status: int | None = None
    via: str | None = Field(default=None, description="How this page sent the browser on: http redirect, "
                                                       "meta refresh or script (read, not run)")


class Download(BaseModel):
    content_type: str = ""
    size: int = 0
    sha256: str = ""
    filename: str = ""
    complete: bool = True


class Expansion(BaseModel):
    """What the expansion worker (sandbox layer L5) saw when it followed the link."""

    status: str = Field(description="ok | unavailable | error")
    message: str = ""
    hops: list[ExpansionHop] = []
    final_url: str | None = Field(default=None, description="Defanged")
    stopped: str = ""
    title: str = Field(default="", description="Title of the last page (written by the site: untrusted)")
    asks_for: list[str] = Field(default=[], description="password, code, card: fields the last page asks for")
    human_check: bool = False
    download: Download | None = None
    elapsed_ms: int = 0
    # Kept in the server's memory for the AI summary only; never sent to the apps or logged.
    text: str = Field(default="", exclude=True)
    raw_hops: list[str] = Field(default=[], exclude=True)


class BrowserView(Expansion):
    """What the browser sandbox (layer L6) saw: a real headless browser ran the page's scripts
    inside a disposable container. Same fields as the expansion, plus what only a browser shows."""

    clickfix: bool = Field(default=False, description="Page puts a command in the clipboard / asks to paste and run it")
    copies_text: bool = False
    fake_window: list[str] = Field(default=[], description="Addresses shown in drawn (fake) browser windows, defanged")
    login_frames: list[str] = Field(default=[], description="Other sites whose login form is embedded in the page")
    screenshot: str = Field(default="", description="Small JPEG of the page as a data: URL (made by the sandbox)")
    chrome_sandbox: bool | None = Field(default=None, description="Whether Chrome's own sandbox was on")
    clipboard: list[str] = Field(default=[], exclude=True)  # may hold a malicious command: never sent to the apps


class AnalyzedItem(BaseModel):
    id: int
    kind: ItemKind
    source: ItemSource
    display: str = Field(description="Defanged, safe-to-show form, e.g. hxxps://example[.]com")
    host: str | None = None  # Unicode form of the host
    host_ascii: str | None = None  # punycode (xn--) form of the host
    details: dict[str, str] = {}  # payload fields, e.g. Wi-Fi SSID, phone number
    urlvet: UrlVetResult | None = None
    expansion: Expansion | None = Field(default=None, description="Where the link really goes (sandbox, no browser)")
    browser: BrowserView | None = Field(default=None, description="What a sandboxed browser saw (only for links that need it)")
    sources: list[SourceResult] = Field(default=[], description="Every reputation source's answer (multi-source check)")
    signals: list[Signal] = []
    risk_level: RiskLevel
    summary: str
    lookups: list[Lookup] = Field(default=[], description="Links: look this link up yourself on other sites")


class CloneWindow(BaseModel):
    start: FiniteFloat
    end: FiniteFloat
    score: FiniteFloat | None


class CloneDetection(BaseModel):
    verdict: Literal["LIKELY REAL", "LIKELY FAKE", "UNCERTAIN", "TOO SHORT", "NO SPEECH"]
    duration: FiniteFloat
    threshold: FiniteFloat
    margin: FiniteFloat
    windows: list[CloneWindow]


class AIOpinion(BaseModel):
    """The AI card (ai/reasoner.py). Voice notes also get the scam estimate (scam_*), in the same answer.
    Its level can raise the verdict, never lower it (scoring/combine.py)."""

    available: bool
    provider: str = ""
    model: str = ""
    risk: str | None = None  # low | medium | high (voice notes: from scam_verdict)
    summary: str = ""
    red_flags: list[str] = []
    advice: str = ""
    scam_verdict: str | None = None  # voice notes: scam | suspicious | not_scam
    scam_probability: int | None = None  # voice notes: 0-100, always inside the band of scam_verdict
    scam_type: str | None = None  # voice notes: money_request, verification_code, ...
    read_message: bool = False  # the model saw the message text (local model only)
    voice_checked: bool = False  # the model was given the cloned-voice check
    page_checked: bool = False  # the sandbox followed the link for this summary
    page_note: str = ""
    elapsed_ms: int = 0
    message: str = ""


class ScamIntent(BaseModel):
    """Live mode only: a fast scam estimate from the words said so far (ai/intent.py)."""

    available: bool
    provider: str = ""
    model: str = ""
    scam_probability: int | None = None  # 0-100, always inside the band of `verdict`
    verdict: str | None = None  # scam | suspicious | not_scam
    scam_type: str | None = None
    reasons: list[str] = []
    summary: str = ""
    elapsed_ms: int = 0
    message: str = ""


class Evidence(BaseModel):
    input_type: InputType
    analyzed_at: datetime
    items: list[AnalyzedItem]
    signals: list[Signal] = Field(default=[], description="Signals about the input as a whole")
    risk_level: RiskLevel
    complete: bool = Field(description="False when some check could not run (e.g. URL.vet down)")
    explanation: str
    warnings: list[str] = []
    stats: dict[str, int | float | str] = {}
    transcript: str | None = Field(default=None, description="Voice notes: what the speech model heard")
    clone: CloneDetection | None = Field(default=None, description="Voice notes: the cloned-voice check")
    ai: AIOpinion | None = Field(default=None, description="Voice notes checked on the server (WhatsApp): the AI card")


Lang = Literal["en", "ar"]


class TextRequest(BaseModel):
    text: str = ""
    html: str | None = Field(default=None, description="Dropped text/html; parsed, never rendered")
    uri_list: str | None = Field(default=None, description="Dropped text/uri-list")


class HealthResponse(BaseModel):
    status: str
    version: str
    urlvet: dict[str, object]
    qr_decoders: dict[str, bool]
    ai: dict[str, object] = {}
    expander: dict[str, object] = {}
    browser: dict[str, object] = {}
    stt: dict[str, object] = {}


class ExplainRequest(BaseModel):
    evidence: "Evidence"
    text: str | None = Field(default=None, max_length=5000, description="The message, for context (optional)")
    open_page: bool = Field(default=True, description="Let the sandbox follow the first link first (expansion worker)")
    lang: Lang = Field(default="en", description="Language the AI writes its answer in")
    clone: CloneDetection | None = Field(default=None, description="Voice notes: the cloned-voice check, for the AI")


class ImportFinding(BaseModel):
    index: int
    date: str
    time: str
    sender: str
    text: str = Field(description="The message (truncated); kept in memory only for this response")
    attachment: str | None = None
    evidence: Evidence


class ImportReport(BaseModel):
    title: str
    risk_level: RiskLevel
    messages_total: int
    messages_checked: int
    links_found: int
    links_checked: int
    images_checked: int
    voice_checked: int = 0
    findings: list[ImportFinding]
    warnings: list[str] = []
    stats: dict[str, int | float | str] = {}


class WhatsAppAlert(BaseModel):
    """A flagged message from a chat the user chose to watch. Kept in RAM only (last 50)."""

    id: int
    received_at: datetime
    chat_name: str
    sender: str
    kind: str  # text | image | voice | call | video_call | missed_call
    text: str
    evidence: Evidence
    call_id: str | None = None


class LinkRequest(BaseModel):
    """Hybrid mode (mobile app): only links are sent, never the message or image."""

    urls: list[str] = Field(max_length=10)
