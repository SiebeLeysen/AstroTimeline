import { TimelineItem } from "../../types/timeline";
import { BUNDLE_COLLAPSED_ROWS } from "./TimelineBundleNode";
import { isPortraitPhoto } from "./photoLayout";

export const DAY_MS = 86400000;
export const BASE_WIDTH = 5000;
export const CANVAS_PADDING = 250;

const EXPANDED_WIDTH = 340;
const EXPANDED_PORTRAIT_WIDTH = 380;
const EXPANDED_WIDE = 620;

export type TickUnit = "day" | "week" | "month" | "year";

export const photoHeightKey = (id: string, dense: boolean) =>
  `${dense ? "dense" : "regular"}:${id}`;

export function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export function isCompact(item: TimelineItem, now = Date.now()) {
  return item.type === "event" && item.timestamp.getTime() > now;
}

// Rough height of the enlarged card, used to keep it inside the visible area.
export function estimateCardHeight(item: TimelineItem, wide: boolean) {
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

// Rough card heights, used only to decide how many rows fit.
export function itemHeight(item: TimelineItem, dense: boolean) {
  if (isCompact(item)) return 94;

  if (item.type === "event") return 135;

  if (isPortraitPhoto(item)) return dense ? 110 : 172;

  if (dense) return item.image ? 140 : 90;

  return item.image ? 205 : 110;
}

export function bundleHeight(count: number, expanded: boolean) {
  const rows = expanded ? count : Math.min(count, BUNDLE_COLLAPSED_ROWS);
  const more = count > BUNDLE_COLLAPSED_ROWS ? 28 : 0;

  return 40 + Math.min(rows * 38, 230) + more;
}

export function getTicks(start: number, end: number, pxPerDay: number) {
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

export interface ExpandedPlacement {
  wide: boolean;
  cardWidth: number;
  left: number;
  shiftX: number;
  lane: "top" | "bottom";
  transform: string;
  connectorTop: number;
  connectorHeight: number;
}

// The enlarged card never leaves the visible area: it flips to the free side of the
// axis first, then spreads sideways, and only then scrolls.
export function placeExpandedCard(options: {
  item: TimelineItem;
  nodeLeft: number;
  lane: "top" | "bottom";
  connector: number;
  // Half the canvas height: how far a card may reach from the axis.
  bound: number;
  viewLeft: number;
  viewWidth: number;
  measuredHeight: number | null;
}): ExpandedPlacement {
  const { item, nodeLeft, lane, connector, bound, viewLeft, viewWidth, measuredHeight } = options;
  const maxWidth = viewWidth - 24;
  const wide = estimateCardHeight(item, false) > bound * 2 && maxWidth >= 480;
  const regularWidth = isPortraitPhoto(item) ? EXPANDED_PORTRAIT_WIDTH : EXPANDED_WIDTH;
  const cardWidth = Math.min(wide ? EXPANDED_WIDE : regularWidth, maxWidth);
  const height = Math.min(measuredHeight ?? estimateCardHeight(item, wide), bound * 2);

  const desiredLeft = nodeLeft - cardWidth / 2;
  const clampedLeft = Math.min(
    Math.max(desiredLeft, viewLeft + 12),
    viewLeft + viewWidth - 12 - cardWidth
  );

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

  return {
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
