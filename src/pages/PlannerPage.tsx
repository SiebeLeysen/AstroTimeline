import { useEffect, useMemo, useState } from "react";

import { notify } from "../components/toast";
import { WeeklyOutlook } from "../components/WeeklyOutlook";

import { getSettings } from "../services/astronomy/eventService";
import { SetupPicker } from "../components/SetupPicker";
import { TargetSheet } from "../components/TargetSheet";
import { createTarget, getTargets, Target } from "../services/targetService";
import { getPhotos } from "../services/photoService";
import {
  createPlannedSession,
  getPlannedSessions,
  integrationSeconds,
  PlannedSession,
  tonightKey,
} from "../services/sessionService";
import { Photo } from "../types/photo";
import {
  CatalogObject,
  fetchWeather,
  fovArcmin,
  getCatalog,
  getSetups,
  Setup,
  WeatherForecast,
} from "../services/planner/plannerService";
import {
  buildSkyReport,
  getNightWindow,
  makeObserver,
  rankTargets,
} from "../services/planner/planner";

const time = (d: Date) =>
  d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

const normalise = (name: string) => name.replace(/\s+/g, "").toUpperCase();

const PLAN_COLORS = ["#60a5fa", "#4ade80", "#fbbf24", "#f472b6"];

function scoreClass(score: number) {
  if (score >= 80) return "score-excellent";
  if (score >= 60) return "score-good";
  if (score >= 40) return "score-fair";

  return "score-poor";
}

export function PlannerPage() {
  const [coords, setCoords] = useState<{
    lat: number;
    lon: number;
    elevation: number;
  } | null>(null);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [weather, setWeather] = useState<WeatherForecast | null>(null);
  const [catalog, setCatalog] = useState<CatalogObject[]>([]);
  const [setups, setSetups] = useState<Setup[]>([]);
  const [setupId, setSetupId] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [captured, setCaptured] = useState<Map<string, number>>(new Map());
  const [newOnly, setNewOnly] = useState(false);
  const [planned, setPlanned] = useState<PlannedSession[]>([]);

  const plannedTonight = new Set(
    planned.filter((p) => p.night === tonightKey()).map((p) => normalise(p.target_name))
  );

  async function planTonight(name: string, notes = "") {
    return planNight(tonightKey(), name, notes);
  }

  async function planNight(night: string, name: string, notes = "") {
    try {
      const created = await createPlannedSession(night, name, notes);

      setPlanned((current) => [...current, created]);
      notify(night === tonightKey() ? `${name} planned for tonight` : `${name} planned for ${night}`);
    } catch (e) {
      setError(String(e));
    }
  }

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    setCatalogError(null);

    try {
      const settings = await getSettings();

      const lat = parseFloat(settings.latitude);
      const lon = parseFloat(settings.longitude);

      setSettingsLoaded(true);

      if (Number.isNaN(lat) || Number.isNaN(lon)) {
        setCoords(null);

        return;
      }

      setCoords({ lat, lon, elevation: parseFloat(settings.elevation) || 0 });

      const [setupList, targetList] = await Promise.all([getSetups(), getTargets()]);

      setSetups(setupList);
      setTargets(targetList);
      setPlanned(await getPlannedSessions());

      const byName = new Map<string, Photo[]>();

      for (const p of await getPhotos()) {
        if (!p.target_name) continue;

        const key = normalise(p.target_name);

        byName.set(key, [...(byName.get(key) ?? []), p]);
      }

      const seconds = new Map(
        [...byName.entries()].map(([key, list]) => [key, integrationSeconds(list)])
      );

      setCaptured(seconds);
      setSetupId((current) =>
        setupList.some((s) => s.id === current) ? current : (setupList[0]?.id ?? "")
      );

      // The catalogue may fail on its own (first run downloads it); weather still shows.
      getCatalog()
        .then(setCatalog)
        .catch((e) => setCatalogError(String(e)));

      setWeather(await fetchWeather(lat, lon));
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const observer = useMemo(
    () => (coords ? makeObserver(coords.lat, coords.lon, coords.elevation) : null),
    [coords]
  );

  const night = useMemo(
    () => (observer ? getNightWindow(observer) : null),
    [observer, weather]
  );

  const sky = useMemo(
    () => (weather && night && observer ? buildSkyReport(weather, night, observer) : null),
    [weather, night, observer]
  );

  const setup = setups.find((s) => s.id === setupId) ?? null;

  const fov = useMemo(
    () =>
      setup
        ? {
            widthArcmin: fovArcmin(setup.sensor_width_mm, setup.focal_length_mm),
            heightArcmin: fovArcmin(setup.sensor_height_mm, setup.focal_length_mm),
          }
        : null,
    [setup]
  );

  const ranked = useMemo(() => {
    if (!observer || !night || !fov || catalog.length === 0) return [];

    const goals = new Map(targets.map((t) => [normalise(t.name), t.goal_hours]));

    const status = (o: CatalogObject) => {
      const keys = [normalise(o.name), ...(o.common_name ? [normalise(o.common_name)] : [])];
      const hours = Math.max(...keys.map((k) => captured.get(k) ?? 0)) / 3600;
      const goal = Math.max(...keys.map((k) => goals.get(k) ?? 0));

      return { hours, goal };
    };

    return rankTargets(catalog, observer, night, fov)
      .map((t) => {
        const { hours, goal } = status(t.object);
        const fresh = hours === 0;
        const under = goal > 0 && hours < goal;

        return { ...t, hours, goal, fresh, under, rank: t.score + (fresh ? 8 : 0) + (under ? 5 : 0) };
      })
      .filter((t) => !newOnly || t.fresh)
      .sort((a, b) => b.rank - a.rank)
      .slice(0, 15);
  }, [observer, night, fov, catalog, captured, targets, newOnly]);

  // Greedy: best-ranked targets claim the part of the dark window where they are high.
  const plan = useMemo(() => {
    if (!night || night.samples.length === 0 || ranked.length === 0) {
      return { steps: [], start: 0, end: 0 };
    }

    const start = night.samples[0].date.getTime();
    const end = night.samples[night.samples.length - 1].date.getTime() + 30 * 60000;
    const minimum = 45 * 60000;

    let free: [number, number][] = [[start, end]];
    const steps: { target: (typeof ranked)[number]; from: number; to: number }[] = [];

    for (const t of ranked) {
      if (steps.length >= 4) break;

      const half = (t.hoursHigh * 3600000) / 2;
      const lo = t.bestTime.getTime() - half;
      const hi = t.bestTime.getTime() + half;

      let best: [number, number] | null = null;

      for (const [a, b] of free) {
        const seg: [number, number] = [Math.max(a, lo), Math.min(b, hi)];

        if (seg[1] - seg[0] >= minimum && (!best || seg[1] - seg[0] > best[1] - best[0])) {
          best = seg;
        }
      }

      if (!best) continue;

      const [from, to] = best;

      steps.push({ target: t, from, to });

      free = free.flatMap(([a, b]): [number, number][] => {
        if (to <= a || from >= b) return [[a, b]];

        return [
          ...(from > a ? [[a, from] as [number, number]] : []),
          ...(to < b ? [[to, b] as [number, number]] : []),
        ];
      });
    }

    return { steps: steps.sort((a, b) => a.from - b.from), start, end };
  }, [ranked, night]);

  const [planOpen, setPlanOpen] = useState(
    () => localStorage.getItem("planOpen") !== "false"
  );

  function togglePlan() {
    setPlanOpen((open) => {
      localStorage.setItem("planOpen", String(!open));

      return !open;
    });
  }

  async function addTarget(name: string, description: string) {
    try {
      const created = await createTarget(name, description);
      notify("Added to targets");

      setTargets((current) => [...current, created]);
    } catch (e) {
      setError(String(e));
    }
  }

  const existing = new Set(targets.map((t) => t.name.toLowerCase()));

  const selectedPlan = ranked.find((t) => t.object.name === selectedName) ?? null;

  return (
    <div className={selectedPlan ? "sheet-open" : ""}>
      <header className="header header-compact">
        <h1>Tonight</h1>
      </header>

      <div className="events-toolbar">
        <button className="close-button" onClick={loadAll} disabled={loading}>
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {error && <div className="events-error">{error}</div>}

      {settingsLoaded && !coords && (
        <div className="empty-library">
          <h2>Set your location first</h2>

          <p>The planner needs your latitude and longitude. Add them in Settings.</p>
        </div>
      )}

      {sky && night && (
        <div className="planner">
          <div className="sky-card">
            <div className={`sky-score ${scoreClass(sky.score)}`}>
              <strong>{sky.score}</strong>

              <span>{sky.label}</span>
            </div>

            <div className="sky-details">
              <h2>Sky quality</h2>

              <p className="muted">
                {night.darkness === "night" && night.samples.length === 0
                  ? "No dark hours tonight."
                  : `Dark from ${time(night.samples[0].date)} to ${time(
                      night.samples[night.samples.length - 1].date
                    )} (${night.darkness} twilight limit)`}
              </p>

              {sky.bestWindow && (
                <p>
                  Best window: <strong>{time(sky.bestWindow.start)}</strong> to{" "}
                  <strong>{time(sky.bestWindow.end)}</strong> (score {sky.bestWindow.score})
                </p>
              )}

              {sky.notes.map((note) => (
                <p key={note} className="muted">
                  {note}
                </p>
              ))}
            </div>
          </div>

          <div className="factor-list">
            {sky.factors.map((f) => (
              <div key={f.key} className="factor-row">
                <span className="factor-label">{f.label}</span>

                <div className="factor-bar">
                  <div
                    className={`factor-fill ${scoreClass(f.score)}`}
                    style={{ width: `${f.score}%` }}
                  />
                </div>

                <span className="factor-detail muted">{f.detail}</span>
              </div>
            ))}
          </div>

          <div className="hour-strip">
            {sky.hourly.map((h, i) => (
              <div
                key={h.date.getTime()}
                className={`hour-col ${h.dark ? "" : "hour-daylight"}`}
                title={`${time(h.date)}: ${h.score}${h.dark ? "" : " (not dark)"}`}
              >
                <div
                  className={`hour-cell ${scoreClass(h.score)}`}
                  style={{ height: `${Math.max(8, h.score * 0.6)}px` }}
                />

                <span className="hour-label">
                  {i === 0 || h.date.getHours() !== sky.hourly[i - 1].date.getHours()
                    ? String(h.date.getHours()).padStart(2, "0")
                    : ""}
                </span>
              </div>
            ))}
          </div>

          <p className="muted hour-caption">
            Hourly sky score. Faded bars are before darkness.
          </p>
        </div>
      )}

      {coords && observer && weather && (
        <WeeklyOutlook
          observer={observer}
          weather={weather}
          catalog={catalog}
          fov={fov}
          planned={planned}
          onPlan={planNight}
        />
      )}

      {coords && (
        <div className="planner">
          <div className="planner-setup">
            <h2>Best targets</h2>

            {setups.length > 0 ? (
              <SetupPicker
                setups={setups}
                value={setupId}
                onChange={setSetupId}
              />
            ) : (
              <p className="muted">
                Add a telescope and camera in Equipment to rank targets for your field of view.
              </p>
            )}

            {fov && (
              <span className="muted">
                Field of view {(fov.widthArcmin / 60).toFixed(2)}&deg; x{" "}
                {(fov.heightArcmin / 60).toFixed(2)}&deg;
              </span>
            )}
          </div>

          <div className="events-toolbar">
            <button
              className={`close-button ${newOnly ? "chip-active" : ""}`}
              onClick={() => setNewOnly((v) => !v)}
            >
              Not yet photographed only
            </button>
          </div>

          {catalogError && <div className="events-error">{catalogError}</div>}

          {setup && catalog.length === 0 && !catalogError && (
            <p className="muted">Loading the object catalogue (downloaded once)...</p>
          )}

          {sky && sky.score < 20 && ranked.length > 0 && (
            <p className="muted">
              The sky looks poor tonight, so these rankings only reflect geometry and the Moon.
            </p>
          )}

          <div className="events-list planner-targets">
            {plan.steps.length > 0 && (
              <div className="plan-card">
                <button
                  className="plan-header"
                  onClick={togglePlan}
                  aria-expanded={planOpen}
                >
                  <div>
                    <h2>Tonight's plan</h2>

                    <span className="muted">
                      {plan.steps.length} {plan.steps.length === 1 ? "target" : "targets"}
                      {` \u00b7 ${time(new Date(plan.steps[0].from))} to ${time(new Date(plan.steps[plan.steps.length - 1].to))}`}
                    </span>
                  </div>

                  <svg
                    className={`plan-chevron ${planOpen ? "plan-chevron-open" : ""}`}
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {planOpen && (
                  <>
                    <div className="plan-track">
                      {plan.steps.map((s, i) => (
                        <div
                          key={s.target.object.name}
                          className="plan-block"
                          style={{
                            left: `${((s.from - plan.start) / (plan.end - plan.start)) * 100}%`,
                            width: `${((s.to - s.from) / (plan.end - plan.start)) * 100}%`,
                            background: PLAN_COLORS[i % PLAN_COLORS.length],
                          }}
                          title={s.target.object.name}
                        />
                      ))}
                    </div>

                    <div className="plan-steps">
                      {plan.steps.map((s, i) => (
                        <div key={s.target.object.name} className="plan-step">
                          <span
                            className="plan-dot"
                            style={{ background: PLAN_COLORS[i % PLAN_COLORS.length] }}
                          />

                          <div className="plan-step-body">
                            <strong>
                              {s.target.object.name}
                              {s.target.object.common_name && (
                                <span className="muted"> {s.target.object.common_name}</span>
                              )}
                            </strong>

                            <span className="muted">
                              {`up to ${s.target.maxAltitude.toFixed(0)}\u00b0`}
                            </span>
                          </div>

                          {s.target.fresh && <span className="gap-badge gap-new">New</span>}
                          {!s.target.fresh && s.target.under && (
                            <span className="gap-badge gap-under">Needs time</span>
                          )}

                          <span className="plan-time">
                            {time(new Date(s.from))} {"\u2013"} {time(new Date(s.to))}
                          </span>
                        </div>
                      ))}
                    </div>

                    <button
                      className="close-button plan-save"
                      disabled={plan.steps.every((s) =>
                        plannedTonight.has(normalise(s.target.object.name))
                      )}
                      onClick={async () => {
                        for (const s of plan.steps) {
                          if (plannedTonight.has(normalise(s.target.object.name))) continue;

                          await planTonight(
                            s.target.object.name,
                            `${time(new Date(s.from))} to ${time(new Date(s.to))}`
                          );
                        }
                      }}
                    >
                      Save this plan
                    </button>
                  </>
                )}
              </div>
            )}

            {ranked.map((t, i) => (
              <div
                key={t.object.name}
                className={`event-row ${t.object.name === selectedName ? "event-row-expanded" : ""}`}
                onClick={() =>
                  setSelectedName(t.object.name === selectedName ? null : t.object.name)
                }
              >
                <div className="event-row-date">
                  <strong>{i + 1}</strong>
                </div>

                <div className="event-row-body">
                  <h3>
                    {t.object.name}
                    {t.object.common_name && (
                      <span className="muted"> {t.object.common_name}</span>
                    )}
                  </h3>

                  <p>
                    {t.object.kind} in {t.object.constellation}
                    {t.object.magnitude != null && ` \u00b7 mag ${t.object.magnitude.toFixed(1)}`}
                    {` \u00b7 ${t.object.major_arcmin.toFixed(0)}'`}
                    {t.fresh && <span className="gap-badge gap-new">New target</span>}
                    {!t.fresh && t.under && (
                      <span className="gap-badge gap-under">
                        {t.hours.toFixed(1)}h of {t.goal}h goal
                      </span>
                    )}
                    {!t.fresh && !t.under && (
                      <span className="gap-badge">{t.hours.toFixed(1)}h captured</span>
                    )}
                  </p>

                  <ul className="reason-list">
                    {t.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>

                <div className="event-row-meta">
                  <span className={`target-score ${scoreClass(t.score)}`}>{t.score}</span>

                  {existing.has(t.object.name.toLowerCase()) ? (
                    <span className="muted">In your targets</span>
                  ) : (
                    <button
                      className="close-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        addTarget(t.object.name, t.object.common_name);
                      }}
                    >
                      Add to targets
                    </button>
                  )}

                  {plannedTonight.has(normalise(t.object.name)) ? (
                    <span className="muted">Planned tonight</span>
                  ) : (
                    <button
                      className="close-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        planTonight(t.object.name);
                      }}
                    >
                      Plan tonight
                    </button>
                  )}
                </div>
              </div>
            ))}

            {setup && catalog.length > 0 && ranked.length === 0 && (
              <p className="muted">No targets reach a useful altitude tonight.</p>
            )}
          </div>
        </div>
      )}

      {selectedPlan && (
        <TargetSheet
          title={selectedPlan.object.name}
          subtitle={selectedPlan.object.common_name}
          object={selectedPlan.object}
          fov={fov}
          plan={selectedPlan}
          onClose={() => setSelectedName(null)}
          actions={
            existing.has(selectedPlan.object.name.toLowerCase()) ? (
              <p className="muted">Already in your targets.</p>
            ) : (
              <button
                className="save-button"
                onClick={() =>
                  addTarget(selectedPlan.object.name, selectedPlan.object.common_name)
                }
              >
                Add to targets
              </button>
            )
          }
        />
      )}
    </div>
  );
}
