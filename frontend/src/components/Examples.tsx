import examples from "../examples.json";
import { useI18n } from "../lib/i18n";
import Icon from "./Icon";

// One-click, safe examples (links use example.com or real official sites).
// Images are served by our own app from /examples/, never from the internet.

export type Example =
  | { kind: "text"; label: string; text: string }
  | { kind: "image"; label: string; file: string };

const LIST: Example[] = [
  ...["arabic-prize", "arabizi-code", "english-suspended", "safe-chat"].map((id) => {
    const t = examples.text.find((x) => x.id === id)!;
    return { kind: "text" as const, label: t.label, text: t.text };
  }),
  ...["02-at-sign-trick.png", "01-official-omt.png", "03-open-wifi.png"].map((file) => {
    const q = examples.qr.find((x) => x.file === file)!;
    return { kind: "image" as const, label: q.label, file };
  }),
  { kind: "image", label: examples.qr_multi.label, file: examples.qr_multi.file },
];

export async function loadExampleImage(file: string): Promise<File> {
  const res = await fetch(`./examples/${file}`);
  const blob = await res.blob();
  return new File([blob], file, { type: blob.type || "image/png" });
}

// Colour says what kind of example it is: scam messages (coral), the normal chat (cedar), QR codes (sea).
const accent = (e: Example) => (e.kind === "image" ? "accent-sea" : e.label === "Normal chat" ? "accent-primary" : "accent-coral");

export default function Examples({ disabled, onPick }: { disabled: boolean; onPick: (e: Example) => void }) {
  const { t } = useI18n();
  const groups = [
    ["Messages", LIST.filter((e) => e.kind === "text")],
    ["QR codes", LIST.filter((e) => e.kind === "image")],
  ] as const;
  return (
    <section className="card p-5 sm:p-6" aria-labelledby="examples-title">
      <h2 id="examples-title" className="title-bar text-lg font-semibold">{t("Try an example")}</h2>
      <p className="mt-1 text-sm text-muted">{t("Safe samples: links use example.com or real official sites.")}</p>
      {groups.map(([title, list]) => (
        <div key={title} className="mt-4">
          <h3 className="mb-2 text-xs font-semibold text-subtle">{t(title)}</h3>
          <div className="stagger flex flex-wrap gap-2">
            {list.map((e) => (
              <button key={e.label} disabled={disabled} onClick={() => onPick(e)} className={`chip ${accent(e)}`}>
                {e.kind === "image" ? (
                  <img src={`./examples/${e.file}`} alt="" loading="lazy" decoding="async" width={32} height={32}
                    className="h-8 w-8 rounded-full border border-line bg-white object-cover" />
                ) : (
                  <span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: "var(--a-soft)", color: "var(--a)" }}>
                    <Icon name="message" className="h-4 w-4" />
                  </span>
                )}
                {t(e.label)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
