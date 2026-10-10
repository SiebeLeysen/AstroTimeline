interface Props {
  selected?: string;
}

export default function DetailsPanel({
  selected,
}: Props) {
  return (
    <aside className="details-panel">
      <h2>Details</h2>

      {selected ? (
        <div>
          Selected object
        </div>
      ) : (
        <div>
          Select an item
        </div>
      )}
    </aside>
  );
}