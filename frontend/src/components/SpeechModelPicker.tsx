import { useI18n } from "../lib/i18n";

// Known model folders get a readable name; any other folder shows as its name.
const LABELS: Record<string, string> = {
  turbo_cs_latin_lora: "Code-switch (English in Latin letters)",
  kaggle_best: "Before code-switch training",
};

export const speechModelLabel = (name: string) => LABELS[name] ?? name;

/** Which speech model transcribes voice notes. Hidden when the speech server offers only one. */
export default function SpeechModelPicker({ models, value, onChange, disabled = false }: {
  models: string[];
  value: string;
  onChange: (model: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  if (models.length < 2) return null;
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-muted">
      {t("Speech model")}
      <select
        value={value || models[0]}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-full rounded-lg border border-line-strong bg-surface px-2 py-1 text-xs text-ink disabled:opacity-50"
      >
        {models.map((m, i) => (
          <option key={m} value={m}>
            {t(speechModelLabel(m))}{i === 0 ? ` · ${t("default")}` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
