import { useEffect, useRef, useState } from "react";

export interface Action {
  label: string;
  detail?: string;
  onClick: () => void;
}

interface Props {
  label: string;
  actions: Action[];
  disabled?: boolean;
}

// One button that opens a short list of related actions.
export function ActionMenu({ label, actions, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      setOpen(false);
      rootRef.current?.querySelector("button")?.focus();
    };

    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="action-menu" ref={rootRef}>
      <button
        type="button"
        className="import-button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {label} <span aria-hidden="true">{"\u25be"}</span>
      </button>

      {open && !disabled && (
        <div className="target-picker-menu">
          {actions.map((action) => (
            <button
              type="button"
              key={action.label}
              className="target-option"
              onClick={() => {
                setOpen(false);
                action.onClick();
              }}
            >
              <span className="setup-picker-label">
                <span>{action.label}</span>
                {action.detail && <span className="target-option-sub">{action.detail}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
