import { useEffect, useState } from "react";
import Icon from "../components/Icon";
import { useI18n } from "./i18n";

// Light / dark theme. First visit follows the system setting; the toggle's choice is remembered.
type Theme = "light" | "dark";
const KEY = "amaan.theme";

function initial(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* storage blocked */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Apply the theme before React renders, so the page never flashes the wrong colours. */
export function applyInitialTheme() {
  document.documentElement.dataset.theme = initial();
}

export function ThemeToggle() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || initial());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* a remembered choice is only a convenience */
    }
  }, [theme]);

  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      aria-label={t(dark ? "Switch to light mode" : "Switch to dark mode")}
      title={t(dark ? "Switch to light mode" : "Switch to dark mode")}
      className="btn btn-ghost btn-icon rounded-full"
    >
      {/* key: the icon pops in again on every change (micro-interaction) */}
      <span key={theme} className="animate-pop">
        <Icon name={dark ? "sun" : "moon"} className="h-5 w-5" />
      </span>
    </button>
  );
}
