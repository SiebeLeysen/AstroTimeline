import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TimelineItem } from "../../types/timeline";
import { COMPACT_WIDTH, ExportSelection, TimelineNode } from "./TimelineNode";
import { BUNDLE_COLLAPSED_ROWS, TimelineBundleNode } from "./TimelineBundleNode";
import { CARD_WIDTH, clusterGroups, layoutItems, TimelineGroup } from "./layout";
import { moonQuarters, moonStatus, QUARTER_NAMES } from "./moon";
import { TimelineDetailsCard } from "./TimelineDetailsCard";
import { isPortraitPhoto } from "./photoLayout";
import { useAppearance } from "../AppearanceProvider";
import { DaylightSky } from "../DaylightSky";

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
  exportSelection?: ExportSelection;

  selectedItem: TimelineItem | null;

  onSelect: (item: TimelineItem | null) => void;

  onToggleFavorite: () => void;
  onDeleteEvent: () => void;
  onOpenImage: () => void;
}

const DAY_MS = 86400000;
const EXPANDED_WIDTH = 340;
const EXPANDED_PORTRAIT_WIDTH = 380;
const EXPANDED_WIDE = 620;

// Rough height of the enlarged card, used to keep it inside the visible area.
function estimateCardHeight(item: TimelineItem, wide: boolean) {
  const rows = 1 + (item.hasTime ? 1 : 0) + (item.source ? 1 : 0) +
    (item.catalogDesignation ? 1 : 0);
  const description = item.description ? Math.ceil(item.description.length / 42) * 22 + 16 : 0;

  const info =
    rows * 28 +
    (item.type === "event" ? 34 : 0) +
    (item.visibilityNote ? 44 : 0) +
    description +
    (item.custom ? 50 : 0);
  const portrait = isPortraitPhoto(item);
  const image = item.image ? (portrait ? 260 : wide ? 235 : 182) : 0;

  return 70 + (wide || portrait ? Math.max(image, info) : image + info);
}
const BASE_WIDTH = 5000;
const CANVAS_PADDING = 250;

const photoHeightKey = (id: string, dense: boolean) =>
  `${dense ? "dense" : "regular"}:${id}`;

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
  if (isCompact(item)) return 94;

  if (item.type === "event") return 135;

  if (isPortraitPhoto(item)) return dense ? 110 : 172;

  if (dense) return item.image ? 140 : 90;

  return item.image ? 205 : 110;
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
  exportSelection,
}: Props) {
  const [zoom, setZoom] = useState(1);
  const { now } = useAppearance();

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasHeight, setCanvasHeight] = useState(600);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [viewportLeft, setViewportLeft] = useState(0);
  const previousView = useRef<{
    width: number; padding: number; minDate: number; range: number; viewportWidth: number; scrollLeft: number;
  } | null>(null);
  const [photoHeights, setPhotoHeights] = useState<Map<string, number>>(new Map());

  const snapshots = useRef(new Map<string, NodeSnapshot>());
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [leaving, setLeaving] = useState<NodeSnapshot[]>([]);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());

  function selectItem(item: TimelineItem) {
    if (exportSelection) {
      if (item.type === "photo") exportSelection.onToggle(item.id);
    } else {
      onSelect(selectedItem?.id === item.id ? null : item);
    }
  }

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

    const update = () => {
      setCanvasHeight(el.clientHeight);
      setViewportWidth(scrollRef.current?.clientWidth ?? 0);
    };
    const observer = new ResizeObserver(update);

    observer.observe(el);
    if (scrollRef.current) observer.observe(scrollRef.current);
    update();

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
      // Expanded photo bundles must scroll too, so every image remains selectable.
      const card = (e.target as HTMLElement).closest?.(".details-card, .bundle-rows-expanded") as HTMLElement | null;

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
            : Math.max(z / 1.1, Math.max(el.clientWidth, 600) / BASE_WIDTH)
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

  const minZoom = Math.max(viewportWidth, 600) / BASE_WIDTH;
  const width = BASE_WIDTH * Math.max(zoom, minZoom);
  const canvasPadding = Math.min(CANVAS_PADDING, width * 0.15);

  // Today is included so the marker always falls inside the canvas.
  const dates = [
    ...items.map((item) => item.timestamp.getTime()),
    now.getTime(),
  ];

  const minDate = Math.min(...dates);
  const maxDate = Math.max(...dates);

  const range = Math.max(maxDate - minDate, DAY_MS);

  const getPosition = (date: Date) => {
    return (
      ((date.getTime() - minDate) / range) *
        (width - canvasPadding * 2) +
      canvasPadding
    );
  };

  const msPerPx = range / (width - canvasPadding * 2);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !viewportWidth || !items.length) return;

    const previous = previousView.current;
    const latestPhoto = items.filter((item) => item.type === "photo")
      .reduce<TimelineItem | null>((latest, item) =>
        !latest || item.timestamp > latest.timestamp ? item : latest, null);
    // Preserve the date under the viewport center when zooming or resizing.
    const focus = previous
      ? previous.minDate + (
          (previous.scrollLeft + previous.viewportWidth / 2 - previous.padding) /
          (previous.width - previous.padding * 2)
        ) * previous.range
      : (latestPhoto?.timestamp ?? now).getTime();
    scroll.scrollLeft = getPosition(new Date(focus)) - viewportWidth / 2;
    previousView.current = { width, padding: canvasPadding, minDate, range, viewportWidth, scrollLeft: scroll.scrollLeft };
    setViewportLeft(scroll.scrollLeft);
  }, [width, canvasPadding, minDate, range, viewportWidth, items.length, selectedItem?.id]);

  // Items from the same day share one card so they cannot pile up.
  const dayGroups: TimelineGroup<TimelineItem>[] = [];

  [...items]
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
    .forEach((item) => {
      const key = dayKey(item.timestamp);
      const last = dayGroups[dayGroups.length - 1];

      if (last && last.key === key) {
        last.items.push(item);
      } else {
        dayGroups.push({ key, left: getPosition(item.timestamp), items: [item] });
      }
    });

  // Photo cards shrink only when full-size ones cannot be stacked without overlapping.
  const makeEntries = (groups: TimelineGroup<TimelineItem>[], dense: boolean) =>
    groups.map(({ key, left, items: list }) =>
      list.length === 1
        ? {
            id: list[0].id,
            left,
            height: list[0].type === "photo"
              ? photoHeights.get(photoHeightKey(list[0].id, dense)) ?? itemHeight(list[0], dense)
              : itemHeight(list[0], dense),
            width: isCompact(list[0]) ? COMPACT_WIDTH : undefined,
            item: list[0],
          }
        : {
            id: `bundle-${key}`,
            left,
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
  let entries = makeEntries(dayGroups, false);
  let layout = runLayout(entries);

  if (layout.overflowed) {
    dense = true;
    entries = makeEntries(dayGroups, true);
    layout = runLayout(entries);
  }

  // Still crowded: gather nearby days into one list card rather than let cards overlap.
  // Each pass widens the stretch a card may cover.
  for (let span = CARD_WIDTH; layout.overflowed && span <= CARD_WIDTH * 8; span *= 2) {
    entries = makeEntries(clusterGroups(dayGroups, span), true);
    layout = runLayout(entries);
  }

  useEffect(() => {
    setPhotoHeights((current) => current.size === 0 ? current : new Map());
  }, [items, canvasHeight]);

  // Actual card heights account for wrapped target names and responsive preview sizes.
  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const observer = new ResizeObserver((entries) => {
      const measurements = entries.flatMap(({ target }) => {
        if (!(target instanceof HTMLElement)) return [];

        const id = target.dataset.timelinePhotoId;
        const height = Math.ceil(target.getBoundingClientRect().height);

        return id !== undefined && height > 0 ? [{ key: photoHeightKey(id, dense), height }] : [];
      });

      setPhotoHeights((current) => {
        let next = current;

        for (const { key, height } of measurements) {
          if (next.get(key) === height) continue;

          if (next === current) next = new Map(current);
          next.set(key, height);
        }

        return next;
      });
    });

    canvas
      .querySelectorAll(".timeline-node-photo:not(.timeline-node-leaving) .node-card[data-timeline-photo-id]")
      .forEach((card) => observer.observe(card));

    return () => observer.disconnect();
  }, [items, dense, selectedItem?.id, canvasHeight]);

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
  const viewLeft = selectedItem ? viewportLeft : view?.scrollLeft ?? 0;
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
    const regularWidth = isPortraitPhoto(selectedItem) ? EXPANDED_PORTRAIT_WIDTH : EXPANDED_WIDTH;
    const cardWidth = Math.min(wide ? EXPANDED_WIDE : regularWidth, maxWidth);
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
          minDate - canvasPadding * msPerPx,
          minDate + (width - canvasPadding) * msPerPx,
          DAY_MS / msPerPx
        )
      : [];

  const pxPerDay = DAY_MS / msPerPx;

  // Quarters only when zoomed in enough; new and full moons alone at medium zoom.
  const moonMarkers =
    items.length > 0 && pxPerDay >= 1
      ? moonQuarters(
          minDate - canvasPadding * msPerPx,
          minDate + (width - canvasPadding) * msPerPx
        ).filter((m) => pxPerDay >= 3 || m.quarter % 2 === 0)
      : [];

  const moonNow = moonStatus(now);

  function jumpTo(date: Date) {
    const scroll = scrollRef.current;
    if (!scroll) return;
    scroll.scrollTo({
      left: getPosition(date) - scroll.clientWidth / 2,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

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
      <DaylightSky />
      <div className="timeline-navigation" role="group" aria-label="Timeline navigation">
        <strong className="timeline-range">
          {new Date(minDate).toLocaleDateString(undefined, { month: "short", year: "numeric" })}
          {" \u2014 "}
          {new Date(maxDate).toLocaleDateString(undefined, { month: "short", year: "numeric" })}
        </strong>
        <div className="timeline-jumps">
          <button onClick={() => setZoom(minZoom)}>Overview</button>
          <button onClick={() => jumpTo(new Date(Math.min(...items.map((item) => item.timestamp.getTime()))))}>First</button>
          <button onClick={() => jumpTo(now)}>Today</button>
          <button onClick={() => jumpTo(new Date(Math.max(...items.map((item) => item.timestamp.getTime()))))}>Latest</button>
        </div>
        <label className="timeline-zoom">
          Zoom
          <input type="range" min={minZoom} max="10" step="any" value={Math.max(zoom, minZoom)}
            onChange={(event) => setZoom(Number(event.target.value))} />
          <output>{Math.max(zoom, minZoom).toFixed(1)}x</output>
        </label>
      </div>

      <div
        className="timeline-scroll"
        ref={scrollRef}
        onScroll={(event) => {
          if (previousView.current) previousView.current.scrollLeft = event.currentTarget.scrollLeft;
          if (selectedItem) setViewportLeft(event.currentTarget.scrollLeft);
        }}
        tabIndex={0}
        role="region"
        aria-label="Observation timeline. Use left and right arrow keys to scroll."
      >
        <div
          className="timeline-canvas"
          ref={canvasRef}
          style={{
            width,
          }}
        >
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
              left: getPosition(now),
            }}
          >
            <span className="today-label">
              TODAY · {now.toLocaleDateString(undefined, {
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
                exportSelection={exportSelection}
                onToggleExpand={() => toggleDay(node.bundle!.key)}
                onSelect={selectItem}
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
                exportSelection={exportSelection}
                onClick={() => selectItem(node.item!)}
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
      <div className="timeline-footer">
        <div className="timeline-legend">
          <span><i className="legend-dot photo" /> Photos</span>
          {!exportSelection && <span><i className="legend-dot event" /> Events</span>}
        </div>
        <span className="timeline-navigation-hint">Scroll to explore · Shift + scroll to zoom</span>
      </div>
    </section>
  );
}