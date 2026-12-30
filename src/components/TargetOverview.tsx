import { Term } from "./Term";
import { useMemo, useState } from "react";

import { notify } from "./toast";
import { TonightWindow } from "./SkyCoverage";
import { CatalogObject } from "../services/planner/plannerService";
import { SOLAR_NAMES } from "../services/planner/solarSystem";
import { bestNights } from "../services/planner/visibility";
import { exportCard } from "../services/exportCard";
import { photoEquipment } from "../services/photoService";
import { loadThumbnail } from "../services/imageService";
import { groupSessions, integrationSeconds } from "../services/sessionService";
import { formatDuration } from "../utils/format";
import { Photo } from "../types/photo";

interface Props {
  name: string;
  photos: Photo[];
  goalHours: number;
  object: CatalogObject | null;
  tonight: TonightWindow | null;
}

export function TargetOverview({ name, photos, goalHours, object, tonight }: Props) {
  const [exporting, setExporting] = useState(false);

  const sessions = useMemo(() => groupSessions(photos), [photos]);
  const total = integrationSeconds(photos);

  const outlook = useMemo(
    () =>
      object && tonight && !SOLAR_NAMES.has(object.name)
        ? bestNights(object.ra_hours, object.dec_degrees, tonight.lat, tonight.lon)
        : [],
    [object, tonight]
  );

  const equipment = [...new Set(photos.map((p) => photoEquipment(p).join(", ")).filter(Boolean))];

  async function handleExport() {
    setExporting(true);

    try {
      const rank = (p: Photo) =>
        p.stage === "processed" ? 0 : p.stage === "stacked" ? 1 : p.stage === "raw" ? 2 : 3;

      const lead = [...photos].sort((a, b) => rank(a) - rank(b))[0];
      const imageUrl = lead ? await loadThumbnail(lead.file_path, 1000).catch(() => undefined) : undefined;

      const done = await exportCard({
        title: name,
        subtitle: object ? [object.common_name, object.constellation].filter(Boolean).join(" \u00b7 ") : undefined,
        imageUrl,
        stats: [
          { label: "Integration", value: total > 0 ? formatDuration(total) : "n/a" },
          { label: "Nights", value: String(sessions.length) },
          { label: "Photos", value: String(photos.length) },
          {
            label: "Goal",
            value: goalHours > 0 ? `${Math.min(999, Math.round((total / 3600 / goalHours) * 100))}%` : "None",
          },
          {
            label: "First night",
            value: sessions.length ? sessions[sessions.length - 1].date.toLocaleDateString() : "n/a",
          },
          { label: "Equipment", value: equipment[0] ?? "n/a" },
        ],
      });

      if (done) notify("Card saved");
    } catch (e) {
      notify(String(e), "error");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="target-overview">
      <div className="stat-grid overview-stats">
        <div className="stat-card">
          <span><Term of="integration">Integration</Term></span>
          <strong>{total > 0 ? formatDuration(total) : "n/a"}</strong>
        </div>

        <div className="stat-card">
          <span>Nights</span>
          <strong>{sessions.length}</strong>
        </div>

        <div className="stat-card">
          <span>Photos</span>
          <strong>{photos.length}</strong>
        </div>

        {goalHours > 0 && (
          <div className="stat-card">
            <span>Goal</span>
            <strong>{Math.round((total / 3600 / goalHours) * 100)}%</strong>
          </div>
        )}
      </div>

      {sessions.length > 0 && (
        <div className="overview-block">
          <h4>Nights</h4>

          {sessions.map((s) => (
            <div key={s.night} className="overview-row">
              <span>{s.date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
              <span className="muted">
                {s.photos.length} {s.photos.length === 1 ? "photo" : "photos"}
                {s.seconds > 0 && ` \u00b7 ${formatDuration(s.seconds)}`}
              </span>
              <span className="muted">{s.moonIllumination}% Moon</span>
            </div>
          ))}
        </div>
      )}

      {outlook.length > 0 && (
        <div className="overview-block">
          <h4>Best coming nights</h4>

          {outlook.map((n) => (
            <div key={n.date.getTime()} className="overview-row">
              <span>{n.date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</span>
              <span className="muted">
                up to {Math.round(n.altitude)}&deg;, above 30&deg; for {n.hoursHigh} h
              </span>
              <span className="muted">{n.moonIllumination}% Moon</span>
            </div>
          ))}
        </div>
      )}

      <button className="close-button" onClick={handleExport} disabled={exporting}>
        {exporting ? "Rendering..." : "Export summary card"}
      </button>
    </div>
  );
}
