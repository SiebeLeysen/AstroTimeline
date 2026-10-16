import { invoke } from "@tauri-apps/api/core";

import { Photo } from "../types/photo";
import { moonStatus } from "../components/timeline/moon";

export interface SessionNote {
  night: string;
  notes: string;
  rating: number;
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

export const getSessionNotes = () => invoke<SessionNote[]>("get_session_notes");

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

export const saveSessionNote = (night: string, notes: string, rating: number) =>
  invoke("save_session_note", { night, notes, rating });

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
        equipment: unique(list.map((p) => p.equipment)),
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
