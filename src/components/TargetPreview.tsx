import { useEffect, useRef, useState } from "react";

import { useNearViewport } from "../hooks/useNearViewport";
import type { CatalogObject } from "../services/planner/plannerService";
import type { Fov } from "../services/planner/planner";
import {
  acquireSurveyPreview,
  getCachedSurveyPreview,
  invalidateSurveyPreview,
  type SurveyPreview as SurveyImage,
} from "../services/planner/surveyPreviewService";
import { SOLAR_NAMES } from "../services/planner/solarSystem";
import { SolarPreview } from "./SolarPreview";

interface Props {
  object: CatalogObject;
  fov?: Fov | null;
  compact?: boolean;
  onRetry?: () => void;
}

// Over wider fields DSS2 averages faint stars away, so star clusters come from the Mellinger
// mosaic. Nebulae and galaxies keep DSS2, which shows them better even when wide.
export const WIDE_FIELD_ARCMIN = 120;

export function wideFieldSurvey(object: CatalogObject, fovArcmin: number) {
  return fovArcmin > WIDE_FIELD_ARCMIN && /cluster/i.test(object.kind) && !/nebula/i.test(object.kind);
}

export function previewFovArcmin(object: CatalogObject, fov?: Fov | null) {
  const frame = fov ? Math.max(fov.widthArcmin, fov.heightArcmin) * 1.4 : 0;

  return Math.min(Math.max(object.major_arcmin * 1.8, frame, 20), 600);
}

export function TargetPreview({ object, fov, compact = false, onRetry }: Props) {
  if (SOLAR_NAMES.has(object.name)) return <SolarPreview key={object.name} object={object} compact={compact} />;

  const fovArcmin = previewFovArcmin(object, fov);
  const key = `${object.ra_hours}:${object.dec_degrees}:${fovArcmin}:${compact}`;

  return <SurveyPreview key={key} object={object} fov={fov} compact={compact} fovArcmin={fovArcmin} onRetry={onRetry} />;
}

function SurveyPreview({ object, fov, compact = false, fovArcmin, onRetry }: Props & { fovArcmin: number }) {
  const { ref, near } = useNearViewport(compact);
  const [preview, setPreview] = useState<{ image: SurveyImage; size: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [retry, setRetry] = useState(0);
  const repairId = useRef(0);
  const failedImages = useRef(new WeakSet<SurveyImage>());

  useEffect(() => {
    if (!near) return;
    let active = true;
    let fullLoaded = false;
    const request = {
      raDeg: object.ra_hours * 15,
      decDeg: object.dec_degrees,
      fovArcmin,
      size: compact ? 192 : 500,
      wideField: wideFieldSurvey(object, fovArcmin),
    };

    setLoading(true);
    setError(null);
    if (!compact) {
      getCachedSurveyPreview({ ...request, size: 192 })
        .then((small) => {
          if (active && !fullLoaded && small) setPreview({ image: small, size: 192 });
        })
        .catch((cacheError) => console.error("Could not read the smaller survey preview:", cacheError));
    }

    const subscription = acquireSurveyPreview(request, !compact);
    const show = (image: SurveyImage, settled: boolean) => {
      if (!active || failedImages.current.has(image)) return;
      fullLoaded = true;
      repairId.current++;
      setRepairing(false);
      setPreview({ image, size: request.size });
      setLoading(!settled && image.source === "skyview");
      setError(null);
    };
    subscription.promise.then(
      (image) => show(image, false),
      (loadError) => {
        if (!active) return;
        console.error("Could not load target survey preview:", object.name, loadError);
        setLoading(false);
        setError("Preview unavailable. Try again.");
      },
    );
    subscription.settled.then((image) => {
      if (image) show(image, true);
    });
    return () => {
      active = false;
      subscription.release();
    };
  }, [compact, near, fovArcmin, object.name, object.kind, object.ra_hours, object.dec_degrees, retry]);

  const frameWidth = fov ? (Math.max(fov.widthArcmin, fov.heightArcmin) / fovArcmin) * 100 : 0;
  const frameHeight = fov ? (Math.min(fov.widthArcmin, fov.heightArcmin) / fovArcmin) * 100 : 0;
  const source = preview?.image.source === "skyview"
    ? "DSS2 red survey from NASA SkyView (monochrome)"
    : wideFieldSurvey(object, fovArcmin)
      ? "Mellinger colour mosaic from CDS"
      : "DSS2 colour survey from CDS";
  const retryButton = (
    <button
      type="button"
      className="survey-preview-retry"
      aria-label={`Retry survey preview for ${object.common_name || object.name}`}
      disabled={repairing}
      onClick={(event) => {
        event.stopPropagation();
        onRetry?.();
        setRetry((current) => current + 1);
      }}
    >
      Retry
    </button>
  );

  return (
    <div ref={ref}>
      <div className={`sheet-preview ${!preview && loading ? "loading-shimmer" : ""}`}
        title={preview ? `${source}${fov ? "; dashed frame: your field of view" : ""}` : "Survey preview"}>
        {!preview && loading && (
          <div className="sheet-preview-message" role="status">{compact ? "Loading..." : "Loading preview..."}</div>
        )}
        {!preview && error && (
          <div className="sheet-preview-message survey-preview-error" role="status">
            <span>{compact ? "Unavailable" : error}</span>
            {retryButton}
          </div>
        )}
        {preview && (
          <img
            className="survey-stretch"
            src={`data:image/jpeg;base64,${preview.image.data}`}
            alt={`${object.common_name || object.name} ${source}`}
            width={compact ? 192 : 500}
            height={compact ? 192 : 500}
            decoding="async"
            onError={() => {
              console.error("Could not display target survey preview:", object.name);
              const currentRepair = ++repairId.current;
              failedImages.current.add(preview.image);
              setPreview(null);
              setLoading(false);
              setError("Preview unavailable. The cached image could not be displayed.");
              setRepairing(true);
              void invalidateSurveyPreview({
                raDeg: object.ra_hours * 15,
                decDeg: object.dec_degrees,
                fovArcmin,
                size: preview.size,
                wideField: wideFieldSurvey(object, fovArcmin),
              }, preview.image).catch((cacheError) => {
                console.error("Could not remove the invalid survey preview:", cacheError);
                if (repairId.current === currentRepair) {
                  setError("Preview unavailable. Could not clear its cached image.");
                }
              }).finally(() => {
                if (repairId.current === currentRepair) setRepairing(false);
              });
            }}
          />
        )}
        {preview && fov && (
          <div className="sheet-frame" style={{ width: `${frameWidth}%`, height: `${frameHeight}%` }} />
        )}
      </div>
      {!compact && (
        <>
          <p className="muted sheet-caption">
            {preview ? source : "Survey preview"}, {(fovArcmin / 60).toFixed(2)}&deg; wide
            {fov && ". The dashed frame is your setup's field of view."}
          </p>
          {preview && loading && (
            <p className="muted sheet-caption" role="status">
              Loading a colour preview...
            </p>
          )}
          {preview && error && (
            <p className="muted sheet-caption" role="status">Sharper preview unavailable. {retryButton}</p>
          )}
        </>
      )}
    </div>
  );
}
