import { TimelineItem } from "../../types/timeline";
import { VisibilityBadge } from "../VisibilityBadge";
import { FavoriteStar } from "../FavoriteStar";
import { isPortraitPhoto } from "./photoLayout";
import {
  formatEventDate,
  formatEventTime,
} from "../../services/astronomy/eventService";

interface Props {
  item: TimelineItem;
  maxHeight: number;
  wide?: boolean;
  onClose: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
  onOpenImage: () => void;
}

// The selected item's card, enlarged in place instead of opening a side panel.
export function TimelineDetailsCard({
  item,
  maxHeight,
  wide,
  onClose,
  onToggleFavorite,
  onDelete,
  onOpenImage,
}: Props) {
  return (
    <div
      className={`details-card ${wide ? "details-card-wide" : ""} ${isPortraitPhoto(item) ? "details-card-portrait" : ""} ${item.type === "photo" ? "photo-card" : "event-card"}`}
      style={{ maxHeight }}
    >
      <div className="details-card-header">
        <div>
          <div className="details-card-title">{item.title}</div>

          <div className="details-type">
            {item.type === "photo" ? "Photograph" : "Astronomical event"}
          </div>
        </div>

        <div className="details-card-actions">
          {item.type === "event" && (
            <FavoriteStar active={!!item.favorite} onToggle={onToggleFavorite} />
          )}

          <button className="close-button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <div className="details-card-body">
        {item.image && (
          <img
            src={item.image}
            alt={item.title}
            className="details-card-image clickable-image"
            title={item.filePath ? "Click to view full resolution" : undefined}
            onClick={() => item.filePath && onOpenImage()}
          />
        )}

        <div className="details-card-info">
          <div className="details-section">
            <div className="stat-row">
              <span>Date</span>

              <span>{formatEventDate(item.timestamp)}</span>
            </div>

            {item.catalogDesignation && (
              <div className="stat-row">
                <span>Catalogue</span>

                <span>{item.catalogDesignation}</span>
              </div>
            )}

            {item.hasTime && (
              <div className="stat-row">
                <span>Time</span>

                <span>{formatEventTime(item.timestamp)}</span>
              </div>
            )}

            {item.source && (
              <div className="stat-row">
                <span>Source</span>

                <span>{item.source}</span>
              </div>
            )}

            {item.type === "event" && (
              <VisibilityBadge visible={item.visible} note={item.visibilityNote} />
            )}
          </div>

          {item.description && <p className="details-card-description">{item.description}</p>}

          {item.custom && (
            <button className="danger-button" onClick={onDelete}>
              Delete event
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
