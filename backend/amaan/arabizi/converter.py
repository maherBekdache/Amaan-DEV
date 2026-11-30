"""Arabizi -> Arabic script, without a neural model.

How a word is converted ("yel3ab" -> "يلعب"):
  1. Split it into sound units: digraphs (sh, kh, gh, ou, ee, 3' ...) then single letters/digits.
  2. Look up Lahgtna words with the same consonant skeleton ("l3b"), so every real
     Lebanese spelling is a candidate even if no rule would produce it exactly.
  3. Score each candidate: how well the letters line up (weighted alignment, e.g. 3=ع free,
     t=ط costs a bit, a vowel written as nothing is cheap) + how common the word is.
  4. Words Lahgtna never saw get a rule-built spelling ranked by a letter n-gram model.
  5. A sentence pass picks the best chain using Lahgtna word pairs ("ana bade" -> "انا بدي").
English words stay in Latin when they are more likely English than Arabic ("meeting").
Links, emails, numbers and Arabic text are left untouched.
"""

from __future__ import annotations

import gzip
import json
import math
import re
from collections import defaultdict
from dataclasses import dataclass, field
from functools import lru_cache
from itertools import product
from pathlib import Path

from amaan.arabizi.normalize import norm_arabic

DATA = Path(__file__).resolve().parents[1] / "data" / "arabizi_lexicon.json.gz"
NOT_ENGLISH = Path(__file__).resolve().parents[1] / "data" / "arabizi_not_english.txt"

# --- sound units -----------------------------------------------------------------------------
DIGRAPHS = ("3'", "7'", "9'", "6'", "sh", "ch", "kh", "gh", "th", "dh", "ou", "oo", "ee", "ei", "ai", "ay", "aa")
VOWELS = set("aeiou") | {"ou", "oo", "ee", "ei", "ai", "ay", "aa"}

# unit -> {arabic letter: cost}; "" means "written as nothing" (short vowel / silent).
SUB: dict[str, dict[str, float]] = {
    "a": {"ا": .2, "": .3, "ه": .45, "ها": .8, "ي": .9, "ع": 1.3},
    "e": {"": .3, "ي": .4, "ه": .5, "ا": .7, "ع": 1.5},
    "i": {"ي": .2, "": .4, "ا": .9},
    "o": {"و": .3, "": .45, "ه": .6, "ا": 1.0},
    "u": {"و": .2, "": .45},
    "ou": {"و": 0}, "oo": {"و": 0}, "ee": {"ي": 0}, "ei": {"ي": .1}, "ai": {"ي": .1, "اي": .3}, "ay": {"اي": .1, "ي": .2},
    "aa": {"ا": 0, "اا": .8},
    "b": {"ب": 0}, "p": {"ب": .2}, "t": {"ت": 0, "ط": .6, "ث": 1.0, "ه": 1.0}, "6": {"ط": 0}, "6'": {"ظ": 0},
    "th": {"ث": .2, "ذ": .5, "ت": .8, "ته": 1.5}, "j": {"ج": 0}, "g": {"ج": .4, "غ": .6, "ق": 1.0, "ك": 1.2},
    "7": {"ح": 0}, "h": {"ه": .1, "ح": .5, "": 1.2}, "5": {"خ": 0}, "kh": {"خ": 0}, "7'": {"خ": 0},
    "d": {"د": 0, "ض": .6, "ذ": 1.0, "ظ": 1.2}, "dh": {"ذ": .3, "ض": .4, "ظ": .6, "د": .8}, "r": {"ر": 0},
    "z": {"ز": 0, "ظ": .6, "ذ": .9}, "s": {"س": 0, "ص": .6, "ث": 1.0, "ز": 1.5},
    "sh": {"ش": 0, "سه": 1.5}, "ch": {"ش": .1, "تش": 1.0}, "9": {"ص": .2, "ق": .4}, "9'": {"ض": 0},
    "3": {"ع": 0}, "3'": {"غ": 0}, "8": {"غ": 0, "ق": .8}, "gh": {"غ": 0}, "f": {"ف": 0}, "v": {"ف": .1},
    "q": {"ق": 0, "ك": .8}, "k": {"ك": 0, "ق": .7}, "c": {"ك": .4, "س": .5}, "l": {"ل": 0}, "m": {"م": 0},
    "n": {"ن": 0}, "w": {"و": 0, "": 1.2}, "y": {"ي": 0, "": 1.2},
    "2": {"ء": .2, "ا": .2, "ق": .35, "ئ": .5, "ؤ": .6, "": .9},
    "4": {"ذ": .5, "ش": .8},
}
# Arabic letters that may appear without any Latin unit (long vowels written only in Arabic, etc.).
INSERT = {"ا": .7, "و": .8, "ي": .6, "ء": .9, "ل": 1.2, "ه": 1.6, "ع": 1.8}
DROP_CONSONANT = 2.5  # a Latin consonant with no Arabic letter
DOUBLE = .1           # "tt" -> one ت (shadda)

# consonant classes for candidate lookup; one Arabic letter may belong to several (ث: t and s).
AR_CLASS: dict[str, tuple[str, ...]] = {
    "ب": ("b",), "ت": ("t",), "ط": ("t",), "ث": ("t", "s"), "ج": ("j",), "ح": ("h",), "خ": ("x",),
    "د": ("d",), "ذ": ("d", "z"), "ر": ("r",), "ز": ("z",), "س": ("s",), "ش": ("c",), "ص": ("s",),
    "ض": ("d",), "ظ": ("d", "z"), "ع": ("3",), "غ": ("g",), "ف": ("f",), "ق": ("q",), "ك": ("k",),
    "ل": ("l",), "م": ("m",), "ن": ("n",), "ه": ("h",),
}
LAT_CLASS: dict[str, tuple[str, ...]] = {
    "b": ("b",), "p": ("b",), "t": ("t",), "6": ("t",), "6'": ("d", "z"), "th": ("t", "d", "z"), "j": ("j",),
    "g": ("j", "g", "q"), "7": ("h",), "h": ("h",), "5": ("x",), "kh": ("x",), "7'": ("x",),
    "d": ("d",), "dh": ("d", "z"), "r": ("r",), "z": ("z",), "s": ("s",), "sh": ("c",), "ch": ("c",),
    "9": ("s", "q"), "9'": ("d",), "3": ("3",), "3'": ("g",), "8": ("g", "q"), "gh": ("g",), "f": ("f",),
    "v": ("f",), "q": ("q", "k"), "k": ("k", "q"), "c": ("k", "s"), "l": ("l",), "m": ("m",), "n": ("n",),
    "2": ("", "q"), "4": ("d", "c"),
}

_WORD = re.compile(r"[A-Za-z0-9']+")
# Never touched: links, emails, @handles, phone/plain numbers.
_KEEP = re.compile(r"(?:https?://|www\.)\S+|\S+@\S+\.\S+|@\w+|\+?\d[\d\s-]{5,}\d|\b[\w.-]+\.(?:com|net|org|lb|me|io|co|info|app|ly)\b\S*", re.I)
_ARTICLE_ALONE = {"el": "ال", "al": "ال", "il": "ال", "3al": "عال", "bel": "بال", "fel": "فال"}
_ARTICLE = {"el", "al", "il", "l", "3al", "bel", "bil", "fel", "fil", "wel", "wil", "mnel"}


def units(word: str) -> list[str]:
    w = word.lower().replace("x", "ks")
    out, i = [], 0
    while i < len(w):
        if w[i] == "'":
            i += 1
            continue
        for d in DIGRAPHS:
            if w.startswith(d, i):
                out.append(d)
                i += len(d)
                break
        else:
            out.append(w[i])
            i += 1
    return out


def is_arabizi_shaped(word: str) -> bool:
    return any(c.isalpha() for c in word) and not word.isdigit()


# --- statistics ------------------------------------------------------------------------------
class Lexicon:
    def __init__(self, path: Path = DATA):
        data = json.loads(gzip.decompress(path.read_bytes()))
        self.uni: dict[str, int] = data["uni"]
        self.bi: dict[str, int] = data["bi"]
        self.en: dict[str, float] = data.get("en", {})
        # English dictionary: a word found here stays as typed (minus Arabizi look-alikes).
        not_english = load_not_english()
        self.dictionary: set[str] = (set(data.get("dict", ())) | EXTRA_EN) - not_english
        # Arabizi words that are also everyday English ("men", "law"): English only between English words.
        self.both: set[str] = set(data.get("dict", ())[:20_000]) & not_english
        self.total = sum(self.uni.values())
        # chance that the next word is one Lahgtna never saw (Good-Turing: share of one-off words)
        self.unk_cost = -math.log(max(sum(1 for v in self.uni.values() if v == 1), 1) / self.total)
        self.index: dict[str, list[str]] = defaultdict(list)
        for w in sorted(self.uni, key=self.uni.get, reverse=True):
            for key in ar_keys(w):
                self.index[key].append(w)
        self._train_chars()

    def logp(self, word: str) -> float:
        return math.log((self.uni.get(word, 0) + .1) / self.total)

    def _train_chars(self, n: int = 3) -> None:
        """Letter trigram model (word-type based, Witten-Bell-ish add-k) for spelling unseen words."""
        self.n = n
        self.cg: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        for w in self.uni:
            s = "^" * (n - 1) + w + "$"
            for i in range(n - 1, len(s)):
                for k in range(1, n):
                    self.cg[s[i - k:i]][s[i]] += 1
        self.ctot = {h: sum(c.values()) for h, c in self.cg.items()}

    def char_cost(self, word: str) -> float:
        s = "^" * (self.n - 1) + word + "$"
        cost = 0.0
        for i in range(self.n - 1, len(s)):
            h2, h1 = s[i - 2:i], s[i - 1:i]
            p1 = (self.cg[h1].get(s[i], 0) + .5) / (self.ctot.get(h1, 0) + 20)
            c2 = self.ctot.get(h2, 0)
            p = (self.cg[h2].get(s[i], 0) + 3 * p1) / (c2 + 3) if c2 else p1
            cost -= math.log(p)
        return cost


def load_not_english(path: Path = NOT_ENGLISH) -> set[str]:
    if not path.exists():
        return set()
    words = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.lstrip().startswith("#"):
            words.update(w.lower() for w in line.split())
    return words


def _collapse(seq):
    out = []
    for c in seq:
        if c and (not out or out[-1] != c):
            out.append(c)
    return out


def ar_keys(word: str) -> set[str]:
    letters = list(word)
    if len(letters) > 1 and letters[-1] == "ه":   # final ه is usually ta marbuta / a vowel
        letters = letters[:-1]
    keys = set()
    classes = [AR_CLASS.get(c, ("",)) for c in letters]
    for combo in product(*classes) if math.prod(len(c) for c in classes) <= 16 else [tuple(c[0] for c in classes)]:
        k = "".join(_collapse(combo))
        keys.add(k)
        if word.startswith("ال") and len(k) > 1:   # "esh-shams": the ل is not pronounced
            keys.add(k[1:])
    return keys


def lat_keys(us: list[str]) -> set[str]:
    trimmed = us[:-1] if len(us) > 1 and us[-1] == "h" and us[-2] in VOWELS else us
    classes = [LAT_CLASS.get(u, ("",)) for u in trimmed]
    if math.prod(len(c) for c in classes) > 32:
        classes = [c[:1] for c in classes]
    return {"".join(_collapse(combo)) for combo in product(*classes)}


# --- alignment -------------------------------------------------------------------------------
@lru_cache(maxsize=200_000)
def align_cost(us: tuple[str, ...], ar: str) -> float:
    """Cheapest way to spell Arabic word `ar` from Latin units `us` (lower = better)."""
    n, m = len(us), len(ar)
    INF = 1e9
    dp = [[INF] * (m + 1) for _ in range(n + 1)]
    dp[0][0] = 0.0
    for i in range(n + 1):
        for j in range(m + 1):
            cur = dp[i][j]
            if cur >= INF:
                continue
            if j < m:  # Arabic letter with no Latin unit
                c = INSERT.get(ar[j], 3.0)
                if j == 0:
                    c = 1.0 if ar[j] == "ا" else c + 1.5   # an extra ا/ي/و/ل at the start is unlikely
                if dp[i][j + 1] > cur + c:
                    dp[i][j + 1] = cur + c
            if i < n:
                u = us[i]
                if i > 0 and us[i - 1] == u and u not in VOWELS:   # doubled consonant
                    if dp[i + 1][j] > cur + DOUBLE:
                        dp[i + 1][j] = cur + DOUBLE
                vowel, first, last = u in VOWELS, i == 0, i == n - 1
                for target, c in SUB.get(u, {}).items():
                    if target == "":
                        if vowel and first and j == 0:
                            c += .6   # Arabic words start with a letter, not a short vowel
                        if vowel and last and u in ("a", "e", "o"):
                            c += FINAL_SHORT
                        if dp[i + 1][j] > cur + c:
                            dp[i + 1][j] = cur + c
                    elif ar.startswith(target, j):
                        jj = j + len(target)
                        if vowel and target in ONLY_FINAL and jj != m:
                            continue
                        if vowel and first and j == 0:
                            if target in ("ي", "و"):
                                c += FIRST_LONG
                            elif target == "ا":
                                c = .05   # "ekbos" -> اكبس
                        if dp[i + 1][jj] > cur + c:
                            dp[i + 1][jj] = cur + c
                if u not in VOWELS and dp[i + 1][j] > cur + DROP_CONSONANT:
                    dp[i + 1][j] = cur + DROP_CONSONANT
    return dp[n][m]


# --- unseen words: rule spelling via beam search ---------------------------------------------
def generate(us: list[str], lex: Lexicon, beam: int = 24) -> list[tuple[str, float]]:
    hyps = [("", 0.0)]
    for i, u in enumerate(us):
        nxt: dict[str, float] = {}
        if i > 0 and us[i - 1] == u and u not in VOWELS:
            options = {"": DOUBLE}
        else:
            options = dict(SUB.get(u, {"": 1.0}))
            if u in VOWELS:
                if i == 0:
                    options = {"ا": 0, "اي" if u in ("i", "e") else "او" if u in ("o", "u") else "ا": .3}
                elif i != len(us) - 1:
                    options.pop("ه", None)
        for s, c in hyps:
            for t, tc in options.items():
                k = s + t
                v = c + tc
                if v < nxt.get(k, 1e9):
                    nxt[k] = v
        scored = sorted(nxt.items(), key=lambda kv: kv[1] + .35 * lex.char_cost(kv[0]) if kv[0] else kv[1])
        hyps = scored[:beam]
    return [(s, c) for s, c in hyps if s]


# --- word + sentence -------------------------------------------------------------------------
@dataclass
class Cand:
    text: str
    cost: float
    source: str  # "lexicon" | "rules" | "english" | "kept"


@dataclass
class Word:
    src: str
    out: str
    source: str
    alternatives: list[str] = field(default_factory=list)


FINAL_SHORT = .7      # extra cost: final a/e/o written as nothing ("helwe" is حلوه, not حلو)
FIRST_LONG = 1.2      # extra cost: word-initial vowel written as ي/و ("eb3atlak" is ابعتلك)
ONLY_FINAL = {"ه", "ها"}  # vowel spellings allowed only at the word end
MAX_PER_KEY = 400
# English words common in messages/scams that the transcripts rarely contain.
EXTRA_EN = set("""link click code bank account password pin otp verify verification prize winner won win gift card
transfer money cash dollar dollars fresh usd lbp omt whish wish delivery package parcel order payment pay paid
send sent message msg sms call voice video photo pic pics app apps download update install login log sign
online offline wifi internet phone mobile number email mail website site page profile instagram insta facebook
tiktok whatsapp telegram snapchat google apple iphone samsung bye hi hey hello ok okay thanks thank sorry please
me pls plz bro sis babe baby love cool nice good great sure yes no maybe free offer deal sale discount promo coupon
job work office meeting boss team manager salary loan credit debit visa mastercard wallet crypto bitcoin binance
invest investment profit urgent asap now today tomorrow week weekend uni university exam class course
the a an and or to of in on at for with is are was be you your me my we our it this that from by not""".split())
EXTRA_EN_COUNT = 25.0
BOTH_EN_COST = 4.5  # > one English neighbour (en_run 3), < two (6): "the men are" stays, "the men w" converts


# Weights, tuned on tests/data/arabizi_eval.tsv with scripts/eval_arabizi.py.
WEIGHTS = {"align": 3.0, "freq": .6, "oov": 2.0, "en": -1.0, "pair": .9, "en_run": 3.0}


class Converter:
    def __init__(self, lex: Lexicon | None = None, **weights: float):
        self.lex = lex or Lexicon()
        self.w = {**WEIGHTS, **weights}
        self.candidates = lru_cache(maxsize=20000)(self._candidates)

    def _candidates(self, word: str) -> tuple[Cand, ...]:
        lex, A, F = self.lex, self.w["align"], self.w["freq"]
        low = word.lower()
        us = units(low)
        cands: dict[str, Cand] = {}
        nv = sum(1 for u in us if u not in VOWELS) or 1
        seen = set()
        if low in _ARTICLE_ALONE:
            return (Cand(_ARTICLE_ALONE[low], 0, "lexicon"),)
        if low.isalpha() and low in lex.dictionary:   # a real English word: keep it as typed
            return (Cand(word, 0, "english"),)
        for key in lat_keys(us):
            if not key and nv > 1:
                continue
            for ar in lex.index.get(key, ())[:MAX_PER_KEY]:
                if ar in seen or len(ar) > len(us) + 3:
                    continue
                seen.add(ar)
                a = align_cost(tuple(us), ar)
                if a > 1.2 * nv + 2:
                    continue
                cost = A * a - F * lex.logp(ar)
                cands[ar] = Cand(ar, cost, "lexicon")
        for ar, c in generate(us, lex)[:6]:
            if ar not in cands:
                cost = A * c + F * (lex.unk_cost + lex.char_cost(ar)) + self.w["oov"]
                cands[ar] = Cand(ar, cost, "rules")
        if low.isalpha() and (low in lex.en or low in EXTRA_EN):
            p_en = max(lex.en.get(low, 0), EXTRA_EN_COUNT if low in EXTRA_EN else 0)
            cands[word] = Cand(word, -F * math.log(p_en / lex.total) + self.w["en"], "english")
        if low in lex.both and cands:
            best = min(c.cost for c in cands.values())
            cands[word] = Cand(word, best + BOTH_EN_COST, "english")
        return tuple(sorted(cands.values(), key=lambda c: c.cost)[:8])

    def _pair(self, a: str, b: str) -> float:
        n = self.lex.bi.get(f"{a} {b}")
        if not n:
            return 0.0
        return -self.w["pair"] * math.log1p(n)

    def convert_parts(self, text: str) -> tuple[list[tuple[str, int | None]], list[Word]]:
        """Output as pieces: (text, index into words), index None for text kept as is."""
        # Pieces: ("keep", text) or ("word", latin) or ("ar", arabic word), with separators kept.
        pieces: list[tuple[str, str]] = []
        pos = 0
        for m in _KEEP.finditer(text):
            pieces += self._split(text[pos:m.start()])
            pieces.append(("keep", m.group()))
            pos = m.end()
        pieces += self._split(text[pos:])
        pieces = self._join_articles(pieces)

        # Viterbi over word slots (Arabic words are fixed one-candidate slots that give context).
        slots = [i for i, (k, _) in enumerate(pieces) if k in ("word", "ar")]
        options: list[tuple[Cand, ...]] = []
        for i in slots:
            kind, t = pieces[i]
            options.append(self.candidates(t) or (Cand(t, 0, "kept"),) if kind == "word"
                           else (Cand(norm_arabic(t), 0, "kept"),))
        best = self._viterbi(options, slots, pieces)

        words: list[Word] = []
        parts: list[tuple[str, int | None]] = [(p[1], None) for p in pieces]  # (text, index into words)
        for i, opts, choice in zip(slots, options, best):
            if pieces[i][0] != "word":
                continue
            c = opts[choice]
            parts[i] = (c.text, len(words))
            alts = [o.text for o in opts if o.text != c.text][:4]
            words.append(Word(pieces[i][1], c.text, c.source, alts))
        return parts, words

    def convert(self, text: str) -> tuple[str, list[Word]]:
        parts, words = self.convert_parts(text)
        return "".join(t for t, _ in parts), words

    def _viterbi(self, options, slots, pieces) -> list[int]:
        if not options:
            return []
        score = [c.cost for c in options[0]]
        back: list[list[int]] = []
        for k in range(1, len(options)):
            # word pairs only count when the two words are next to each other (no link/punctuation between)
            between = "".join(p[1] for p in pieces[slots[k - 1] + 1:slots[k]])
            linked = between.strip() == ""
            new, bk = [], []
            for c in options[k]:
                best_j, best_v = 0, 1e18
                for j, p in enumerate(options[k - 1]):
                    v = score[j] + (self._pair(p.text, c.text) if linked else 0)
                    if p.source == c.source == "english":
                        v -= self.w["en_run"]   # English words come in runs ("send me the code")
                    if v < best_v:
                        best_j, best_v = j, v
                new.append(best_v + c.cost)
                bk.append(best_j)
            score = new
            back.append(bk)
        j = min(range(len(score)), key=score.__getitem__)
        path = [j]
        for bk in reversed(back):
            j = bk[j]
            path.append(j)
        return path[::-1]

    @staticmethod
    def _split(text: str) -> list[tuple[str, str]]:
        out, pos = [], 0
        for m in re.finditer(r"[ء-يً-ٟـ]+|[A-Za-z0-9']+", text):
            if m.start() > pos:
                out.append(("keep", text[pos:m.start()]))
            t = m.group()
            if "ء" <= t[0] <= "ٟ":
                out.append(("ar", t))
            elif is_arabizi_shaped(t):
                out.append(("word", t))
            else:
                out.append(("keep", t))
            pos = m.end()
        if pos < len(text):
            out.append(("keep", text[pos:]))
        return out

    def _is_english(self, word: str) -> bool:
        low = word.lower()
        return low.isalpha() and (low in self.lex.dictionary or self.lex.en.get(low, 0) >= 5)

    def _join_articles(self, pieces):
        """"el bet" / "el-bet" / "3al beit" -> one word, so they become "البيت" / "عالبيت".
        Not before English words: "el code" stays "ال code"."""
        out, i = [], 0
        while i < len(pieces):
            k, t = pieces[i]
            if (k == "word" and t.lower() in _ARTICLE and i + 2 < len(pieces)
                    and pieces[i + 1][0] == "keep" and pieces[i + 1][1] in (" ", "-")
                    and pieces[i + 2][0] == "word" and not self._is_english(pieces[i + 2][1])):
                out.append(("word", ("el" if t.lower() == "l" else t) + pieces[i + 2][1]))
                i += 3
                continue
            out.append(pieces[i])
            i += 1
        return out


_converter: Converter | None = None


def get_converter() -> Converter:
    global _converter
    if _converter is None:
        _converter = Converter()
    return _converter


def to_arabic(text: str) -> str:
    return get_converter().convert(text)[0]
