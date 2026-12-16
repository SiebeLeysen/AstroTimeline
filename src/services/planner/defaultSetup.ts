import type { Gear } from "../gearService";
import type { Setup } from "./plannerService";

// The Seestar presets every new library starts with; they are not the person's own gear.
export const PRESET_SETUP_IDS = new Set(["seestar-s50", "seestar-s30", "seestar-s30-pro", "seestar-s50-pro"]);

const SAVED_KEY = "planner-setup";

export function savedSetupId(): string | null {
  try {
    return localStorage.getItem(SAVED_KEY);
  } catch {
    return null;
  }
}

export function saveSetupId(id: string) {
  try {
    localStorage.setItem(SAVED_KEY, id);
  } catch (error) {
    console.warn("Could not remember the planner setup:", error);
  }
}

// Which setup the Planner opens with: the one picked last time; otherwise the setup
// that matches the telescope used in the most sessions; otherwise the person's own
// setups before the Seestar presets.
export function chooseSetup(setups: Setup[], gear: Gear[], saved: string | null): string {
  if (saved && setups.some((s) => s.id === saved)) return saved;

  const own = setups.filter((s) => !PRESET_SETUP_IDS.has(s.id));
  const scope = gear
    .filter((g) => g.kind === "telescope" && !g.retired && g.session_count > 0)
    .sort((a, b) => b.session_count - a.session_count)[0];

  if (scope) {
    const name = scope.name.toLowerCase();
    const match =
      setups.find((s) => s.name.toLowerCase().includes(name) || name.includes(s.name.toLowerCase())) ??
      own.find((s) => scope.focal_length_mm != null && Math.abs(s.focal_length_mm - scope.focal_length_mm) < 1) ??
      setups.find((s) => scope.focal_length_mm != null && Math.abs(s.focal_length_mm - scope.focal_length_mm) < 1);
    if (match) return match.id;
  }

  return (own[0] ?? setups[0])?.id ?? "";
}
