import { useEffect, useMemo, useState } from "react";

import { notify } from "../components/toast";
import { DatePicker } from "../components/DatePicker";
import { CalendarHeatmap } from "../components/CalendarHeatmap";
import { usePersisted } from "../hooks/usePersisted";
import { LibraryIntent, useIntent } from "../navigation";
import { getPhotos } from "../services/photoService";
import { getTargets, Target } from "../services/targetService";
import {
  createPlannedSession,
  deletePlannedSession,
  getPlannedSessions,
  getSessionNotes,
  groupSessions,
  integrationSeconds,
  isPlanDone,
  PlannedSession,
  saveSessionNote,
  SessionNote,
  streaks,
  tonightKey,
} from "../services/sessionService";
import { formatDuration } from "../utils/format";
import { Photo } from "../types/photo";
import { PageHeader } from "../components/PageHeader";

export function SessionsPage({ intent = null }: { intent?: LibraryIntent | null } = {}) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [notes, setNotes] = useState<Record<string, SessionNote>>({});
  const [openNight, setOpenNight] = usePersisted<string | null>("sessionOpen", null);

  useIntent("sessions", intent, (i) => {
    if (i.night) setOpenNight(i.night);
  });
  const [planned, setPlanned] = useState<PlannedSession[]>([]);
  const [planNight, setPlanNight] = useState(tonightKey());
  const [planTarget, setPlanTarget] = useState("");
  const [planNotes, setPlanNotes] = useState("");

  useEffect(() => {
    getPlannedSessions().then(setPlanned);
  }, []);

  async function addPlan() {
    try {
      const created = await createPlannedSession(planNight, planTarget.trim(), planNotes.trim());

      setPlanned((current) =>
        [...current, created].sort((a, b) => a.night.localeCompare(b.night))
      );
      setPlanTarget("");
      setPlanNotes("");
    } catch (e) {
      notify(String(e), "error");
    }
  }

  async function removePlan(id: string) {
    await deletePlannedSession(id);

    setPlanned((current) => current.filter((p) => p.id !== id));
  }

  useEffect(() => {
    Promise.all([getPhotos(), getTargets(), getSessionNotes()]).then(([p, t, n]) => {
      setPhotos(p);
      setTargets(t);
      setNotes(Object.fromEntries(n.map((x) => [x.night, x])));
    });
  }, []);

  const sessions = useMemo(() => groupSessions(photos), [photos]);

  const totalSeconds = sessions.reduce((sum, s) => sum + s.seconds, 0);

  const perYear = useMemo(() => {
    const years = new Map<number, number>();

    for (const s of sessions) {
      years.set(s.date.getFullYear(), (years.get(s.date.getFullYear()) ?? 0) + s.seconds);
    }

    return [...years.entries()].sort((a, b) => b[0] - a[0]);
  }, [sessions]);

  const goals = useMemo(() => {
    const byTarget = new Map<string, Photo[]>();

    for (const p of photos) {
      if (p.target_id) byTarget.set(p.target_id, [...(byTarget.get(p.target_id) ?? []), p]);
    }

    return targets
      .filter((t) => t.goal_hours > 0)
      .map((t) => ({ target: t, hours: integrationSeconds(byTarget.get(t.id) ?? []) / 3600 }))
      .sort((a, b) => a.hours / a.target.goal_hours - b.hours / b.target.goal_hours);
  }, [photos, targets]);

  async function update(night: string, patch: Partial<SessionNote>) {
    const next: SessionNote = { ...(notes[night] ?? { notes: "", rating: 0 }), ...patch, night };

    setNotes((current) => ({ ...current, [night]: next }));

    try {
      await saveSessionNote(night, next.notes, next.rating);
    } catch (e) {
      notify(String(e), "error");
    }
  }

  return (
    <div className="sessions-page">
      <PageHeader title="Sessions" />

      <section className="session-panel">
        <h2>Planned sessions</h2>

        {planned.length === 0 && (
          <p className="muted">
            Nothing planned yet. Add a session below, or use "Plan tonight" in the Planner.
          </p>
        )}

        {planned.map((p) => {
          const done = isPlanDone(p, photos);
          const past = p.night < tonightKey();

          return (
            <div key={p.id} className="plan-row">
              <span className="plan-row-date">
                {new Date(`${p.night}T12:00:00`).toLocaleDateString(undefined, {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                })}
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

              <button className="close-button" onClick={() => removePlan(p.id)}>
                Remove
              </button>
            </div>
          );
        })}

        <div className="plan-form">
          <DatePicker value={planNight} onChange={setPlanNight} clearable={false} />

          <input
            className="metadata-input"
            list="plan-targets"
            placeholder="Target, e.g. M31"
            value={planTarget}
            onChange={(e) => setPlanTarget(e.target.value)}
          />

          <datalist id="plan-targets">
            {targets.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>

          <input
            className="metadata-input plan-form-notes"
            placeholder="Notes (optional)"
            value={planNotes}
            onChange={(e) => setPlanNotes(e.target.value)}
          />

          <button
            className="save-button"
            onClick={addPlan}
            disabled={!planTarget.trim() || !planNight}
          >
            Plan session
          </button>
        </div>
      </section>

      {sessions.length === 0 ? (
        <div className="empty-library">
          <h2>No sessions yet</h2>

          <p>Photos with a capture date are grouped into nights automatically.</p>
        </div>
      ) : (
        <>
          <section className="session-panel">
            <h2>Calendar</h2>

            <CalendarHeatmap
              sessions={sessions}
              planned={planned}
              photos={photos}
              onSelect={(night) => {
                setOpenNight(night);

                requestAnimationFrame(() =>
                  document.getElementById(`session-${night}`)?.scrollIntoView({ block: "center", behavior: "smooth" })
                );
              }}
            />
          </section>

          <div className="stat-grid">
            <div className="stat-card">
              <span>Nights</span>
              <strong>{sessions.length}</strong>
            </div>

            <div className="stat-card">
              <span>Total integration</span>
              <strong>{formatDuration(totalSeconds)}</strong>
            </div>

            <div className="stat-card">
              <span>Longest run</span>
              <strong>
                {streaks(sessions)} {streaks(sessions) === 1 ? "night" : "nights"}
              </strong>
            </div>

            {perYear.map(([year, seconds]) => (
              <div key={year} className="stat-card">
                <span>{year}</span>
                <strong>{formatDuration(seconds)}</strong>
              </div>
            ))}
          </div>

          {goals.length > 0 && (
            <section className="session-panel">
              <h2>Goal progress</h2>

              {goals.map(({ target, hours }) => (
                <div key={target.id} className="goal-row">
                  <span className="goal-name">{target.name}</span>

                  <div className="goal-bar goal-bar-inline">
                    <div
                      className="goal-fill"
                      style={{ width: `${Math.min(100, (hours / target.goal_hours) * 100)}%` }}
                    />
                  </div>

                  <span className="goal-value">
                    {hours.toFixed(1)} / {target.goal_hours} h
                  </span>
                </div>
              ))}
            </section>
          )}

          <div className="session-list">
            {sessions.map((s) => {
              const note = notes[s.night];
              const open = openNight === s.night;

              return (
                <div
                  key={s.night}
                  id={`session-${s.night}`}
                  className={`session-card ${open ? "session-card-open" : ""}`}
                  onClick={() => setOpenNight(open ? null : s.night)}
                >
                  <div className="session-date">
                    <strong>{s.date.getDate()}</strong>

                    <span>
                      {s.date.toLocaleDateString(undefined, { month: "short", year: "numeric" })}
                    </span>
                  </div>

                  <div className="session-main">
                    <h3>{s.targets.length > 0 ? s.targets.join(", ") : "Untargeted frames"}</h3>

                    <div className="session-chips">
                      <span className="chip">
                        {s.photos.length} {s.photos.length === 1 ? "photo" : "photos"}
                      </span>

                      {s.seconds > 0 && <span className="chip">{formatDuration(s.seconds)}</span>}

                      <span className="chip">
                        {s.moonName}, {s.moonIllumination}%
                      </span>

                      {s.equipment.map((e) => (
                        <span key={e} className="chip chip-accent">
                          {e}
                        </span>
                      ))}
                    </div>

                    {!open && note?.notes && <p className="session-note">{note.notes}</p>}

                    {open && (
                      <textarea
                        className="metadata-textarea compact-textarea session-textarea"
                        placeholder="Notes: seeing, guiding, problems..."
                        defaultValue={note?.notes ?? ""}
                        onClick={(e) => e.stopPropagation()}
                        onBlur={(e) => {
                          if (e.target.value !== (note?.notes ?? "")) {
                            update(s.night, { notes: e.target.value });
                          }
                        }}
                      />
                    )}
                  </div>

                  <div className="rating" onClick={(e) => e.stopPropagation()}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        className={`rate-star ${(note?.rating ?? 0) >= n ? "rate-star-on" : ""}`}
                        onClick={() => update(s.night, { rating: note?.rating === n ? 0 : n })}
                        aria-label={`Rate ${n}`}
                      >
                        {"\u2605"}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
