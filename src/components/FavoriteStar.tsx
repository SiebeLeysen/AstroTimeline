interface Props {
  active: boolean;
  onToggle: () => void;
}

export function FavoriteStar({ active, onToggle }: Props) {
  return (
    <button
      className={`favorite-star ${active ? "active" : ""}`}
      title={active ? "Remove from favorites" : "Add to favorites"}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      {active ? "\u2605" : "\u2606"}
    </button>
  );
}
