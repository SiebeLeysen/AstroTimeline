import { invoke } from "@tauri-apps/api/core";
import { solarSystemObjects } from "./solarSystem";

export interface CatalogObject {
  name: string;
  common_name: string;
  designations: string[];
  kind: string;
  constellation: string;
  ra_hours: number;
  dec_degrees: number;
  major_arcmin: number;
  minor_arcmin: number;
  magnitude: number | null;
}

export interface WeatherHour {
  // Unix seconds.
  time: number;
  cloud_cover: number | null;
  cloud_low: number | null;
  cloud_mid: number | null;
  cloud_high: number | null;
  humidity: number | null;
  wind_speed: number | null;
  weather_code: number | null;
  temperature: number | null;
  dew_point: number | null;
  visibility: number | null;
  precipitation_probability: number | null;
}

export interface WeatherForecast {
  timezone: string;
  hours: WeatherHour[];
}

export interface Setup {
  id: string;
  name: string;
  focal_length_mm: number;
  aperture_mm: number;
  camera_name: string;
  sensor_width_mm: number;
  sensor_height_mm: number;
}

export type SetupInput = Omit<Setup, "id">;

let pendingDeepSkyCatalog: Promise<CatalogObject[]> | null = null;
let pendingCatalogRefresh: Promise<CatalogObject[]> | null = null;

export function getDeepSkyCatalog() {
  if (!pendingDeepSkyCatalog) {
    pendingDeepSkyCatalog = invoke<CatalogObject[]>("get_catalog")
      .finally(() => { pendingDeepSkyCatalog = null; });
  }

  return pendingDeepSkyCatalog;
}

export function refreshDeepSkyCatalog() {
  if (!pendingCatalogRefresh) {
    pendingCatalogRefresh = invoke<CatalogObject[]>("refresh_catalog")
      .finally(() => { pendingCatalogRefresh = null; });
  }

  return pendingCatalogRefresh;
}

export async function getCatalog() {
  const deepSky = await getDeepSkyCatalog();

  return [...deepSky, ...solarSystemObjects()];
}

export function fetchWeather(latitude: number, longitude: number) {
  return invoke<WeatherForecast>("fetch_weather", { latitude, longitude });
}

export function getSetups() {
  return invoke<Setup[]>("get_setups");
}

export function createSetup(input: SetupInput) {
  return invoke<Setup>("create_setup", {
    name: input.name,
    focalLengthMm: input.focal_length_mm,
    apertureMm: input.aperture_mm,
    cameraName: input.camera_name,
    sensorWidthMm: input.sensor_width_mm,
    sensorHeightMm: input.sensor_height_mm,
  });
}

export function updateSetup(id: string, input: SetupInput) {
  return invoke("update_setup", {
    id,
    name: input.name,
    focalLengthMm: input.focal_length_mm,
    apertureMm: input.aperture_mm,
    cameraName: input.camera_name,
    sensorWidthMm: input.sensor_width_mm,
    sensorHeightMm: input.sensor_height_mm,
  });
}

export function deleteSetup(id: string) {
  return invoke("delete_setup", { id });
}

// Field of view of one sensor dimension, in arcminutes.
export function fovArcmin(sensorMm: number, focalLengthMm: number) {
  return ((2 * Math.atan(sensorMm / (2 * focalLengthMm))) * 180 * 60) / Math.PI;
}

export const SENSOR_PRESETS: { name: string; width: number; height: number }[] = [
  { name: "ZWO ASI533 (1\" square)", width: 11.31, height: 11.31 },
  { name: "ZWO ASI585 (1/1.2\")", width: 11.14, height: 6.26 },
  { name: "ZWO ASI183 (1\")", width: 13.2, height: 8.8 },
  { name: "ZWO ASI1600 (4/3\")", width: 17.7, height: 13.4 },
  { name: "ZWO ASI294 (4/3\")", width: 19.1, height: 13.0 },
  { name: "ZWO ASI2600 / QHY268 (APS-C)", width: 23.5, height: 15.7 },
  { name: "ZWO ASI071 (APS-C)", width: 23.6, height: 15.6 },
  { name: "Canon APS-C DSLR", width: 22.3, height: 14.9 },
  { name: "Nikon / Sony APS-C", width: 23.5, height: 15.6 },
  { name: "Micro Four Thirds", width: 17.3, height: 13.0 },
  { name: "Full frame", width: 36, height: 24 },
];
