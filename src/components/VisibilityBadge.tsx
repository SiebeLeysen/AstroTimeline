interface Props {
  visible?: boolean | null;
  note?: string;
}

export function VisibilityBadge({ visible, note }: Props) {
  if (visible === true) {
    return (
      <span className="visibility-badge visible" title={note}>
        Visible from your location
      </span>
    );
  }

  if (visible === false) {
    return (
      <span className="visibility-badge hidden" title={note}>
        Not visible from your location
      </span>
    );
  }

  return note ? (
    <span className="visibility-badge unknown">{note}</span>
  ) : null;
}
