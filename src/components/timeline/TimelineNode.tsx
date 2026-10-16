import { TimelineItem } from "../../types/timeline";
import { VisibilityBadge } from "../VisibilityBadge";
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
}

export const COMPACT_WIDTH = 150;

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

  // Future events only show a name; the details panel has the rest.
  const compactCard = (
    <div
      onClick={onClick}
      className={`node-card node-card-compact event-card ${selected ? "node-card-selected" : ""}`}
    >
      <div className="timeline-card-title">
        {item.favorite && <span className="card-star">{"\u2605"} </span>}

        {item.title}
      </div>
    </div>
  );

  const card = (
    <div
      onClick={onClick}
      className={`node-card ${dense ? "node-card-dense" : ""} ${isEvent
        ? "event-card"
        : "photo-card"
        } ${selected
          ? "node-card-selected"
          : ""
        }`}
    >
      {item.image && (
        <img
          src={item.image}
          alt={item.title}
          className="thumbnail"
        />
      )}

      <div className="timeline-card-title">
        {item.favorite && (
          <span className="card-star">{"\u2605"} </span>
        )}

        {item.title}
      </div>

      <div className="timeline-card-date">
        {formatEventDate(item.timestamp)}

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