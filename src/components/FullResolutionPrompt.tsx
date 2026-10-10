interface Props {
  title: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function FullResolutionPrompt({ title, onConfirm, onCancel }: Props) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="delete-modal" onClick={(e) => e.stopPropagation()}>
        <h2>Open full resolution?</h2>

        <p className="muted">
          {title} will open in a separate window at full resolution.
        </p>

        <div className="modal-actions">
          <button className="cancel-button" onClick={onCancel}>
            Not now
          </button>

          <button className="save-button prompt-confirm" onClick={onConfirm}>
            Open window
          </button>
        </div>
      </div>
    </div>
  );
}
