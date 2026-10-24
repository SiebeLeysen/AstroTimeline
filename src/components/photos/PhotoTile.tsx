import { Photo } from "../../types/photo";
import { stageLabel } from "./stages";

export interface Tile {
  key: string;
  members: Photo[];
  lead: Photo;
}

interface Props {
  tile: Tile;
  image?: string;
  selected: boolean;
  checked: boolean;
  selectMode: boolean;
  missing: boolean;
  onClick: () => void;
  onOpen: () => void;
  onRemove: () => void;
}

export function PhotoTile({ tile, image, selected, checked, selectMode, missing, onClick, onOpen, onRemove }: Props) {
  const photo = tile.lead;
  const stacked = tile.members.length > 1;
  const imageName = photo.file_path.split(/[\\/]/).pop() ?? photo.file_path;

  return (
    <div
      className={`photo-library-card ${stacked ? "photo-stack" : ""} ${selected ? "selected-photo" : ""} ${checked ? "photo-checked" : ""}`}
      onClick={onClick}
      onDoubleClick={() => !selectMode && onOpen()}
    >
      {selectMode ? (
        <span className={`photo-check ${checked ? "photo-check-on" : ""}`}>{checked && "\u2713"}</span>
      ) : (
        <button
          className="delete-button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          {"\u2715"}
        </button>
      )}

      {stacked && <span className="stack-badge">{tile.members.length} images</span>}

      <div className="photo-placeholder compact-photo">
        {image && <img className="library-image" src={image} alt={photo.target_name ?? "Astrophotography"} />}
      </div>

      <div className="photo-library-content">
        <h3>{photo.target_name?.trim() ? photo.target_name : "Untitled Target"}</h3>
        <p className="photo-file-name" title={imageName}>{imageName}</p>

        {missing && <span className="gap-badge gap-under">File missing</span>}

        {stacked && (
          <span className="photo-stages">{tile.members.map((m) => stageLabel(m.stage)).join(" + ")}</span>
        )}

        {!stacked && photo.stage && <span className="gap-badge">{stageLabel(photo.stage)}</span>}

        <p className="photo-date">
          {photo.capture_date ? new Date(photo.capture_date).toLocaleDateString() : "Unknown Date"}
        </p>

        {photo.notes && <p className="photo-description">{photo.notes}</p>}
      </div>
    </div>
  );
}
