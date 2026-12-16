import type { WeatherKind } from "../services/skyAppearance";
import { useAppearance } from "./AppearanceProvider";

export function WeatherGlyph({ kind, className = "" }: { kind: WeatherKind; className?: string }) {
  const cloud = <path className="weather-cloud" d="M17 36h27a11 11 0 0 0 .1-22A16 16 0 0 0 14 19a9 9 0 0 0 3 17Z" />;
  let art;

  if (kind === "sun" || kind === "clear" || kind === "partly-cloudy") {
    if (kind === "clear") {
      art = <g className="weather-stars"><path d="M37 9v8m-4-4h8M17 25v6m-3-3h6" /><path d="M25 14a18 18 0 1 0 24 24 20 20 0 0 1-24-24Z" /></g>;
    } else {
      art = (
        <>
          <circle className="weather-sun-rays" cx="30" cy="24" r="13" />
          <circle className="weather-sun-disc" cx="30" cy="24" r="8" />
          {kind === "partly-cloudy" && cloud}
        </>
      );
    }
  } else if (kind === "unknown") {
    art = <g className="weather-unknown"><circle cx="32" cy="32" r="23" /><text x="32" y="40" textAnchor="middle">?</text></g>;
  } else {
    art = (
      <>
        {kind === "storm" && <path className="weather-lightning" d="m31 31-8 13h8l-3 11 13-16h-9l5-8Z" />}
        {cloud}
        {kind === "rain" && <path className="weather-rain" d="m21 41-3 7m13-7-3 7m13-7-3 7" />}
        {(kind === "precipitation" || kind === "drizzle") && <path className="weather-rain weather-rain-light" d="m23 42-2 4m12-4-2 4m12-4-2 4" />}
        {kind === "snow" && (
          <g className="weather-snow">
            <path d="M20 42v9m-4.5-6.75 9 4.5m0-4.5-9 4.5M35 42v9m-4.5-6.75 9 4.5m0-4.5-9 4.5M48 42v9m-4.5-6.75 9 4.5m0-4.5-9 4.5" />
          </g>
        )}
        {kind === "sleet" && <path className="weather-sleet" d="m21 41-2 6m14-6-2 6m13-6-2 6" />}
        {kind === "fog" && <path className="weather-fog" d="M13 42h35M8 48h30M19 54h29" />}
      </>
    );
  }

  return (
    <svg className={`weather-glyph weather-glyph-${kind} ${className}`} viewBox="0 0 64 64" aria-hidden="true">
      {art}
    </svg>
  );
}

function WindGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h13a3 3 0 1 0-3-3M2 12h17a3 3 0 1 1-3 3M5 16h8" /></svg>;
}

function CloudGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17h12a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 0 0-1 9Z" /></svg>;
}

function RainGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14h10a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9-1 3.5 3.5 0 0 0-1 8Zm1 3-1 3m6-3-1 3m6-3-1 3" /></svg>;
}

function SnowGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14h10a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9-1 3.5 3.5 0 0 0-1 8Zm1 3v4m-2-3 4 2m0-2-4 2m9-3v4m-2-3 4 2m0-2-4 2" /></svg>;
}

export function MoonPhase({ angle, name, illumination }: { angle: number; name: string; illumination: number }) {
  const cosine = Math.cos(angle * Math.PI / 180);
  // The terminator is an ellipse that contracts to a line at each quarter.
  const radius = Math.max(0.001, Math.abs(cosine) * 28);
  const path = `M32 4 A28 28 0 0 1 32 60 A${radius} 28 0 0 ${cosine < 0 ? 1 : 0} 32 4 Z`;
  return (
    <svg className="current-moon" viewBox="0 0 64 64" role="img"
      aria-label={`${name}, ${illumination}% illuminated`}>
      <circle cx="32" cy="32" r="28" fill="#192337" />
      <path d={path} fill="#e8edf5" transform={angle > 180 ? "translate(64 0) scale(-1 1)" : undefined} />
      <circle cx="32" cy="32" r="28" fill="none" stroke="#94a3b8" strokeOpacity=".35" />
    </svg>
  );
}

export function CurrentSky({ compact = false }: { compact?: boolean }) {
  const { now, sky, moon, error, loading, retry } = useAppearance();
  return (
    <section className={`current-sky ${compact ? "current-sky-compact" : ""}`} aria-label="Current sky">
      <div className="current-sky-condition">
        <WeatherGlyph kind={sky.weatherKind} />
        <div className="current-sky-copy">
          <span className="eyebrow">{compact ? "The sky now" : now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span>
          <strong><span className="sky-status-dot" />{sky.period}{sky.condition ? ` / ${sky.condition}` : ""}
            {sky.temperature !== null ? ` / ${sky.temperature}\u00b0C` : ""}</strong>
          {!compact && <small>{sky.approximate
            ? "Device time (07:00\u201319:00) \u00b7 Set your location in Settings"
            : "Forecast at your observing location"}</small>}
        </div>
      </div>
      <div className="current-sky-metrics" aria-label="Weather forecast details">
        {sky.cloudCover !== null && <span title="Forecast cloud cover"><CloudGlyph />Clouds {sky.cloudCover}%</span>}
        {sky.windSpeed !== null && <span title="Forecast wind speed"><WindGlyph />Wind {sky.windSpeed} m/s</span>}
        {sky.precipitationProbability !== null && sky.precipitationProbability > 0 && (
          <span title="Forecast precipitation probability">
            {sky.weatherKind === "snow" ? <SnowGlyph /> : <RainGlyph />}
            Precip {sky.precipitationProbability}%
          </span>
        )}
        {sky.cloudCover === null && sky.windSpeed === null && sky.precipitationProbability === null && (
          <span className="weather-metrics-unavailable">{loading ? "Updating forecast..." : "Weather forecast unavailable"}</span>
        )}
      </div>
      <div className="current-sky-moon">
        <MoonPhase {...moon} />
        <div><strong>{moon.name}</strong><small>{moon.illumination}% illuminated</small></div>
      </div>
      {error && <div className="sky-data-note" role="status">{error} <button onClick={retry} disabled={loading}>{loading ? "Updating..." : "Retry"}</button></div>}
      {!error && loading && !compact && <small className="sky-data-note">Updating local sky...</small>}
    </section>
  );
}
