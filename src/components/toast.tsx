import { useEffect, useState } from "react";

export interface Toast {
  id: number;
  message: string;
  kind: "success" | "error";
}

type Listener = (toast: Toast) => void;

const listeners = new Set<Listener>();

let counter = 0;

export function notify(message: string, kind: Toast["kind"] = "success") {
  const toast = { id: ++counter, message, kind };

  listeners.forEach((l) => l(toast));
}

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const listener: Listener = (toast) => {
      setToasts((current) => [...current, toast]);

      setTimeout(
        () => setToasts((current) => current.filter((t) => t.id !== toast.id)),
        2600
      );
    };

    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  }, []);

  return (
    <div className="toaster">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span className="toast-icon">{t.kind === "success" ? "\u2713" : "!"}</span>

          {t.message}
        </div>
      ))}
    </div>
  );
}
