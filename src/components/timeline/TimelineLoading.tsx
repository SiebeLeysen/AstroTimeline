import type { CSSProperties } from "react";

// Where each star sits along the axis (%) and how far its stem reaches (% of the height).
const STARS = [
  { at: 13, reach: 26 },
  { at: 24, reach: -18 },
  { at: 37, reach: 31 },
  { at: 50, reach: -27 },
  { at: 62, reach: 17 },
  { at: 75, reach: -32 },
  { at: 87, reach: 23 },
];

// The axis runs from 6% to 94% and the comet takes one sweep to cross it.
const AXIS_START = 6;
const AXIS_SPAN = 88;
const SWEEP_SECONDS = 2.6;

// A timeline drawn in starlight: a comet sweeps the axis and each star brightens as it passes.
// Wordless on purpose; the page announces the load to screen readers.
export function TimelineLoading() {
  return (
    <div
      className="timeline-loading"
      aria-hidden="true"
      style={{ "--sweep": `${SWEEP_SECONDS}s` } as CSSProperties}
    >
      <div className="timeline-loading-axis" />

      {STARS.map(({ at, reach }) => (
        <div
          key={at}
          className={`timeline-loading-star ${reach < 0 ? "below" : "above"}`}
          style={{
            left: `${at}%`,
            "--reach": Math.abs(reach),
            "--lit": `${((at - AXIS_START) / AXIS_SPAN) * SWEEP_SECONDS - 0.2}s`,
          } as CSSProperties}
        >
          <span className="timeline-loading-stem" />
          <span className="timeline-loading-point" />
          <span className="timeline-loading-node" />
        </div>
      ))}

      <div className="timeline-loading-track">
        <div className="timeline-loading-comet" />
      </div>
    </div>
  );
}
