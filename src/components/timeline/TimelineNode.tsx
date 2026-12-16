import type { CSSProperties } from "react";
import { TimelineItem } from "../../types/timeline";
import { VisibilityBadge } from "../VisibilityBadge";
import { isPortraitPhoto } from "./photoLayout";
import {
  formatEventDate,
  formatEventTime,
} from "../../services/astronomy/eventService";

interface Props {
  item: TimelineItem;
  left: number;
  lane: "top" | "bottom";
  connectorLength: number;
  selected: boolean;
  leaving?: boolean;
  compact?: boolean;
  dense?: boolean;
  onClick: () => void;
  exportSelection?: ExportSelection;
}

export interface ExportSelection {
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

export const COMPACT_WIDTH = 180;

export function TimelineNode({
  item,
  left,
  lane,
  connectorLength,
  selected,
  leaving,
  compact,
  dense,
  onClick,
  exportSelection,
}: Props) {
  const connector = (
    <div
      className="timeline-connector"
      style={{
        top: lane === "top" ? -connectorLength : 0,
        height: connectorLength,
      }}
    />
  );

  const isEvent = item.type === "event";
  const exportSelectable = !!exportSelection && !isEvent;
  const exportChecked = exportSelectable && exportSelection.selectedIds.has(item.id);
  const portrait = isPortraitPhoto(item);
  const preview = item.image && (
    <img
      src={item.image}
      alt={item.title}
      className="thumbnail"
    />
  );

  // Future events keep a small dated card; the details panel has the rest.
  const compactCard = (
    <div
      onClick={onClick}
      className={`node-card node-card-compact event-card ${selected ? "node-card-selected" : ""}`}
    >
      <div className="timeline-card-date">{formatEventDate(item.timestamp)}</div>
      <div className="timeline-card-title">
        {item.favorite && <span className="card-star">{"\u2605"} </span>}

        {item.title}
      </div>
    </div>
  );

  const card = (
    <div
      onClick={onClick}
      data-timeline-photo-id={!isEvent ? item.id : undefined}
      role={exportSelectable ? "checkbox" : undefined}
      aria-checked={exportSelectable ? exportChecked : undefined}
      aria-label={exportSelectable ? `Include ${item.title} in export` : undefined}
      tabIndex={exportSelectable ? 0 : undefined}
      onKeyDown={exportSelectable ? (e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onClick();
        }
      } : undefined}
      className={`node-card ${exportSelectable ? "export-selectable" : ""} ${exportChecked ? "export-checked" : ""} ${dense ? "node-card-dense" : ""} ${!isEvent && !item.image ? "photo-card-no-preview" : ""} ${portrait ? "photo-card-portrait" : ""} ${isEvent
        ? "event-card"
        : "photo-card"
        } ${selected
          ? "node-card-selected"
          : ""
        }`}
    >
      {exportSelectable && <span className="timeline-export-check" aria-hidden="true">{exportChecked ? "\u2713" : ""}</span>}
      {isEvent ? preview : item.image && (
        <div
          className="timeline-photo-preview"
          style={portrait ? ({ "--photo-aspect": item.imageAspect } as CSSProperties) : undefined}
        >
          <img
            src={item.image}
            alt=""
            aria-hidden="true"
            className="timeline-photo-ambient"
          />
          {preview}
        </div>
      )}

      <div className="timeline-card-content">
        <div className="timeline-card-title">
          {item.favorite && (
            <span className="card-star">{"\u2605"} </span>
          )}

          {item.title}
        </div>

        <div className="timeline-card-date">
          {formatEventDate(item.timestamp)}

          {!isEvent && <span className="timeline-photo-kind">Photo</span>}

          {isEvent && item.hasTime && (
            <span className="timeline-card-time">
              {formatEventTime(item.timestamp)}
            </span>
          )}
        </div>

        {isEvent && item.source && (
          <div className="timeline-card-source">
            {item.source}
          </div>
        )}

        {isEvent && (
          <VisibilityBadge
            visible={item.visible}
            note={item.visibilityNote}
          />
        )}
      </div>
    </div>
  );

  // Top: card above the axis; bottom: card below it. Colour tells photos from events.
  return (
    <div
      className={`timeline-node timeline-node-${lane} timeline-node-${item.type} ${leaving ? "timeline-node-leaving" : ""}`}
      style={{
        left: compact
          ? `calc(${left}px - ${COMPACT_WIDTH / 2}px)`
          : `calc(${left}px - var(--card-w) / 2)`,
        width: compact ? COMPACT_WIDTH : undefined,
      }}
    >
      {connector}

      <div className="timeline-dot" />

      <div
        className="timeline-node-body"
        style={{
          transform:
            lane === "top"
              ? `translateY(calc(-100% - ${connectorLength}px))`
              : `translateY(${connectorLength}px)`,
        }}
      >
        {compact ? compactCard : card}
      </div>
    </div>
  );
}