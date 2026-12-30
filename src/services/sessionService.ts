import { invoke } from "@tauri-apps/api/core";

import { Photo } from "../types/photo";
import { photoEquipment } from "./photoService";
import { moonStatus } from "../components/timeline/moon";
import type { WeatherForecast } from "./planner/plannerService";

// A night as stored: what was recorded about it, and totals of the subs imported for it.
export interface StoredSession {
  id: string;
  night: string;
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  notes: string;
  seeing: number;
  rating: number;
  final_photo_id: string | null;
  gear_ids: string[];
  sub_count: number;
  light_count: number;
  light_seconds: number;
  weather: string | null;
}

export type SessionUpdate = Pick<
  StoredSession,
  "location_name" | "latitude" | "longitude" | "notes" | "seeing" | "rating" | "final_photo_id" | "gear_ids"
>;

export interface Sub {
  id: string;
  file_path: string;
  session_id: string;
  format: string;
  frame_type: string;
  captured_at: string | null;
  exposure_seconds: number | null;
  filter_name: string | null;
  filter_id: string | null;
  telescope_id: string | null;
  camera_id: string | null;
  gain: number | null;
  offset: number | null;
  sensor_temp_c: number | null;
  binning: number | null;
  object_name: string | null;
  target_id: string | null;
  width: number | null;
  height: number | null;
}

export interface IntegrationRow {
  target_id: string | null;
  target_name: string;
  filter: string;
  frames: number;
  seconds: number;
  nights: number;
}

export interface FrameImportReport {
  added: number;
  already_imported: number;
  failed: number;
  problems: string[];
  nights: string[];
}

export const listSessions = () => invoke<StoredSession[]>("list_sessions");
export const openSession = (night: string) => invoke<StoredSession>("open_session", { night });
export const updateSession = (id: string, update: SessionUpdate) => invoke("update_session", { id, update });
export const deleteSession = (id: string) => invoke("delete_session", { id });
export const listSubs = (sessionId: string) => invoke<Sub[]>("list_subs", { sessionId });
export const deleteSubs = (ids: string[]) => invoke("delete_subs", { ids });
export const getIntegrationTotals = () => invoke<IntegrationRow[]>("get_integration_totals");
export const fetchSessionWeather = (id: string, latitude: number, longitude: number) =>
  invoke<WeatherForecast>("fetch_session_weather", { id, latitude, longitude });

// "files" picks frames, "folder" a folder of any number of nights; a night files everything under it.
export const importFrames = (mode: "files" | "folder", night?: string) =>
  invoke<FrameImportReport | null>("import_frames", { mode, night: night ?? null });

export interface ScopeImportReport {
  scope: "seestar" | "dwarf";
  folder: string;
  stacked_skipped: number;
  report: FrameImportReport;
}

// A Seestar or DWARF folder, card or drive. `again` re-reads the folder imported last time.
export const importScopeFolder = (again = false) => invoke<ScopeImportReport | null>("import_scope_folder", { again });
export const getLastScopeFolder = () => invoke<string>("get_last_scope_folder");

export function frameImportMessage(r: FrameImportReport) {
  const parts: string[] = [];

  if (r.added > 0) {
    parts.push(`Imported ${r.added} sub${r.added === 1 ? "" : "s"} into ${r.nights.length} night${r.nights.length === 1 ? "" : "s"}`);
  }
  if (r.already_imported > 0) parts.push(`skipped ${r.already_imported} already imported`);
  if (r.failed > 0) parts.push(`could not read ${r.failed}`);

  return parts.length ? parts.join(", ") : "No FITS or XISF files found";
}

// Integration per target, and per filter within it, from rows of target x filter.
export function totalsByTarget(rows: IntegrationRow[]) {
  const targets = new Map<string, { key: string; name: string; targetId: string | null; seconds: number; frames: number; filters: IntegrationRow[] }>();

  for (const row of rows) {
    const key = row.target_id ?? `name:${row.target_name.toLowerCase()}`;
    const entry = targets.get(key) ?? { key, name: row.target_name, targetId: row.target_id, seconds: 0, frames: 0, filters: [] };

    entry.seconds += row.seconds;
    entry.frames += row.frames;
    entry.filters.push(row);
    targets.set(key, entry);
  }

  return [...targets.values()]
    .map((t) => ({ ...t, filters: [...t.filters].sort((a, b) => b.seconds - a.seconds) }))
    .sort((a, b) => b.seconds - a.seconds);
}

// Light-frame integration per filter for one night's subs.
export function subsByFilter(subs: Sub[], filterName: (sub: Sub) => string) {
  const filters = new Map<string, { filter: string; frames: number; seconds: number; exposures: Set<number> }>();

  for (const sub of subs) {
    if (sub.frame_type !== "light") continue;

    const name = filterName(sub);
    const entry = filters.get(name) ?? { filter: name, frames: 0, seconds: 0, exposures: new Set<number>() };

    entry.frames += 1;
    entry.seconds += sub.exposure_seconds ?? 0;
    if (sub.exposure_seconds != null) entry.exposures.add(sub.exposure_seconds);
    filters.set(name, entry);
  }

  return [...filters.values()].sort((a, b) => b.seconds - a.seconds);
}

export function calibrationCounts(subs: Sub[]) {
  const counts = new Map<string, number>();

  for (const sub of subs) {
    if (sub.frame_type !== "light") counts.set(sub.frame_type, (counts.get(sub.frame_type) ?? 0) + 1);
  }

  return [...counts.entries()];
}

export interface Session {
  night: string;
  date: Date;
  photos: Photo[];
  targets: string[];
  equipment: string[];
  seconds: number;
  moonName: string;
  moonIllumination: number;
}


export interface PlannedSession {
  id: string;
  night: string;
  target_name: string;
  notes: string;
}

export const getPlannedSessions = () => invoke<PlannedSession[]>("get_planned_sessions");

export const createPlannedSession = (night: string, targetName: string, notes: string) =>
  invoke<PlannedSession>("create_planned_session", { night, targetName, notes });

export const deletePlannedSession = (id: string) => invoke("delete_planned_session", { id });

// Night that is under way or next to start; before 5am it is still last evening's night.
export function tonightKey(now = new Date()) {
  const date = now.getHours() < 5 ? new Date(now.getTime() - 24 * 3600 * 1000) : now;

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const same = (a: string, b: string) =>
  a.replace(/\s+/g, "").toUpperCase() === b.replace(/\s+/g, "").toUpperCase();

// A plan counts as done once a photo of that target exists on that night.
export function isPlanDone(plan: PlannedSession, photos: Photo[]) {
  return photos.some(
    (p) =>
      p.capture_date &&
      p.target_name &&
      same(p.target_name, plan.target_name) &&
      nightKey(new Date(p.capture_date)) === plan.night
  );
}


export const photoSeconds = (p: Photo) => (p.exposure_seconds ?? 0) * (p.exposure_count ?? 1);

// Photos in one group are versions of the same data (raw, processed), so they count once.
export function integrationSeconds(photos: Photo[]) {
  const grouped = new Map<string, number>();
  let total = 0;

  for (const p of photos) {
    if (p.group_id) {
      grouped.set(p.group_id, Math.max(grouped.get(p.group_id) ?? 0, photoSeconds(p)));
    } else {
      total += photoSeconds(p);
    }
  }

  for (const seconds of grouped.values()) total += seconds;

  return total;
}

// A night runs noon to noon, so frames shot after midnight belong to the evening before.
export function nightKey(date: Date) {
  const shifted = new Date(date.getTime() - 12 * 3600 * 1000);

  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}-${String(shifted.getDate()).padStart(2, "0")}`;
}

export function groupSessions(photos: Photo[]): Session[] {
  const nights = new Map<string, Photo[]>();

  for (const photo of photos) {
    if (!photo.capture_date) continue;

    const date = new Date(photo.capture_date);

    if (Number.isNaN(date.getTime())) continue;

    const key = nightKey(date);

    nights.set(key, [...(nights.get(key) ?? []), photo]);
  }

  return [...nights.entries()]
    .map(([night, list]) => {
      const [y, m, d] = night.split("-").map(Number);
      // Moon at the night's midnight, since the evening and the small hours share it.
      const midnight = new Date(y, m - 1, d + 1, 0, 0, 0);
      const moon = moonStatus(midnight);

      const unique = (values: (string | undefined)[]) => [
        ...new Set(values.filter((v): v is string => !!v)),
      ];

      return {
        night,
        date: new Date(y, m - 1, d),
        photos: list,
        targets: unique(list.map((p) => p.target_name)),
        equipment: unique(list.flatMap(photoEquipment)),
        seconds: integrationSeconds(list),
        moonName: moon.name,
        moonIllumination: moon.illumination,
      };
    })
    .sort((a, b) => b.night.localeCompare(a.night));
}

// Longest and current run of consecutive nights with photos.
export function streaks(sessions: Session[]) {
  const days = sessions.map((s) => Math.round(s.date.getTime() / 86400000)).sort((a, b) => a - b);

  let longest = 0;
  let run = 0;

  days.forEach((day, i) => {
    run = i > 0 && day - days[i - 1] === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  });

  return longest;
}
