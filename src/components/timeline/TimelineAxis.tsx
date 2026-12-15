import { moonQuarters, moonStatus, QUARTER_NAMES } from "./moon";
import { DAY_MS, getTicks } from "./timelineScale";

function MoonGlyph({ quarter }: { quarter: number }) {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12">
      <circle
        cx="6"
        cy="6"
        r="5"
        fill={quarter === 2 ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1"
      />
      {quarter === 1 && <path d="M6 1 A5 5 0 0 1 6 11 Z" fill="currentColor" />}
      {quarter === 3 && <path d="M6 1 A5 5 0 0 0 6 11 Z" fill="currentColor" />}
    </svg>
  );
}

interface Props {
  // The first and last moment the canvas shows, and how many ms one pixel covers.
  start: number;
  end: number;
  msPerPx: number;
  now: Date;
  position: (date: Date) => number;
}

// The axis line, date ticks, moon phases and the today marker.
export function TimelineAxis({ start, end, msPerPx, now, position }: Props) {
  const pxPerDay = DAY_MS / msPerPx;
  const ticks = getTicks(start, end, pxPerDay);

  // Quarters only when zoomed in enough; new and full moons alone at medium zoom.
  const moonMarkers = pxPerDay >= 1
    ? moonQuarters(start, end).filter((m) => pxPerDay >= 3 || m.quarter % 2 === 0)
    : [];

  const moonNow = moonStatus(now);

  return (
    <>
      <div className="timeline-axis" />

      {ticks.map((tick) => (
        <div key={tick.time} className="timeline-tick" style={{ left: position(new Date(tick.time)) }}>
          <span>{tick.label}</span>
        </div>
      ))}

      {moonMarkers.map((m) => (
        <div
          key={m.time}
          className="moon-marker"
          style={{ left: position(new Date(m.time)) }}
          title={`${QUARTER_NAMES[m.quarter]}, ${new Date(m.time).toLocaleDateString()}`}
        >
          <MoonGlyph quarter={m.quarter} />
        </div>
      ))}

      <div className="today-marker" style={{ left: position(now) }}>
        <span className="today-label">
          TODAY · {now.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
        </span>
        <span className="today-moon">
          {moonNow.name} {moonNow.illumination}%
        </span>
        <div className="today-line" />
      </div>
    </>
  );
}
