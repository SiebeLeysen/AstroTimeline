import { useState } from "react";

import { IntegrationRow, totalsByTarget } from "../../services/sessionService";
import { Target } from "../../services/targetService";
import { formatDuration } from "../../utils/format";

interface Props {
  rows: IntegrationRow[];
  targets: Target[];
  // Hours from photos, for targets whose subs were never imported.
  photoHours: Map<string, number>;
}

// Integration per target from imported subs, split by filter, with goal progress where a goal is set.
export function IntegrationTotals({ rows, targets, photoHours }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const totals = totalsByTarget(rows);
  const byId = new Map(targets.map((t) => [t.id, t]));
  const fromSubs = new Set(totals.map((t) => t.targetId).filter(Boolean));

  // Goals for targets that only have photos still show, from the photos' exposure fields.
  const photoOnlyGoals = targets.filter((t) => t.goal_hours > 0 && !fromSubs.has(t.id));

  if (totals.length === 0 && photoOnlyGoals.length === 0) return null;

  return (
    <section className="session-panel">
      <h2>Integration per target</h2>
      {totals.length > 0 && <p className="muted">Light frames from imported subs, per filter. Calibration frames are not counted.</p>}

      {totals.map((t) => {
        const goal = t.targetId ? byId.get(t.targetId)?.goal_hours ?? 0 : 0;
        const hours = t.seconds / 3600;
        const open = expanded === t.key;

        return (
          <div key={t.key} className="integration-target">
            <button className="integration-row" onClick={() => setExpanded(open ? null : t.key)} aria-expanded={open}>
              <span className="goal-name">{t.name}</span>
              <span className="integration-filters">
                {t.filters.map((f) => (
                  <span key={f.filter} className="chip">{f.filter} {formatDuration(f.seconds)}</span>
                ))}
              </span>
              {goal > 0 ? (
                <>
                  <span className="goal-bar goal-bar-inline">
                    <span className="goal-fill" style={{ width: `${Math.min(100, (hours / goal) * 100)}%` }} />
                  </span>
                  <span className="goal-value">{hours.toFixed(1)} / {goal} h</span>
                </>
              ) : (
                <>
                  <span aria-hidden="true" />
                  <span className="goal-value">{formatDuration(t.seconds)}</span>
                </>
              )}
            </button>

            {open && (
              <table className="filter-table">
                <thead><tr><th>Filter</th><th>Frames</th><th>Nights</th><th>Total</th></tr></thead>
                <tbody>
                  {t.filters.map((f) => (
                    <tr key={f.filter}>
                      <td>{f.filter}</td>
                      <td>{f.frames}</td>
                      <td>{f.nights}</td>
                      <td>{formatDuration(f.seconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}

      {photoOnlyGoals.map((t) => {
        const hours = photoHours.get(t.id) ?? 0;

        return (
          <div key={t.id} className="integration-target">
            <div className="integration-row">
              <span className="goal-name">{t.name}</span>
              <span className="integration-filters muted">From photo exposure fields</span>
              <span className="goal-bar goal-bar-inline">
                <span className="goal-fill" style={{ width: `${Math.min(100, (hours / t.goal_hours) * 100)}%` }} />
              </span>
              <span className="goal-value">{hours.toFixed(1)} / {t.goal_hours} h</span>
            </div>
          </div>
        );
      })}
    </section>
  );
}
