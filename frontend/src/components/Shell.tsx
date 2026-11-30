import { useEffect, useRef, useState } from "react";
import { LangSwitch, useI18n } from "../lib/i18n";
import { ThemeToggle } from "../lib/theme";
import type { Health } from "../types";
import Icon, { type IconName } from "./Icon";
import Reveal from "./Reveal";

// Site shell: sticky navigation (shrinks and blurs on scroll, slide-in menu on small screens),
// the Check page hero with a product mockup, and the footer.

export const TABS = [
  ["check", "search", "Check something"],
  ["arabizi", "languages", "Arabizi → عربي"],
  ["whatsapp", "message", "WhatsApp"],
  ["phone", "phone", "Phone app"],
] as const satisfies readonly (readonly [string, IconName, string])[];
export type Tab = (typeof TABS)[number][0];

function Logo() {
  const { lang } = useI18n();
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-primary text-on-primary shadow-sm">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
          <path d="M12 2l8 3.5v6c0 5-3.4 9-8 10.5C7.4 20.5 4 16.5 4 11.5v-6z" />
          <path d="M12 7.2l1.3 2.2 2.5-.6-.6 2.5 2.2 1.3-2.2 1.3.6 2.5-2.5-.6L12 18l-1.3-2.2-2.5.6.6-2.5-2.2-1.3 2.2-1.3-.6-2.5 2.5.6z"
            fill="var(--primary-soft)" opacity=".55" />
        </svg>
      </span>
      <span className="font-display text-lg font-semibold tracking-tight text-ink">
        {lang === "ar" ? "أمان" : "Amaan"}
        <span className="ms-1.5 hidden font-normal text-subtle sm:inline">{lang === "ar" ? "Amaan" : "أمان"}</span>
      </span>
    </span>
  );
}

export function Navbar({ tab, go, health }: { tab: Tab; go: (t: Tab) => void; health: Health | null | undefined }) {
  const { t } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow] duration-300 ${
        scrolled ? "border-line bg-surface/80 shadow-sm backdrop-blur-xl" : "border-transparent bg-transparent"
      }`}
    >
      <div className={`mx-auto flex w-full max-w-6xl items-center gap-3 px-4 transition-[height] duration-300 sm:px-6 ${scrolled ? "h-14" : "h-16 sm:h-20"}`}>
        <button onClick={() => go("check")} className="rounded-md" aria-label={t("Amaan home")}>
          <Logo />
        </button>

        <nav className="ms-6 hidden items-center gap-1 lg:flex" aria-label={t("Sections")}>
          {TABS.map(([id, icon, label]) => (
            <button
              key={id}
              onClick={() => go(id)}
              aria-current={tab === id ? "page" : undefined}
              className={`nav-link inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium ${
                tab === id ? "text-primary-ink dark:text-primary" : "text-muted hover:bg-sunken hover:text-ink"
              }`}
            >
              <Icon name={icon} className="h-4 w-4" /> {t(label)}
            </button>
          ))}
        </nav>

        <div className="ms-auto flex items-center gap-1 sm:gap-2">
          <Status health={health} />
          <span className="hidden sm:block"><LangSwitch /></span>
          <ThemeToggle />
          <button
            className="btn btn-ghost btn-icon lg:hidden"
            onClick={() => setOpen(true)}
            aria-label={t("Open menu")}
            aria-expanded={open}
            aria-controls="mobile-menu"
          >
            <Icon name="menu" className="h-6 w-6" />
          </button>
        </div>
      </div>
      {open && <MobileMenu tab={tab} go={(id) => { setOpen(false); go(id); }} onClose={() => setOpen(false)} />}
    </header>
  );
}

function MobileMenu({ tab, go, onClose }: { tab: Tab; go: (t: Tab) => void; onClose: () => void }) {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    panel.current?.querySelector<HTMLElement>("button")?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <div className="animate-fade absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        id="mobile-menu"
        role="dialog"
        aria-modal="true"
        aria-label={t("Menu")}
        className="animate-panel absolute inset-y-0 end-0 flex w-[min(20rem,86vw)] flex-col gap-2 border-s border-line bg-surface p-4 shadow-lg"
      >
        <div className="mb-2 flex items-center justify-between">
          <Logo />
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label={t("Close menu")}>
            <Icon name="close" className="h-6 w-6" />
          </button>
        </div>
        <nav className="flex flex-col gap-1" aria-label={t("Sections")}>
          {TABS.map(([id, icon, label]) => (
            <button
              key={id}
              onClick={() => go(id)}
              aria-current={tab === id ? "page" : undefined}
              className={`flex min-h-12 items-center gap-3 rounded-md px-3 text-start font-medium ${
                tab === id ? "bg-primary-soft text-primary-ink" : "text-ink hover:bg-sunken"
              }`}
            >
              <Icon name={icon} /> {t(label)}
            </button>
          ))}
        </nav>
        <div className="mt-auto flex items-center justify-between border-t border-line pt-4">
          <span className="text-sm text-muted">{t("Language")}</span>
          <LangSwitch />
        </div>
      </div>
    </div>
  );
}

function Status({ health }: { health: Health | null | undefined }) {
  const { t } = useI18n();
  if (health === undefined) return null;
  const [dot, text, title] = !health
    ? ["bg-danger", "Offline", "Amaan's backend is not running."]
    : health.urlvet.reachable && health.urlvet.mock
      ? ["bg-saffron", "MOCK mode", "Link verdicts are fake (development only)."]
      : health.urlvet.reachable
        ? ["bg-success", "Ready", "All checks available."]
        : ["bg-warning", "Link checker starting…", "URL.vet is not reachable yet; links get basic checks only."];
  return (
    <span title={t(title)} className="badge hidden border border-line bg-surface py-1 text-muted md:inline-flex">
      <span className="relative flex h-2 w-2">
        <span className={`absolute inset-0 animate-ping rounded-full opacity-50 ${dot}`} />
        <span className={`relative h-2 w-2 rounded-full ${dot}`} />
      </span>
      {t(text)}
    </span>
  );
}

/** Top of the Check page: promise, two actions, and a mockup of a real result. */
export function Hero({ onStart, onExamples }: { onStart: () => void; onExamples: () => void }) {
  const { t } = useI18n();
  const points: [IconName, string][] = [
    ["shield", "Links are never opened on your device"],
    ["lock", "Messages and voice notes stay on this computer"],
    ["globe", "Arabic, Arabizi and English"],
  ];
  return (
    <section className="mesh -mx-4 rounded-none px-4 pb-10 pt-6 sm:-mx-6 sm:px-6 lg:mx-0 lg:rounded-xl lg:px-10 lg:py-14">
      <div className="grid grid-cols-12 items-center gap-8 lg:gap-12">
        <Reveal className="col-span-12 lg:col-span-6">
          <p className="badge mb-4 bg-primary-soft text-primary-ink">
            <Icon name="shield" className="h-3.5 w-3.5" /> {t("Scam checker for Lebanon")}
          </p>
          <h1 className="max-w-[18ch] text-display font-semibold leading-[1.1] text-ink">
            {t("Is it a scam? Check before you click.")}
          </h1>
          <p className="mt-4 max-w-[60ch] text-lg text-muted">
            {t("Paste a message, drop a screenshot, scan a QR code or upload a voice note. Amaan tells you if it's dangerous, and why.")}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button className="btn btn-primary btn-lg" onClick={onStart}>
              <Icon name="search" className="h-5 w-5" /> {t("Check a message")}
            </button>
            <button className="btn btn-secondary btn-lg" onClick={onExamples}>
              <Icon name="sparkles" className="h-5 w-5" /> {t("Try an example")}
            </button>
          </div>
          <ul className="stagger mt-6 flex flex-col gap-2 text-sm text-muted">
            {points.map(([icon, text]) => (
              <li key={text} className="flex items-center gap-2">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-surface text-primary shadow-sm">
                  <Icon name={icon} className="h-3.5 w-3.5" />
                </span>
                {t(text)}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={120} className="col-span-12 lg:col-span-6">
          <HeroMockup />
        </Reveal>
      </div>
    </section>
  );
}

/** A drawn example result (not live data): a scam message and what Amaan says about it. */
function HeroMockup() {
  const { t } = useI18n();
  return (
    <figure className="relative mx-auto max-w-md" aria-label={t("Example of an Amaan result")}>
      <div className="card relative z-10 overflow-hidden shadow-lg" aria-hidden>
        <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-danger/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-warning/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-success/70" />
          <span className="ms-2 text-xs text-subtle">amaan · localhost</span>
        </div>
        <div className="space-y-4 p-5">
          <div className="max-w-[85%] rounded-lg rounded-ss-sm bg-sunken px-3.5 py-2.5 text-sm text-ink" dir="ltr">
            Mabrouk! rbe7t jeyze men OMT 🎁 ekbos omt-gift[.]example[.]com w ab3atli el code
          </div>
          <div className="rounded-lg border border-danger/30 bg-danger-soft p-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-md bg-danger text-white">
                <Icon name="danger" className="h-5 w-5" />
              </span>
              <div>
                <p className="font-display text-lg font-semibold leading-tight text-danger-ink">{t("Dangerous")}</p>
                <p className="text-xs text-danger-ink/80">{t("Don't open it, don't scan it, and never share codes, passwords or card details.")}</p>
              </div>
            </div>
          </div>
          <ul className="space-y-2 text-sm">
            {[["bg-danger", "Asks you to share a code"], ["bg-warning", "Prize, gift or lottery"], ["bg-warning", "Imitates OMT's official domain"]].map(([dot, text]) => (
              <li key={text} className="flex items-center gap-2.5 text-ink">
                <span className={`h-2 w-2 rounded-full ${dot}`} /> {t(text)}
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 rounded-md bg-surface-2 px-3 py-2">
            <Icon name="ai" className="h-4 w-4 text-sea" />
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
              <div className="h-full w-[92%] rounded-full bg-danger" />
            </div>
            <span className="text-xs font-semibold text-danger-ink" dir="ltr">92%</span>
          </div>
        </div>
      </div>
      {/* Decorative accent cards behind the mockup */}
      <div className="absolute -end-4 -top-4 h-24 w-24 rounded-xl bg-saffron/25 blur-sm" aria-hidden />
      <div className="absolute -bottom-5 -start-5 h-28 w-28 rounded-xl bg-sea/20 blur-sm" aria-hidden />
    </figure>
  );
}

/** Title and intro of the other sections. */
export function PageHeader({ icon, title, intro }: { icon: IconName; title: string; intro: string }) {
  const { t } = useI18n();
  return (
    <Reveal as="section" className="mesh -mx-4 px-4 py-8 sm:-mx-6 sm:px-6 lg:mx-0 lg:rounded-xl lg:px-10">
      <span className="grid h-12 w-12 place-items-center rounded-md bg-surface text-primary shadow-sm">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <h1 className="mt-4 text-3xl font-semibold text-ink">{t(title)}</h1>
      <p className="mt-2 max-w-[65ch] text-muted">{t(intro)}</p>
    </Reveal>
  );
}

export function Footer({ go }: { go: (t: Tab) => void }) {
  const { t } = useI18n();
  const privacy = [
    "Links are opened only in disposable sandboxes",
    "Messages, pictures and voice notes stay on this computer",
    "History keeps verdicts only, never message text",
  ];
  return (
    <footer className="mt-16 border-t border-line bg-surface-2">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-12 gap-8 px-4 py-12 sm:px-6">
        <div className="col-span-12 md:col-span-5">
          <Logo />
          <p className="mt-3 max-w-[45ch] text-sm text-muted">
            {t("Checks messages, links, QR codes and voice notes for scams, in Arabic, Arabizi and English.")}
          </p>
        </div>
        <div className="col-span-6 md:col-span-3">
          <h2 className="text-sm font-semibold text-ink">{t("Sections")}</h2>
          <ul className="mt-3 space-y-1">
            {TABS.map(([id, , label]) => (
              <li key={id}>
                <button onClick={() => go(id)} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-primary">
                  {t(label)}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="col-span-6 md:col-span-4">
          <h2 className="text-sm font-semibold text-ink">{t("Privacy")}</h2>
          <ul className="mt-3 space-y-3 text-sm text-muted">
            {privacy.map((p) => (
              <li key={p} className="flex gap-2">
                <Icon name="check" className="mt-0.5 h-4 w-4 text-success" /> {t(p)}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-subtle sm:flex-row sm:justify-between sm:px-6">
          <span>© 2026 Amaan · {t("AUB final-year project")}</span>
          <span>{t("Amaan gives guidance, not guarantees.")}</span>
        </div>
      </div>
    </footer>
  );
}
