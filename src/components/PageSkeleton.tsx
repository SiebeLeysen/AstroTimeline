// Shown while a page's code or first data is on its way, in the shape of the shared
// page header, so a page never opens blank. Pages that already show their header pass
// header={false} to fill only the content area.
export function PageSkeleton({ rows = 3, header = true }: { rows?: number; header?: boolean }) {
  return (
    <div className={`page-skeleton ${header ? "" : "page-skeleton-body"}`} aria-busy="true" aria-label="Loading">
      {header && <div className="page-skeleton-eyebrow loading-shimmer" />}
      {header && <div className="page-skeleton-title loading-shimmer" />}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="page-skeleton-block loading-shimmer" />
      ))}
    </div>
  );
}
