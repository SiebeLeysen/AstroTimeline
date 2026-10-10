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
  onClick: () => void;
}

export function TimelineNode({
  item,
  left,
  lane,
  connectorLength,
  selected,
  leaving,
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

  const card = (
    <div
      onClick={onClick}
      className={`node-card ${isEvent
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
      style={{ left: `calc(${left}px - var(--card-w) / 2)` }}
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
        {card}
      </div>
    </div>
  );
}