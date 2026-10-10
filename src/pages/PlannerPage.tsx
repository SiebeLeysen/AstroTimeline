import { useEffect, useMemo, useState } from "react";

import { getSettings } from "../services/astronomy/eventService";
import { SetupPicker } from "../components/SetupPicker";
import { TargetSheet } from "../components/TargetSheet";
import { createTarget, getTargets, Target } from "../services/targetService";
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

  const ranked = useMemo(
    () =>
      observer && night && fov && catalog.length > 0
        ? rankTargets(catalog, observer, night, fov).slice(0, 15)
        : [],
    [observer, night, fov, catalog]
  );

  async function addTarget(name: string, description: string) {
    try {
      const created = await createTarget(name, description);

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
