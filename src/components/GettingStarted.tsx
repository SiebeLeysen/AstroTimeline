import { useEffect, useState } from "react";

import { getSettings } from "../services/astronomy/eventService";
import { getSetups } from "../services/planner/plannerService";
import { PRESET_SETUP_IDS } from "../services/planner/defaultSetup";
import { listGear } from "../services/gearService";
import { GLOSSARY } from "./Term";

const DISMISSED_KEY = "getting-started-dismissed";


interface Props {
  photoCount: number;
  onImport: () => void;
  // Seestar or DWARF folder: sessions, targets and gear are made from it.
  onImportScope?: () => void;
  onOpenSettings: () => void;
  onOpenEquipment?: () => void;
}

// Shown on the Timeline until the library has photos and a location, or until it is hidden.
export function GettingStarted({ photoCount, onImport, onImportScope, onOpenSettings, onOpenEquipment }: Props) {
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY) === "1");
  const [hasLocation, setHasLocation] = useState<boolean | null>(null);
  const [hasGear, setHasGear] = useState(false);

  useEffect(() => {
    const load = () => {
      getSettings()
        .then((s) => setHasLocation(s.latitude.trim() !== "" && s.longitude.trim() !== ""))
        .catch(() => setHasLocation(false));
      // Done once the person has gear of their own: a setup that is not a Seestar
      // preset, or anything in the Equipment inventory.
      Promise.all([getSetups().catch(() => []), listGear().catch(() => [])])
        .then(([setups, gear]) =>
          setHasGear(setups.some((setup) => !PRESET_SETUP_IDS.has(setup.id)) || gear.length > 0)
        );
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

  interface Step {
    done: boolean;
    title: string;
    detail: string;
    actions: { label: string; onClick: () => void; primary?: boolean }[];
  }

  const steps: Step[] = [
    {
      done: photoCount > 0,
      title: "Import your photos",
      detail: onImportScope
        ? "Finished images (JPG, PNG or TIFF), or the folder or SD card of a Seestar or DWARF: its nights, targets and gear are filled in for you."
        : "JPG, PNG or TIFF. Dates, targets and gear are read from the files where possible.",
      actions: [
        { label: "Import photos", onClick: onImport, primary: true },
        ...(onImportScope ? [{ label: "Seestar or DWARF", onClick: onImportScope }] : []),
      ],
    },
    {
      done: !!hasLocation,
      title: "Set your observing location",
      detail: "Needed for the Planner, rise and set times, weather and local events.",
      actions: [{ label: "Open Settings", onClick: onOpenSettings }],
    },
    ...(onOpenEquipment ? [{
      done: hasGear,
      title: "Add your telescope and camera",
      detail: "Optional. Seestar presets are built in; add your own gear so the Planner frames targets in your field of view.",
      actions: [{ label: "Add gear", onClick: onOpenEquipment }],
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
              <span className="getting-started-actions">
                {step.actions.map((action) => (
                  <button
                    key={action.label}
                    className={action.primary ? "import-button" : "close-button"}
                    onClick={action.onClick}
                  >
                    {action.label}
                  </button>
                ))}
              </span>
            )}
          </li>
        ))}
      </ol>

      <details className="getting-started-glossary">
        <summary>New to astrophotography? Words you will see</summary>
        <dl>
          <dt>Sub</dt><dd>{GLOSSARY.sub}</dd>
          <dt>Integration</dt><dd>{GLOSSARY.integration}</dd>
          <dt>Stacking</dt><dd>{GLOSSARY.stack}</dd>
          <dt>Twilight</dt><dd>{GLOSSARY.twilight}</dd>
          <dt>Field of view</dt><dd>{GLOSSARY.fov}</dd>
        </dl>
      </details>
    </section>
  );
}
