import { useEffect, useRef, useState } from "react";
import { TimelineItem } from "../../types/timeline";
import { TimelineNode } from "./TimelineNode";
import { layoutItems } from "./layout";

interface Props {
  items: TimelineItem[];

  selectedItem: TimelineItem | null;

  onSelect: (item: TimelineItem | null) => void;
}

const DAY_MS = 86400000;
const BASE_WIDTH = 5000;
const CANVAS_PADDING = 250;

type TickUnit = "day" | "week" | "month" | "year";

interface NodeSnapshot {
  item: TimelineItem;
  left: number;
  lane: "top" | "bottom";
  connector: number;
}

function getTicks(start: number, end: number, pxPerDay: number) {
  const unit: TickUnit =
    pxPerDay >= 40 ? "day"
    : pxPerDay >= 8 ? "week"
    : pxPerDay >= 2 ? "month"
    : "year";

  const d = new Date(start);
  d.setHours(0, 0, 0, 0);

  if (unit === "week") {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  } else if (unit === "month") {
    d.setDate(1);
  } else if (unit === "year") {
    d.setMonth(0, 1);
  }

  const ticks: { time: number; label: string }[] = [];

  while (d.getTime() <= end && ticks.length < 2000) {
    if (d.getTime() >= start) {
      ticks.push({
        time: d.getTime(),
        label:
          unit === "year"
            ? String(d.getFullYear())
            : unit === "month"
              ? d.toLocaleDateString(undefined, { month: "short", year: "2-digit" })
              : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
      });
    }

    if (unit === "day") d.setDate(d.getDate() + 1);
    else if (unit === "week") d.setDate(d.getDate() + 7);
    else if (unit === "month") d.setMonth(d.getMonth() + 1);
    else d.setFullYear(d.getFullYear() + 1);
  }

  return ticks;
}

export function HorizontalTimeline({items, selectedItem, onSelect}: Props) {
  const [zoom, setZoom] = useState(1);

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasHeight, setCanvasHeight] = useState(600);

  const snapshots = useRef(new Map<string, NodeSnapshot>());
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [leaving, setLeaving] = useState<NodeSnapshot[]>([]);

  useEffect(() => {
    const el = canvasRef.current;

    if (!el) return;

    const observer = new ResizeObserver(() => setCanvasHeight(el.clientHeight));

    observer.observe(el);
    setCanvasHeight(el.clientHeight);

    return () => observer.disconnect();
  }, [items.length]);

  // Native listener: React's onWheel is passive and cannot preventDefault.
  useEffect(() => {
    const el = scrollRef.current;

    if (!el) return;

    // Ctrl+wheel may arrive without ctrlKey in the webview, so track the key itself.
    let ctrlHeld = false;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Control") ctrlHeld = e.type === "keydown";
    };

    const onBlur = () => {
      ctrlHeld = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();

      const delta = e.deltaY || e.deltaX;

      if (delta === 0) return;

      if (e.shiftKey || e.altKey || e.ctrlKey || ctrlHeld) {
        setZoom((z) =>
          delta < 0
            ? Math.min(z * 1.1, 10)
            : Math.max(z / 1.1, 0.25)
        );

        return;
      }

      el.scrollLeft -= delta;
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);

    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [items.length]);

  const width = BASE_WIDTH * zoom;

  // Today is included so the marker always falls inside the canvas.
  const dates = [
    ...items.map((item) => item.timestamp.getTime()),
    Date.now(),
  ];

  const minDate = Math.min(...dates);
  const maxDate = Math.max(...dates);

  const range = Math.max(maxDate - minDate, DAY_MS);

  const getPosition = (date: Date) => {
    return (
      ((date.getTime() - minDate) / range) *
        (width - CANVAS_PADDING * 2) +
      CANVAS_PADDING
    );
  };

  const msPerPx = range / (width - CANVAS_PADDING * 2);

  const placements = layoutItems(
    items.map((item) => ({ item, left: getPosition(item.timestamp) })),
    canvasHeight / 2 - 8
  );

  const current: NodeSnapshot[] = items.map((item) => {
    const placement = placements.get(item.id);

    return {
      item,
      left: getPosition(item.timestamp),
      lane: placement?.side ?? "top",
      connector: placement?.connector ?? 36,
    };
  });

  // Items filtered out stay on screen briefly so they can fade instead of vanishing.
  useEffect(() => {
    const ids = new Set(items.map((i) => i.id));
    const removed = [...snapshots.current.values()].filter((s) => !ids.has(s.item.id));

    if (removed.length > 0) {
      setLeaving(removed);

      if (leaveTimer.current) clearTimeout(leaveTimer.current);

      leaveTimer.current = setTimeout(() => setLeaving([]), 300);
    }
  }, [items]);

  useEffect(() => {
    snapshots.current = new Map(current.map((s) => [s.item.id, s]));
  });

  useEffect(() => {
    return () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    };
  }, []);

  const ticks =
    items.length > 0
      ? getTicks(
          minDate - CANVAS_PADDING * msPerPx,
          minDate + (width - CANVAS_PADDING) * msPerPx,
          DAY_MS / msPerPx
        )
      : [];

  if (items.length === 0) {
    return (
      <div className="empty-library">
        <h2>No timeline items</h2>
        <p>
          Import photos to populate your timeline.
        </p>
      </div>
    );
  }

  return (
    <section className="timeline-wrapper">

      <div
        className="timeline-scroll"
        ref={scrollRef}
      >
        <div
          className="timeline-canvas"
          ref={canvasRef}
          style={{
            width,
          }}
        >
          <div className="timeline-legend">
            <span><i className="legend-dot photo" /> Photos</span>
            <span><i className="legend-dot event" /> Events</span>
          </div>

          <div className="timeline-axis" />

          {ticks.map((tick) => (
            <div
              key={tick.time}
              className="timeline-tick"
              style={{ left: getPosition(new Date(tick.time)) }}
            >
              <span>{tick.label}</span>
            </div>
          ))}

          {/* TODAY */}
          <div
            className="today-marker"
            style={{
              left: getPosition(new Date()),
            }}
          >
            <span className="today-label">
              TODAY · {new Date().toLocaleDateString(undefined, {
                day: "numeric",
                month: "short",
              })}
            </span>

            <div className="today-line" />
          </div>

          {current.map((node) => (
            <TimelineNode
              key={node.item.id}
              item={node.item}
              left={node.left}
              lane={node.lane}
              connectorLength={node.connector}
              selected={selectedItem?.id === node.item.id}
              onClick={() =>
                onSelect(
                  selectedItem?.id === node.item.id ? null : node.item
                )
              }
            />
          ))}

          {leaving
            .filter((node) => !items.some((i) => i.id === node.item.id))
            .map((node) => (
              <TimelineNode
                key={`leaving-${node.item.id}`}
                item={node.item}
                left={node.left}
                lane={node.lane}
                connectorLength={node.connector}
                selected={false}
                leaving
                onClick={() => undefined}
              />
            ))}
        </div>
      </div>
    </section>
  );
}