import { Photo } from "../../types/photo";
import { stageLabel } from "./stages";
import { integrationSeconds } from "../../services/sessionService";
import { formatDuration } from "../../utils/format";

export interface Tile {
  key: string;
  members: Photo[];
  lead: Photo;
}

interface Props {
  tile: Tile;
  image?: string;
  imageLoading?: boolean;
  targetLabel?: string;
  selected: boolean;
  checked: boolean;
  selectMode: boolean;
  missing: boolean;
  onClick: () => void;
  onOpen: () => void;
  onRemove: () => void;
}

export function PhotoTile({ tile, image, imageLoading, targetLabel, selected, checked, selectMode, missing, onClick, onOpen, onRemove }: Props) {
  const photo = tile.lead;
  const stacked = tile.members.length > 1;
  const imageName = photo.file_path.split(/[\\/]/).pop() ?? photo.file_path;
  const name = targetLabel ?? (photo.target_name?.trim() || "Untitled Target");
  const integration = integrationSeconds(tile.members);

  return (
    <div
      className={`photo-library-card ${stacked ? "photo-stack" : ""} ${selected ? "selected-photo" : ""} ${checked ? "photo-checked" : ""}`}
      data-photo-id={photo.id}
      onClick={onClick}
      onDoubleClick={() => !selectMode && onOpen()}
    >
      {selectMode ? (
        <span className={`photo-check ${checked ? "photo-check-on" : ""}`}>{checked && "\u2713"}</span>
      ) : (
        <button
          className="delete-button"
          aria-label={`Remove ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          {"\u2715"}
        </button>
      )}

      <div className={`photo-placeholder photo-library-preview ${image ? "photo-library-preview-loaded" : imageLoading ? "loading-shimmer" : ""}`}>
        {image ? (
          <img className="library-image" src={image} alt={name} />
        ) : (
          <span className="photo-preview-message">
            {missing ? "File missing" : imageLoading ? "Loading preview..." : "Preview unavailable"}
          </span>
        )}
      </div>

      <div className="photo-library-content">
        <h3 title={name}>{name}</h3>
        {photo.target_name?.trim() && photo.target_name !== name && (
          <p className="photo-catalogue-name">{photo.target_name}</p>
        )}
        <p className="photo-file-name" title={imageName}>{imageName}</p>

        {missing && <span className="gap-badge gap-under">File missing</span>}

        {stacked && <span className="stack-badge">{tile.members.length} images</span>}

        {stacked && (
          <span className="photo-stages">{tile.members.map((m) => stageLabel(m.stage)).join(" + ")}</span>
        )}

        {!stacked && photo.stage && <span className="gap-badge">{stageLabel(photo.stage)}</span>}

        <div className="photo-card-meta">
          <span className="photo-date">
            {photo.capture_date
              ? new Date(photo.capture_date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
              : "Unknown date"}
          </span>
          {integration > 0 && <span className="photo-integration">{formatDuration(integration)}</span>}
        </div>

        {photo.notes && <p className="photo-description">{photo.notes}</p>}
      </div>
    </div>
  );
}
