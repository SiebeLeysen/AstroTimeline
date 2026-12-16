import { Term } from "../Term";
import { useEffect, useMemo, useState } from "react";

import { Dropdown } from "../Dropdown";
import { ConfirmDialog } from "../ConfirmDialog";
import { notify } from "../toast";
import { GearPicker } from "../gear/GearPicker";
import { Gear } from "../../services/gearService";
import {
  calibrationCounts,
  deleteSession,
  fetchSessionWeather,
  listSubs,
  openSession,
  SessionUpdate,
  StoredSession,
  Sub,
  subsByFilter,
  updateSession,
} from "../../services/sessionService";
import { nightConditions, nightHours, summarizeWeather } from "../../services/nightConditions";
import type { WeatherForecast } from "../../services/planner/plannerService";
import { Photo } from "../../types/photo";
import { formatDuration } from "../../utils/format";

interface Props {
  night: string;
  stored: StoredSession | null;
  // Photos taken that night.
  photos: Photo[];
  // Every photo, for choosing the final image (often processed on a later day).
  allPhotos: Photo[];
  gear: Gear[];
  images: Record<string, string>;
  home: { latitude: number; longitude: number } | null;
  onBack: () => void;
  onChanged: () => Promise<unknown>;
  onOpenPhoto: (photo: Photo) => void;
}

/** Only mention a moonrise or moonset that happens during the night itself. */
function moonTimes(c: { moonRise: Date | null; moonSet: Date | null; darkStart: Date | null; darkEnd: Date | null }): string {
  const parts: string[] = [];
  if (c.moonRise) parts.push(`rises ${time(c.moonRise)}${c.darkEnd && c.moonRise > c.darkEnd ? ", after darkness" : ""}`);
  if (c.moonSet) parts.push(`sets ${time(c.moonSet)}${c.darkStart && c.moonSet < c.darkStart ? ", before darkness" : ""}`);
  if (parts.length === 0) return "No moonrise or moonset during the night.";
  const text = `Moon ${parts.join("; ")}.`;
  return text;
}

const time = (d: Date | null) => (d ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "—");
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const SEEING = ["Not noted", "Very poor", "Poor", "Average", "Good", "Excellent"];

function emptyUpdate(stored: StoredSession | null): SessionUpdate {
  return {
    location_name: stored?.location_name ?? "",
    latitude: stored?.latitude ?? null,
    longitude: stored?.longitude ?? null,
    notes: stored?.notes ?? "",
    seeing: stored?.seeing ?? 0,
    rating: stored?.rating ?? 0,
    final_photo_id: stored?.final_photo_id ?? null,
    gear_ids: stored?.gear_ids ?? [],
  };
}

// One night: what was shot per filter, the conditions, the gear, and the image it led to.
export function SessionDetail(props: Props) {
  const { night, stored, gear, images } = props;
  const [subs, setSubs] = useState<Sub[]>([]);
  const [draft, setDraft] = useState<SessionUpdate>(() => emptyUpdate(stored));
  const [weather, setWeather] = useState<WeatherForecast | null>(() => {
    try {
      return stored?.weather ? (JSON.parse(stored.weather) as WeatherForecast) : null;
    } catch {
      return null;
    }
  });
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [showSubs, setShowSubs] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => setDraft(emptyUpdate(stored)), [stored?.id]);

  useEffect(() => {
    if (!stored) {
      setSubs([]);
      return;
    }

    listSubs(stored.id).then(setSubs).catch((e) => notify(String(e), "error"));
  }, [stored?.id, stored?.sub_count]);

  const location = draft.latitude != null && draft.longitude != null
    ? { latitude: draft.latitude, longitude: draft.longitude }
    : props.home;

  const conditions = useMemo(
    () => nightConditions(night, location?.latitude, location?.longitude),
    [night, location?.latitude, location?.longitude],
  );

  const gearById = useMemo(() => new Map(gear.map((g) => [g.id, g])), [gear]);
  const filterName = (s: Sub) => (s.filter_id && gearById.get(s.filter_id)?.name) || s.filter_name || "No filter";
  const filters = useMemo(() => subsByFilter(subs, filterName), [subs, gearById]);
  const calibration = calibrationCounts(subs);
  const lightSeconds = filters.reduce((sum, f) => sum + f.seconds, 0);
  const targets = [...new Set(subs.filter((s) => s.frame_type === "light").map((s) => s.object_name).filter(Boolean))];
  // Gear named in the subs' headers is linked by them; the rest is chosen by hand.
  const headerGear = new Set(subs.flatMap((s) => [s.filter_id, s.telescope_id, s.camera_id]).filter((id): id is string => !!id));
  const temps = subs.map((s) => s.sensor_temp_c).filter((t): t is number => t != null);

  const finalPhoto = props.allPhotos.find((p) => p.id === draft.final_photo_id);
  const night0 = new Date(`${night}T12:00:00`);

  async function save(patch: Partial<SessionUpdate>) {
    const next = { ...draft, ...patch };

    setDraft(next);

    try {
      const session = stored ?? (await openSession(night));

      await updateSession(session.id, next);
      await props.onChanged();
    } catch (e) {
      notify(`Could not save the session: ${e}`, "error");
    }
  }

  async function loadWeather() {
    if (!location) {
      notify("Set your location in Settings, or this session's coordinates, to see its weather", "error");
      return;
    }

    setWeatherBusy(true);

    try {
      const session = stored ?? (await openSession(night));

      setWeather(await fetchSessionWeather(session.id, location.latitude, location.longitude));
      if (!stored) await props.onChanged();
    } catch (e) {
      notify(`Could not load the weather: ${e}`, "error");
    } finally {
      setWeatherBusy(false);
    }
  }

  async function removeRecord() {
    if (!stored) return;

    await deleteSession(stored.id);
    setConfirmDelete(false);
    await props.onChanged();
    props.onBack();
  }

  const hours = weather ? nightHours(weather, night) : [];
  const summary = summarizeWeather(hours);

  return (
    <div className="session-detail">
      <div className="session-detail-top">
        <button className="close-button" onClick={props.onBack}>{"←"} All sessions</button>
        {stored && (
          <button className="danger-button" onClick={() => setConfirmDelete(true)}>Forget this session</button>
        )}
      </div>

      <header className="session-detail-header">
        <div className="session-date session-date-large">
          <strong>{night0.getDate()}</strong>
          <span>{night0.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>
        </div>
        <div>
          <h2>{night0.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h2>
          <p className="muted">
            {[...new Set([...targets, ...props.photos.map((p) => p.target_name).filter(Boolean)])].join(", ") || "No target recorded"}
          </p>
        </div>
        <div className="rating" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              className={`rate-star ${draft.rating >= n ? "rate-star-on" : ""}`}
              onClick={() => save({ rating: draft.rating === n ? 0 : n })}
              aria-label={`Rate ${n}`}
            >
              {"★"}
            </button>
          ))}
        </div>
      </header>

      <div className="stat-grid session-detail-stats">
        <div className="stat-card"><span><Term of="light">Light frames</Term></span><strong>{subs.filter((s) => s.frame_type === "light").length}</strong></div>
        <div className="stat-card"><span><Term of="integration">Integration</Term></span><strong>{lightSeconds > 0 ? formatDuration(lightSeconds) : "—"}</strong></div>
        <div className="stat-card"><span>Moon</span><strong>{conditions.moonIllumination}%</strong><small>{conditions.moonName}</small></div>
        <div className="stat-card">
          <span>Darkness</span>
          <strong>{conditions.darkStart && conditions.darkEnd ? `${time(conditions.darkStart)}–${time(conditions.darkEnd)}` : "—"}</strong>
          {!location && <small>Needs a location</small>}
        </div>
      </div>

      <div className="session-detail-grid">
        <section className="session-panel">
          <h3><Term of="sub">Subs</Term> per filter</h3>
          {filters.length === 0 ? (
            <p className="muted">
              No subframes imported for this night. Use Import subs to read the headers of its FITS or XISF files.
            </p>
          ) : (
            <table className="filter-table">
              <thead>
                <tr><th>Filter</th><th>Frames</th><th>Exposure</th><th>Total</th><th aria-label="Share" /></tr>
              </thead>
              <tbody>
                {filters.map((f) => (
                  <tr key={f.filter}>
                    <td>{f.filter}</td>
                    <td>{f.frames}</td>
                    <td>{[...f.exposures].sort((a, b) => a - b).map((e) => `${e}s`).join(", ")}</td>
                    <td>{formatDuration(f.seconds)}</td>
                    <td className="filter-share">
                      <div className="goal-bar goal-bar-inline">
                        <div className="goal-fill" style={{ width: `${lightSeconds ? (f.seconds / lightSeconds) * 100 : 0}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {calibration.length > 0 && (
            <p className="muted">Calibration: {calibration.map(([kind, n]) => `${n} ${kind}${n === 1 ? "" : "s"}`).join(", ")}</p>
          )}
          {temps.length > 0 && (
            <p className="muted">Sensor {Math.min(...temps).toFixed(1)} to {Math.max(...temps).toFixed(1)} {"°C"}</p>
          )}

          {subs.length > 0 && (
            <button className="close-button" onClick={() => setShowSubs((v) => !v)}>
              {showSubs ? "Hide" : "Show"} all {subs.length} files
            </button>
          )}

          {showSubs && (
            <div className="sub-list">
              <table className="filter-table">
                <thead>
                  <tr><th>File</th><th>Type</th><th>Time</th><th>Exp.</th><th>Filter</th><th>Gain</th><th>Temp</th></tr>
                </thead>
                <tbody>
                  {subs.map((s) => (
                    <tr key={s.id} title={s.file_path}>
                      <td className="sub-file">{fileName(s.file_path)}</td>
                      <td>{s.frame_type}</td>
                      <td>{s.captured_at ? time(new Date(s.captured_at)) : "—"}</td>
                      <td>{s.exposure_seconds != null ? `${s.exposure_seconds}s` : "—"}</td>
                      <td>{filterName(s)}</td>
                      <td>{s.gain ?? "—"}</td>
                      <td>{s.sensor_temp_c != null ? `${s.sensor_temp_c}°` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="session-panel">
          <h3>Moon and weather</h3>
          <p>
            {conditions.moonName}, {conditions.moonIllumination}% lit.
            {location && ` ${moonTimes(conditions)}`}
          </p>

          {weather ? (
            hours.length > 0 ? (
              <>
                <p>
                  {summary.cloudMean != null && `${Math.round(summary.cloudMean)}% cloud on average, ${summary.clearHours} clear hour${summary.clearHours === 1 ? "" : "s"}. `}
                  {summary.tempMin != null && `${summary.tempMin.toFixed(0)} to ${summary.tempMax!.toFixed(0)} °C. `}
                  {summary.windMax != null && `Wind up to ${summary.windMax.toFixed(0)} m/s.`}
                </p>
                <div className="cloud-strip" aria-label="Cloud cover per hour">
                  {hours.map((h) => (
                    <div
                      key={h.time}
                      className="cloud-hour"
                      title={`${new Date(h.time * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}: ${h.cloud_cover ?? "?"}% cloud`}
                    >
                      <div className="cloud-fill" style={{ height: `${h.cloud_cover ?? 0}%` }} />
                      <span>{new Date(h.time * 1000).getHours()}</span>
                    </div>
                  ))}
                </div>
                <p className="muted">From Open-Meteo, for {location ? `${location.latitude.toFixed(2)}, ${location.longitude.toFixed(2)}` : "this place"}.</p>
              </>
            ) : (
              <p className="muted">No weather recorded for that night.</p>
            )
          ) : (
            <button className="close-button" onClick={loadWeather} disabled={weatherBusy}>
              {weatherBusy ? "Loading weather..." : "Load the night's weather"}
            </button>
          )}

          <label>Seeing</label>
          <Dropdown
            value={String(draft.seeing)}
            onChange={(v) => save({ seeing: Number(v) })}
            options={SEEING.map((label, i) => ({ value: String(i), label }))}
          />

          <label>Location</label>
          <input
            className="metadata-input"
            value={draft.location_name}
            placeholder="e.g. Backyard, Bortle 4"
            onChange={(e) => setDraft({ ...draft, location_name: e.target.value })}
            onBlur={(e) => e.target.value !== (stored?.location_name ?? "") && save({ location_name: e.target.value })}
          />
          <div className="metadata-row">
            {(["latitude", "longitude"] as const).map((key) => (
              <div key={key}>
                <label>{key === "latitude" ? "Latitude" : "Longitude"}</label>
                <input
                  type="number"
                  step="any"
                  className="metadata-input"
                  placeholder={props.home ? String(props.home[key]) : ""}
                  defaultValue={draft[key] ?? ""}
                  key={`${stored?.id}-${key}`}
                  onBlur={(e) => {
                    const value = e.target.value.trim() === "" ? null : Number(e.target.value);

                    if (value !== draft[key]) save({ [key]: value });
                  }}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="session-panel">
          <h3>Gear</h3>
          <GearPicker
            gear={gear}
            selected={[...new Set([...draft.gear_ids, ...headerGear])]}
            locked={headerGear}
            onChange={(ids) => save({ gear_ids: ids.filter((id) => !headerGear.has(id)) })}
          />
          {headerGear.size > 0 && <p className="muted">Gear named in the file headers is linked automatically.</p>}

          <label>Notes</label>
          <textarea
            className="metadata-textarea"
            placeholder="Guiding, focus, problems, what to try next time..."
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            onBlur={(e) => e.target.value !== (stored?.notes ?? "") && save({ notes: e.target.value })}
          />
        </section>

        <section className="session-panel">
          <h3>Final image</h3>
          {finalPhoto && images[finalPhoto.id] && (
            <img
              className="session-final-image clickable-image"
              src={images[finalPhoto.id]}
              alt={finalPhoto.target_name ?? "Final image"}
              onClick={() => props.onOpenPhoto(finalPhoto)}
            />
          )}
          <Dropdown
            searchable
            value={draft.final_photo_id ?? ""}
            placeholder="Choose the image this night led to..."
            onChange={(id) => save({ final_photo_id: id || null })}
            options={[
              { value: "", label: "None" },
              ...[...props.allPhotos]
                .sort((a, b) => (b.capture_date ?? "").localeCompare(a.capture_date ?? ""))
                .map((p) => ({
                  value: p.id,
                  label: p.target_name || fileName(p.file_path),
                  sub: [p.stage, p.capture_date?.split("T")[0]].filter(Boolean).join(" · "),
                })),
            ]}
          />

          {props.photos.length > 0 && (
            <>
              <label>Photos from this night</label>
              <div className="group-strip">
                {props.photos.map((p) => (
                  <button key={p.id} className="group-thumb" onClick={() => props.onOpenPhoto(p)} title={p.target_name}>
                    {images[p.id] && <img src={images[p.id]} alt="" />}
                    <span>{p.target_name ?? fileName(p.file_path)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {confirmDelete && stored && (
        <ConfirmDialog
          title="Forget this session?"
          message={`Its notes, ratings and the records of ${stored.sub_count} subs are removed from AstroTimeline. The files on disk and your photos are not touched.`}
          confirmLabel="Forget"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={removeRecord}
        />
      )}
    </div>
  );
}
