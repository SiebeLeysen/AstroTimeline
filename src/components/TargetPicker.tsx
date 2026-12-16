import { useEffect, useRef, useState } from "react";

import { notify } from "./toast";

import { createTarget, Target } from "../services/targetService";
import { targetDisplayName } from "../services/astronomy/catalogNames";

interface Props {
  targets: Target[];
  targetNames?: ReadonlyMap<string, string>;
  value: string;
  onChange: (id: string) => void;
  onCreated: (target: Target) => void;
}

export function TargetPicker({ targets, targetNames, value, onChange, onCreated }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);

  const selected = targets.find((t) => t.id === value);
  const displayName = (name: string) => targetNames ? targetDisplayName(name, targetNames) : name;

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

  const trimmed = query.trim();

  const matches = targets.filter((t) =>
    `${t.name} ${displayName(t.name)}`.toLowerCase().includes(trimmed.toLowerCase())
  );

  const exactMatch = targets.some(
    (t) => t.name.toLowerCase() === trimmed.toLowerCase()
  );

  function choose(id: string) {
    onChange(id);
    setOpen(false);
    setQuery("");
    setError(null);
  }

  async function handleCreate() {
    try {
      const created = await createTarget(trimmed, "");
      notify("Target created");

      onCreated(created);
      choose(created.id);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="target-picker" ref={rootRef}>
      <button
        type="button"
        className={`target-picker-trigger ${open ? "open" : ""}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={selected ? "" : "muted"}>
          {selected ? displayName(selected.name) : "No target"}
        </span>

        <span className="target-picker-arrow">{"\u25be"}</span>
      </button>

      {open && (
        <div className="target-picker-menu">
          <input
            autoFocus
            className="target-picker-search"
            placeholder="Search or create a target"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && trimmed && !exactMatch) {
                handleCreate();
              }
            }}
          />

          <div className="target-picker-options">
            <button
              type="button"
              className={`target-option ${value === "" ? "selected" : ""}`}
              onClick={() => choose("")}
            >
              No target
            </button>

            {matches.map((t) => (
              <button
                type="button"
                key={t.id}
                className={`target-option ${t.id === value ? "selected" : ""}`}
                onClick={() => choose(t.id)}
              >
                <span>
                  {displayName(t.name)}
                  {t.name !== displayName(t.name) && (
                    <small className="target-option-designation">{t.name}</small>
                  )}
                </span>

                {t.id === value && <span>{"\u2713"}</span>}
              </button>
            ))}

            {trimmed && !exactMatch && (
              <button
                type="button"
                className="target-option target-option-create"
                onClick={handleCreate}
              >
                + Create "{trimmed}"
              </button>
            )}

            {matches.length === 0 && !trimmed && (
              <div className="target-option-empty muted">
                No targets yet. Type a name to create one.
              </div>
            )}
          </div>

          {error && <div className="events-error target-picker-error">{error}</div>}
        </div>
      )}
    </div>
  );
}
