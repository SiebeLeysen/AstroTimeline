interface Props {
  duplicateCount: number;
  missingCount: number;
  onRemoveDuplicates: () => void;
  onLocateMissing: () => void;
  onRemoveMissing: () => void;
}

export function LibraryBanners({ duplicateCount, missingCount, onRemoveDuplicates, onLocateMissing, onRemoveMissing }: Props) {
  return (
    <>
      {duplicateCount > 0 && (
        <div className="missing-banner">
          <span>
            {duplicateCount} duplicate cop{duplicateCount === 1 ? "y" : "ies"} in the library (same file name and size).
          </span>

          <button className="close-button" onClick={onRemoveDuplicates}>
            Remove duplicates
          </button>
        </div>
      )}

      {missingCount > 0 && (
        <div className="missing-banner">
          <span>
            {missingCount} photo{missingCount === 1 ? "" : "s"} can no longer be found on disk.
          </span>

          <button className="close-button" onClick={onLocateMissing}>
            Locate folder
          </button>

          <button className="close-button" onClick={onRemoveMissing}>
            Remove from library
          </button>
        </div>
      )}
    </>
  );
}
