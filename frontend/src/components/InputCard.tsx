import { useRef, useState } from "react";
import { AUDIO_ACCEPT, fromDataTransfer, fromFiles, IMAGE_TYPES, type Incoming } from "../lib/dropParse";
import { useI18n } from "../lib/i18n";
import Icon, { type IconName } from "./Icon";
import SpeechModelPicker from "./SpeechModelPicker";

interface Props {
  busy: boolean;
  text: string;
  setText: (t: string) => void;
  onInput: (input: Incoming) => void;
  onCamera: () => void;
  onLive: () => void;
  speechModels: string[];
  speechModel: string;
  setSpeechModel: (m: string) => void;
}

/** One box for everything: type/paste text, drop anything, upload an image or a voice note, or use the camera. */
export default function InputCard({
  busy, text, setText, onInput, onCamera, onLive, speechModels, speechModel, setSpeechModel,
}: Props) {
  const { t } = useI18n();
  const [over, setOver] = useState(false);
  const [empty, setEmpty] = useState(false); // inline validation: Check pressed with nothing to check
  const depth = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const voiceRef = useRef<HTMLInputElement>(null);

  const submit = () => {
    if (!text.trim()) {
      setEmpty(true);
      return;
    }
    onInput({ kind: "text", text });
  };

  // One accent per kind of input, so each is recognisable at a glance.
  const tiles: [IconName, string, () => void, string][] = [
    ["image", "Upload a screenshot / QR", () => fileRef.current?.click(), "accent-sea"],
    ["qr", "Scan a QR with the camera", onCamera, "accent-primary"],
    ["mic", "Upload a voice note", () => voiceRef.current?.click(), "accent-coral"],
    ["live", "Live voice", onLive, "accent-saffron"],
  ];

  return (
    <div
      className={`card relative p-4 sm:p-6 ${over ? "!border-primary ring-4 ring-primary/20" : ""}`}
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault(); // never let the browser open a dropped link or file
        depth.current = 0;
        setOver(false);
        onInput(fromDataTransfer(e.dataTransfer));
      }}
    >
      {over && (
        <div className="animate-fade pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-lg bg-primary-soft/95 text-lg font-semibold text-primary-ink">
          <Icon name="upload" className="h-8 w-8" />
          {t("Drop it here to check it")}
        </div>
      )}
      <label htmlFor="message" className="label">{t("Message or link to check")}</label>
      <textarea
        id="message"
        dir="auto"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim()) setEmpty(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
        }}
        aria-invalid={empty || undefined}
        aria-describedby="message-help"
        placeholder={t("Paste a suspicious message or link here (Arabic, Arabizi or English)…")}
        className="field h-36 resize-y text-base"
      />
      <p id="message-help" className={`mt-1.5 flex items-center gap-1.5 text-xs ${empty ? "text-danger-ink" : "text-subtle"}`}>
        {empty && <Icon name="warning" className="h-3.5 w-3.5" />}
        {t(empty ? "Paste or type a message first." : "Ctrl+Enter to check. You can also drop anything here or press Ctrl+V anywhere.")}
      </p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-sm text-muted">
          <Icon name="shield" className="h-4 w-4 text-primary" /> {t("Amaan never opens the links it checks.")}
        </p>
        <button onClick={submit} disabled={busy} aria-busy={busy} className="btn btn-primary btn-lg w-full sm:w-auto">
          <Icon name={busy ? "loader" : "search"} className={`h-5 w-5 ${busy ? "animate-spin" : ""}`} />
          {t(busy ? "Checking…" : "Check")}
        </button>
      </div>

      <div className="my-5 flex items-center gap-3 text-xs font-medium text-subtle" aria-hidden>
        <span className="h-px flex-1 bg-line" /> {t("or")} <span className="h-px flex-1 bg-line" />
      </div>

      <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([icon, label, onClick, accent]) => (
          <button key={label} disabled={busy} onClick={onClick} className={`tile ${accent}`}>
            <span className="icon-badge"><Icon name={icon} /></span>
            <span>{t(label)}</span>
          </button>
        ))}
      </div>
      <div>
        {[
          { ref: fileRef, accept: IMAGE_TYPES.join(",") },
          { ref: voiceRef, accept: AUDIO_ACCEPT },
        ].map(({ ref, accept }) => (
          <input
            key={accept}
            ref={ref}
            type="file"
            accept={accept}
            className="hidden"
            onChange={(e) => {
              if (e.target.files) onInput(fromFiles(e.target.files));
              e.target.value = "";
            }}
          />
        ))}
      </div>
      <div className="mt-4 empty:hidden">
        <SpeechModelPicker models={speechModels} value={speechModel} onChange={setSpeechModel} disabled={busy} />
      </div>
    </div>
  );
}
