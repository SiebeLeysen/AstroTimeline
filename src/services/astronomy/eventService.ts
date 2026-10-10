import { invoke } from "@tauri-apps/api/core";

export type CelestialEventKind =
  | "eclipse"
  | "meteor_shower"
  | "moon_phase"
  | "season"
  | "custom";

export interface CelestialEvent {
  id: string;
  kind: CelestialEventKind;
  title: string;
  date: Date;
  description: string;
  source: string;
  has_time: boolean;
  visible: boolean | null;
  visibility_note: string;
  favorite: boolean;
}

export function formatEventDate(date: Date) {
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatEventTime(date: Date) {
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface RawEvent extends Omit<CelestialEvent, "date" | "favorite"> {
  date: string;
}

export interface Settings {
  latitude: string;
  longitude: string;
  elevation: string;
  astronomy_api_id: string;
  has_astronomy_api_secret: boolean;
}

let cached: Promise<RawEvent[]> | null = null;

// Cached so the timeline and Events page share one network round trip.
function fetchRemoteEvents(refresh: boolean) {
  if (!cached || refresh) {
    cached = invoke<RawEvent[]>("fetch_celestial_events").catch((error) => {
      cached = null;
      throw error;
    });
  }

  return cached;
}

export interface LoadedEvents {
  events: CelestialEvent[];
  // Set when the online sources failed; local events are still returned.
  error: string | null;
}

export async function loadEvents(refresh = false): Promise<LoadedEvents> {
  let error: string | null = null;

  const [remote, custom, favoriteIds] = await Promise.all([
    fetchRemoteEvents(refresh).catch((e) => {
      error = String(e);

      return [] as RawEvent[];
    }),
    invoke<RawEvent[]>("get_custom_events"),
    invoke<string[]>("get_favorite_event_ids"),
  ]);

  const favorites = new Set(favoriteIds);

  const events = [...remote, ...custom]
    .map((e) => ({
      ...e,
      date: new Date(e.date),
      favorite: favorites.has(e.id),
    }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  return { events, error };
}

export function setEventFavorite(eventId: string, favorite: boolean) {
  return invoke("set_event_favorite", { eventId, favorite });
}

export function createCustomEvent(
  title: string,
  date: Date,
  description: string,
  hasTime: boolean
) {
  return invoke("create_custom_event", {
    title,
    date: date.toISOString(),
    description,
    hasTime,
  });
}

export function deleteCustomEvent(id: string) {
  return invoke("delete_custom_event", { id });
}

export function getSettings() {
  return invoke<Settings>("get_settings");
}

export function saveSettings(
  latitude: string,
  longitude: string,
  elevation: string,
  astronomyApiId: string,
  astronomyApiSecret: string
) {
  return invoke("save_settings", {
    latitude,
    longitude,
    elevation,
    astronomyApiId,
    astronomyApiSecret,
  });
}
