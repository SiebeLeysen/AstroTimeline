import { invoke } from "@tauri-apps/api/core";
import { planetEvents } from "./planetEvents";
import { eclipseEvents } from "./eclipseEvents";
import { notify } from "../../components/toast";

export type CelestialEventKind =
  | "eclipse"
  | "meteor_shower"
  | "planet"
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
}

let cached: Promise<RawEvent[]> | null = null;

const STORED_EVENTS_KEY = "celestial-events-cache";
export const REMOTE_EVENTS_UPDATED = "celestial-events-updated";

// The last online result, kept between launches so the timeline can draw without waiting on the network.
function readStoredEvents(): RawEvent[] | null {
  try {
    const stored = localStorage.getItem(STORED_EVENTS_KEY);

    return stored ? (JSON.parse(stored) as RawEvent[]) : null;
  } catch (error) {
    console.warn("Ignoring unreadable stored events:", error);

    return null;
  }
}

function storeEvents(events: RawEvent[]) {
  const json = JSON.stringify(events);

  try {
    if (localStorage.getItem(STORED_EVENTS_KEY) === json) return;

    localStorage.setItem(STORED_EVENTS_KEY, json);
  } catch (error) {
    console.warn("Could not store events for the next launch:", error);
  }

  window.dispatchEvent(new Event(REMOTE_EVENTS_UPDATED));
}

// Cached so the timeline and Events page share one network round trip.
function fetchRemoteEvents(refresh: boolean) {
  if (!cached || refresh) {
    cached = invoke<RawEvent[]>("fetch_celestial_events")
      .then((events) => {
        storeEvents(events);

        return events;
      })
      .catch((error) => {
        cached = null;
        throw error;
      });
  }

  return cached;
}

// Without the network: the last stored result, while a fresh one is fetched in the background.
// REMOTE_EVENTS_UPDATED fires when that fresh result differs from what was stored.
function storedRemoteEvents(): Promise<RawEvent[]> {
  const pending = fetchRemoteEvents(false);

  pending.catch((error) => console.error("Could not refresh online events:", error));

  return Promise.resolve(readStoredEvents() ?? []);
}

export interface LoadedEvents {
  events: CelestialEvent[];
  // Set when the online sources failed; local events are still returned.
  error: string | null;
}

export async function loadEvents(
  refresh = false,
  includePast = false,
  // Use the stored online events instead of waiting for the network.
  stored = false
): Promise<LoadedEvents> {
  let error: string | null = null;

  const [remote, custom, favoriteIds, tags, settings] = await Promise.all([
    (stored ? storedRemoteEvents() : fetchRemoteEvents(refresh)).catch((e) => {
      error = String(e);

      return [] as RawEvent[];
    }),
    invoke<RawEvent[]>("get_custom_events"),
    invoke<string[]>("get_favorite_event_ids"),
    invoke<{ event_id: string; title: string; date: string }[]>("get_photo_event_tags"),
    getSettings().catch(() => null),
  ]);

  const favorites = new Set(favoriteIds);

  const now = Date.now();

  const start = new Date(now - 60 * 86400000);
  const end = new Date(now + 120 * 86400000);
  const planets = planetEvents(start, end).map((e) => ({ ...e, date: e.date.toISOString() }));

  // Eclipses are computed here, seen from the observer location when one is set.
  const latitude = parseFloat(settings?.latitude ?? "");
  const longitude = parseFloat(settings?.longitude ?? "");
  const place = Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude, elevation: parseFloat(settings?.elevation ?? "") || 0 }
    : null;
  const eclipses = eclipseEvents(start, end, place).map((e) => ({ ...e, date: e.date.toISOString() }));

  // Older stored online results may still hold eclipses from the online sources.
  const online = remote.filter((e) => e.kind !== "eclipse");

  const events = [...online, ...custom, ...planets, ...eclipses]
    // The timeline shows the Moon as an indicator, not as events.
    .filter((e) => (e.kind as string) !== "moon_phase")
    .map((e) => ({
      ...e,
      date: new Date(e.date),
      favorite: favorites.has(e.id),
    }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  // Tagged events stay listed even when their source no longer reports them.
  const known = new Set(events.map((e) => e.id));

  for (const tag of tags) {
    if (known.has(tag.event_id)) continue;

    known.add(tag.event_id);

    events.push({
      id: tag.event_id,
      kind: "custom",
      title: tag.title,
      date: new Date(tag.date),
      description: "Event from your tagged photos.",
      source: "Your photos",
      has_time: true,
      visible: null,
      visibility_note: "",
      favorite: favorites.has(tag.event_id),
    });
  }

  // Past events are only kept when a photo is attached; tagging itself needs them all.
  const tagged = new Set(tags.map((t) => t.event_id));
  const today = new Date();

  today.setHours(0, 0, 0, 0);

  const visible = events
    .filter((e) => includePast || e.date >= today || tagged.has(e.id))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  return { events: visible, error };
}

export function setEventFavorite(eventId: string, favorite: boolean) {
  return invoke("set_event_favorite", { eventId, favorite });
}

export async function createCustomEvent(
  title: string,
  date: Date,
  description: string,
  hasTime: boolean
) {
  const result = await invoke("create_custom_event", {
    title,
    date: date.toISOString(),
    description,
    hasTime,
  });

  notify("Event added");

  return result;
}

export function deleteCustomEvent(id: string) {
  return invoke("delete_custom_event", { id });
}

export function getSettings() {
  return invoke<Settings>("get_settings");
}

export function saveSettings(latitude: string, longitude: string, elevation: string) {
  return invoke("save_settings", { latitude, longitude, elevation });
}
