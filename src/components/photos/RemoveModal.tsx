interface Props {
  title: string;
  detail?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

// Library entries only; the image files are never touched.
export function RemoveModal({ title, detail, onConfirm, onCancel }: Props) {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="delete-modal" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>

        {detail && (
          <p>
            <strong>{detail}</strong>
          </p>
        )}

        <div className="delete-warning">
          <strong>Remove from Library</strong>

          <p>The AstroTimeline entries will be deleted.</p>

          <p>The original images remain on disk.</p>
        </div>

        <div className="modal-actions">
          <button className="cancel-button" onClick={onCancel}>
            Keep
          </button>

          <button className="confirm-delete-button" onClick={onConfirm}>
            Remove from Library
          </button>
        </div>
      </div>
    </div>
  );
}
