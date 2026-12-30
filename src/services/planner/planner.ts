import * as Astronomy from "astronomy-engine";

import {
  CatalogObject,
  WeatherForecast,
  WeatherHour,
} from "./plannerService";
import { SOLAR_KINDS, SOLAR_NAMES } from "./solarSystem";

const STEP_MS = 30 * 60 * 1000;
const RAD = Math.PI / 180;

export type Darkness = "astronomical" | "nautical" | "civil" | "night";

export interface Sample {
  date: Date;
  sunAltitude: number;
}

export interface NightWindow {
  start: Date;
  end: Date;
  darkness: Darkness;
  // Samples taken during the darkest part of the night.
  samples: Sample[];
}

export interface SkyFactor {
  key: string;
  label: string;
  score: number;
  weight: number;
  detail: string;
}

export interface HourScore {
  date: Date;
  score: number;
  dark?: boolean;
}

export interface SkyReport {
  score: number;
  label: string;
  factors: SkyFactor[];
  hours: HourScore[];
  hourly: HourScore[];
  bestWindow: { start: Date; end: Date; score: number } | null;
  moonIllumination: number;
  notes: string[];
}

export interface Fov {
  widthArcmin: number;
  heightArcmin: number;
}

export interface PlanTarget {
  object: CatalogObject;
  score: number;
  maxAltitude: number;
  bestTime: Date;
  hoursHigh: number;
  fillPercent: number;
  framing: string;
  moonSeparation: number;
  reasons: string[];
}

const clamp = (value: number, min = 0, max = 100) =>
  Math.min(max, Math.max(min, value));

export function makeObserver(lat: number, lon: number, elevation: number) {
  return new Astronomy.Observer(lat, lon, elevation);
}

function sunAltitude(date: Date, observer: Astronomy.Observer) {
  const eq = Astronomy.Equator(Astronomy.Body.Sun, date, observer, true, true);

  return Astronomy.Horizon(date, observer, eq.ra, eq.dec, "normal").altitude;
}

export function getNightWindow(
  observer: Astronomy.Observer,
  now = new Date()
): NightWindow {
  let start = now;

  // During the day, tonight starts at sunset; after dark it starts now.
  if (sunAltitude(now, observer) > -0.833) {
    const sunset = Astronomy.SearchRiseSet(Astronomy.Body.Sun, observer, -1, now, 2);

    start = sunset ? sunset.date : now;
  }

  const sunrise = Astronomy.SearchRiseSet(Astronomy.Body.Sun, observer, +1, start, 2);
  const end = sunrise ? sunrise.date : new Date(start.getTime() + 12 * 3600 * 1000);

  const all: Sample[] = [];

  for (let t = start.getTime(); t <= end.getTime(); t += STEP_MS) {
    const date = new Date(t);

    all.push({ date, sunAltitude: sunAltitude(date, observer) });
  }

  const levels: [number, Darkness][] = [
    [-18, "astronomical"],
    [-12, "nautical"],
    [-6, "civil"],
    [-0.833, "night"],
  ];

  for (const [threshold, darkness] of levels) {
    const samples = all.filter((s) => s.sunAltitude < threshold);

    if (samples.length >= 2) {
      return { start, end, darkness, samples };
    }
  }

  return { start, end, darkness: "night", samples: [] };
}

interface MoonState {
  altitude: number;
  illumination: number;
  // J2000 coordinates, for separation from catalogue objects.
  ra: number;
  dec: number;
}

function moonAt(date: Date, observer: Astronomy.Observer): MoonState {
  const ofDate = Astronomy.Equator(Astronomy.Body.Moon, date, observer, true, true);
  const j2000 = Astronomy.Equator(Astronomy.Body.Moon, date, observer, false, true);

  return {
    altitude: Astronomy.Horizon(date, observer, ofDate.ra, ofDate.dec, "normal").altitude,
    illumination: Astronomy.Illumination(Astronomy.Body.Moon, date).phase_fraction,
    ra: j2000.ra,
    dec: j2000.dec,
  };
}

function nearestHour(forecast: WeatherForecast, date: Date): WeatherHour {
  const target = date.getTime() / 1000;

  return forecast.hours.reduce((best, h) =>
    Math.abs(h.time - target) < Math.abs(best.time - target) ? h : best
  );
}

const avg = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

export function skyLabel(score: number) {
  if (score >= 80) return "Excellent";
  if (score >= 60) return "Good";
  if (score >= 40) return "Fair";
  if (score >= 20) return "Poor";

  return "Not worth it";
}

const WEIGHTS = { cloud: 45, moon: 25, humidity: 15, wind: 10, dew: 5 };

export function buildSkyReport(
  forecast: WeatherForecast,
  window: NightWindow,
  observer: Astronomy.Observer,
  now = new Date()
): SkyReport {
  const notes: string[] = [];

  if (window.samples.length === 0) {
    return {
      score: 0,
      label: "No dark sky tonight",
      factors: [],
      hours: [],
      hourly: [],
      bestWindow: null,
      moonIllumination: 0,
      notes: ["The Sun does not set far enough below the horizon here tonight."],
    };
  }

  if (window.darkness !== "astronomical") {
    notes.push(
      `The sky never reaches astronomical darkness tonight (${window.darkness} twilight at best).`
    );
  }

  const rowFor = (date: Date) => {
    const w = nearestHour(forecast, date);
    const moon = moonAt(date, observer);

    const cloudEffective =
      0.7 * (w.cloud_cover ?? 50) + 0.3 * (w.cloud_low ?? w.cloud_cover ?? 50);

    const moonImpact =
      moon.altitude > 0 ? moon.illumination * clamp(moon.altitude / 25, 0, 1) : 0;

    const spread =
      w.temperature != null && w.dew_point != null ? w.temperature - w.dew_point : 4;

    return {
      date,
      cloudEffective,
      cloudScore: 100 - cloudEffective,
      moonScore: 100 * (1 - moonImpact),
      humidity: w.humidity ?? 70,
      humidityScore: clamp(100 - Math.max(0, (w.humidity ?? 70) - 60) * 2.5),
      wind: w.wind_speed ?? 3,
      windScore: clamp(100 - Math.max(0, (w.wind_speed ?? 3) - 2) * 12),
      spread,
      dewScore: clamp((spread / 6) * 100),
      moonUp: moon.altitude > 0,
      moonIllumination: moon.illumination,
      precipitation: w.precipitation_probability ?? 0,
    };
  };

  const rows = window.samples.map((s) => rowFor(s.date));

  const weighted = (r: (typeof rows)[number]) =>
    (r.cloudScore * WEIGHTS.cloud +
      r.moonScore * WEIGHTS.moon +
      r.humidityScore * WEIGHTS.humidity +
      r.windScore * WEIGHTS.wind +
      r.dewScore * WEIGHTS.dew) /
    100;

  const hours: HourScore[] = rows.map((r) => ({ date: r.date, score: Math.round(weighted(r)) }));

  // Hour by hour from the current hour to sunrise, daylight included.
  const firstDark = window.samples[0].date.getTime();
  const lastDark = window.samples[window.samples.length - 1].date.getTime();

  const hourly: HourScore[] = [];
  const startHour = new Date(now);

  startHour.setMinutes(0, 0, 0);

  for (
    let t = startHour.getTime();
    t <= window.end.getTime() && hourly.length < 30;
    t += 3600000
  ) {
    hourly.push({
      date: new Date(t),
      score: Math.round(weighted(rowFor(new Date(t)))),
      dark: t >= firstDark - STEP_MS && t <= lastDark + STEP_MS,
    });
  }

  const cloudAvg = avg(rows.map((r) => r.cloudEffective));
  const precipAvg = avg(rows.map((r) => r.precipitation));

  let score = avg(rows.map(weighted));

  // Cloud and rain make imaging impossible whatever else is good.
  if (cloudAvg >= 85) score = Math.min(score, 25);
  else if (cloudAvg >= 60) score = Math.min(score, 50);

  if (precipAvg >= 50) score = Math.min(score, 30);

  score = Math.round(score);

  const moonHours = (rows.filter((r) => r.moonUp).length * STEP_MS) / 3600000;
  const illumination = avg(rows.map((r) => r.moonIllumination));

  const factors: SkyFactor[] = [
    {
      key: "cloud",
      label: "Clouds",
      weight: WEIGHTS.cloud,
      score: Math.round(avg(rows.map((r) => r.cloudScore))),
      detail: `${Math.round(cloudAvg)}% effective cloud cover`,
    },
    {
      key: "moon",
      label: "Moon",
      weight: WEIGHTS.moon,
      score: Math.round(avg(rows.map((r) => r.moonScore))),
      detail:
        moonHours === 0
          ? `${Math.round(illumination * 100)}% lit, below the horizon`
          : `${Math.round(illumination * 100)}% lit, up for ${moonHours.toFixed(1)} h of the dark hours`,
    },
    {
      key: "humidity",
      label: "Humidity",
      weight: WEIGHTS.humidity,
      score: Math.round(avg(rows.map((r) => r.humidityScore))),
      detail: `${Math.round(avg(rows.map((r) => r.humidity)))}% relative humidity`,
    },
    {
      key: "wind",
      label: "Wind",
      weight: WEIGHTS.wind,
      score: Math.round(avg(rows.map((r) => r.windScore))),
      detail: `${avg(rows.map((r) => r.wind)).toFixed(1)} m/s average`,
    },
    {
      key: "dew",
      label: "Dew risk",
      weight: WEIGHTS.dew,
      score: Math.round(avg(rows.map((r) => r.dewScore))),
      detail: `${avg(rows.map((r) => r.spread)).toFixed(1)}\u00b0C above the dew point`,
    },
  ];

  if (precipAvg >= 30) notes.push(`${Math.round(precipAvg)}% average chance of precipitation.`);

  if (avg(rows.map((r) => r.spread)) < 2) notes.push("Dew is likely. Use a dew heater.");

  // Best stretch of up to three hours.
  const span = Math.min(rows.length, 6);
  let bestWindow: SkyReport["bestWindow"] = null;

  for (let i = 0; i + span <= hours.length; i++) {
    const windowScore = avg(hours.slice(i, i + span).map((h) => h.score));

    if (!bestWindow || windowScore > bestWindow.score) {
      bestWindow = {
        start: hours[i].date,
        end: new Date(hours[i + span - 1].date.getTime() + STEP_MS),
        score: Math.round(windowScore),
      };
    }
  }

  return {
    score,
    label: skyLabel(score),
    factors,
    hours,
    hourly,
    bestWindow,
    moonIllumination: illumination,
    notes,
  };
}

function separationDegrees(ra1Hours: number, dec1: number, ra2Hours: number, dec2: number) {
  const d1 = dec1 * RAD;
  const d2 = dec2 * RAD;
  const dRa = (ra1Hours - ra2Hours) * 15 * RAD;

  const cos = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(dRa);

  return Math.acos(clamp(cos, -1, 1)) / RAD;
}

function framingScore(ratio: number) {
  if (ratio < 0.03) return 0;
  if (ratio < 0.25) return ((ratio - 0.03) / 0.22) * 100;
  if (ratio <= 0.85) return 100;
  if (ratio <= 1) return 100 - ((ratio - 0.85) / 0.15) * 20;

  return clamp(80 - (ratio - 1) * 100);
}

// How much of a planet's detail the setup can show, 0 to 1. A planet is never large in the frame,
// so full marks need only 3% of the long side: about Jupiter at 2000 mm on a small sensor.
const PLANET_FULL_RATIO = 0.03;
const planetFit = (ratio: number) => clamp(ratio / PLANET_FULL_RATIO, 0, 1);

function framingLabel(ratio: number) {
  if (ratio < 0.1) return "Very small in frame";
  if (ratio < 0.25) return "Small in frame";
  if (ratio <= 0.85) return "Good fit";
  if (ratio <= 1) return "Tight fit";

  return "Too large, needs a mosaic";
}

export function rankTargets(
  catalog: CatalogObject[],
  observer: Astronomy.Observer,
  window: NightWindow,
  fov: Fov
): PlanTarget[] {
  if (window.samples.length === 0) return [];

  const latitude = observer.latitude;
  const moons = window.samples.map((s) => moonAt(s.date, observer));
  const fovLong = Math.max(fov.widthArcmin, fov.heightArcmin);

  const results: PlanTarget[] = [];

  for (const object of catalog) {
    // Quick reject: it can never climb high enough from here.
    if (90 - Math.abs(latitude - object.dec_degrees) < 25) continue;

    let maxAltitude = -90;
    let bestIndex = 0;
    let highSamples = 0;

    window.samples.forEach((s, i) => {
      const altitude = Astronomy.Horizon(
        s.date,
        observer,
        object.ra_hours,
        object.dec_degrees,
        "normal"
      ).altitude;

      if (altitude > maxAltitude) {
        maxAltitude = altitude;
        bestIndex = i;
      }

      if (altitude >= 30) highSamples++;
    });

    if (maxAltitude < 25) continue;

    const hoursHigh = (highSamples * STEP_MS) / 3600000;

    const altitudeScore =
      0.6 * clamp((hoursHigh / 5) * 100) + 0.4 * clamp(((maxAltitude - 30) / 45) * 100);

    const ratio = object.major_arcmin / fovLong;
    const solar = SOLAR_KINDS.includes(object.kind) && SOLAR_NAMES.has(object.name);
    const planet = solar && object.kind === "Planet";
    const fit = planet ? planetFit(ratio) : 1;
    const frameScore = planet ? 100 * fit : framingScore(ratio);

    const minor = object.minor_arcmin || object.major_arcmin;

    // Rough surface brightness in mag per square arcminute; lower is brighter.
    const surfaceBrightness =
      object.magnitude != null
        ? object.magnitude + 2.5 * Math.log10(object.major_arcmin * minor)
        : null;

    const brightnessScore = solar
      ? 100
      : surfaceBrightness != null
        ? clamp(((15.5 - surfaceBrightness) / 4) * 100)
        : 40;

    const moon = moons[bestIndex];

    const separation = separationDegrees(
      object.ra_hours,
      object.dec_degrees,
      moon.ra,
      moon.dec
    );

    const moonPenalty =
      moon.altitude > 0 && object.name !== "Moon"
        ? moon.illumination *
          clamp(moon.altitude / 20, 0, 1) *
          Math.max(0, 1 - separation / 90)
        : 0;

    const moonScore = 100 * (1 - moonPenalty);

    // Planets are always bright and shrug off moonlight, so without this they would top the list
    // on setups that show them as a dot.
    const score = Math.round(
      (0.35 * altitudeScore + 0.3 * frameScore + 0.2 * brightnessScore + 0.15 * moonScore) *
        (0.3 + 0.7 * fit)
    );

    const bestTime = window.samples[bestIndex].date;

    const reasons = [
      `Peaks at ${Math.round(maxAltitude)}\u00b0 around ${bestTime.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`,
      `Above 30\u00b0 for ${hoursHigh.toFixed(1)} h`,
      `${planet ? "Planet, best with a long focal length or barlow" : framingLabel(ratio)} (${Math.round(ratio * 100)}% of the long side)`,
    ];

    reasons.push(
      moon.altitude > 0
        ? `Moon ${Math.round(separation)}\u00b0 away`
        : "Moon is down at the best time"
    );

    results.push({
      object,
      score,
      maxAltitude: Math.round(maxAltitude),
      bestTime,
      hoursHigh,
      fillPercent: Math.round(ratio * 100),
      framing: framingLabel(ratio),
      moonSeparation: Math.round(separation),
      reasons,
    });
  }

  return results.sort((a, b) => b.score - a.score);
}
