import { useEffect, useState } from "react";

import { notify } from "../components/toast";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { backupDatabase, restoreDatabase } from "../services/maintenanceService";
import { FEATURES, setFeature, useFeatures } from "../hooks/useFeatures";
import { getSetting, setSetting } from "../services/solveService";

import {
  getSettings,
  saveSettings,
} from "../services/astronomy/eventService";
import { PageHeader } from "../components/PageHeader";

export function SettingsPage() {
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [elevation, setElevation] = useState("0");
  const [apiId, setApiId] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [hasSecret, setHasSecret] = useState(false);
  const features = useFeatures();
  const [message, setMessage] = useState<string | null>(null);
  const [astapPath, setAstapPath] = useState("");
  const [solveFov, setSolveFov] = useState("");

  async function handleBackup() {
    const stamp = new Date().toISOString().slice(0, 10);
    const dest = await save({
      defaultPath: `astrotimeline-backup-${stamp}.db`,
      filters: [{ name: "AstroTimeline backup", extensions: ["db"] }],
    });

    if (!dest) return;

    try {
      await backupDatabase(dest);
      notify("Backup saved");
    } catch (e) {
      notify(String(e), "error");
    }
  }

  async function handleRestore() {
    const source = await open({
      multiple: false,
      filters: [{ name: "AstroTimeline backup", extensions: ["db"] }],
    });

    if (typeof source !== "string") return;

    const confirmed = await ask(
      "Restoring replaces everything in the library with the backup. The current data is kept next to it as a .before-restore file. Continue?",
      { title: "Restore backup", kind: "warning" }
    );

    if (!confirmed) return;

    try {
      await restoreDatabase(source);
      notify("Backup restored. Restart the app to finish.");
    } catch (e) {
      notify(String(e), "error");
    }
  }

  async function browse(directory: boolean, apply: (path: string) => void) {
    const picked = await open({ directory, multiple: false });

    if (typeof picked === "string") apply(picked);
  }

  useEffect(() => {
    getSetting("astap_path").then(setAstapPath);
    getSetting("solve_fov").then(setSolveFov);

    getSettings().then((s) => {
      setLatitude(s.latitude);
      setLongitude(s.longitude);
      setElevation(s.elevation || "0");
      setApiId(s.astronomy_api_id);
      setHasSecret(s.has_astronomy_api_secret);
    });
  }, []);

  async function handleSave() {
    try {
      await saveSettings(latitude, longitude, elevation, apiId, apiSecret);
      window.dispatchEvent(new Event("observer-settings-changed"));
      await Promise.all([
        setSetting("astap_path", astapPath),
        setSetting("solve_fov", solveFov),
      ]);
      notify("Settings saved");

      setHasSecret(hasSecret || apiSecret.trim() !== "");
      setApiSecret("");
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

        <h2>AstronomyAPI</h2>

        <p className="muted">
          Optional. Adds eclipses as seen from your location.
          Get an Application ID and Secret at astronomyapi.com.
        </p>

        <label>Application ID</label>
        <input
          className="metadata-input"
          value={apiId}
          onChange={(e) => setApiId(e.target.value)}
        />

        <label>Application Secret</label>
        <input
          className="metadata-input"
          type="password"
          value={apiSecret}
          placeholder={hasSecret ? "Saved (leave blank to keep)" : ""}
          onChange={(e) => setApiSecret(e.target.value)}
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
            placeholder="/Applications/ASTAP.app/Contents/MacOS/astap"
            onChange={(e) => setAstapPath(e.target.value)}
          />

          <button className="close-button" onClick={() => browse(false, setAstapPath)}>
            Browse
          </button>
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

        <button className="save-button" onClick={handleSave}>
          Save Settings
        </button>

        {message && <p className="muted">{message}</p>}
      </div>
    </>
  );
}