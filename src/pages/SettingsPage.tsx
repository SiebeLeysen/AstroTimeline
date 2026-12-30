import { useEffect, useState } from "react";

import { notify } from "../components/toast";
import { ask } from "@tauri-apps/plugin-dialog";
import { getVersion } from "@tauri-apps/api/app";
import { backupDatabase, relaunchApp, restoreDatabase } from "../services/maintenanceService";
import { FEATURES, setFeature, useFeatures } from "../hooks/useFeatures";
import { chooseAstapProgram, clearAstapProgram, getSetting, setSetting } from "../services/solveService";

import {
  getSettings,
  saveSettings,
} from "../services/astronomy/eventService";
import { PageHeader } from "../components/PageHeader";
import { reportProblem } from "../services/reportProblem";
import { checkForUpdates } from "../services/updateService";

// Empty is allowed (no location yet); anything else must be a number in range.
function locationError(latitude: string, longitude: string, elevation: string) {
  const inRange = (value: string, min: number, max: number) => {
    const n = Number(value.trim().replace(",", "."));

    return value.trim() !== "" && Number.isFinite(n) && n >= min && n <= max;
  };

  if ((latitude.trim() === "") !== (longitude.trim() === "")) {
    return "Enter both latitude and longitude, or leave both empty.";
  }

  if (latitude.trim() !== "" && !inRange(latitude, -90, 90)) {
    return "Latitude must be a number from -90 (south) to 90 (north), for example 50.85.";
  }

  if (longitude.trim() !== "" && !inRange(longitude, -180, 180)) {
    return "Longitude must be a number from -180 (west) to 180 (east), for example 4.35.";
  }

  if (elevation.trim() !== "" && !inRange(elevation, -500, 9000)) {
    return "Elevation must be a number of metres above sea level.";
  }

  return null;
}

const decimal = (value: string) => value.trim().replace(",", ".");

export function SettingsPage() {
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [elevation, setElevation] = useState("0");
  const features = useFeatures();
  const [message, setMessage] = useState<string | null>(null);
  const [astapPath, setAstapPath] = useState("");
  const [solveFov, setSolveFov] = useState("");
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => setAppVersion(null));
  }, []);

  async function handleCheckUpdates() {
    setCheckingUpdates(true);

    try {
      await checkForUpdates({ manual: true });
    } finally {
      setCheckingUpdates(false);
    }
  }

  async function handleBackup() {
    const stamp = new Date().toISOString().slice(0, 10);

    try {
      if (await backupDatabase(`astrotimeline-backup-${stamp}.db`)) notify("Backup saved");
    } catch (e) {
      notify(String(e), "error");
    }
  }

  async function handleRestore() {
    const confirmed = await ask(
      "Restoring replaces everything in the library with a backup. The current data is kept next to it as a .before-restore file. Your ASTAP program setting on this computer stays as it is. Choose a backup file next?",
      { title: "Restore backup", kind: "warning" }
    );

    if (!confirmed) return;

    try {
      if (!(await restoreDatabase())) return;

      const restart = await ask("The backup is restored. AstroTimeline needs to restart to show it.", {
        title: "Restart AstroTimeline",
        kind: "info",
        okLabel: "Restart now",
        cancelLabel: "Later",
      });

      if (restart) await relaunchApp();
      else notify("Backup restored. Restart the app to see it.");
    } catch (e) {
      notify(String(e), "error");
    }
  }

  async function chooseAstap() {
    try {
      const program = await chooseAstapProgram();

      if (program) setAstapPath(program);
    } catch (e) {
      notify(String(e), "error");
    }
  }

  async function clearAstap() {
    await clearAstapProgram();
    setAstapPath("");
  }

  useEffect(() => {
    getSetting("astap_path").then(setAstapPath);
    getSetting("solve_fov").then(setSolveFov);

    getSettings().then((s) => {
      setLatitude(s.latitude);
      setLongitude(s.longitude);
      setElevation(s.elevation || "0");
    });
  }, []);

  async function handleSave() {
    const error = locationError(latitude, longitude, elevation);

    if (error) {
      setMessage(error);
      notify(error, "error");
      return;
    }

    try {
      await saveSettings(decimal(latitude), decimal(longitude), decimal(elevation) || "0");
      window.dispatchEvent(new Event("observer-settings-changed"));
      await setSetting("solve_fov", solveFov);
      notify("Settings saved");

      setMessage("Saved. Press Refresh on the Events page to reload events.");
    } catch (e) {
      setMessage(String(e));
    }
  }

  return (
    <>
      <PageHeader eyebrow="Preferences" title="Settings" />

      <div className="settings-form">
        <h2>Observer location</h2>

        <p className="muted">
          Decimal degrees, as shown in most map apps. North and east are positive, south and
          west negative. Used for the Planner, eclipse visibility, night conditions and weather. Eclipses are
          computed on this computer.
        </p>

        <label>Latitude</label>
        <input
          className="metadata-input"
          value={latitude}
          placeholder="e.g. 50.8503"
          onChange={(e) => setLatitude(e.target.value)}
        />

        <label>Longitude</label>
        <input
          className="metadata-input"
          value={longitude}
          placeholder="e.g. 4.3517"
          onChange={(e) => setLongitude(e.target.value)}
        />

        <label>Elevation (m)</label>
        <input
          className="metadata-input"
          value={elevation}
          onChange={(e) => setElevation(e.target.value)}
        />

        <details className="advanced" open={!!astapPath}>
          <summary>Advanced: plate solving</summary>

        <p className="muted">
          Identifies what a photo shows using ASTAP (hnsky.org/astap), which you install
          separately along with a star database. Identify buttons appear in Photos once the
          program is set.
        </p>

        <label>ASTAP program</label>
        <div className="path-row">
          <input
            className="metadata-input"
            value={astapPath}
            readOnly
            placeholder="Not set. Choose ASTAP.app or the astap program."
          />

          <button className="close-button" onClick={chooseAstap}>
            Choose...
          </button>

          {astapPath && (
            <button className="close-button" onClick={clearAstap}>
              Clear
            </button>
          )}
        </div>

        <label>Image field height (degrees)</label>
        <input
          className="metadata-input"
          value={solveFov}
          placeholder="e.g. 0.71 for a Seestar S50, blank to read from the file"
          onChange={(e) => setSolveFov(e.target.value)}
        />
        </details>

        <details className="advanced">
          <summary>Advanced: features</summary>

          <p className="muted">Turn off parts of the app you do not use. Changes apply immediately.</p>

          {FEATURES.map((f) => (
            <label key={f.key} className="feature-toggle">
              <input
                type="checkbox"
                checked={features[f.key]}
                onChange={(e) => setFeature(f.key, e.target.checked)}
              />
              <span>
                {f.label}
                <small className="muted"> {f.description}</small>
              </span>
            </label>
          ))}
        </details>

        <h2>Backup</h2>

        <p className="muted">
          Saves the whole library (photos, targets, sessions, plans) to one file. Image files
          themselves are not copied.
        </p>

        <div className="path-row">
          <button className="close-button" onClick={handleBackup}>
            Export backup
          </button>

          <button className="close-button" onClick={handleRestore}>
            Restore backup
          </button>
        </div>

        <h2>About</h2>

        <p className="muted">AstroTimeline {appVersion ? `version ${appVersion}` : ""}</p>

        <div className="path-row">
          <button className="close-button" onClick={handleCheckUpdates} disabled={checkingUpdates}>
            {checkingUpdates ? "Checking..." : "Check for updates"}
          </button>

          <button className="close-button" onClick={reportProblem} title="Opens a form on GitHub in your browser">
            Report a problem
          </button>
        </div>

        <h2>Privacy</h2>

        <p className="muted">
          Your library stays on this computer. Images are never uploaded. To show the sky,
          AstroTimeline contacts: Open-Meteo for weather (receives your location); the US Naval
          Observatory for seasons; Wikipedia and Wikimedia Commons for reference pictures; CDS and NASA SkyView
          for survey previews (sky coordinates only); GitHub for the object catalogue and app
          updates.
        </p>

        <button className="save-button" onClick={handleSave}>
          Save Settings
        </button>

        {message && <p className="muted">{message}</p>}
      </div>
    </>
  );
}