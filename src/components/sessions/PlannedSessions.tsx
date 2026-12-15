import { useEffect, useState } from "react";

import { DatePicker } from "../DatePicker";
import { notify } from "../toast";
import {
  createPlannedSession,
  deletePlannedSession,
  getPlannedSessions,
  isPlanDone,
  PlannedSession,
  tonightKey,
} from "../../services/sessionService";
import { Target } from "../../services/targetService";
import { Photo } from "../../types/photo";

export function usePlannedSessions() {
  const [planned, setPlanned] = useState<PlannedSession[]>([]);

  useEffect(() => {
    getPlannedSessions().then(setPlanned).catch((e) => console.error("Could not load plans:", e));
  }, []);

  return [planned, setPlanned] as const;
}

interface Props {
  planned: PlannedSession[];
  setPlanned: (update: (current: PlannedSession[]) => PlannedSession[]) => void;
  photos: Photo[];
  targets: Target[];
}

export function PlannedSessions({ planned, setPlanned, photos, targets }: Props) {
  const [night, setNight] = useState(tonightKey());
  const [target, setTarget] = useState("");
  const [notes, setNotes] = useState("");

  async function add() {
    try {
      const created = await createPlannedSession(night, target.trim(), notes.trim());

      setPlanned((current) => [...current, created].sort((a, b) => a.night.localeCompare(b.night)));
      setTarget("");
      setNotes("");
    } catch (e) {
      notify(String(e), "error");
    }
  }

  async function remove(id: string) {
    await deletePlannedSession(id);
    setPlanned((current) => current.filter((p) => p.id !== id));
  }

  return (
    <section className="session-panel">
      <h2>Planned sessions</h2>

      {planned.length === 0 && (
        <p className="muted">Nothing planned yet. Add a session below, or use "Plan tonight" in the Planner.</p>
      )}

      {planned.map((p) => {
        const done = isPlanDone(p, photos);
        const past = p.night < tonightKey();

        return (
          <div key={p.id} className="plan-row">
            <span className="plan-row-date">
              {new Date(`${p.night}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
            </span>

            <div className="plan-row-body">
              <strong>{p.target_name}</strong>
              {p.notes && <span className="muted">{p.notes}</span>}
            </div>

            {done ? (
              <span className="gap-badge gap-new">Done</span>
            ) : past ? (
              <span className="gap-badge">Missed</span>
            ) : (
              <span className="gap-badge gap-under">Upcoming</span>
            )}

            <button className="close-button" onClick={() => remove(p.id)}>Remove</button>
          </div>
        );
      })}

      <div className="plan-form">
        <DatePicker value={night} onChange={setNight} clearable={false} />

        <input
          className="metadata-input"
          list="plan-targets"
          placeholder="Target, e.g. M31"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />

        <datalist id="plan-targets">
          {targets.map((t) => <option key={t.id} value={t.name} />)}
        </datalist>

        <input
          className="metadata-input plan-form-notes"
          placeholder="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        <button className="save-button" onClick={add} disabled={!target.trim() || !night}>Plan session</button>
      </div>
    </section>
  );
}
