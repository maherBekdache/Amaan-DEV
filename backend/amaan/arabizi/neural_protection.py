# Synced from lebanese-transliterator by scripts/export_to_amaan.py. Edit it there, not here.
"""English span protection: English stays exactly as typed, enforced in code (not left to the model).

1. Split the text into tokens (URLs, emails, numbers, words, punctuation).
2. Score every Latin word: English or Lebanese Arabizi, with a confidence. Signals:
   English dictionary frequency, how often the word is written as Arabizi in the training data, letter-pattern
   models (English vs Arabizi trigram), Arabizi digits (3, 7, 2...), capitalisation, and the neighbouring words.
3. Confident English (and links, emails, numbers) becomes a placeholder character the model copies through.
   Arabic clitics stay outside: "el project" -> "el ", "lproject" -> "l " ... -> "الـproject".
4. After the model, placeholders are put back and checked: every protected span must come back exactly once.
Uncertain words are left to the model (which uses the sentence context) and reported with their confidence.
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

PH_BASE = 0xE000
PH_MAX = 64
PLACEHOLDERS = [chr(PH_BASE + i) for i in range(PH_MAX)]
PH_SET = set(PLACEHOLDERS)

TLDS = ("com|net|org|lb|edu|io|me|ly|app|co|xyz|live|site|info|online|top|shop|link|click|li|cc|tk|ml|pw|biz|us|uk|"
        "fr|de|ru|in|to|gd|gl|ws|club|store|tech|vip|win|news|support|services|help|pro|cloud|website|space|page")
TOKEN_RE = re.compile(
    # "3omt-lb.xyz": the Arabizi 3 (ع, "to") glued to a link is a word of its own
    rf"(?P<ain>(?<![\w./-])3(?=https?://|www\.|[a-z][\w-]*\.(?:{TLDS})\b))"
    rf"|(?P<url>(?:https?://|www\.)\S+|(?:\b|(?<=3))[\w-]+(?:\.[\w-]+)*\.(?:{TLDS})\b(?:/\S*)?)"
    r"|(?P<email>[\w.+-]+@[\w-]+\.[\w.]+)"
    r"|(?P<handle>@\w+)"
    r"|(?P<phone>\+?\d{2,4}(?:[ -]\d{2,4}){2,4}(?![\w]))"
    r"|(?P<num>[+$€£]?\d+(?:[.,:/]\d+)*(?:\s?(?:\$|%|€|£|USD|LBP|dollar|dollars|k|K))?(?![A-Za-z]))"
    r"|(?P<arabic>[ء-يً-ْـٰ]+)"
    r"|(?P<word>[A-Za-zÀ-ÿ0-9]+(?:['’-][A-Za-zÀ-ÿ0-9]+)*)"
    r"|(?P<space>\s+)"
    r"|(?P<other>.)", re.S)
ARABIZI_DIGIT = re.compile(r"[A-Za-z][2356789]|[2356789][A-Za-z]")
QUOTE_CHARS = set('"“”«»()[]{}<>*_~#')     # copied through as placeholders (the model never saw most of them)
CLITICS = ("el", "l", "il", "al", "bel", "bl", "b", "3al", "3a", "lal", "la", "w", "wel", "fel", "mnel", "hal")


def is_symbol(ch: str) -> bool:
    """Emoji and other pictographs (plus their joiners/variation selectors): copied through, never converted."""
    if ord(ch) < 0x80 or "؀" <= ch <= "ۿ":
        return False
    return unicodedata.category(ch) in ("So", "Sk", "Sm", "Cf", "Mn", "Me", "Co", "Cn") or 0xFE00 <= ord(ch) <= 0xFE0F


FR_ARTICLES = {"Le", "La", "Les", "De", "Du", "Des"}
EN_AFTER_EN = {"fee", "fees"}
CLITIC_SPLIT = re.compile(r"^(el|il|al|bel|bl|3al|lal|wel|fel|hal|l|b)[-]?(.+)$", re.I)
# capitalised shop / brand names seen in scam messages; lower-case "mall" (مل, bored) stays Lebanese
BRANDS = {"temu", "shein", "zara", "mall", "aliexpress", "talabat", "toters", "noon", "amazon", "ikea", "spinneys"}
EN_SUFFIX = {"s", "t", "re", "ve", "ll", "d", "m"}       # don't, I'm, it's, we're: real English contractions
MODEL_CODE = re.compile(r"^[A-Z]{1,3}\d{1,4}[A-Za-z]{0,3}$")        # S25, A54, X1, G7 (product codes, not Arabizi)


@dataclass
class Token:
    text: str
    kind: str                  # word | url | email | handle | num | space | other
    label: str = "other"       # english | arabizi | number | other
    conf: float = 1.0          # confidence in the label
    protected: bool = False
    note: str = ""


@dataclass
class Protected:
    model_input: str
    spans: list[str]                         # spans[i] is restored for PLACEHOLDERS[i]
    tokens: list[Token] = field(default_factory=list)

    @property
    def uncertain(self) -> list[Token]:
        return [t for t in self.tokens if t.kind == "word" and t.label in ("english", "arabizi") and t.conf < .75]


class CharLM:
    """Letter trigram model (add-k smoothing) over lowercase words."""

    def __init__(self, counts: dict | None = None):
        self.c3: dict[str, dict[str, float]] = defaultdict(dict)
        self.c2: dict[str, float] = defaultdict(float)
        if counts:
            self.c3 = defaultdict(dict, {k: dict(v) for k, v in counts["c3"].items()})
            self.c2 = defaultdict(float, counts["c2"])

    def train(self, words: dict[str, float]) -> "CharLM":
        for w, weight in words.items():
            s = "^^" + w.lower() + "$"
            for i in range(2, len(s)):
                h, c = s[i - 2:i], s[i]
                self.c3[h][c] = self.c3[h].get(c, 0) + weight
                self.c2[h] += weight
        return self

    def logprob(self, w: str) -> float:
        s = "^^" + w.lower() + "$"
        lp = 0.0
        for i in range(2, len(s)):
            h, c = s[i - 2:i], s[i]
            lp += math.log((self.c3.get(h, {}).get(c, 0) + .1) / (self.c2.get(h, 0) + .1 * 60))
        return lp / (len(s) - 2)

    def dump(self) -> dict:
        return {"c3": self.c3, "c2": self.c2}


class EnglishProtector:
    def __init__(self, resources: dict):
        self.en: dict[str, float] = resources["en"]                # English word -> count (OpenSubtitles)
        self.az: dict[str, float] = resources["az"]                # Arabizi token -> count (training data)
        self.not_english: set[str] = set(resources.get("not_english", []))
        self.en_total = sum(self.en.values()) or 1
        self.en_common = {w: 1 for w in resources.get("en_common_lebanese", [])}
        self.az_total = sum(self.az.values()) or 1
        self.lm_en = CharLM(resources["lm_en"])
        self.lm_az = CharLM(resources["lm_az"])

    # ------------------------------------------------------------------ scoring
    def score(self, word: str, sentence_start: bool, shouting: bool = False) -> tuple[str, float, str]:
        """(label, confidence, reason) for one Latin word. shouting: the whole message is in capitals."""
        if shouting:
            word = word.lower()
        low = word.lower()
        # S25, MP3 are product codes; R7 (رح), A7mad, M3 (مع) are capitalised Arabizi seen often in the data
        if not shouting and MODEL_CODE.match(word) and self.az.get(low, 0) < 30:
            return "english", .95, "product code"
        if ARABIZI_DIGIT.search(word):
            return "arabizi", .98, "Arabizi digit"
        if not shouting and word.isupper() and 2 <= len(word) <= 6 and self.az.get(low, 0) < 20:
            return "english", .9, "acronym (OTP, BLOM, EDL)"
        if word[:1].isupper() and not shouting and low in BRANDS:
            return "english", .9, "brand"
        if low in self.not_english:
            # also everyday English (men, law, fine): context may still decide
            return "arabizi", (.7 if self.en_common.get(low) else .9), "Lebanese word list"
        flat = low.replace("'", "").replace("’", "")
        en_c = self.en.get(low, 0.0) or self.en.get(flat, 0.0)
        az_c = self.az.get(low, 0.0)
        if en_c and az_c < 3:
            az_c = 0.0                    # one or two Arabizi sightings are noise next to a real English word
        caps = word[:1].isupper() and not sentence_start
        if not shouting and any(c.isupper() for c in word[1:]) and any(c.islower() for c in word):
            return "english", .97, "mixed case (iPhone, TikTok)"
        if "'" in word or "’" in word:
            parts = re.split("['’]", low)
            # wa't, ar'am, t'ool, ma'i, ba'd: the apostrophe is the hamza / qaf (2) or ain (3) of an Arabizi word
            if not self.en.get(low, 0.0) and any(self.az.get(c.join(parts), 0) >= 3 for c in "23"):
                return "arabizi", .95, "apostrophe = 2/3"
            if self.en.get(low, 0.0) or (en_c and parts[-1] in EN_SUFFIX):
                return "english", .95, "English contraction"
            en_c = self.en.get(low, 0.0)              # "t'ool" is not "tool"
        if en_c and not az_c:
            conf = .97 if en_c > 200 else .85
            return "english", conf, "English dictionary"
        if az_c and not en_c:
            return "arabizi", .95 if az_c > 3 else .8, "seen as Arabizi"
        if en_c and az_c:
            # both: compare how likely each reading is per word of text
            ratio = math.log((en_c / self.en_total + 1e-12) / (az_c / self.az_total + 1e-12))
            p_en = 1 / (1 + math.exp(-ratio / 2))
            if caps:
                p_en = min(1, p_en + .15)
            return ("english", p_en, "both lists") if p_en >= .5 else ("arabizi", 1 - p_en, "both lists")
        # unknown word: letter patterns
        llr = self.lm_en.logprob(low) - self.lm_az.logprob(low)
        p_en = 1 / (1 + math.exp(-3 * llr))
        if caps:
            p_en = min(1, p_en + .25)
        if word.isupper() and len(word) >= 2:
            p_en = max(p_en, .9)                     # acronyms: PDF, OTP
        return ("english", p_en, "letter pattern") if p_en >= .5 else ("arabizi", 1 - p_en, "letter pattern")

    def analyze(self, text: str) -> list[Token]:
        toks: list[Token] = []
        for m in TOKEN_RE.finditer(text):
            kind = m.lastgroup
            if kind == "other" and is_symbol(m.group()):
                if toks and toks[-1].kind == "symbol":          # one placeholder per emoji run: "🙏🙏", "⚠️"
                    toks[-1].text += m.group()
                    continue
                kind = "symbol"
            toks.append(Token(m.group(), kind))
        # split clitic + English glued together: lproject, el-file, bel-internet
        out: list[Token] = []
        for t in toks:
            if t.kind == "word":
                m = CLITIC_SPLIT.match(t.text)
                if m and not t.text.isupper() and t.text.lower() not in self.az and t.text.lower() not in self.en:
                    rest = m.group(2)
                    # lOTP, lMoneyGram: lowercase clitic + capitalised name; lmeeting, hallink: clitic + English word
                    named = t.text[0].islower() and rest[:1].isupper() and len(rest) >= 2
                    if named or (len(rest) >= 3 and self.en.get(rest.lower(), 0) > 30 and self.az.get(rest.lower(), 0) < max(5, self.en.get(rest.lower(), 0) / 500)):
                        sep = "-" if "-" in t.text[:len(m.group(1)) + 1] else ""
                        out.append(Token(m.group(1), "word"))
                        if sep:
                            out.append(Token("-", "other"))
                        out.append(Token(rest, "word", note="split from clitic"))
                        continue
                if t.text.count("-") == 1:
                    a, b = t.text.split("-")
                    if a.lower() in CLITICS and len(b) >= 2:
                        out += [Token(a, "word"), Token("-", "other"), Token(b, "word")]
                        continue
            out.append(t)
        words = [t.text for t in out if t.kind == "word" and any(c.isalpha() for c in t.text)]
        shouting = len(words) >= 2 and sum(w.isupper() for w in words) / len(words) >= .6
        start = True
        for t in out:
            if t.kind == "ain":                      # the 3 of "3omt-lb.xyz": Arabizi ع, the link after it is protected
                t.kind, t.label, t.conf, t.note = "word", "arabizi", 1.0, "ain"
            elif t.kind in ("url", "email", "handle", "phone", "symbol"):
                t.label, t.conf, t.protected = "english", 1.0, True
            elif t.kind == "arabic":                 # already in Arabic script: kept exactly as typed
                t.label, t.conf, t.protected = "arabic", 1.0, True
            elif t.kind == "num":
                t.label, t.conf, t.protected = "number", 1.0, True
            elif t.kind == "word":
                if t.text.isdigit():
                    t.label, t.conf, t.protected = "number", 1.0, True
                elif t.text.lower() in CLITICS:
                    t.label, t.conf = "arabizi", .9
                else:
                    t.label, t.conf, t.note = self.score(re.sub(r"(.)\1{2,}", r"\1\1", t.text), start, shouting)
            if t.kind not in ("space",):
                start = t.kind == "other" and t.text in ".!?\n"
        self._context(out)
        for t in out:
            if t.kind == "word" and t.label == "english" and t.conf >= .75:
                t.protected = True
        return out

    @staticmethod
    def _context(toks: list[Token]) -> None:
        """Uncertain words lean towards the language of their confident neighbours."""
        words = [t for t in toks if t.kind in ("word", "num", "url", "email")]
        for i, t in enumerate(words[:-1]):                 # brand names: Le Charcutier, La Roche, De Beers
            nxt = words[i + 1]
            if t.text in FR_ARTICLES and i and nxt.kind == "word" and nxt.text[:1].isupper() and nxt.label == "english":
                t.label, t.conf, t.note = "english", .9, t.note + " brand article"
        for i, t in enumerate(words):                      # "delivery fee", "late fees": not Arabizi fee (في)
            prev = words[i - 1] if i else None
            if (t.kind == "word" and t.text.lower() in EN_AFTER_EN and prev and prev.kind == "word"
                    and prev.label == "english" and prev.conf >= .85 and prev.text[:1].islower()):
                t.label, t.conf, t.note = "english", .9, t.note + " after English"
        for i, t in enumerate(words):
            if t.kind != "word" or t.conf >= .75:
                continue
            left = words[i - 1] if i else None
            right = words[i + 1] if i + 1 < len(words) else None
            listed = "Lebanese word list" in t.note        # men, law, aw: need two English *words* around them
            ok = ("english",) if listed else ("english", "number")
            # men/law/aw next to a brand or acronym (SMS men Google, ma3ak men OMT) stay Lebanese: only ordinary
            # lowercase English words around them make them English (the men were here)
            en_n = sum(1 for n in (left, right) if n and n.label in ok and n.conf >= .85
                       and (n.kind == "word" or not listed) and (not listed or n.text[:1].islower()))
            az_n = sum(1 for n in (left, right) if n and n.label == "arabizi" and n.conf >= .85)
            if en_n == 2 or (en_n == 1 and not az_n and not listed and (left is None or right is None)):
                t.label, t.conf, t.note = "english", max(t.conf if t.label == "english" else 0, .8), t.note + " +context"
            elif az_n >= 1 and en_n == 0:
                if t.label == "arabizi":
                    t.conf = max(t.conf, .76)
                    t.note += " +context"

    # ------------------------------------------------------------------ protect / restore
    def protect(self, text: str) -> Protected:
        toks = self.analyze(text)
        return protect_tokens(toks)


def protect_tokens(toks: list[Token]) -> Protected:
    parts, spans = [], []
    first_word = next((t for t in toks if t.kind == "word"), None)
    for t in toks:
        if t.protected and len(spans) < PH_MAX:
            parts.append(PLACEHOLDERS[len(spans)])
            spans.append(t.text)
        elif t.kind == "word" and t.label != "english":
            # the model was trained on lowercase-ish Arabizi: KIFAK -> kifak, Kifak -> kifak, beeeit -> beeit
            w = t.text.lower() if (t.text.isupper() or t.text[1:].islower()) else t.text     # A7mad, Kifak -> lowercase
            if t.note == "ain":                            # 3omt-lb.xyz -> "3a <link>" (the model knows 3a + English)
                w = "3a "
            parts.append(re.sub(r"(.)\1{2,}", r"\1\1", w))
        elif t.kind == "other" and t.text in QUOTE_CHARS:
            parts.append(PLACEHOLDERS[len(spans)] if len(spans) < PH_MAX else t.text)
            if len(spans) < PH_MAX:
                spans.append(t.text)
        else:
            parts.append(t.text)
    return Protected("".join(parts), spans, toks)


# Left edge of an English word: a non-letter, or a Lebanese clitic glued to it (lserver, elfile, bl-app, 3alemail).
_LEFT = "(?:(?<![A-Za-zÀ-ÿ0-9])|" + "|".join(
    f"(?<=(?<![A-Za-z0-9]){c})" for c in ("l", "el", "il", "al", "bl", "bel", "3al", "lal", "wel", "fel", "hal")) + ")"


def protect_gold(arabizi: str, arabic: str, english: list[str], keep_raw: set[int] | None = None):
    """Training: replace the known English spans (word by word) with placeholders on both sides.
    keep_raw: indexes of English words left unprotected (the model must learn to copy those)."""
    words = [w for span in english for w in span.split()]
    src, tgt = arabizi, arabic
    spans = []
    s_pos = t_pos = 0
    for i, w in enumerate(words):
        rx = re.compile(_LEFT + re.escape(w) + r"(?![A-Za-zÀ-ÿ0-9])")
        ms = rx.search(src, s_pos)
        mt = rx.search(tgt, t_pos)
        if not ms or not mt:
            return None
        if (keep_raw and i in keep_raw) or len(spans) >= PH_MAX:
            s_pos, t_pos = ms.end(), mt.end()
            continue
        ph = PLACEHOLDERS[len(spans)]
        spans.append(w)
        src = src[:ms.start()] + ph + src[ms.end():]
        tgt = tgt[:mt.start()] + ph + tgt[mt.end():]
        s_pos, t_pos = ms.start() + 1, mt.start() + 1
    return src, tgt, spans


def restore(output: str, spans: list[str]) -> tuple[str, list[str]]:
    """Put the protected spans back. Returns (text, problems)."""
    problems = []
    for i, s in enumerate(spans):
        n = output.count(PLACEHOLDERS[i])
        if n != 1:
            problems.append(f"placeholder {i} ({s!r}) appears {n} times")
    text = "".join(spans[ord(c) - PH_BASE] if c in PH_SET and ord(c) - PH_BASE < len(spans) else
                   ("" if c in PH_SET else c) for c in output)
    return text, problems


# ---------------------------------------------------------------------- resources
def build_resources(train_rows: list[dict], en_dict_path: Path, not_english_path: Path | None,
                    en_top: int = 50000, extra_latin: list[str] | None = None) -> dict:
    en: dict[str, float] = {}
    for w in extra_latin or []:            # French and other Latin-script words people mix in (merci, enfin)
        en[w.lower()] = en.get(w.lower(), 0) + 5000.0
    for line in en_dict_path.read_text(encoding="utf-8").splitlines()[:en_top]:
        w, _, n = line.partition(" ")
        if w.isascii() and w.replace("'", "").isalpha():
            en[w.lower()] = en.get(w.lower(), 0) + float(n or 1)
    not_english = set()
    if not_english_path and not_english_path.exists():
        for line in not_english_path.read_text(encoding="utf-8").splitlines():
            if not line.startswith("#"):
                not_english.update(line.lower().split())
    az = Counter()
    for r in train_rows:
        text = r["arabizi"]
        for span in r.get("english", []):
            text = text.replace(span, " ")
        for m in TOKEN_RE.finditer(text):
            if m.lastgroup == "word" and not m.group().isdigit():
                az[m.group().lower()] += 1
    ranked = [l.partition(" ")[0].lower() for l in en_dict_path.read_text(encoding="utf-8").splitlines()[:20000]]
    en_common_lebanese = sorted(set(ranked) & not_english)       # men, law, fine, hi ...
    for w in not_english:
        en.pop(w, None)
    # Arabizi spellings the generator also made English-looking: keep only if seen enough
    lm_en = CharLM().train({w: math.log1p(c) for w, c in en.items() if c > 50})
    lm_az = CharLM().train({w: math.log1p(c) for w, c in az.items()})
    return {"en": en, "az": dict(az), "not_english": sorted(not_english), "en_common_lebanese": en_common_lebanese,
            "lm_en": lm_en.dump(), "lm_az": lm_az.dump()}


def save_resources(res: dict, path: Path) -> None:
    path.write_text(json.dumps(res, ensure_ascii=False), encoding="utf-8")


def load_resources(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))
