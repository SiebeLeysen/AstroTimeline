import { TimelineItem } from "../../types/timeline";
import {
  formatEventDate,
  formatEventTime,
} from "../../services/astronomy/eventService";

// Rows shown before the "more" button appears.
export const BUNDLE_COLLAPSED_ROWS = 3;

interface Props {
  items: TimelineItem[];
  left: number;
  lane: "top" | "bottom";
  connectorLength: number;
  expanded: boolean;
  selectedId?: string;
  leaving?: boolean;
  onToggleExpand: () => void;
  onSelect: (item: TimelineItem) => void;
}

// Everything that happened on one day, stacked in a single card.
export function TimelineBundleNode({
  items,
  left,
  lane,
  connectorLength,
  expanded,
  selectedId,
  leaving,
  onToggleExpand,
  onSelect,
}: Props) {
  const shown = expanded ? items : items.slice(0, BUNDLE_COLLAPSED_ROWS);
  const hiddenCount = items.length - BUNDLE_COLLAPSED_ROWS;

  return (
    <div
      className={`timeline-node timeline-node-${lane} timeline-node-bundle ${leaving ? "timeline-node-leaving" : ""}`}
      style={{ left: `calc(${left}px - var(--card-w) / 2)` }}
    >
      <div
        className="timeline-connector"
        style={{
          top: lane === "top" ? -connectorLength : 0,
          height: connectorLength,
        }}
      />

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
        <div className="bundle-card">
          <div className="bundle-header">
            <strong>{formatEventDate(items[0].timestamp)}</strong>

            <span className="bundle-count">{items.length}</span>
          </div>

          <div className={`bundle-rows ${expanded ? "bundle-rows-expanded" : ""}`}>
            {shown.map((item) => (
              <div
                key={item.id}
                className={`bundle-row ${item.type} ${selectedId === item.id ? "selected" : ""}`}
                onClick={() => onSelect(item)}
              >
                {item.image && (
                  <img className="bundle-thumb" src={item.image} alt="" />
                )}

                <span className="bundle-title">
                  {item.favorite && <span className="card-star">{"\u2605"} </span>}
                  {item.title}
                </span>

                {item.type === "event" && item.hasTime && (
                  <span className="bundle-time">{formatEventTime(item.timestamp)}</span>
                )}
              </div>
            ))}
          </div>

          {hiddenCount > 0 && (
            <button className="bundle-more" onClick={onToggleExpand}>
              {expanded ? "Show less" : `+${hiddenCount} more`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
