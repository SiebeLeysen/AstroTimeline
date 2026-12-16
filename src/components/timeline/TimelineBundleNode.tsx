import { TimelineItem } from "../../types/timeline";
import { ExportSelection } from "./TimelineNode";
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
  exportSelection?: ExportSelection;
}

const shortDate = (date: Date, year = false) =>
  date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

// The card's heading: one date, or the stretch of days it gathers.
export function bundleLabel(items: TimelineItem[]) {
  const first = items[0].timestamp;
  const last = items[items.length - 1].timestamp;

  return sameDay(first, last)
    ? formatEventDate(first)
    : `${shortDate(first)} \u2013 ${shortDate(last, true)}`;
}

// Everything that happened on one day, or over a few crowded days, stacked in a single card.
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
  exportSelection,
}: Props) {
  const shown = expanded ? items : items.slice(0, BUNDLE_COLLAPSED_ROWS);
  const hiddenCount = items.length - BUNDLE_COLLAPSED_ROWS;
  const multiDay = !sameDay(items[0].timestamp, items[items.length - 1].timestamp);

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
            <strong>{bundleLabel(items)}</strong>

            <span className="bundle-count">{items.length}</span>
          </div>

          <div className={`bundle-rows ${expanded ? "bundle-rows-expanded" : ""}`}>
            {shown.map((item) => (
              <div
                key={item.id}
                className={`bundle-row ${item.type} ${selectedId === item.id ? "selected" : ""} ${exportSelection && item.type === "photo" ? "export-selectable" : ""} ${exportSelection?.selectedIds.has(item.id) && item.type === "photo" ? "export-checked" : ""}`}
                role={exportSelection && item.type === "photo" ? "checkbox" : undefined}
                aria-checked={exportSelection && item.type === "photo" ? exportSelection.selectedIds.has(item.id) : undefined}
                aria-label={exportSelection && item.type === "photo" ? `Include ${item.title} in export` : undefined}
                tabIndex={exportSelection && item.type === "photo" ? 0 : undefined}
                onKeyDown={exportSelection && item.type === "photo" ? (e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    onSelect(item);
                  }
                } : undefined}
                onClick={() => onSelect(item)}
              >
                {exportSelection && item.type === "photo" && (
                  <span className="timeline-export-check" aria-hidden="true">
                    {exportSelection.selectedIds.has(item.id) ? "\u2713" : ""}
                  </span>
                )}
                {item.image && (
                  <img className="bundle-thumb" src={item.image} alt="" />
                )}

                <span className="bundle-title">
                  {item.favorite && <span className="card-star">{"\u2605"} </span>}
                  {item.title}
                </span>

                {multiDay ? (
                  <span className="bundle-time bundle-date">{shortDate(item.timestamp)}</span>
                ) : item.type === "event" && item.hasTime && (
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
