import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { getSettings } from "../services/astronomy/eventService";
import { fetchWeather, WeatherForecast } from "../services/planner/plannerService";
import { observerLocation, ObserverLocation, skyAppearance, ThemeMode } from "../services/skyAppearance";
import { moonStatus } from "./timeline/moon";
import { notify } from "./toast";
import { isMacApp, syncNativeTheme } from "../services/nativeWindow";
import { shareResolvedTheme } from "../services/sharedTheme";

const STORAGE_KEY = "appearance-mode";
const REFRESH_MS = 30 * 60000;

function initialMode(): ThemeMode {
  if (typeof window === "undefined") return "auto";
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "auto" || value === "light" || value === "dark") return value;
    if (value !== null) console.warn("Invalid saved appearance mode:", value);
  } catch (error) {
    console.error("Could not read appearance preference:", error);
  }
  return "auto";
}

function useSkyAppearance() {
  const [mode, setMode] = useState<ThemeMode>(initialMode);
  const [now, setNow] = useState(() => new Date());
  const [location, setLocation] = useState<ObserverLocation | null>(null);
  const [weather, setWeather] = useState<WeatherForecast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let lastAttempt = 0;
    async function update(force = false) {
      setNow(new Date());
      if (inFlight || (!force && Date.now() - lastAttempt < REFRESH_MS)) return;
      inFlight = true;
      lastAttempt = Date.now();
      setLoading(true);
      try {
        const settings = await getSettings();
        if (!active) return;
        const coords = observerLocation(settings.latitude, settings.longitude, settings.elevation);
        setLocation(coords);
        if (force || !coords) setWeather(null);
        setError(null);
        if (coords) {
          const forecast = await fetchWeather(coords.lat, coords.lon);
          if (active) setWeather(forecast);
        }
      } catch (cause) {
        console.error("Could not update sky appearance:", cause);
        if (active) setError("Live sky data unavailable. Time-based appearance is still active.");
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    }
    const tick = () => { if (document.visibilityState !== "hidden") void update(); };
    void update(true);
    const timer = window.setInterval(tick, 60000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  useEffect(() => {
    const changed = () => setRefresh((value) => value + 1);
    window.addEventListener("observer-settings-changed", changed);
    return () => window.removeEventListener("observer-settings-changed", changed);
  }, []);

  const sky = skyAppearance(now, location, weather);
  const resolvedTheme = mode === "auto" ? sky.theme : mode;
  useEffect(() => {
    document.documentElement.dataset.appearance = mode;
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.dataset.sky = sky.palette;
    shareResolvedTheme(resolvedTheme, sky.palette);
  }, [mode, resolvedTheme, sky.palette]);

  useEffect(() => {
    if (isMacApp()) document.documentElement.dataset.platform = "mac";
  }, []);

  useEffect(() => syncNativeTheme(resolvedTheme), [resolvedTheme]);

  function chooseMode(value: ThemeMode) {
    setMode(value);
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch (cause) {
      console.error("Could not save appearance preference:", cause);
      notify("Theme changed, but the preference could not be saved.", "error");
    }
  }

  return { mode, chooseMode, now, sky, moon: moonStatus(now), error, loading, retry: () => setRefresh((value) => value + 1) };
}

const AppearanceContext = createContext<ReturnType<typeof useSkyAppearance> | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const appearance = useSkyAppearance();
  return <AppearanceContext.Provider value={appearance}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error("useAppearance requires AppearanceProvider");
  return context;
}

export function ThemeControls() {
  const { mode, chooseMode, sky } = useAppearance();
  return (
    <div className="appearance-controls">
      <span className="eyebrow">Appearance</span>
      <div className="theme-switch" role="group" aria-label="Color theme">
        {(["light", "dark", "auto"] as const).map((value) => (
          <button key={value} aria-pressed={mode === value} onClick={() => chooseMode(value)}>
            {value === "auto" ? "Auto" : value === "light" ? "Light" : "Dark"}
          </button>
        ))}
      </div>
      <small>{mode === "auto" ? `${sky.period} appearance` : `${mode === "light" ? "Light" : "Dark"} appearance`}
        {" · "}{sky.approximate ? "device time" : "observer location"}</small>
    </div>
  );
}
