import { useEffect, useRef, useState } from "react";
import { TimelineItem } from "../../types/timeline";
import { COMPACT_WIDTH, TimelineNode } from "./TimelineNode";
import { BUNDLE_COLLAPSED_ROWS, TimelineBundleNode } from "./TimelineBundleNode";
import { layoutItems } from "./layout";
import { moonQuarters, moonStatus, QUARTER_NAMES } from "./moon";
import { TimelineDetailsCard } from "./TimelineDetailsCard";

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
  items: TimelineItem[];

  selectedItem: TimelineItem | null;

  onSelect: (item: TimelineItem | null) => void;

  onToggleFavorite: () => void;
  onDeleteEvent: () => void;
  onOpenImage: () => void;
}

const DAY_MS = 86400000;
const EXPANDED_WIDTH = 340;
const EXPANDED_WIDE = 620;

// Rough height of the enlarged card, used to keep it inside the visible area.
function estimateCardHeight(item: TimelineItem, wide: boolean) {
  const rows = 1 + (item.hasTime ? 1 : 0) + (item.source ? 1 : 0);
  const description = item.description ? Math.ceil(item.description.length / 42) * 22 + 16 : 0;

  const info =
    rows * 28 +
    (item.type === "event" ? 34 : 0) +
    (item.visibilityNote ? 44 : 0) +
    description +
    (item.custom ? 50 : 0);
  const image = item.image ? (wide ? 235 : 182) : 0;

  return 70 + (wide ? Math.max(image, info) : image + info);
}
const BASE_WIDTH = 5000;
const CANVAS_PADDING = 250;

type TickUnit = "day" | "week" | "month" | "year";

interface NodeSnapshot {
  id: string;
  left: number;
  lane: "top" | "bottom";
  connector: number;
  height: number;
  // A single item, or a bundle of everything that happened on one day.
  item?: TimelineItem;
  bundle?: { key: string; items: TimelineItem[] };
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function isCompact(item: TimelineItem) {
  return item.type === "event" && item.timestamp.getTime() > Date.now();
}

// Rough card heights, used only to decide how many rows fit.
function itemHeight(item: TimelineItem, dense: boolean) {
  if (isCompact(item)) return 46;

  if (item.type === "event") return 135;

  if (dense) return item.image ? 118 : 70;

  return item.image ? 185 : 95;
}

function bundleHeight(count: number, expanded: boolean) {
  const rows = expanded ? count : Math.min(count, BUNDLE_COLLAPSED_ROWS);
  const more = count > BUNDLE_COLLAPSED_ROWS ? 28 : 0;

  return 40 + Math.min(rows * 38, 230) + more;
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

export function HorizontalTimeline({
  items,
  selectedItem,
  onSelect,
  onToggleFavorite,
  onDeleteEvent,
  onOpenImage,
}: Props) {
  const [zoom, setZoom] = useState(1);

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasHeight, setCanvasHeight] = useState(600);

  const snapshots = useRef(new Map<string, NodeSnapshot>());
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [leaving, setLeaving] = useState<NodeSnapshot[]>([]);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());

  function toggleDay(key: string) {
    setExpandedDays((currentDays) => {
      const next = new Set(currentDays);

      if (next.has(key)) next.delete(key);
      else next.add(key);

      return next;
    });
  }

  useEffect(() => {
    const el = canvasRef.current;

    if (!el) return;

    const observer = new ResizeObserver(() => setCanvasHeight(el.clientHeight));

    observer.observe(el);
    setCanvasHeight(el.clientHeight);

    return () => observer.disconnect();
  }, [items.length]);

  // The estimate can be short, so the real height of the enlarged card decides where it sits.
  const cardBodyRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{ id: string; height: number } | null>(null);

  useEffect(() => {
    const el = cardBodyRef.current;
    const id = selectedItem?.id;

    if (!el || !id) {
      setMeasured(null);

      return;
    }

    const update = () => setMeasured({ id, height: el.offsetHeight });

    update();

    const observer = new ResizeObserver(update);

    observer.observe(el);

    return () => observer.disconnect();
  }, [selectedItem?.id]);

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
      // Let a scrollable details card scroll itself instead of moving the timeline.
      const card = (e.target as HTMLElement).closest?.(".details-card") as HTMLElement | null;

      if (card && card.scrollHeight > card.clientHeight) {
        // Scrolled by hand: the browser blocks native scrolling once a gesture began on the timeline.
        e.preventDefault();
        card.scrollTop += e.deltaY;

        return;
      }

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

  // Items from the same day share one card so they cannot pile up.
  const days = new Map<string, TimelineItem[]>();

  [...items]
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
    .forEach((item) => {
      const key = dayKey(item.timestamp);

      days.set(key, [...(days.get(key) ?? []), item]);
    });

  // Photo cards shrink only when full-size ones cannot be stacked without overlapping.
  const makeEntries = (dense: boolean) =>
    [...days.entries()].map(([key, list]) =>
      list.length === 1
        ? {
            id: list[0].id,
            left: getPosition(list[0].timestamp),
            height: itemHeight(list[0], dense),
            width: isCompact(list[0]) ? COMPACT_WIDTH : undefined,
            item: list[0],
          }
        : {
            id: `bundle-${key}`,
            left: getPosition(list[0].timestamp),
            height: bundleHeight(list.length, expandedDays.has(key)),
            bundle: { key, items: list },
          }
    );

  const halfHeight = canvasHeight / 2 - 8;

  const runLayout = (list: ReturnType<typeof makeEntries>) =>
    layoutItems(
      list.map(({ id, left, height, width }) => ({ id, left, height, width })),
      halfHeight
    );

  let dense = false;
  let entries = makeEntries(false);
  let layout = runLayout(entries);

  if (layout.overflowed) {
    dense = true;
    entries = makeEntries(true);
    layout = runLayout(entries);
  }

  const placements = layout.placements;

  const current: NodeSnapshot[] = entries.map((entry) => {
    const placement = placements.get(entry.id);

    return {
      ...entry,
      lane: placement?.side ?? "top",
      connector: placement?.connector ?? 36,
    };
  });

  // Items filtered out stay on screen briefly so they can fade instead of vanishing.
  useEffect(() => {
    const ids = new Set(current.map((s) => s.id));
    const removed = [...snapshots.current.values()].filter((s) => !ids.has(s.id));

    if (removed.length > 0) {
      setLeaving(removed);

      if (leaveTimer.current) clearTimeout(leaveTimer.current);

      leaveTimer.current = setTimeout(() => setLeaving([]), 300);
    }
  }, [items]);

  useEffect(() => {
    snapshots.current = new Map(current.map((s) => [s.id, s]));
  });

  useEffect(() => {
    return () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!selectedItem) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSelect(null);
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [selectedItem]);

  // The card the selection grows out of: its own node, or the day bundle holding it.
  const selectedNode = selectedItem
    ? current.find(
        (n) =>
          n.item?.id === selectedItem.id ||
          n.bundle?.items.some((i) => i.id === selectedItem.id)
      )
    : undefined;

  // The enlarged card never leaves the visible area: it flips to the free side of the
  // axis first, then spreads sideways, and only then scrolls.
  const bound = canvasHeight / 2 - 8;
  const view = scrollRef.current;
  const viewLeft = view?.scrollLeft ?? 0;
  const viewWidth = view?.clientWidth ?? width;

  let expanded: {
    wide: boolean;
    cardWidth: number;
    left: number;
    shiftX: number;
    lane: "top" | "bottom";
    transform: string;
    connectorTop: number;
    connectorHeight: number;
  } | null = null;

  if (selectedItem && selectedNode) {
    const maxWidth = viewWidth - 24;
    const wide = estimateCardHeight(selectedItem, false) > bound * 2 && maxWidth >= 480;
    const cardWidth = Math.min(wide ? EXPANDED_WIDE : EXPANDED_WIDTH, maxWidth);
    const measuredHeight = measured && measured.id === selectedItem.id ? measured.height : null;
    const height = Math.min(measuredHeight ?? estimateCardHeight(selectedItem, wide), bound * 2);

    const desiredLeft = selectedNode.left - cardWidth / 2;
    const clampedLeft = Math.min(
      Math.max(desiredLeft, viewLeft + 12),
      viewLeft + viewWidth - 12 - cardWidth
    );

    const { lane, connector } = selectedNode;
    const fits = connector + height <= bound;

    let transform: string;
    let connectorTop = 0;
    let connectorHeight = 0;

    if (lane === "top") {
      if (fits) {
        transform = `translateY(calc(-100% - ${connector}px))`;
        connectorTop = -connector;
        connectorHeight = connector;
      } else {
        transform = `translateY(${-bound}px)`;
        connectorTop = Math.min(-bound + height, 0);
        connectorHeight = Math.max(bound - height, 0);
      }
    } else if (fits) {
      transform = `translateY(${connector}px)`;
      connectorHeight = connector;
    } else {
      transform = `translateY(calc(${bound}px - 100%))`;
      connectorHeight = Math.max(bound - height, 0);
    }

    expanded = {
      wide,
      cardWidth,
      left: desiredLeft,
      shiftX: clampedLeft - desiredLeft,
      lane,
      transform,
      connectorTop,
      connectorHeight,
    };
  }

  const ticks =
    items.length > 0
      ? getTicks(
          minDate - CANVAS_PADDING * msPerPx,
          minDate + (width - CANVAS_PADDING) * msPerPx,
          DAY_MS / msPerPx
        )
      : [];

  const pxPerDay = DAY_MS / msPerPx;

  // Quarters only when zoomed in enough; new and full moons alone at medium zoom.
  const moonMarkers =
    items.length > 0 && pxPerDay >= 1
      ? moonQuarters(
          minDate - CANVAS_PADDING * msPerPx,
          minDate + (width - CANVAS_PADDING) * msPerPx
        ).filter((m) => pxPerDay >= 3 || m.quarter % 2 === 0)
      : [];

  const moonNow = moonStatus(new Date());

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

          {moonMarkers.map((m) => (
            <div
              key={m.time}
              className="moon-marker"
              style={{ left: getPosition(new Date(m.time)) }}
              title={`${QUARTER_NAMES[m.quarter]}, ${new Date(m.time).toLocaleDateString()}`}
            >
              <MoonGlyph quarter={m.quarter} />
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

            <span className="today-moon">
              {moonNow.name} {moonNow.illumination}%
            </span>

            <div className="today-line" />
          </div>

          {current.map((node) =>
            node.item && node.item.id === selectedItem?.id ? null : node.bundle ? (
              <TimelineBundleNode
                key={node.id}
                items={node.bundle.items}
                left={node.left}
                lane={node.lane}
                connectorLength={node.connector}
                expanded={expandedDays.has(node.bundle.key)}
                selectedId={selectedItem?.id}
                onToggleExpand={() => toggleDay(node.bundle!.key)}
                onSelect={(item) =>
                  onSelect(selectedItem?.id === item.id ? null : item)
                }
              />
            ) : (
              <TimelineNode
                key={node.id}
                item={node.item!}
                left={node.left}
                lane={node.lane}
                connectorLength={node.connector}
                selected={selectedItem?.id === node.id}
                compact={isCompact(node.item!)}
                dense={dense}
                onClick={() =>
                  onSelect(selectedItem?.id === node.id ? null : node.item!)
                }
              />
            )
          )}

          {leaving
            .filter((node) => !current.some((c) => c.id === node.id))
            .map((node) =>
              node.bundle ? (
                <TimelineBundleNode
                  key={`leaving-${node.id}`}
                  items={node.bundle.items}
                  left={node.left}
                  lane={node.lane}
                  connectorLength={node.connector}
                  expanded={false}
                  leaving
                  onToggleExpand={() => undefined}
                  onSelect={() => undefined}
                />
              ) : (
                <TimelineNode
                  key={`leaving-${node.id}`}
                  item={node.item!}
                  left={node.left}
                  lane={node.lane}
                  connectorLength={node.connector}
                  selected={false}
                  leaving
                  compact={isCompact(node.item!)}
                  onClick={() => undefined}
                />
              )
            )}

          {selectedItem && expanded && (
            <div
              className={`timeline-node timeline-node-expanded timeline-node-${selectedItem.type}`}
              style={{
                left: `calc(${expanded.left}px)`,
                width: expanded.cardWidth,
              }}
            >
              <div
                className="timeline-connector"
                style={{
                  top: expanded.connectorTop,
                  height: expanded.connectorHeight,
                }}
              />

              <div className="timeline-dot" />

              <div
                ref={cardBodyRef}
                className="timeline-node-body expanded-body"
                style={{
                  transformOrigin: expanded.lane === "top" ? "bottom center" : "top center",
                  transform: `${expanded.transform} translateX(${expanded.shiftX}px)`,
                }}
              >
                <TimelineDetailsCard
                  item={selectedItem}
                  wide={expanded.wide}
                  maxHeight={Math.max(bound * 2 - 8, 200)}
                  onClose={() => onSelect(null)}
                  onToggleFavorite={onToggleFavorite}
                  onDelete={onDeleteEvent}
                  onOpenImage={onOpenImage}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}