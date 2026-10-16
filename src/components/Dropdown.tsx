import { useEffect, useRef, useState } from "react";

export interface DropdownOption {
  value: string;
  label: string;
  sub?: string;
}

interface Props {
  options: DropdownOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  className?: string;
}

// Replaces the native select, which cannot be styled to match the app.
export function Dropdown({
  options,
  value,
  onChange,
  placeholder = "Choose...",
  searchable,
  className = "",
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const shown = query
    ? options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()))
    : options;

  return (
    <div className={`target-picker ${className}`} ref={rootRef}>
      <button
        type="button"
        className={`target-picker-trigger ${open ? "open" : ""}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={selected ? "" : "muted"}>{selected ? selected.label : placeholder}</span>

        <span className="target-picker-arrow">{"\u25be"}</span>
      </button>

      {open && (
        <div className="target-picker-menu">
          {searchable && (
            <input
              autoFocus
              className="target-picker-search"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}

          <div className="target-picker-options">
            {shown.map((o) => (
              <button
                type="button"
                key={o.value}
                className={`target-option ${o.value === value ? "selected" : ""}`}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                  setQuery("");
                }}
              >
                <span className="setup-picker-label">
                  <span>{o.label}</span>

                  {o.sub && <span className="target-option-sub">{o.sub}</span>}
                </span>

                {o.value === value && <span>{"\u2713"}</span>}
              </button>
            ))}

            {shown.length === 0 && (
              <div className="target-option-empty muted">Nothing to choose from.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
