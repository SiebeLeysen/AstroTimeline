import * as Astronomy from "astronomy-engine";

import { moonStatus } from "../components/timeline/moon";
import type { WeatherForecast, WeatherHour } from "./planner/plannerService";

export interface NightConditions {
  moonName: string;
  moonIllumination: number;
  // Astronomical darkness (Sun 18 degrees below the horizon), when it happens that night.
  darkStart: Date | null;
  darkEnd: Date | null;
  moonRise: Date | null;
  moonSet: Date | null;
}

const noonOf = (night: string) => {
  const [y, m, d] = night.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
};

// Offline: Moon phase at midnight and, with a location, darkness and moonrise/set between noon and noon.
export function nightConditions(night: string, latitude?: number | null, longitude?: number | null): NightConditions {
  const noon = noonOf(night);
  const midnight = new Date(noon.getTime() + 12 * 3600 * 1000);
  const moon = moonStatus(midnight);
  const base = { moonName: moon.name, moonIllumination: moon.illumination, darkStart: null, darkEnd: null, moonRise: null, moonSet: null };

  if (latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return base;

  const observer = new Astronomy.Observer(latitude, longitude, 0);
  const search = (body: Astronomy.Body, direction: 1 | -1, altitude?: number) => {
    try {
      const found = altitude === undefined
        ? Astronomy.SearchRiseSet(body, observer, direction, noon, 1)
        : Astronomy.SearchAltitude(body, observer, direction, noon, 1, altitude);

      return found?.date ?? null;
    } catch {
      return null;
    }
  };

  return {
    ...base,
    darkStart: search(Astronomy.Body.Sun, -1, -18),
    darkEnd: search(Astronomy.Body.Sun, +1, -18),
    moonRise: search(Astronomy.Body.Moon, +1),
    moonSet: search(Astronomy.Body.Moon, -1),
  };
}

// The weather hours from evening to morning of a night (18:00 to 07:00 at the place).
export function nightHours(forecast: WeatherForecast, night: string): WeatherHour[] {
  const noon = noonOf(night).getTime() / 1000;

  return forecast.hours.filter((h) => h.time >= noon + 6 * 3600 && h.time <= noon + 19 * 3600);
}

export function summarizeWeather(hours: WeatherHour[]) {
  const values = (pick: (h: WeatherHour) => number | null) =>
    hours.map(pick).filter((v): v is number => v != null && Number.isFinite(v));
  const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

  const clouds = values((h) => h.cloud_cover);
  const temps = values((h) => h.temperature);

  return {
    cloudMean: mean(clouds),
    clearHours: clouds.filter((c) => c <= 20).length,
    tempMin: temps.length ? Math.min(...temps) : null,
    tempMax: temps.length ? Math.max(...temps) : null,
    humidityMean: mean(values((h) => h.humidity)),
    windMax: (() => {
      const w = values((h) => h.wind_speed);
      return w.length ? Math.max(...w) : null;
    })(),
  };
}
