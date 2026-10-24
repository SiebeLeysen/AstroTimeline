import { useSyncExternalStore } from "react";

export type FeatureKey = "planner" | "events" | "equipment";

export const FEATURES: { key: FeatureKey; label: string; description: string }[] = [
  { key: "planner", label: "Planning", description: "Show the Planner page." },
  { key: "events", label: "Events", description: "Show the Events page." },
  { key: "equipment", label: "Equipment", description: "Show the Equipment page." },
];

type Features = Record<FeatureKey, boolean>;

const STORAGE_KEY = "persist:features";
const DEFAULTS: Features = { planner: true, events: true, equipment: true };
const listeners = new Set<() => void>();

function read(): Features {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

let cache = read();

export function setFeature(key: FeatureKey, enabled: boolean) {
  cache = { ...cache, [key]: enabled };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
}

export function useFeatures(): Features {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => cache,
  );
}
