import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import Icon from "../components/Icon";

// Small confirmations ("Copied", "Saved") that appear at the bottom and disappear by themselves.
// Announced to screen readers through a polite live region.

interface Toast { id: number; text: string; tone: "success" | "info" | "error" }
const Ctx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const show = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = next.current++;
    setToasts((list) => [...list.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 2600);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
        {toasts.map((x) => (
          <div key={x.id} className="animate-toast pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink shadow-lg">
            <span className={x.tone === "error" ? "text-danger" : x.tone === "info" ? "text-sea" : "text-success"}>
              <Icon name={x.tone === "error" ? "warning" : x.tone === "info" ? "info" : "check"} className="h-4 w-4" />
            </span>
            {x.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
