import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TimelineItem } from "../../types/timeline";
import { ExportSelection, TimelineNode } from "./TimelineNode";
import { TimelineBundleNode } from "./TimelineBundleNode";
import { layoutTimeline, useLeavingNodes } from "./nodeLayout";
import { TimelineDetailsCard } from "./TimelineDetailsCard";
import { TimelineAxis } from "./TimelineAxis";
import { useTimelineWheel } from "./useTimelineWheel";
import {
  BASE_WIDTH,
  CANVAS_PADDING,
  DAY_MS,
  isCompact,
  photoHeightKey,
  placeExpandedCard,
} from "./timelineScale";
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

  useTimelineWheel(scrollRef, setZoom, items.length);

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

  const { nodes: current, dense } = layoutTimeline({
    items,
    position: getPosition,
    halfHeight: canvasHeight / 2 - 8,
    photoHeights,
    expandedDays,
  });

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

  const leaving = useLeavingNodes(current, items);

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

  const bound = canvasHeight / 2 - 8;
  const view = scrollRef.current;
  const expanded = selectedItem && selectedNode
    ? placeExpandedCard({
        item: selectedItem,
        nodeLeft: selectedNode.left,
        lane: selectedNode.lane,
        connector: selectedNode.connector,
        bound,
        viewLeft: selectedItem ? viewportLeft : view?.scrollLeft ?? 0,
        viewWidth: view?.clientWidth ?? width,
        measuredHeight: measured && measured.id === selectedItem.id ? measured.height : null,
      })
    : null;

  const viewStart = minDate - canvasPadding * msPerPx;
  const viewEnd = minDate + (width - canvasPadding) * msPerPx;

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
          <TimelineAxis start={viewStart} end={viewEnd} msPerPx={msPerPx} now={now} position={getPosition} />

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

          {leaving.map((node) =>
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