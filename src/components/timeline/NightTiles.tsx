import type { CSSProperties, KeyboardEvent } from "react";

import { TimelineItem } from "../../types/timeline";
import { cropBox } from "../../services/autoCrop";
import { ExportSelection } from "./exportSelection";
import {
  Bucket,
  MORE_ROOM,
  TILE_GAP,
  ZoomLevel,
  bestPhoto,
  formatHours,
  targetsOf,
  tileGrid,
} from "./nightLayout";

// A preview zoomed in on its target; the full image is one click away.
export function CroppedImage({ item, className }: { item: TimelineItem; className?: string }) {
  if (!item.image) return <div className={`tile-image tile-image-empty ${className ?? ""}`} />;

  const box = cropBox(item.crop, item.imageAspect);

  return (
    <div className={`tile-image ${className ?? ""}`}>
      <img
        src={item.image}
        alt=""
        draggable={false}
        style={{ width: `${box.width}%`, height: `${box.height}%`, left: `${box.left}%`, top: `${box.top}%` }}
      />
    </div>
  );
}

const nightLabel = (date: Date) =>
  date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

const monthLabel = (date: Date) =>
  date.toLocaleDateString(undefined, { month: "long", year: "numeric" });

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

// What one tile stands for at each level: a month, a night or a single photo.
interface Tile {
  key: string;
  photos: TimelineItem[];
  // Up to four previews; more than one makes a mosaic.
  previews: TimelineItem[];
  title: string;
  detail: string;
  label: string;
  badge?: number;
}

function tilesFor(bucket: Bucket, level: ZoomLevel): Tile[] {
  if (level === "years") {
    const photos = bucket.nights.flatMap((night) => night.photos);
    const seconds = bucket.nights.reduce((sum, night) => sum + night.seconds, 0);
    const previews = [...bucket.nights]
      .sort((a, b) => b.photos.length - a.photos.length)
      .slice(0, 4)
      .map((night) => bestPhoto(night.photos));

    return [{
      key: bucket.key,
      photos,
      previews,
      title: plural(bucket.nights.length, "night"),
      detail: formatHours(seconds),
      label: `${monthLabel(bucket.start)}: ${plural(bucket.nights.length, "night")}, ${plural(photos.length, "photo")}`,
    }];
  }

  if (level === "months") {
    return bucket.nights.map((night) => ({
      key: night.key,
      photos: night.photos,
      previews: [bestPhoto(night.photos)],
      title: targetsOf(night.photos).join(" · "),
      detail: nightLabel(night.date),
      label: `${nightLabel(night.date)}: ${targetsOf(night.photos).join(", ")}, ${plural(night.photos.length, "photo")}`,
      badge: night.photos.length > 1 ? night.photos.length : undefined,
    }));
  }

  return bucket.nights.flatMap((night) => night.photos).map((photo) => ({
    key: photo.id,
    photos: [photo],
    previews: [photo],
    title: photo.title,
    detail: [photo.stage && photo.stage[0].toUpperCase() + photo.stage.slice(1), formatHours(photo.integrationSeconds ?? 0)]
      .filter(Boolean).join(" · "),
    label: `${photo.title}, ${nightLabel(photo.timestamp)}`,
  }));
}

interface Props {
  bucket: Bucket;
  level: ZoomLevel;
  left: number;
  width: number;
  // Bottom edge of the tile area, and how tall it may grow.
  bottom: number;
  height: number;
  selectedId?: string;
  exportSelection?: ExportSelection;
  // A month, a night with several photos, or the "more" tile: look closer at this stretch.
  onZoomInto: (start: Date, end: Date) => void;
  onSelect: (item: TimelineItem) => void;
}

// One column of the timeline: its month, week or night, as square previews stacked up from the axis.
export function NightColumn({ bucket, level, left, width, bottom, height, selectedId, exportSelection, onZoomInto, onSelect }: Props) {
  const tiles = tilesFor(bucket, level);
  const grid = tileGrid(width, height, tiles.length);
  const columnWidth = grid.cols * grid.size + (grid.cols - 1) * TILE_GAP;
  const x0 = left + (width - columnWidth) / 2;
  const roomy = grid.size >= 84;

  function activate(tile: Tile) {
    if (exportSelection && level !== "years") {
      const allChecked = tile.photos.every((photo) => exportSelection.selectedIds.has(photo.id));

      for (const photo of tile.photos) {
        if (allChecked || !exportSelection.selectedIds.has(photo.id)) exportSelection.onToggle(photo.id);
      }

      return;
    }

    if (tile.photos.length === 1 && level !== "years") onSelect(tile.photos[0]);
    else if (level === "years") onZoomInto(bucket.start, bucket.end);
    else {
      const night = bucket.nights.find((n) => n.key === tile.key);
      const start = night?.date ?? bucket.start;

      onZoomInto(start, new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1));
    }
  }

  const onKey = (tile: Tile) => (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate(tile);
    }
  };

  const position = (index: number): CSSProperties => {
    const col = index % grid.cols;
    const row = Math.floor(index / grid.cols);

    return {
      left: x0 + col * (grid.size + TILE_GAP),
      top: bottom - (row + 1) * grid.size - row * TILE_GAP,
      width: grid.size,
      height: grid.size,
    };
  };

  return (
    <>
      {tiles.slice(0, grid.shown).map((tile, index) => {
        const checked = exportSelection
          ? tile.photos.filter((photo) => exportSelection.selectedIds.has(photo.id)).length
          : 0;
        const selectable = !!exportSelection && level !== "years";

        return (
          <button
            key={tile.key}
            type="button"
            className={[
              "night-tile",
              `night-tile-${level}`,
              roomy ? "night-tile-roomy" : "",
              tile.photos.some((photo) => photo.id === selectedId) ? "night-tile-selected" : "",
              selectable ? "export-selectable" : "",
              selectable && checked === tile.photos.length ? "export-checked" : "",
              selectable && checked > 0 && checked < tile.photos.length ? "export-partial" : "",
            ].join(" ")}
            style={position(index)}
            aria-label={tile.label}
            aria-pressed={selectable ? checked === tile.photos.length : undefined}
            title={tile.label}
            onClick={() => activate(tile)}
            onKeyDown={onKey(tile)}
          >
            {tile.previews.length > 1 ? (
              <span className="tile-mosaic">
                {tile.previews.map((photo) => <CroppedImage key={photo.id} item={photo} />)}
              </span>
            ) : (
              <CroppedImage item={tile.previews[0]} />
            )}

            {selectable && (
              <span className="timeline-export-check" aria-hidden="true">
                {checked === tile.photos.length ? "✓" : checked > 0 ? "–" : ""}
              </span>
            )}

            {tile.badge && <span className="tile-badge">{tile.badge}</span>}

            <span className="tile-caption">
              <strong>{tile.title}</strong>
              {roomy && tile.detail && <small>{tile.detail}</small>}
            </span>
          </button>
        );
      })}

      {grid.hidden > 0 && (
        <button
          type="button"
          className="night-more"
          style={{ left: left + width / 2, top: bottom - grid.rows * (grid.size + TILE_GAP) - MORE_ROOM + 2 }}
          onClick={() => onZoomInto(bucket.start, bucket.end)}
        >
          +{grid.hidden} more
        </button>
      )}
    </>
  );
}
