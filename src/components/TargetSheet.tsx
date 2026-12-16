import { ReactNode } from "react";

import { CatalogObject } from "../services/planner/plannerService";
import { TargetPreview } from "./TargetPreview";
import { Fov, PlanTarget } from "../services/planner/planner";

interface Props {
  title: string;
  subtitle?: string;
  description?: string;
  object: CatalogObject | null;
  fov?: Fov | null;
  plan?: PlanTarget | null;
  photoCount?: number;
  actions?: ReactNode;
  onClose: () => void;
}

function formatRa(hours: number) {
  const h = Math.floor(hours);
  const m = Math.floor((hours - h) * 60);
  const s = Math.round(((hours - h) * 60 - m) * 60);

  return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

function formatDec(degrees: number) {
  const sign = degrees < 0 ? "-" : "+";
  const abs = Math.abs(degrees);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  const s = Math.round(((abs - d) * 60 - m) * 60);

  return `${sign}${d}\u00b0 ${String(m).padStart(2, "0")}\u2032 ${String(s).padStart(2, "0")}\u2033`;
}

export function TargetSheet({
  title,
  subtitle,
  description,
  object,
  fov,
  plan,
  photoCount,
  actions,
  onClose,
}: Props) {
  return (
    <aside className="side-sheet">
      <div className="details-header sheet-header">
        <div>
          <h2>{title}</h2>

          {subtitle && <span className="muted">{subtitle}</span>}
        </div>

        <button className="close-button" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="sheet-body">
        {object ? (
          <TargetPreview object={object} fov={fov} />
        ) : (
          <p className="muted">
            No catalogue entry matches this name, so there is no preview or sky position.
          </p>
        )}

        {plan && (
          <div className="details-section">
            <div className="sheet-score">
              <span className="muted">Tonight</span>

              <strong>{plan.score}</strong>
            </div>

            <ul className="reason-list">
              {plan.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {object && (
          <div className="details-section">
            <h4>Object</h4>

            <div className="stat-row">
              <span>Type</span>
              <span>{object.kind}</span>
            </div>

            <div className="stat-row">
              <span>Constellation</span>
              <span>{object.constellation}</span>
            </div>

            {object.magnitude != null && (
              <div className="stat-row">
                <span>Magnitude</span>
                <span>{object.magnitude.toFixed(1)}</span>
              </div>
            )}

            <div className="stat-row">
              <span>Size</span>
              <span>
                {object.major_arcmin.toFixed(1)}&prime; x {object.minor_arcmin.toFixed(1)}&prime;
              </span>
            </div>

            <div className="stat-row">
              <span>RA</span>
              <span>{formatRa(object.ra_hours)}</span>
            </div>

            <div className="stat-row">
              <span>Dec</span>
              <span>{formatDec(object.dec_degrees)}</span>
            </div>
          </div>
        )}

        {photoCount != null && (
          <div className="details-section">
            <div className="stat-row">
              <span>Your photos</span>
              <span>{photoCount}</span>
            </div>
          </div>
        )}

        {description && (
          <div className="details-section">
            <h4>Notes</h4>

            <p>{description}</p>
          </div>
        )}

        {actions}
      </div>
    </aside>
  );
}
