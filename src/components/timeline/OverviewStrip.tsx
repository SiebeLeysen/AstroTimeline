import { PointerEvent, useRef } from "react";

import { TimelineItem } from "../../types/timeline";
import { Night, overviewBars } from "./nightLayout";

interface Props {
  nights: Night[];
  events: TimelineItem[];
  // The whole timeline, and the stretch the main view shows now.
  rangeStart: number;
  rangeEnd: number;
  viewStart: number;
  viewEnd: number;
  now: Date;
  // Centres the main view on this moment.
  onSeek: (time: number) => void;
}

// Every year at once: a bar per week of observing, with a window for what the timeline shows.
// Click or drag it to move the timeline.
export function OverviewStrip({ nights, events, rangeStart, rangeEnd, viewStart, viewEnd, now, onSeek }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const span = Math.max(rangeEnd - rangeStart, 1);
  const { bars, unit } = overviewBars(nights);
  const max = Math.max(...bars.map((bar) => bar.value), 0.0001);
  const fraction = (time: number) => Math.min(1, Math.max(0, (time - rangeStart) / span));
  const weekFraction = (7 * 86400000) / span;

  const years: number[] = [];
  for (let year = new Date(rangeStart).getFullYear() + 1; year <= new Date(rangeEnd).getFullYear(); year++) {
    years.push(new Date(year, 0, 1).getTime());
  }

  function seek(event: PointerEvent<HTMLDivElement>) {
    const box = ref.current?.getBoundingClientRect();

    if (!box || box.width === 0) return;

    onSeek(rangeStart + ((event.clientX - box.left) / box.width) * span);
  }

  const viewLeft = fraction(viewStart);
  const viewWidth = Math.max(fraction(viewEnd) - viewLeft, 0.004);

  return (
    <div
      ref={ref}
      className="overview-strip"
      role="slider"
      tabIndex={0}
      aria-label={`Overview of all years, ${unit === "hours" ? "hours of exposure" : "photos"} per week. Drag to move the timeline.`}
      aria-valuemin={rangeStart}
      aria-valuemax={rangeEnd}
      aria-valuenow={(viewStart + viewEnd) / 2}
      aria-valuetext={new Date((viewStart + viewEnd) / 2).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
      onKeyDown={(event) => {
        const step = (viewEnd - viewStart) / 2;

        if (event.key === "ArrowLeft") onSeek((viewStart + viewEnd) / 2 - step);
        else if (event.key === "ArrowRight") onSeek((viewStart + viewEnd) / 2 + step);
        else return;

        event.preventDefault();
      }}
      onPointerDown={(event) => {
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        seek(event);
      }}
      onPointerMove={(event) => {
        if (dragging.current) seek(event);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
    >
      {years.map((time) => (
        <span key={time} className="overview-year" style={{ left: `${fraction(time) * 100}%` }}>
          {new Date(time).getFullYear()}
        </span>
      ))}

      {bars.map((bar) => (
        <i
          key={bar.start}
          className="overview-bar"
          style={{
            left: `${fraction(bar.start) * 100}%`,
            width: `max(2px, calc(${weekFraction * 100}% - 1px))`,
            height: `${Math.max(8, (bar.value / max) * 100)}%`,
          }}
        />
      ))}

      {events.map((event) => (
        <i key={event.id} className="overview-event" style={{ left: `${fraction(event.timestamp.getTime()) * 100}%` }} />
      ))}

      <i className="overview-today" style={{ left: `${fraction(now.getTime()) * 100}%` }} />

      <div className="overview-window" style={{ left: `${viewLeft * 100}%`, width: `${viewWidth * 100}%` }} />
    </div>
  );
}
