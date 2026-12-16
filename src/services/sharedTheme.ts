import { syncNativeTheme } from "./nativeWindow";

// The main window resolves "auto" from the sky; other windows (the full-resolution
// viewer) and the first paint reuse that answer instead of working it out again.
const RESOLVED_KEY = "appearance-resolved";
const MODE_KEY = "appearance-mode";

type Theme = "light" | "dark";
interface Resolved {
  theme: Theme;
  sky?: string;
}

function read(): Resolved {
  try {
    const saved = JSON.parse(localStorage.getItem(RESOLVED_KEY) ?? "null") as Resolved | null;
    if (saved?.theme === "light" || saved?.theme === "dark") return saved;
    const mode = localStorage.getItem(MODE_KEY);
    if (mode === "light" || mode === "dark") return { theme: mode };
  } catch (error) {
    console.warn("Could not read the saved appearance:", error);
  }
  return { theme: window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark" };
}

function apply({ theme, sky }: Resolved) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (sky) root.dataset.sky = sky;
}

export function shareResolvedTheme(theme: Theme, sky: string) {
  try {
    localStorage.setItem(RESOLVED_KEY, JSON.stringify({ theme, sky }));
  } catch (error) {
    console.warn("Could not share the appearance with other windows:", error);
  }
}

// Paints the last known theme before React mounts, so nothing flashes dark first.
export function applySavedTheme() {
  apply(read());
}

// For secondary windows: follow the main window's theme, also when it changes later.
export function followSharedTheme() {
  const update = () => {
    const resolved = read();
    apply(resolved);
    syncNativeTheme(resolved.theme);
  };
  update();
  const onStorage = (event: StorageEvent) => {
    if (event.key === RESOLVED_KEY || event.key === MODE_KEY) update();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
