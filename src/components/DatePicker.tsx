import { useEffect, useRef, useState } from "react";

interface Props {
  value: string; // YYYY-MM-DD, or empty
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
}

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

function parse(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);

  return m ? { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) } : null;
}

// Replaces the native date input, which cannot be styled to match the app.
export function DatePicker({ value, onChange, placeholder = "Pick a date", clearable = true }: Props) {
  const selected = parse(value);
  const today = new Date();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ y: selected?.y ?? today.getFullYear(), m: selected?.m ?? today.getMonth() });
  const rootRef = useRef<HTMLDivElement>(null);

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

  function toggle() {
    if (!open) setView({ y: selected?.y ?? today.getFullYear(), m: selected?.m ?? today.getMonth() });
    setOpen((o) => !o);
  }

  function shift(delta: number) {
    setView(({ y, m }) => {
      const next = new Date(y, m + delta, 1);

      return { y: next.getFullYear(), m: next.getMonth() };
    });
  }

  function pick(v: string) {
    onChange(v);
    setOpen(false);
  }

  const offset = (new Date(view.y, view.m, 1).getDay() + 6) % 7; // weeks start on Monday
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(offset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const todayIso = iso(today.getFullYear(), today.getMonth(), today.getDate());

  const label = selected
    ? new Date(selected.y, selected.m, selected.d).toLocaleDateString(undefined, {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : placeholder;

  return (
    <div className="target-picker date-picker" ref={rootRef}>
      <button type="button" className={`target-picker-trigger ${open ? "open" : ""}`} onClick={toggle}>
        <span className={selected ? "" : "muted"}>{label}</span>

        <span className="target-picker-arrow">{"\u{1F4C5}\uFE0E"}</span>
      </button>

      {open && (
        <div className="target-picker-menu date-picker-menu">
          <div className="date-picker-head">
            <button type="button" className="date-picker-nav" onClick={() => shift(-1)}>{"\u2039"}</button>

            <span>
              {new Date(view.y, view.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </span>

            <button type="button" className="date-picker-nav" onClick={() => shift(1)}>{"\u203a"}</button>
          </div>

          <div className="date-picker-grid">
            {WEEKDAYS.map((w) => (
              <span key={w} className="date-picker-weekday">{w}</span>
            ))}

            {cells.map((d, i) => {
              if (d === null) return <span key={`b${i}`} />;

              const v = iso(view.y, view.m, d);

              return (
                <button
                  type="button"
                  key={v}
                  className={`date-picker-day ${v === value.slice(0, 10) ? "selected" : ""} ${v === todayIso ? "today" : ""}`}
                  onClick={() => pick(v)}
                >
                  {d}
                </button>
              );
            })}
          </div>

          <div className="date-picker-foot">
            <button type="button" onClick={() => pick(todayIso)}>Today</button>

            {clearable && value && <button type="button" onClick={() => pick("")}>Clear</button>}
          </div>
        </div>
      )}
    </div>
  );
}
