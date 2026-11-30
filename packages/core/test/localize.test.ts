// Every analysis text the rules produce must have an Arabic version (web and phone apps in Arabic).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import examples from "../../../frontend/src/examples.json";
import { analyzeQr, analyzeText, extractUrls, localizeMessage, localizeSignal, markOffline, urlSignals, type Signal } from "../src";

const arabic = /[؀-ۿ]/;
const cases = JSON.parse(readFileSync(new URL("../../../backend/tests/data/link_cases.json", import.meta.url), "utf8")).cases as { link: string }[];

function allSignals(): Signal[] {
  const out: Signal[] = [];
  const add = (r: ReturnType<typeof analyzeText>) => out.push(...r.signals, ...r.items.flatMap((i) => i.signals));
  for (const t of examples.text) add(markOffline(analyzeText(t.text)));
  for (const q of examples.qr) add(analyzeQr([q.payload]));
  add(analyzeQr([...examples.qr_multi.payloads]));
  for (const c of cases) for (const u of extractUrls(c.link).urls) out.push(...urlSignals(u));
  return out;
}

describe("Arabic analysis texts", () => {
  const signals = allSignals();

  it("covers every signal the rules produce for the examples and link cases", () => {
    expect(signals.length).toBeGreaterThan(30);
    const missing = signals
      .map((s) => [s, localizeSignal(s, "ar")] as const)
      .filter(([s, ar]) => !arabic.test(ar.title) || (s.detail && !arabic.test(ar.detail)))
      .map(([s]) => `${s.id}: ${s.title} | ${s.detail}`);
    expect(missing).toEqual([]);
  });

  it("translates the list inside the scam-script reason", () => {
    const script = signals.find((s) => s.id === "cue_scam_script")!;
    expect(script).toBeTruthy();
    expect(localizeSignal(script, "ar").detail).not.toMatch(/[A-Za-z]{4}/);
    expect(localizeMessage("The message itself shows scam patterns: prize, gift or lottery, asks you to share a code.", "ar"))
      .not.toMatch(/[A-Za-z]{4}/);
  });

  it("keeps site names and numbers", () => {
    const s = urlSignals(extractUrls("whsh.money").urls[0]).find((x) => x.id === "typo_domain")!;
    const ar = localizeSignal(s, "ar");
    expect(ar.detail).toContain("whsh.money");
    expect(ar.title).toContain("Whish");
  });

  it("server-only signals (WhatsApp, voice, AI, sources)", () => {
    const server: Signal[] = [
      { id: "one_ring_call", title: "One ring and hang up from a foreign number", detail: "+447700900123 let it ring only 3 s. This is how 'Wangiri' scams start.", severity: "high", label: "automated_indicator", source: "amaan" },
      { id: "unknown_caller", title: "Unknown foreign number called you on WhatsApp", detail: "+447700900123 is not in your contacts. Never share codes.", severity: "medium", label: "automated_indicator", source: "amaan" },
      { id: "ai_scam_intent", title: "AI: this sounds like a scam (91%)", detail: "", severity: "high", label: "automated_indicator", source: "ai" },
      { id: "ai_summary", title: "AI summary: be careful", detail: "", severity: "medium", label: "automated_indicator", source: "ai" },
      { id: "voice_clone", title: "The voice may be AI-generated (cloned)", detail: "x", severity: "medium", label: "automated_indicator", source: "voice" },
      { id: "source_virustotal", title: "VirusTotal flags it as dangerous", detail: "", severity: "high", label: "automated_indicator", source: "VirusTotal" },
      { id: "redirect_typo_domain", title: "After a redirect: Misspells Whish's official domain", detail: "'whsh.money' is a known misspelling of Whish's name; the official site is whish.money.", severity: "high", label: "automated_indicator", source: "expander" },
    ];
    for (const s of server) expect(localizeSignal(s, "ar").title).toMatch(arabic);
    expect(localizeSignal(server[2], "ar").title).toContain("91%");
  });

  it("English stays untouched, and unknown text falls back to English", () => {
    for (const s of signals) expect(localizeSignal(s, "en")).toEqual(s);
    expect(localizeMessage("Something brand new.", "ar")).toBe("Something brand new.");
  });

  it("warnings and explanations", () => {
    expect(localizeMessage("URL.vet took too long for some links.", "ar")).toMatch(arabic);
    const exp = "Low risk: checked 1 item (1 link) and found no warning signs. No strong warning signs, but stay alert: never share verification codes.";
    expect(localizeMessage(exp, "ar")).not.toMatch(/[A-Za-z]{4}/);
  });
});
