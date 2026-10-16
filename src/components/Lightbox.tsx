import { useEffect, useState } from "react";

import { loadImage } from "../services/imageService";
import { formatDuration } from "../utils/format";
import { Photo } from "../types/photo";

const fullCache = new Map<string, Promise<string>>();

// Keeps a few full images so stepping to a neighbour does not reload it.
function fullImage(path: string) {
  let pending = fullCache.get(path);

  if (!pending) {
    pending = loadImage(path);
    fullCache.set(path, pending);

    pending.catch(() => fullCache.delete(path));

    if (fullCache.size > 5) {
      fullCache.delete(fullCache.keys().next().value as string);
    }
  }

  return pending;
}

interface Props {
  photos: Photo[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}

const STEP = 1.25;

export function Lightbox({ photos, index, onIndex, onClose }: Props) {
  const photo = photos[index];

  const [src, setSrc] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  // null fits the window; otherwise a multiple of the real pixel size.
  const [zoom, setZoom] = useState<number | null>(null);
  const [info, setInfo] = useState(true);

  // Other versions of the same session, for the before/after slider.
  const members = photo.group_id
    ? photos.filter((p) => p.group_id === photo.group_id && p.id !== photo.id)
    : [];
  const [compare, setCompare] = useState(false);
  const [otherId, setOtherId] = useState<string | null>(null);
  const [otherSrc, setOtherSrc] = useState<string | null>(null);
  const [pos, setPos] = useState(50);

  const other = members.find((m) => m.id === otherId) ?? members[0];
  const versionLabel = (p: Photo) =>
    p.stage ? p.stage.charAt(0).toUpperCase() + p.stage.slice(1) : "Unlabelled";

  useEffect(() => {
    let cancelled = false;

    setOtherSrc(null);

    if (compare && other) {
      fullImage(other.file_path).then((s) => !cancelled && setOtherSrc(s)).catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [compare, other?.file_path]);

  useEffect(() => {
    let cancelled = false;

    setSrc(null);
    setNatural(null);
    setZoom(null);
    setCompare(false);
    setOtherId(null);

    // Only the full file is ever shown, never a downscaled stand-in.
    fullImage(photo.file_path).then((s) => !cancelled && setSrc(s)).catch(() => {});

    for (const neighbour of [photos[index - 1], photos[index + 1]]) {
      if (neighbour) fullImage(neighbour.file_path).catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [photo.file_path]);

  const go = (delta: number) => {
    const next = index + delta;

    if (next >= 0 && next < photos.length) onIndex(next);
  };

  const zoomBy = (factor: number) =>
    setZoom((z) => Math.min(Math.max((z ?? 1) * factor, 0.1), 8));

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "+" || e.key === "=") zoomBy(STEP);
      else if (e.key === "-") zoomBy(1 / STEP);
      else if (e.key === "0") setZoom(null);
      else if (e.key.toLowerCase() === "i") setInfo((v) => !v);
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  });

  const seconds = (photo.exposure_seconds ?? 0) * (photo.exposure_count ?? 1);

  const rows: [string, string | undefined][] = [
    ["Target", photo.target_name],
    ["Date", photo.capture_date ? new Date(photo.capture_date).toLocaleString() : undefined],
    [
      "Exposure",
      photo.exposure_seconds && photo.exposure_count
        ? `${photo.exposure_count} \u00d7 ${photo.exposure_seconds}s`
        : undefined,
    ],
    ["Integration", seconds > 0 ? formatDuration(seconds) : undefined],
    ["Equipment", photo.equipment],
    ["Location", photo.location_name],
    [
      "Sky position",
      photo.ra_deg != null
        ? `RA ${(photo.ra_deg / 15).toFixed(3)}h, Dec ${photo.dec_deg?.toFixed(2)}\u00b0`
        : undefined,
    ],
    ["Field", photo.field_deg != null ? `${photo.field_deg.toFixed(2)}\u00b0` : undefined],
    ["Notes", photo.notes],
  ];

  const shown = src;

  return (
    <div className="lightbox" onClick={onClose}>
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <div>
          <strong>{photo.target_name?.trim() || "Untitled target"}</strong>

          <span className="muted">
            {` ${index + 1} of ${photos.length}`}
            {natural && ` \u00b7 ${natural.w} \u00d7 ${natural.h} px`}
          </span>
        </div>

        <div className="viewer-controls lightbox-controls">
          <button onClick={() => zoomBy(1 / STEP)} title="Zoom out (-)">
            {"\u2212"}
          </button>

          <span className="viewer-zoom">{zoom ? `${Math.round(zoom * 100)}%` : "Fit"}</span>

          <button onClick={() => zoomBy(STEP)} title="Zoom in (+)">
            +
          </button>

          <button className={zoom === null ? "active" : ""} onClick={() => setZoom(null)}>
            Fit
          </button>

          <button className={zoom === 1 ? "active" : ""} onClick={() => setZoom(1)}>
            100%
          </button>

          <button className={info ? "active" : ""} onClick={() => setInfo((v) => !v)} title="Details (I)">
            Info
          </button>

          {other && (
            <button className={compare ? "active" : ""} onClick={() => setCompare((v) => !v)}>
              Compare
            </button>
          )}

          {compare && members.length > 1 && (
            <button
              onClick={() =>
                setOtherId(members[(members.findIndex((m) => m.id === other?.id) + 1) % members.length].id)
              }
            >
              Next version
            </button>
          )}

          <button onClick={onClose} title="Close (Esc)">
            Close
          </button>
        </div>
      </div>

      <div className="lightbox-body" onClick={(e) => e.stopPropagation()}>
        <button className="lightbox-nav lightbox-prev" onClick={() => go(-1)} disabled={index === 0}>
          {"\u2039"}
        </button>

        <div
          className="viewer-stage lightbox-stage"
          onClick={onClose}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              zoomBy(e.deltaY < 0 ? STEP : 1 / STEP);
            }
          }}
        >
          {shown && compare && other && otherSrc && (
            <div className="compare" onClick={(e) => e.stopPropagation()}>
              <img src={shown} alt="" className="compare-img" />

              <img
                src={otherSrc}
                alt=""
                className="compare-img"
                style={{ clipPath: `inset(0 0 0 ${pos}%)` }}
              />

              <div className="compare-line" style={{ left: `${pos}%` }} />

              <span className="compare-label compare-left">{versionLabel(photo)}</span>
              <span className="compare-label compare-right">{versionLabel(other)}</span>

              <input
                type="range"
                min={0}
                max={100}
                value={pos}
                className="compare-slider"
                onChange={(e) => setPos(Number(e.target.value))}
              />
            </div>
          )}

          {shown && !(compare && other && otherSrc) && (
            <img
              src={shown}
              alt={photo.target_name ?? "Photo"}
              className={zoom === null ? "viewer-image-fit" : "viewer-image-zoom"}
              style={zoom && natural ? { width: natural.w * zoom, height: natural.h * zoom } : undefined}
              onClick={(e) => e.stopPropagation()}
              onLoad={(e) => {
                setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
              }}
              onDoubleClick={() => setZoom((z) => (z === null ? 1 : null))}
            />
          )}

          {!shown && <div className="viewer-message">Loading...</div>}
        </div>

        <button
          className="lightbox-nav lightbox-next"
          onClick={() => go(1)}
          disabled={index === photos.length - 1}
        >
          {"\u203a"}
        </button>

        {info && (
          <aside className="lightbox-info">
            {rows
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label} className="lightbox-row">
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
          </aside>
        )}
      </div>
    </div>
  );
}
