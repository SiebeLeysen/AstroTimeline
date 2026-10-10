import { useEffect, useState } from "react";

import {
  getSettings,
  saveSettings,
} from "../services/astronomy/eventService";

export function SettingsPage() {
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [elevation, setElevation] = useState("0");
  const [apiId, setApiId] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [hasSecret, setHasSecret] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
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

      setHasSecret(hasSecret || apiSecret.trim() !== "");
      setApiSecret("");
      setMessage("Saved. Press Refresh on the Events page to reload events.");
    } catch (e) {
      setMessage(String(e));
    }
  }

  return (
    <>
      <header className="header header-compact">
        <h1>Settings</h1>
      </header>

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

        <button className="save-button" onClick={handleSave}>
          Save Settings
        </button>

        {message && <p className="muted">{message}</p>}
      </div>
    </>
  );
}