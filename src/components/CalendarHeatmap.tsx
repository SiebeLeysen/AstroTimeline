import { useMemo, useState } from "react";

import { moonStatus } from "./timeline/moon";
import { formatDuration } from "../utils/format";
import { isPlanDone, PlannedSession, Session } from "../services/sessionService";
import { Photo } from "../types/photo";

interface Props {
  sessions: Session[];
  planned: PlannedSession[];
  photos: Photo[];
  onSelect: (night: string) => void;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const key = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function CalendarHeatmap({ sessions, planned, photos, onSelect }: Props) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(sessions[0]?.date.getFullYear() ?? thisYear);

  const byNight = useMemo(() => new Map(sessions.map((s) => [s.night, s])), [sessions]);

  const upcoming = useMemo(
    () => new Set(planned.filter((p) => !isPlanDone(p, photos)).map((p) => p.night)),
    [planned, photos]
  );

  const days = useMemo(() => {
    const list: { date: Date; moon: number }[] = [];

    for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
      const date = new Date(d);

      // The Moon at the night's midnight, matching how sessions report it.
      list.push({ date, moon: moonStatus(new Date(year, date.getMonth(), date.getDate() + 1)).illumination });
    }

    return list;
  }, [year]);

  // Monday-first: leading blanks align the first day to its weekday row.
  const offset = (days[0].date.getDay() + 6) % 7;
  const today = key(new Date());
  const yearNights = sessions.filter((s) => s.date.getFullYear() === year);

  const monthStarts = MONTHS.map((_, m) => {
    const first = days.findIndex((d) => d.date.getMonth() === m);

    return Math.floor((first + offset) / 7);
  });

  return (
    <div className="heatmap">
      <div className="heatmap-head">
        <button className="close-button" onClick={() => setYear((y) => y - 1)}>
          {"\u2039"}
        </button>

        <strong>{year}</strong>

        <button className="close-button" onClick={() => setYear((y) => y + 1)} disabled={year >= thisYear + 1}>
          {"\u203a"}
        </button>

        <span className="muted heatmap-summary">
          {yearNights.length} {yearNights.length === 1 ? "night" : "nights"} imaged
        </span>
      </div>

      <div className="heatmap-scroll">
        <div className="heatmap-months">
          {MONTHS.map((m, i) => (
            <span key={m} style={{ gridColumn: monthStarts[i] + 1 }}>
              {m}
            </span>
          ))}
        </div>

        <div className="heatmap-grid">
          {Array.from({ length: offset }, (_, i) => (
            <span key={`b${i}`} className="heat-cell heat-blank" />
          ))}

          {days.map(({ date, moon }) => {
            const k = key(date);
            const s = byNight.get(k);
            const hours = s ? s.seconds / 3600 : 0;

            const style = s
              ? { background: `rgba(96, 165, 250, ${0.4 + Math.min(1, hours / 6) * 0.6})` }
              : { background: `rgba(255, 255, 255, ${0.03 + (moon / 100) * 0.09})` };

            return (
              <button
                key={k}
                style={style}
                className={`heat-cell ${s ? "heat-imaged" : ""} ${upcoming.has(k) ? "heat-planned" : ""} ${k === today ? "heat-today" : ""}`}
                title={`${date.toLocaleDateString()} \u00b7 Moon ${moon}%${s ? ` \u00b7 ${s.photos.length} photos, ${formatDuration(s.seconds)}, ${s.targets.join(", ") || "no target"}` : ""}${upcoming.has(k) ? " \u00b7 planned" : ""}`}
                onClick={() => s && onSelect(k)}
              />
            );
          })}
        </div>
      </div>

      <div className="heatmap-legend muted">
        <span className="heat-cell heat-imaged" style={{ background: "rgba(96,165,250,0.9)" }} /> imaged
        <span className="heat-cell heat-planned" style={{ background: "transparent" }} /> planned
        <span className="heat-cell" style={{ background: "rgba(255,255,255,0.12)" }} /> brighter = fuller Moon
      </div>
    </div>
  );
}
