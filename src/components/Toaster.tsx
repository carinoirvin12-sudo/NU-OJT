import { useEffect, useState } from "react";
import type { ToastDetail } from "../lib/toast";

export default function Toaster() {
  const [items, setItems] = useState<ToastDetail[]>([]);

  useEffect(() => {
    const timers: number[] = [];
    function onToast(e: Event) {
      const t = (e as CustomEvent<ToastDetail>).detail;
      setItems((cur) => [...cur.slice(-3), t]);
      // Messages with an Undo button stay a little longer.
      timers.push(
        window.setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== t.id)), t.action ? 8000 : 3500)
      );
    }
    window.addEventListener("ojt-toast", onToast);
    return () => {
      window.removeEventListener("ojt-toast", onToast);
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <div className="toaster no-print" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={t.kind === "error" ? "toast toast-error" : "toast"}>
          <span>{t.message}</span>
          {t.action && (
            <button
              className="toast-action"
              onClick={() => {
                t.action?.run();
                setItems((cur) => cur.filter((x) => x.id !== t.id));
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}