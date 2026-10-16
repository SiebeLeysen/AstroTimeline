import { ReactNode, useEffect, useState } from "react";

import { CatalogObject } from "../services/planner/plannerService";
import { SOLAR_NAMES } from "../services/planner/solarSystem";
import { SolarPreview } from "./SolarPreview";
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

// Survey cut-outs come from CDS hips2fits (DSS2 colour), centred on the object.
function previewFovArcmin(object: CatalogObject, fov?: Fov | null) {
  const frame = fov ? Math.max(fov.widthArcmin, fov.heightArcmin) * 1.4 : 0;

  return Math.min(Math.max(object.major_arcmin * 1.8, frame, 20), 600);
}

function previewUrl(object: CatalogObject, fovArcmin: number) {
  const params = new URLSearchParams({
    hips: "CDS/P/DSS2/color",
    width: "500",
    height: "500",
    fov: (fovArcmin / 60).toFixed(4),
    projection: "TAN",
    coordsys: "icrs",
    ra: (object.ra_hours * 15).toFixed(5),
    dec: object.dec_degrees.toFixed(5),
    format: "jpg",
  });

  return `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?${params}`;
}

function Preview({ object, fov }: { object: CatalogObject; fov?: Fov | null }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  const fovArcmin = previewFovArcmin(object, fov);
  const url = previewUrl(object, fovArcmin);

  useEffect(() => {
    setState("loading");
  }, [url]);

  const frameWidth = fov ? (Math.max(fov.widthArcmin, fov.heightArcmin) / fovArcmin) * 100 : 0;
  const frameHeight = fov ? (Math.min(fov.widthArcmin, fov.heightArcmin) / fovArcmin) * 100 : 0;

  return (
    <div>
      <div className="sheet-preview">
        {state === "loading" && <div className="sheet-preview-message">Loading preview...</div>}

        {state === "error" && (
          <div className="sheet-preview-message">Preview unavailable. Check your connection.</div>
        )}

        <img
          src={url}
          alt={object.name}
          style={{ display: state === "ready" ? "block" : "none" }}
          onLoad={() => setState("ready")}
          onError={() => setState("error")}
        />

        {state === "ready" && fov && (
          <div
            className="sheet-frame"
            style={{ width: `${frameWidth}%`, height: `${frameHeight}%` }}
          />
        )}
      </div>

      <p className="muted sheet-caption">
        DSS2 colour survey, {(fovArcmin / 60).toFixed(2)}&deg; wide
        {fov && ". The dashed frame is your setup's field of view."}
      </p>
    </div>
  );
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
        {object && SOLAR_NAMES.has(object.name) ? (
          <SolarPreview object={object} />
        ) : object ? (
          <Preview object={object} fov={fov} />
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
