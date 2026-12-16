import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { TimelineItem } from "../../types/timeline";
import { ExportSelection } from "./exportSelection";
import { TimelineDetailsCard } from "./TimelineDetailsCard";
import { TimelineAxis } from "./TimelineAxis";
import { useTimelineWheel } from "./useTimelineWheel";
import { DAY_MS } from "./timelineScale";
import { NightColumn } from "./NightTiles";
import { OverviewStrip } from "./OverviewStrip";
import {
  LEVEL_ZOOM,
  MAX_PX_PER_DAY,
  MIN_PX_PER_DAY,
  ZoomLevel,
  bucketNights,
  groupNights,
  levelFor,
  nextLevel,
  packEventChips,
} from "./nightLayout";
import { useAppearance } from "../AppearanceProvider";
import { DaylightSky } from "../DaylightSky";

interface Props {
  items: TimelineItem[];
  exportSelection?: ExportSelection;

  selectedItem: TimelineItem | null;

  onSelect: (item: TimelineItem | null) => void;

  onToggleFavorite: () => void;
  onDeleteEvent: () => void;
  onOpenImage: () => void;
}

const LEVELS: { level: ZoomLevel; label: string }[] = [
  { level: "years", label: "Years" },
  { level: "months", label: "Months" },
  { level: "nights", label: "Nights" },
];

// Room kept free at the top for the today label.
const TOP_ROOM = 30;
// Between the bottom tile row and the axis: the moon phases.
const MOON_ROOM = 32;
const CHIP_ROW = 26;

const startOfDay = (time: number) => {
  const d = new Date(time);

  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

function rangeLabel(start: number, end: number) {
  const a = new Date(start);
  const b = new Date(end);
  const month = (d: Date, year: boolean) =>
    d.toLocaleDateString(undefined, { month: "short", ...(year ? { year: "numeric" } : {}) });

  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return month(a, true);

  return `${month(a, a.getFullYear() !== b.getFullYear())} – ${month(b, true)}`;
}

// Photos gathered per night, month or week as previews above the axis, events labelled below it,
// and an overview of all years on top to move around in.
export function HorizontalTimeline({
  items,
  selectedItem,
  onSelect,
  onToggleFavorite,
  onDeleteEvent,
  onOpenImage,
  exportSelection,
}: Props) {
  const { now } = useAppearance();
  const [pxPerDay, setPxPerDay] = useState(LEVEL_ZOOM.months);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scrollLeft, setScrollLeft] = useState(0);
  const frame = useRef(0);
  // The moment kept in place while zooming or resizing, and where on screen it stays.
  const anchor = useRef<{ time: number; offset: number } | null>(null);
  const centre = useRef<number | null>(null);

  const photos = useMemo(() => items.filter((item) => item.type === "photo"), [items]);
  const events = useMemo(() => items.filter((item) => item.type === "event"), [items]);
  const nights = useMemo(() => groupNights(photos), [photos]);

  const times = items.map((item) => item.timestamp.getTime());
  const rangeStart = startOfDay(Math.min(...times, now.getTime())) - 20 * DAY_MS;
  const rangeEnd = startOfDay(Math.max(...times, now.getTime())) + 21 * DAY_MS;
  const rangeDays = (rangeEnd - rangeStart) / DAY_MS;

  const fit = size.width > 0 ? size.width / rangeDays : MIN_PX_PER_DAY;
  const minPx = Math.min(MAX_PX_PER_DAY, Math.max(MIN_PX_PER_DAY, fit));
  const px = Math.min(MAX_PX_PER_DAY, Math.max(minPx, pxPerDay));
  const level = levelFor(px);
  const width = rangeDays * px;

  const x = (time: number) => ((time - rangeStart) / DAY_MS) * px;
  const timeAt = (left: number) => rangeStart + (left / px) * DAY_MS;

  useEffect(() => {
    const el = scrollRef.current;
    const wrapper = wrapperRef.current;

    if (!el || !wrapper) return;

    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(update);

    observer.observe(el);
    observer.observe(wrapper);
    update();

    return () => observer.disconnect();
  }, [items.length > 0]);

  // Keeps the anchored moment, or the one in the middle, in place whenever the scale changes.
  useLayoutEffect(() => {
    const el = scrollRef.current;

    if (!el || !size.width || !items.length) return;

    const latest = photos.reduce((max, item) => Math.max(max, item.timestamp.getTime()), 0);
    const target = anchor.current ?? {
      time: centre.current ?? (latest || now.getTime()),
      offset: size.width / 2,
    };

    anchor.current = null;
    el.scrollLeft = x(target.time) - target.offset;
    centre.current = timeAt(el.scrollLeft + size.width / 2);
    setScrollLeft(el.scrollLeft);
    // x and timeAt follow from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [px, size.width, rangeStart, rangeEnd, items.length > 0]);

  function zoomTo(next: number, time?: number, offset?: number) {
    const el = scrollRef.current;
    const clamped = Math.min(MAX_PX_PER_DAY, Math.max(minPx, next));

    if (el) {
      const at = offset ?? size.width / 2;

      anchor.current = { time: time ?? timeAt(el.scrollLeft + at), offset: at };
    }

    setPxPerDay(clamped);
  }

  useTimelineWheel(scrollRef, (factor, clientX) => {
    const el = scrollRef.current;

    if (!el) return;

    const offset = clientX - el.getBoundingClientRect().left;

    zoomTo(px * factor, timeAt(el.scrollLeft + offset), offset);
  }, items.length > 0);

  function zoomInto(start: Date, end: Date) {
    const days = Math.max((end.getTime() - start.getTime()) / DAY_MS, 1);
    const wanted = Math.max((size.width * 0.6) / days, LEVEL_ZOOM[nextLevel(level)]);

    zoomTo(wanted, (start.getTime() + end.getTime()) / 2);
  }

  function seek(time: number, smooth = false) {
    const el = scrollRef.current;

    if (!el) return;

    const left = x(time) - el.clientWidth / 2;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    el.scrollTo({ left, behavior: smooth && !reduced ? "smooth" : "instant" });
  }

  function selectItem(item: TimelineItem) {
    if (exportSelection) {
      if (item.type === "photo") exportSelection.onToggle(item.id);
    } else {
      onSelect(selectedItem?.id === item.id ? null : item);
    }
  }

  useEffect(() => {
    if (!selectedItem) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSelect(null);
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [selectedItem, onSelect]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  if (items.length === 0) {
    return (
      <div className="empty-library">
        <h2>No timeline items</h2>
        <p>Import photos to populate your timeline.</p>
      </div>
    );
  }

  // Vertical layout: previews above the axis, dates and event labels below it.
  const height = size.height || 500;
  // A short window keeps the previews and drops the event labels; markers still show events.
  const short = height < 340;
  const below = short ? 58 : Math.min(132, Math.max(92, height * 0.22));
  const axisY = height - below;
  const tileBottom = axisY - MOON_ROOM;
  const tileHeight = Math.max(tileBottom - (short ? 8 : TOP_ROOM), 48);
  const chipRows = Math.max(0, Math.floor((height - axisY - 44) / CHIP_ROW));

  // Only what is on screen, and a screen either side, is drawn.
  const drawFrom = scrollLeft - size.width * 0.5;
  const drawTo = scrollLeft + size.width * 1.5;
  const onScreen = (left: number, right = left) => right >= drawFrom && left <= drawTo;

  const buckets = bucketNights(nights, level).filter((bucket) =>
    onScreen(x(bucket.start.getTime()), x(bucket.end.getTime()))
  );
  const visibleNights = nights.filter((night) => onScreen(x(night.date.getTime())));
  const { chips } = packEventChips(events.map((item) => ({ item, left: x(item.timestamp.getTime()) })), chipRows);

  const viewStart = timeAt(scrollLeft);
  const viewEnd = timeAt(scrollLeft + size.width);

  const firstTime = Math.min(...times);
  const lastPhoto = photos.reduce((max, item) => Math.max(max, item.timestamp.getTime()), 0);

  return (
    <section className={`timeline-wrapper timeline-level-${level}`} ref={wrapperRef}>
      <DaylightSky />
      <div className="timeline-navigation" role="group" aria-label="Timeline navigation">
        <strong className="timeline-range">{rangeLabel(viewStart, viewEnd)}</strong>

        <div className="timeline-levels" role="group" aria-label="Detail">
          {LEVELS.map(({ level: option, label }) => (
            <button
              key={option}
              className={level === option ? "active" : ""}
              aria-pressed={level === option}
              disabled={LEVEL_ZOOM[option] < minPx && option !== level && levelFor(minPx) !== option}
              onClick={() => zoomTo(LEVEL_ZOOM[option])}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="timeline-jumps">
          <button onClick={() => seek(firstTime, true)}>First</button>
          <button onClick={() => seek(now.getTime(), true)}>Today</button>
          {lastPhoto > 0 && <button onClick={() => seek(lastPhoto, true)}>Latest photo</button>}
        </div>
      </div>

      <OverviewStrip
        nights={nights}
        events={events}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        viewStart={viewStart}
        viewEnd={viewEnd}
        now={now}
        onSeek={(time) => seek(time)}
      />

      <div className="timeline-stage">
      <div
        className="timeline-scroll"
        ref={scrollRef}
        onScroll={(event) => {
          const left = event.currentTarget.scrollLeft;

          centre.current = timeAt(left + size.width / 2);
          cancelAnimationFrame(frame.current);
          frame.current = requestAnimationFrame(() => setScrollLeft(left));
        }}
        tabIndex={0}
        role="region"
        aria-label="Observation timeline. Use left and right arrow keys to scroll."
      >
        <div className="timeline-canvas" style={{ width, ["--axis-y" as string]: `${axisY}px` }}>
          <TimelineAxis
            start={timeAt(Math.max(drawFrom, 0))}
            end={timeAt(Math.min(drawTo, width))}
            msPerPx={DAY_MS / px}
            now={now}
            position={(date) => x(date.getTime())}
          />

          {visibleNights.map((night) => (
            <i
              key={night.key}
              className="night-dot"
              style={{ left: x(night.date.getTime() + DAY_MS * 0.9) }}
              title={night.date.toLocaleDateString()}
            />
          ))}

          {buckets.map((bucket) => (
            <NightColumn
              key={bucket.key}
              bucket={bucket}
              level={level}
              left={x(bucket.start.getTime())}
              width={x(bucket.end.getTime()) - x(bucket.start.getTime())}
              bottom={tileBottom}
              height={tileHeight}
              selectedId={selectedItem?.id}
              exportSelection={exportSelection}
              onZoomInto={zoomInto}
              onSelect={selectItem}
            />
          ))}

          {events.filter((event) => onScreen(x(event.timestamp.getTime()))).map((event) => (
            <button
              key={event.id}
              type="button"
              className={`event-marker ${event.id === selectedItem?.id ? "selected" : ""}`}
              style={{ left: x(event.timestamp.getTime()) }}
              aria-label={`${event.title}, ${event.timestamp.toLocaleDateString()}`}
              title={event.title}
              onClick={() => selectItem(event)}
            />
          ))}

          {chips.filter((chip) => onScreen(chip.left, chip.left + chip.width)).map((chip) => (
            <button
              key={chip.item.id}
              type="button"
              className={`event-chip ${chip.item.timestamp > now ? "event-chip-future" : ""} ${chip.item.id === selectedItem?.id ? "selected" : ""}`}
              style={{ left: chip.left, top: axisY + 40 + chip.row * CHIP_ROW, maxWidth: chip.width }}
              onClick={() => selectItem(chip.item)}
              tabIndex={-1}
            >
              {chip.item.favorite && <span className="card-star">{"★"} </span>}
              {chip.item.title}
            </button>
          ))}
        </div>
      </div>

      {selectedItem && (
        <div className="timeline-inspector">
          <TimelineDetailsCard
            item={selectedItem}
            maxHeight={Math.max(size.height - 24, 220)}
            onClose={() => onSelect(null)}
            onToggleFavorite={onToggleFavorite}
            onDelete={onDeleteEvent}
            onOpenImage={onOpenImage}
          />
        </div>
      )}
      </div>

      <div className="timeline-footer">
        <div className="timeline-legend">
          <span><i className="legend-dot photo" /> {level === "years" ? "Months" : level === "months" ? "Nights" : "Photos"}</span>
          {!exportSelection && <span><i className="legend-dot event" /> Events</span>}
        </div>
        <span className="timeline-navigation-hint">
          Scroll to explore · pinch or Shift + scroll to zoom · click a tile to look closer
        </span>
      </div>
    </section>
  );
}
