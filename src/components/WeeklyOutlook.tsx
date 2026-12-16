import { useMemo } from "react";
import type { Observer } from "astronomy-engine";

import { moonStatus } from "./timeline/moon";
import {
  buildSkyReport,
  Fov,
  getNightWindow,
  rankTargets,
} from "../services/planner/planner";
import { CatalogObject, WeatherForecast } from "../services/planner/plannerService";
import { PlannedSession, tonightKey } from "../services/sessionService";

interface Props {
  observer: Observer;
  weather: WeatherForecast;
  catalog: CatalogObject[];
  fov: Fov | null;
  planned: PlannedSession[];
  onPlan: (night: string, name: string) => void;
  selected: number;
  onSelect: (index: number) => void;
}

export const DAYS = 7;

// Later days start at noon, so the window runs from that evening's sunset.
export const nightBase = (offset: number, now = new Date()) =>
  offset === 0 ? now : new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12, 0, 0);

const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function scoreClass(score: number) {
  if (score >= 80) return "score-excellent";
  if (score >= 60) return "score-good";
  if (score >= 40) return "score-fair";

  return "score-poor";
}

export function WeeklyOutlook({ observer, weather, catalog, fov, planned, onPlan, selected, onSelect }: Props) {

  const days = useMemo(() => {
    const now = new Date();

    return Array.from({ length: DAYS }, (_, d) => {
      const base = nightBase(d, now);
      const night = getNightWindow(observer, base);
      const report = buildSkyReport(weather, night, observer, base);
      const mid = night.samples[Math.floor(night.samples.length / 2)]?.date ?? base;

      return {
        base,
        night,
        report,
        key: d === 0 ? tonightKey(now) : dateKey(base),
        moon: moonStatus(mid).illumination,
      };
    });
  }, [observer, weather]);

  const best = days.reduce((a, b) => (b.report.score > a.report.score ? b : a), days[0]);
  const day = days[selected];

  // Ranking is the expensive part, so it only runs for the night being looked at.
  const targets = useMemo(
    () =>
      fov && catalog.length > 0 && day.night.samples.length > 0
        ? rankTargets(catalog, observer, day.night, fov).slice(0, 5)
        : [],
    [day, fov, catalog, observer]
  );

  const plannedFor = new Set(
    planned.filter((p) => p.night === day.key).map((p) => p.target_name.replace(/\s+/g, "").toUpperCase())
  );

  return (
    <div className="planner weekly">
      <h2>This week</h2>

      <div className="week-strip">
        {days.map((d, i) => {
          const dark = d.night.samples;

          return (
            <button
              key={d.key}
              className={`week-day ${i === selected ? "week-day-active" : ""}`}
              aria-pressed={i === selected}
              onClick={() => onSelect(i)}
            >
              <span className="week-date">
                {i === 0 ? "Tonight" : d.base.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}
              </span>

              <strong className={`week-score ${scoreClass(d.report.score)}`}>{d.report.score}</strong>

              <span className="week-label">{d.report.label}</span>

              <span className="muted week-meta">Moon {d.moon}%</span>

              <span className="muted week-meta">
                {dark.length > 0 ? `${time(dark[0].date)}\u2013${time(dark[dark.length - 1].date)}` : "No dark sky"}
              </span>

              {d === best && d.report.score >= 40 && <span className="gap-badge gap-new week-best">Best</span>}
            </button>
          );
        })}
      </div>

      <div className="week-detail">
        <p className="muted">
          {day.report.bestWindow
            ? `Best window ${time(day.report.bestWindow.start)} to ${time(day.report.bestWindow.end)} (score ${day.report.bestWindow.score}). `
            : ""}
          {day.report.notes[0] ?? ""}
        </p>

        {targets.length > 0 ? (
          targets.map((t, i) => (
            <div key={t.object.name} className="overview-row week-target">
              <span>
                {i + 1}. {t.object.name}
                {t.object.common_name && <span className="muted"> {t.object.common_name}</span>}
              </span>

              <span className="muted">
                {Math.round(t.maxAltitude)}&deg; at {time(t.bestTime)} &middot; {t.framing}
              </span>

              {plannedFor.has(t.object.name.replace(/\s+/g, "").toUpperCase()) ? (
                <span className="muted">Planned</span>
              ) : (
                <button className="close-button" onClick={() => onPlan(day.key, t.object.name)}>
                  Plan
                </button>
              )}
            </div>
          ))
        ) : (
          <p className="muted">
            {!fov
              ? "Choose a setup below to see the best targets for each night."
              : day.night.samples.length === 0
                ? "No dark hours on this night."
                : "Loading targets..."}
          </p>
        )}
      </div>
    </div>
  );
}
