from pathlib import Path

import pytest

from amaan.arabizi.converter import Converter, units

EVAL = Path(__file__).parent / "data" / "arabizi_eval.tsv"


@pytest.fixture(scope="module")
def conv():
    return Converter()


def test_units():
    assert units("sha7en") == ["sh", "a", "7", "e", "n"]
    assert units("3'ali") == ["3'", "a", "l", "i"]


def test_example_from_owner(conv):
    assert conv.convert("Yerfa3 Ye7ke yel3ab")[0] == "يرفع يحكي يلعب"


@pytest.mark.parametrize("src,want", [
    ("kifak ya habibi", "كيفك يا حبيبي"),
    ("ana bade roo7 3al beit", "انا بدي روح عالبيت"),
    ("wallah kteer helwe", "والله كتير حلوه"),
    ("ba3atlak el code", "بعتلك ال code"),
])
def test_sentences(conv, src, want):
    assert conv.convert(src)[0] == want


def test_links_numbers_and_arabic_untouched(conv):
    text = "ekbos hon www.prize-lb.com aw 3al +961 70 123 456, 100$ شو"
    out = conv.convert(text)[0]
    for kept in ("www.prize-lb.com", "+961 70 123 456", "100$", "شو"):
        assert kept in out


def test_words_report_alternatives(conv):
    _, words = conv.convert("shou 3am ta3mel")
    assert [w.out for w in words] == ["شو", "عم", "تعمل"]
    assert all(w.source == "lexicon" for w in words)


def test_eval_set_accuracy(conv):
    ok = total = 0
    for line in EVAL.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        src, gold = line.split("\t")
        o, g = conv.convert(src)[0].split(), gold.split()
        ok += sum(a == b for a, b in zip(o, g)) if len(o) == len(g) else 0
        total += len(g)
    assert ok / total >= 0.9


def test_api(client):
    r = client.post("/analyze/arabizi", json={"text": "yalla bye", "engine": "rules"})
    assert r.status_code == 200
    assert r.json()["arabic"] == "يلا bye" and r.json()["engine"] == "rules"


def test_api_ai_engine(client):
    from amaan.arabizi import neural
    r = client.post("/analyze/arabizi", json={"text": "bade eb3atlak el file bokra"})
    assert r.status_code == 200
    body = r.json()
    assert body["engine"] == ("ai" if neural.available() else "rules")
    assert "file" in body["arabic"]          # English is protected in code by both engines


@pytest.mark.parametrize("src,want", [
    ("your account will be suspended", "your account will be suspended"),   # dictionary words stay as typed
    ("send me the password ya habibi", "send me the password يا حبيبي"),
    ("ana tired w bade nem", "انا tired و بدي نام"),                        # Arabizi look-alikes still convert
    ("law bta3ref", "لو بتعرف"),
    ("the men are here", "the men are here"),                                # "men" between English words
    ("the men w el kids", "the من و ال kids"),
])
def test_english_dictionary(conv, src, want):
    assert conv.convert(src)[0] == want


def test_not_english_file_is_applied(conv):
    for w in ("ana", "ma", "fi", "law", "hon", "shu", "mesh", "bas"):
        assert w not in conv.lex.dictionary
    assert {"account", "password", "meeting", "angry"} <= conv.lex.dictionary
