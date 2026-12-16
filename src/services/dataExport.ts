import { invoke } from "@tauri-apps/api/core";

import { getPhotoGear, listGear, type Gear, type PhotoGear } from "./gearService";
import { getPhotos } from "./photoService";
import { getIntegrationTotals, listSessions, type IntegrationRow, type StoredSession } from "./sessionService";
import type { Photo } from "../types/photo";

export interface LibraryData {
  sessions: StoredSession[];
  gear: Gear[];
  photoGear: PhotoGear[];
  photos: Photo[];
  integration: IntegrationRow[];
}

// RFC 4180: quote every field that needs it, double inner quotes, CRLF line ends.
function csvField(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text;

  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: unknown[][]) {
  return rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

export const SESSION_COLUMNS = [
  "night", "location", "latitude", "longitude", "rating", "seeing",
  "lights", "integration_hours", "telescopes", "cameras", "mounts", "filters", "other_gear", "notes",
];

// One row per night: what a spreadsheet needs to sort, filter and total.
export function sessionsCsv(data: Pick<LibraryData, "sessions" | "gear">) {
  const gear = new Map(data.gear.map((g) => [g.id, g]));
  const names = (session: StoredSession, kind: Gear["kind"]) =>
    session.gear_ids.map((id) => gear.get(id)).filter((g) => g?.kind === kind).map((g) => g!.name).join("; ");
  const rows = [...data.sessions]
    .sort((a, b) => a.night.localeCompare(b.night))
    .map((s) => [
      s.night, s.location_name, s.latitude, s.longitude, s.rating || "", s.seeing || "",
      s.light_count, (s.light_seconds / 3600).toFixed(2),
      names(s, "telescope"), names(s, "camera"), names(s, "mount"), names(s, "filter"), names(s, "accessory"),
      s.notes,
    ]);

  return toCsv([SESSION_COLUMNS, ...rows]);
}

// Everything the app keeps about the library, with gear named so the file reads on its own.
export function libraryJson(data: LibraryData, exportedAt = new Date()) {
  const gearName = new Map(data.gear.map((g) => [g.id, g.name]));
  const photoGear = new Map<string, string[]>();
  for (const link of data.photoGear) {
    photoGear.set(link.photo_id, [...(photoGear.get(link.photo_id) ?? []), link.gear_id]);
  }

  return JSON.stringify({
    format: "astrotimeline-export",
    version: 1,
    exported_at: exportedAt.toISOString(),
    gear: data.gear,
    sessions: data.sessions.map((s) => ({ ...s, gear: s.gear_ids.map((id) => gearName.get(id) ?? id) })),
    photos: data.photos.map((p) => {
      const ids = photoGear.get(p.id) ?? [];
      return { ...p, gear_ids: ids, gear: ids.map((id) => gearName.get(id) ?? id) };
    }),
    integration: data.integration,
  }, null, 2);
}

export async function loadLibraryData(): Promise<LibraryData> {
  const [sessions, gear, photoGear, photos, integration] = await Promise.all([
    listSessions(), listGear(), getPhotoGear(), getPhotos(), getIntegrationTotals(),
  ]);

  return { sessions, gear, photoGear, photos, integration };
}

// The backend shows the save dialog and writes the file; resolves to false if cancelled.
export async function exportLibraryData(format: "csv" | "json") {
  const data = await loadLibraryData();
  const stamp = new Date().toISOString().slice(0, 10);

  return format === "csv"
    ? invoke<boolean>("save_text", { contents: sessionsCsv(data), fileName: `AstroTimeline-sessions-${stamp}.csv`, kind: "csv" })
    : invoke<boolean>("save_text", { contents: libraryJson(data), fileName: `AstroTimeline-${stamp}.json`, kind: "json" });
}
