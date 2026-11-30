import { useEffect, useRef, useState, type ReactNode } from "react";

/** Fades and rises in when it scrolls into view, and fades out again when it scrolls away
 *  (both directions). Content is never hidden for people who ask for reduced motion (index.css). */
export default function Reveal({ children, delay = 0, className = "", as: Tag = "div" }: {
  children: ReactNode;
  delay?: number; // ms, to stagger a group
  className?: string;
  as?: "div" | "section" | "li";
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => setShown(entry.isIntersecting),
      // Shown while at least a sliver is on screen below the fixed navigation bar.
      { threshold: 0.08, rootMargin: "-64px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <Tag
      ref={ref as never}
      className={`reveal ${shown ? "reveal-in" : ""} ${className}`}
      style={{ "--reveal-delay": `${delay}ms` } as React.CSSProperties}
    >
      {children}
    </Tag>
  );
}
