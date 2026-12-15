import { useEffect, useState } from "react";

import { getSettings } from "../services/astronomy/eventService";
import { getSetups } from "../services/planner/plannerService";

const DISMISSED_KEY = "getting-started-dismissed";

// The Seestar presets every new library starts with; they do not count as the person's own gear.
const PRESET_SETUP_IDS = new Set(["seestar-s50", "seestar-s30", "seestar-s30-pro", "seestar-s50-pro"]);

interface Props {
  photoCount: number;
  onImport: () => void;
  onOpenSettings: () => void;
  onOpenEquipment?: () => void;
}

// Shown on the Timeline until the library has photos and a location, or until it is hidden.
export function GettingStarted({ photoCount, onImport, onOpenSettings, onOpenEquipment }: Props) {
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY) === "1");
  const [hasLocation, setHasLocation] = useState<boolean | null>(null);
  const [hasGear, setHasGear] = useState(false);

  useEffect(() => {
    const load = () => {
      getSettings()
        .then((s) => setHasLocation(s.latitude.trim() !== "" && s.longitude.trim() !== ""))
        .catch(() => setHasLocation(false));
      getSetups()
        .then((setups) => setHasGear(setups.some((setup) => !PRESET_SETUP_IDS.has(setup.id))))
        .catch(() => setHasGear(false));
    };

    load();
    window.addEventListener("observer-settings-changed", load);

    return () => window.removeEventListener("observer-settings-changed", load);
  }, []);

  if (dismissed || hasLocation === null || (photoCount > 0 && hasLocation)) return null;

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, "1");
    setDismissed(true);
  }

  const steps = [
    {
      done: photoCount > 0,
      title: "Import your photos",
      detail: "JPG, PNG or TIFF. Dates, targets and gear are read from the files where possible.",
      action: "Import photos",
      onClick: onImport,
    },
    {
      done: hasLocation,
      title: "Set your observing location",
      detail: "Needed for the Planner, rise and set times, weather and local events.",
      action: "Open Settings",
      onClick: onOpenSettings,
    },
    ...(onOpenEquipment ? [{
      done: hasGear,
      title: "Add your telescope and camera",
      detail: "Optional, and Seestar presets are already there. The Planner frames targets in your field of view.",
      action: "Add gear",
      onClick: onOpenEquipment,
    }] : []),
  ];

  return (
    <section className="getting-started" aria-label="Getting started">
      <div className="getting-started-head">
        <div>
          <strong>Welcome to AstroTimeline</strong>
          <p>Your photos, sessions and the sky's events on one timeline. Three steps to get going:</p>
        </div>

        <button className="close-button" onClick={dismiss}>Hide</button>
      </div>

      <ol className="getting-started-steps">
        {steps.map((step) => (
          <li key={step.title} className={step.done ? "done" : ""}>
            <span className="getting-started-mark" aria-hidden="true">{step.done ? "✓" : ""}</span>

            <span className="getting-started-copy">
              <strong>{step.title}</strong>
              <small>{step.detail}</small>
            </span>

            {!step.done && (
              <button className="close-button" onClick={step.onClick}>{step.action}</button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
