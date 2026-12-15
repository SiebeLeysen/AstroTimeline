export function TimelineLoading() {
  return (
    <div className="timeline-loading" aria-hidden="true">
      <div className="timeline-loading-axis" />
      {[0, 1, 2, 3].map((index) => (
        <div className={`timeline-loading-card timeline-loading-card-${index}`} key={index}>
          <div className="timeline-loading-preview loading-shimmer" />
          <div className="timeline-loading-line loading-shimmer" />
          <div className="timeline-loading-line short loading-shimmer" />
        </div>
      ))}
    </div>
  );
}
