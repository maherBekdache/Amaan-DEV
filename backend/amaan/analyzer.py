"""Orchestrates one analysis: extract items -> local checks -> URL.vet -> verdict."""

from __future__ import annotations

import asyncio
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone

from amaan.clients.browser import BrowserClient
from amaan.clients.expander import ExpanderClient
from amaan.clients.urlvet import UrlVetClient
from amaan.config import Settings
from amaan.extract.html import parse_html
from amaan.extract.payloads import classify_payload
from amaan.extract.qr import QRResult
from amaan.extract.urls import (
    ExtractedUrl,
    defang,
    extract_urls,
    local_target,
    nested_links,
    parse_candidate,
)
from amaan.lookups import lookup_links
from amaan.reputation.base import SourceResult
from amaan.schemas import (
    AnalyzedItem,
    BrowserView,
    Evidence,
    Expansion,
    InputType,
    ItemKind,
    ItemSource,
    Severity,
    Signal,
    TextRequest,
    UrlVetResult,
    UrlVetStatus,
)
from amaan.scoring import aggregate, local_rules, text_cues


@dataclass
class _Pending:
    kind: ItemKind
    source: ItemSource
    display: str
    host: str | None = None
    host_ascii: str | None = None
    details: dict[str, str] = field(default_factory=dict)
    check_url: str | None = None
    signals: list[Signal] = field(default_factory=list)
    urlvet: UrlVetResult | None = None
    expansion: Expansion | None = None
    browser: BrowserView | None = None
    sources: list[SourceResult] = field(default_factory=list)


def _url_pending(u: ExtractedUrl, source: ItemSource) -> _Pending:
    return _Pending(
        kind=ItemKind.url, source=source, display=defang(u.url), host=u.host, host_ascii=u.host_ascii,
        check_url=u.url, signals=local_rules.url_signals(u),
    )


def _url_and_inner(u: ExtractedUrl, source: ItemSource) -> list[_Pending]:
    """A link, then any link it carries inside it (an open redirect's real destination)."""
    return [_url_pending(u, source)] + [_url_pending(n, source) for n in nested_links(u)]


@dataclass
class LinkBudget:
    """How many new links may still go to URL.vet, plus results already fetched."""

    limit: int
    remaining: int = -1
    cache: dict[str, UrlVetResult] = field(default_factory=dict)
    sources: dict[str, list[SourceResult]] = field(default_factory=dict)
    expansions: dict[str, Expansion | None] = field(default_factory=dict)
    views: dict[str, BrowserView] = field(default_factory=dict)
    renders_left: int = -1
    queued: set[str] = field(default_factory=set)

    def __post_init__(self) -> None:
        if self.remaining < 0:
            self.remaining = self.limit


def link_key(url: str) -> str:
    """Same link regardless of scheme, case or a trailing slash. Only a leading scheme is
    removed: a link can carry another link ("…?q=https://…") that must keep its own key."""
    return re.sub(r"^[a-z][a-z0-9+.\-]*://", "", url.lower()).rstrip("/")


async def _no_sources() -> list[SourceResult]:
    return []


async def _no_expansion() -> None:
    return None


class Analyzer:
    def __init__(self, settings: Settings, urlvet: UrlVetClient, reputation=None,
                 expander: ExpanderClient | None = None, browser: BrowserClient | None = None) -> None:
        self.s = settings
        self.urlvet = urlvet
        self.reputation = reputation  # amaan.reputation.aggregator.Reputation (optional)
        self.expander = expander  # sandbox layer L5 (optional)
        self.browser = browser  # sandbox layer L6 (optional)

    def _expand(self, url: str):
        if self.expander is None or not self.expander.enabled:
            return _no_expansion()
        return self.expander.expand(url if "://" in url else "http://" + url)

    async def _check_urls(self, pending: list[_Pending], warnings: list[str],
                          budget: LinkBudget | None = None) -> int:
        """Send links to URL.vet, at most `budget.remaining` new ones (URL.vet allows
        20 checks a minute). A shared budget lets one chat import check each link once."""
        budget = budget or LinkBudget(self.s.max_urls_per_request)
        to_send: list[_Pending] = []
        skipped = 0
        for p in (p for p in pending if p.check_url):
            k = link_key(p.check_url)
            if local_target(p.check_url):  # URL.vet's TLS check would connect to it unguarded
                p.urlvet = UrlVetResult(status=UrlVetStatus.skipped,
                                        message="Not sent to URL.vet: the link points to a private or local address.")
                continue
            if k in budget.cache:
                p.urlvet = budget.cache[k].model_copy()
            elif k in budget.queued or budget.remaining > 0:
                if k not in budget.queued:
                    budget.queued.add(k)
                    budget.remaining -= 1
                to_send.append(p)
            else:
                skipped += 1
                p.urlvet = UrlVetResult(status=UrlVetStatus.skipped,
                                        message=f"Not checked: limit of {budget.limit} links per check reached.")
        if skipped:
            warnings.append(f"{skipped} link(s) were not sent to URL.vet (limit {budget.limit} per check).")
        t0 = time.perf_counter()
        unique: dict[str, _Pending] = {}
        for p in to_send:
            unique.setdefault(link_key(p.check_url), p)

        # URL.vet, every reputation source and the expansion worker run at the same time.
        results, source_lists, expansions = await asyncio.gather(
            asyncio.gather(*(self.urlvet.analyze(p.check_url) for p in unique.values())),
            asyncio.gather(*((self.reputation.check(p.check_url) if self.reputation else _no_sources())
                             for p in unique.values())),
            asyncio.gather(*(self._expand(p.check_url) for p in unique.values())),
        )
        for k, r, srcs, exp in zip(unique.keys(), results, source_lists, expansions, strict=True):
            budget.cache[k] = r
            budget.sources[k] = srcs
            budget.expansions[k] = exp
            budget.queued.discard(k)
        # Layer L6: links L5 could not see into, or that already look bad, go to the browser sandbox,
        # one at a time (each gets a fresh container) and only a few per check.
        if self.browser is not None and self.browser.enabled:
            if budget.renders_left < 0:
                budget.renders_left = self.s.browser_max_per_check
            for k, p in unique.items():
                if budget.renders_left <= 0:
                    break
                exp = budget.expansions.get(k)
                u = parse_candidate(p.check_url)
                bad = any(s.severity in (Severity.high, Severity.medium) for s in
                          (local_rules.url_signals(u) if u else []) + aggregate.expansion_signals(exp, p.check_url))
                if aggregate.needs_browser(exp, p.check_url, bad):
                    budget.renders_left -= 1
                    budget.views[k] = await self.browser.render(p.check_url if "://" in p.check_url
                                                                else "http://" + p.check_url)
        for p in to_send:
            p.urlvet = budget.cache[link_key(p.check_url)].model_copy()
        for p in pending:
            if p.check_url and link_key(p.check_url) in budget.sources:
                p.sources = budget.sources[link_key(p.check_url)]
                p.expansion = budget.expansions.get(link_key(p.check_url))
                p.browser = budget.views.get(link_key(p.check_url))
        return int((time.perf_counter() - t0) * 1000)

    def _finish(self, input_type: InputType, pending: list[_Pending], message_signals: list[Signal],
                warnings: list[str], stats: dict, input_desc: str) -> Evidence:
        items: list[AnalyzedItem] = []
        for idx, p in enumerate(pending, start=1):
            signals = list(p.signals)
            if p.urlvet:
                signals = aggregate.urlvet_signals(p.urlvet) + signals
            signals = aggregate.source_signals(p.sources) + signals
            signals += aggregate.expansion_signals(p.expansion, p.check_url)
            signals += aggregate.browser_signals(p.browser, p.expansion, p.check_url)
            level = aggregate.item_level(p.kind, signals, p.urlvet)
            item = AnalyzedItem(
                id=idx, kind=p.kind, source=p.source, display=p.display, host=p.host, host_ascii=p.host_ascii,
                details=p.details, urlvet=p.urlvet, expansion=p.expansion,
                browser=p.browser if p.browser and p.browser.status == "ok" else None, sources=p.sources, signals=signals,
                risk_level=level, summary="",
                lookups=lookup_links(p.check_url, p.host_ascii) if p.kind is ItemKind.url and p.check_url and p.host_ascii else [],
            )
            item.summary = aggregate.item_summary(item)
            items.append(item)

        level = aggregate.overall_level(items, message_signals)
        complete = all(
            i.urlvet is None or i.urlvet.status in (UrlVetStatus.ok, UrlVetStatus.skipped) or i.kind is not ItemKind.url
            for i in items
        ) and not any(i.urlvet and i.urlvet.incomplete for i in items)
        problems = {i.urlvet.status for i in items if i.urlvet and i.urlvet.status not in
                    (UrlVetStatus.ok, UrlVetStatus.skipped)}
        if any(i.urlvet and i.urlvet.mock for i in items):
            warnings.insert(0, "MOCK URL.vet is running: link verdicts are FAKE (development only).")
        if UrlVetStatus.unavailable in problems:
            warnings.append("URL.vet is not running, so links were only checked with Amaan's local rules.")
        elif UrlVetStatus.timeout in problems:
            warnings.append("URL.vet took too long for some links.")
        elif UrlVetStatus.rate_limited in problems:
            warnings.append("URL.vet's rate limit was reached; try again in a minute.")

        return Evidence(
            input_type=input_type,
            analyzed_at=datetime.now(timezone.utc),
            items=items,
            signals=message_signals,
            risk_level=level,
            complete=complete,
            explanation=aggregate.explain(items, message_signals, level, complete, input_desc),
            warnings=warnings,
            stats=stats,
        )

    # --- links only (hybrid mobile mode) ----------------------------------------

    async def analyze_links(self, urls: list[str]) -> Evidence:
        """The phone found these links itself; only the links are sent here."""
        return await self.analyze_text(TextRequest(uri_list="\n".join(u.strip() for u in urls if u.strip())))

    # --- text ------------------------------------------------------------------

    async def analyze_text(self, req: TextRequest, budget: LinkBudget | None = None,
                           input_type: InputType = InputType.text) -> Evidence:
        t0 = time.perf_counter()
        warnings: list[str] = []
        text = req.text or ""
        if len(text) > self.s.max_text_chars:
            warnings.append(f"Text was longer than {self.s.max_text_chars} characters; only the start was analyzed.")
            text = text[: self.s.max_text_chars]

        pending: list[_Pending] = []
        by_key: dict[str, _Pending] = {}
        decoys: set[str] = set()  # link labels that point somewhere else

        def add(p: _Pending) -> None:
            k = link_key(p.check_url or p.display)
            if k in by_key:  # same link from another flavour: keep every signal
                existing = by_key[k]
                known = {s.id for s in existing.signals}
                existing.signals = [s for s in p.signals if s.id not in known] + existing.signals
                return
            by_key[k] = p
            pending.append(p)

        # 1) Dropped HTML: real link targets, plus a check that the visible text matches.
        if req.html:
            content = parse_html(req.html)
            for link in content.links[:50]:
                u = parse_candidate(link.href)
                if not u:
                    continue
                p = _url_pending(u, ItemSource.html_link)
                mismatch = local_rules.link_text_mismatch(u.registrable, link.text)
                if mismatch:
                    p.signals.insert(0, mismatch)
                    for shown in extract_urls(link.text, limit=3).urls:
                        decoys.add(link_key(shown.url))
                add(p)
                for inner in _url_and_inner(u, ItemSource.html_link)[1:]:
                    add(inner)
            if not text.strip():
                text = content.text[: self.s.max_text_chars]

        # 2) Dropped links (text/uri-list): one URL per line, '#' lines are comments.
        for line in (req.uri_list or "").splitlines()[:50]:
            line = line.strip()
            if line and not line.startswith("#"):
                u = parse_candidate(line)
                if u:
                    for p in _url_and_inner(u, ItemSource.uri_list):
                        add(p)

        # 3) Plain text.
        extraction = extract_urls(text, limit=50)
        for u in extraction.urls:
            if link_key(u.url) not in decoys:  # the visible label of a deceptive link is not a destination
                for p in _url_and_inner(u, ItemSource.text):
                    add(p)

        message_signals = local_rules.text_flag_signals(extraction.flags) + text_cues.text_cue_signals(
            extraction.cleaned_text, has_link=any(p.kind is ItemKind.url for p in pending))
        urlvet_ms = await self._check_urls(pending, warnings, budget)
        stats = {"links_found": sum(1 for p in pending if p.kind is ItemKind.url), "urlvet_ms": urlvet_ms,
                 "total_ms": int((time.perf_counter() - t0) * 1000)}
        desc = "voice note" if input_type is InputType.voice else "text"
        return self._finish(input_type, pending, message_signals, warnings, stats, desc)

    # --- image / camera --------------------------------------------------------

    async def analyze_qr(self, qr: QRResult, input_type: InputType,
                         budget: LinkBudget | None = None) -> Evidence:
        t0 = time.perf_counter()
        warnings: list[str] = []
        pending: list[_Pending] = []
        seen: set[str] = set()

        for code in qr.codes:
            payload = classify_payload(code.text)
            if payload.kind is ItemKind.url:
                u = parse_candidate(payload.raw)
                if u and link_key(u.url) not in seen:
                    for p in _url_and_inner(u, ItemSource.qr):
                        if link_key(p.check_url) not in seen:
                            seen.add(link_key(p.check_url))
                            pending.append(p)
                elif not u:
                    pending.append(_Pending(kind=ItemKind.text, source=ItemSource.qr, display=payload.raw[:200],
                                            details={"note": "Looks like a link but is not a valid address"}))
                continue

            embedded = extract_urls(payload.raw, limit=10).urls if payload.kind is ItemKind.text else []
            for u in embedded:
                for p in _url_and_inner(u, ItemSource.qr):
                    if link_key(p.check_url) not in seen:
                        seen.add(link_key(p.check_url))
                        pending.append(p)
            if embedded and not payload.details:
                continue  # plain text whose only content is links
            display = defang(payload.raw[:200]) if payload.kind is ItemKind.text else payload.raw[:200]
            if payload.kind is ItemKind.wifi:
                display = f"Wi-Fi network “{payload.details.get('ssid', '')}”"
            pending.append(_Pending(kind=payload.kind, source=ItemSource.qr, display=display,
                                    details=payload.details, signals=local_rules.payload_signals(payload)))

        if not qr.codes:
            warnings.append("No QR code was found in this image. Reading text from screenshots is not supported yet.")
        if len(qr.codes) >= self.s.max_qr_codes_per_image:
            warnings.append(f"Only the first {self.s.max_qr_codes_per_image} QR codes were analyzed.")

        urlvet_ms = await self._check_urls(pending, warnings, budget)
        stats = {"qr_codes": len(qr.codes), "image": f"{qr.width}x{qr.height} {qr.format}",
                 "decode_ms": qr.elapsed_ms, "urlvet_ms": urlvet_ms,
                 "decoders": ",".join(sorted({d for c in qr.codes for d in c.decoders})) or "none",
                 "total_ms": int((time.perf_counter() - t0) * 1000) + qr.elapsed_ms}
        desc = "camera frame" if input_type is InputType.camera else "image"
        return self._finish(input_type, pending, [], warnings, stats, desc)
