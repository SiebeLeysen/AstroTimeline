import { useEffect, useRef, useState } from "react";

import { fovArcmin, Setup } from "../services/planner/plannerService";
import { checkForUpdates } from "../services/updateService";

interface Props {
  setups: Setup[];
  value: string;
  onChange: (id: string) => void;
}

function describe(setup: Setup) {
  const width = (fovArcmin(setup.sensor_width_mm, setup.focal_length_mm) / 60).toFixed(2);
  const height = (fovArcmin(setup.sensor_height_mm, setup.focal_length_mm) / 60).toFixed(2);

  return `${setup.focal_length_mm} mm \u00b7 ${width}\u00b0 x ${height}\u00b0`;
}

export function SetupPicker({ setups, value, onChange }: Props) {
  const [open, setOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);

  const selected = setups.find((s) => s.id === value);

  useEffect(() => {
    checkForUpdates();
  }, []);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener("mousedown", onPointerDown);

    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  return (
    <div className="target-picker setup-picker" ref={rootRef}>
      <button
        type="button"
        className={`target-picker-trigger ${open ? "open" : ""}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="setup-picker-label">
          <strong>{selected ? selected.name : "Choose a setup"}</strong>

          {selected && <span className="muted">{describe(selected)}</span>}
        </span>

        <span className="target-picker-arrow">{"\u25be"}</span>
      </button>

      {open && (
        <div className="target-picker-menu">
          <div className="target-picker-options">
            {setups.map((s) => (
              <button
                type="button"
                key={s.id}
                className={`target-option setup-option ${s.id === value ? "selected" : ""}`}
                onClick={() => {
                  onChange(s.id);
                  setOpen(false);
                }}
              >
                <span className="setup-picker-label">
                  <strong>{s.name}</strong>

                  <span className="target-option-sub">{describe(s)}</span>
                </span>

                {s.id === value && <span>{"\u2713"}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
