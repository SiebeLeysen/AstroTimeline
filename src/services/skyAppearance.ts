import { Body, Equator, Horizon, Observer } from "astronomy-engine";
import type { WeatherForecast } from "./planner/plannerService";

export type ThemeMode = "auto" | "light" | "dark";
export interface ObserverLocation {
  lat: number;
  lon: number;
  elevation: number;
}

export type WeatherKind =
  | "sun"
  | "clear"
  | "partly-cloudy"
  | "cloud"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "sleet"
  | "storm"
  | "precipitation"
  | "unknown";

export function weatherCondition(
  code: number | null | undefined,
  cloudCover: number | null | undefined,
  rainProbability: number | null | undefined,
  daylight: boolean,
) {
  const validCode = code != null && Number.isInteger(code) && code >= 0 && code <= 99 ? code : null;
  const codes: Partial<Record<number, { kind: WeatherKind; label: string }>> = {
    0: { kind: daylight ? "sun" : "clear", label: daylight ? "Clear skies" : "Clear night" },
    1: { kind: daylight ? "sun" : "clear", label: daylight ? "Mostly sunny" : "Mostly clear" },
    2: { kind: "partly-cloudy", label: "Partly cloudy" },
    3: { kind: "cloud", label: "Overcast" },
    45: { kind: "fog", label: "Fog" },
    48: { kind: "fog", label: "Freezing fog" },
    51: { kind: "drizzle", label: "Light drizzle" },
    53: { kind: "drizzle", label: "Drizzle" },
    55: { kind: "drizzle", label: "Heavy drizzle" },
    56: { kind: "sleet", label: "Freezing drizzle" },
    57: { kind: "sleet", label: "Heavy freezing drizzle" },
    61: { kind: "rain", label: "Light rain" },
    63: { kind: "rain", label: "Rain" },
    65: { kind: "rain", label: "Heavy rain" },
    66: { kind: "sleet", label: "Freezing rain" },
    67: { kind: "sleet", label: "Heavy freezing rain" },
    71: { kind: "snow", label: "Light snow" },
    73: { kind: "snow", label: "Snow" },
    75: { kind: "snow", label: "Heavy snow" },
    77: { kind: "snow", label: "Snow grains" },
    80: { kind: "rain", label: "Light rain showers" },
    81: { kind: "rain", label: "Rain showers" },
    82: { kind: "rain", label: "Heavy rain showers" },
    85: { kind: "snow", label: "Snow showers" },
    86: { kind: "snow", label: "Heavy snow showers" },
    95: { kind: "storm", label: "Thunderstorm" },
    96: { kind: "storm", label: "Thunderstorm with hail" },
    99: { kind: "storm", label: "Heavy thunderstorm with hail" },
  };

  if (validCode !== null) {
    const condition = codes[validCode];
    if (condition) return condition;
  }

  if (rainProbability != null && Number.isFinite(rainProbability) && rainProbability >= 50) {
    return { kind: "precipitation" as const, label: "Precipitation likely" };
  }

  if (cloudCover != null && Number.isFinite(cloudCover)) {
    if (cloudCover >= 65) return { kind: "cloud" as const, label: "Cloudy" };
    if (cloudCover >= 30) return { kind: "partly-cloudy" as const, label: "Partly cloudy" };
    return { kind: "sun" as const, label: daylight ? "Clear skies" : "Clear night" };
  }

  return { kind: "unknown" as const, label: "Forecast unavailable" };
}

export function observerLocation(latitude: string, longitude: string, elevation: string): ObserverLocation | null {
  if (!latitude.trim() || !longitude.trim()) return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return null;
  const height = Number(elevation);
  return { lat, lon, elevation: Number.isFinite(height) ? height : 0 };
}

export function skyAppearance(now: Date, location: ObserverLocation | null, forecast: WeatherForecast | null) {
  let daylight: boolean;
  let twilight = false;
  let period: string;

  if (location) {
    const observer = new Observer(location.lat, location.lon, location.elevation);
    const sun = Equator(Body.Sun, now, observer, true, true);
    const horizon = Horizon(now, observer, sun.ra, sun.dec, "normal");
    daylight = horizon.altitude >= -0.833;
    twilight = horizon.altitude >= -6 && horizon.altitude <= 6;
    period = twilight ? (horizon.azimuth < 180 ? "Dawn" : "Dusk") : daylight ? "Daylight" : "Night";
  } else {
    const hour = now.getHours();
    daylight = hour >= 7 && hour < 19;
    twilight = hour === 7 || hour === 18;
    period = twilight ? (hour === 7 ? "Dawn" : "Dusk") : daylight ? "Daylight" : "Night";
  }

  const nearest = forecast?.hours.reduce<WeatherForecast["hours"][number] | null>(
    (best, hour) => !best || Math.abs(hour.time * 1000 - now.getTime()) < Math.abs(best.time * 1000 - now.getTime()) ? hour : best,
    null,
  );
  const current = nearest && Math.abs(nearest.time * 1000 - now.getTime()) <= 90 * 60000 ? nearest : null;
  const cloud = current?.cloud_cover;
  const rain = current?.precipitation_probability;
  const currentWeather = current ? weatherCondition(current.weather_code, cloud, rain, daylight) : null;
  const temperature = current?.temperature;
  const wind = current?.wind_speed;
  const kind = currentWeather?.kind ?? "unknown";

  return {
    theme: daylight ? "light" as const : "dark" as const,
    palette:
      kind === "storm" ? "storm"
        : kind === "snow" || kind === "sleet" ? "snow"
          : kind === "rain" || kind === "drizzle" || kind === "precipitation" ? "rain"
            : kind === "cloud" || kind === "fog" ? "cloud"
              : twilight ? "twilight" : daylight ? "day" : "night",
    period,
    condition: currentWeather?.kind === "unknown" ? null : currentWeather?.label ?? null,
    weatherKind: kind,
    cloudCover: cloud != null && Number.isFinite(cloud) ? Math.round(cloud) : null,
    windSpeed: wind != null && Number.isFinite(wind) ? Math.round(wind) : null,
    precipitationProbability: rain != null && Number.isFinite(rain) ? Math.round(rain) : null,
    temperature: temperature != null && Number.isFinite(temperature) ? Math.round(temperature) : null,
    approximate: !location,
  };
}
