import { getCurrentWindow } from "@tauri-apps/api/window";

const inTauri = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// True in the macOS app, where the window is translucent and the sidebar uses the
// system's sidebar material (see tauri.macos.conf.json).
export const isMacApp = () =>
  inTauri() && typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

// The sidebar material follows the window's appearance, so keep it in step with the
// app's own theme rather than the system's.
export function syncNativeTheme(theme: "light" | "dark") {
  if (!isMacApp()) return;

  getCurrentWindow().setTheme(theme).catch((error) => {
    console.warn("Could not match the window appearance to the theme:", error);
  });
}
