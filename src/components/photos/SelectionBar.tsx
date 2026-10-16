interface Props {
  count: number;
  canUngroup: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onEdit: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onRemove: () => void;
}

export function SelectionBar({ count, canUngroup, onSelectAll, onClear, onEdit, onGroup, onUngroup, onRemove }: Props) {
  return (
    <div className="select-bar">
      <strong>{count} selected</strong>

      <button className="close-button" onClick={onSelectAll}>
        Select all
      </button>

      <button className="close-button" onClick={onClear}>
        Clear
      </button>

      <span className="select-spacer" />

      <button className="close-button" onClick={onEdit} disabled={count === 0}>
        Edit
      </button>

      <button className="close-button" onClick={onGroup} disabled={count < 2}>
        Group as one session
      </button>

      <button className="close-button" onClick={onUngroup} disabled={!canUngroup}>
        Ungroup
      </button>

      <button className="confirm-delete-button" onClick={onRemove} disabled={count === 0}>
        Remove
      </button>
    </div>
  );
}
