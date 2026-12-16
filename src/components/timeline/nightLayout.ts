import { TimelineItem } from "../../types/timeline";

// How much the timeline gathers into one column.
export type ZoomLevel = "years" | "months" | "nights";

// Pixels per day where each level starts, and the zoom each level button jumps to.
export const LEVEL_START: Record<ZoomLevel, number> = { years: 0, months: 9, nights: 60 };
export const LEVEL_ZOOM: Record<ZoomLevel, number> = { years: 3.4, months: 20, nights: 110 };
export const MIN_PX_PER_DAY = 2;
export const MAX_PX_PER_DAY = 220;

export function levelFor(pxPerDay: number): ZoomLevel {
  if (pxPerDay >= LEVEL_START.nights) return "nights";
  if (pxPerDay >= LEVEL_START.months) return "months";
  return "years";
}

export function nextLevel(level: ZoomLevel): ZoomLevel {
  return level === "years" ? "months" : "nights";
}

// One observing night: photos taken before noon belong to the evening before.
export interface Night {
  key: string;
  // Local midnight at the start of the evening.
  date: Date;
  photos: TimelineItem[];
  seconds: number;
}

export function nightStart(timestamp: Date) {
  const shifted = new Date(timestamp.getTime() - 12 * 3600 * 1000);

  return new Date(shifted.getFullYear(), shifted.getMonth(), shifted.getDate());
}

const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const STAGE_RANK: Record<string, number> = { final: 0, processed: 1, stacked: 2 };

// The photo that stands for a night or month: the most finished one, then the latest.
export function bestPhoto(photos: TimelineItem[]) {
  return [...photos].sort((a, b) =>
    (STAGE_RANK[a.stage ?? ""] ?? 3) - (STAGE_RANK[b.stage ?? ""] ?? 3) ||
    Number(!!b.image) - Number(!!a.image) ||
    b.timestamp.getTime() - a.timestamp.getTime()
  )[0];
}

export function groupNights(photos: TimelineItem[]): Night[] {
  const nights = new Map<string, Night>();

  for (const photo of photos) {
    const date = nightStart(photo.timestamp);
    const key = isoDay(date);
    let night = nights.get(key);

    if (!night) {
      night = { key, date, photos: [], seconds: 0 };
      nights.set(key, night);
    }

    night.photos.push(photo);
    night.seconds += photo.integrationSeconds ?? 0;
  }

  return [...nights.values()]
    .map((night) => ({ ...night, photos: night.photos.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime()) }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}

// The column a night falls into at a level: its month, its week (from Monday) or itself.
export function bucketRange(date: Date, level: ZoomLevel): { start: Date; end: Date } {
  if (level === "years") {
    return { start: new Date(date.getFullYear(), date.getMonth(), 1), end: new Date(date.getFullYear(), date.getMonth() + 1, 1) };
  }

  if (level === "months") {
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));

    return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7) };
  }

  return { start: date, end: new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1) };
}

export interface Bucket {
  key: string;
  start: Date;
  end: Date;
  nights: Night[];
}

export function bucketNights(nights: Night[], level: ZoomLevel): Bucket[] {
  const buckets: Bucket[] = [];

  for (const night of nights) {
    const { start, end } = bucketRange(night.date, level);
    const key = `${level}:${isoDay(start)}`;
    const last = buckets[buckets.length - 1];

    if (last && last.key === key) last.nights.push(night);
    else buckets.push({ key, start, end, nights: [night] });
  }

  return buckets;
}

export const TILE_GAP = 6;
const MAX_TILE = 136;

export interface TileGrid {
  size: number;
  cols: number;
  rows: number;
  shown: number;
  // Tiles that did not fit; a "+n" label above the column stands for them.
  hidden: number;
}

// Room above the column for that label.
export const MORE_ROOM = 26;

const MIN_TILE = 52;

// Square tiles filling a column `width` wide and at most `height` tall, bottom row first. Tiles
// shrink, down to MIN_TILE, until everything fits; past that the rest is counted, not drawn.
export function tileGrid(width: number, height: number, count: number): TileGrid {
  const usable = Math.max(width - TILE_GAP, 24);
  const fits = (size: number, room: number) => ({
    cols: Math.max(1, Math.floor((usable + TILE_GAP) / (size + TILE_GAP))),
    rows: Math.max(1, Math.floor((room + TILE_GAP) / (size + TILE_GAP))),
  });
  const largest = Math.max(20, Math.min(MAX_TILE, usable));
  const smallest = Math.min(MIN_TILE, largest);

  for (let size = largest; size >= smallest; size -= 2) {
    const { cols, rows } = fits(size, height);

    if (cols * rows >= count) {
      const used = Math.ceil(count / cols);

      return { size, cols: used === 1 ? Math.max(count, 1) : cols, rows: used, shown: count, hidden: 0 };
    }
  }

  const { cols, rows } = fits(smallest, height - MORE_ROOM);
  const shown = Math.min(count, cols * rows);

  return { size: smallest, cols, rows: Math.ceil(shown / cols), shown, hidden: count - shown };
}

export interface EventChip {
  item: TimelineItem;
  left: number;
  width: number;
  row: number;
}

// Estimated, since chips are laid out before they render.
export function chipWidth(title: string) {
  return Math.min(220, 26 + title.length * 6.6);
}

// Event labels in rows below the axis; ones that find no free row keep only their marker.
export function packEventChips(
  events: { item: TimelineItem; left: number }[],
  rows: number
): { chips: EventChip[]; unlabelled: number } {
  const ends: number[] = Array(Math.max(rows, 0)).fill(-Infinity);
  const chips: EventChip[] = [];
  let unlabelled = 0;

  for (const event of [...events].sort((a, b) => a.left - b.left)) {
    const width = chipWidth(event.item.title);
    const row = ends.findIndex((end) => end + 8 <= event.left);

    if (row === -1) {
      unlabelled++;
      continue;
    }

    ends[row] = event.left + width;
    chips.push({ item: event.item, left: event.left, width, row });
  }

  return { chips, unlabelled };
}

export interface OverviewBar {
  start: number;
  value: number;
}

// One bar per week across the whole range: hours of exposure, or photos when no hours are known.
export function overviewBars(nights: Night[]): { bars: OverviewBar[]; unit: "hours" | "photos" } {
  const useHours = nights.some((night) => night.seconds > 0);
  const weeks = new Map<number, number>();

  for (const night of nights) {
    const start = bucketRange(night.date, "months").start.getTime();
    weeks.set(start, (weeks.get(start) ?? 0) + (useHours ? night.seconds / 3600 : night.photos.length));
  }

  return {
    bars: [...weeks.entries()].map(([start, value]) => ({ start, value })).sort((a, b) => a.start - b.start),
    unit: useHours ? "hours" : "photos",
  };
}

export function formatHours(seconds: number) {
  const hours = seconds / 3600;

  if (hours === 0) return "";
  if (hours < 1) return `${Math.round(hours * 60)} min`;

  return `${hours < 10 ? hours.toFixed(1).replace(/\.0$/, "") : Math.round(hours)} h`;
}

export function targetsOf(photos: TimelineItem[]) {
  return [...new Set(photos.map((photo) => photo.title))];
}
