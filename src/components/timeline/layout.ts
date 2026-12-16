// Wide enough for the widest card, so neighbours never touch.
export const CARD_WIDTH = 220;

const GAP_X = 14;
const GAP_Y = 10;
const CONNECTOR_BASE = 36;

export interface Placement {
  side: "top" | "bottom";
  // Distance from the axis to the card, in pixels.
  connector: number;
}

interface Level {
  right: number;
  height: number;
}

// Cards go on whichever side and row is free, so items spread over the whole height.
export function layoutItems(
  entries: { id: string; left: number; height: number; width?: number }[],
  halfHeight: number
): { placements: Map<string, Placement>; overflowed: boolean } {
  const sides: Record<"top" | "bottom", Level[]> = { top: [], bottom: [] };
  const assigned: { id: string; side: "top" | "bottom"; level: number }[] = [];
  // True when some card had to overlap another because no free row was left.
  let overflowed = false;

  const used = (side: "top" | "bottom") =>
    sides[side].reduce((sum, l) => sum + l.height + GAP_Y, CONNECTOR_BASE);

  const sorted = [...entries].sort((a, b) => a.left - b.left);

  sorted.forEach(({ id, left, height, width = CARD_WIDTH }, index) => {
    const start = left - width / 2;
    const order: ("top" | "bottom")[] =
      index % 2 === 0 ? ["top", "bottom"] : ["bottom", "top"];

    let placed: { side: "top" | "bottom"; level: number } | null = null;

    const depth = Math.max(sides.top.length, sides.bottom.length) + 1;

    for (let i = 0; i < depth && !placed; i++) {
      for (const side of order) {
        const level = sides[side][i];

        if (level && level.right + GAP_X <= start) {
          placed = { side, level: i };
          break;
        }

        const isNext = !level && i === sides[side].length;

        // The first row always takes a card, even one taller than the space: too tall
        // only means it scrolls, whereas a second card there would overlap it.
        if (isNext && (i === 0 || used(side) + height <= halfHeight)) {
          sides[side].push({ right: -Infinity, height: 0 });
          placed = { side, level: i };
          break;
        }
      }
    }

    // No free slot: overlap the row that frees up soonest.
    if (!placed) {
      overflowed = true;
      let best: { side: "top" | "bottom"; level: number; right: number } | null = null;

      for (const side of order) {
        sides[side].forEach((l, i) => {
          if (!best || l.right < best.right) {
            best = { side, level: i, right: l.right };
          }
        });
      }

      const fallback = best as { side: "top" | "bottom"; level: number } | null;

      placed = fallback ?? { side: "top", level: 0 };

      if (!sides[placed.side][placed.level]) {
        sides[placed.side][placed.level] = { right: -Infinity, height: 0 };
      }
    }

    const level = sides[placed.side][placed.level];

    level.right = Math.max(level.right, start + width);
    level.height = Math.max(level.height, height);

    assigned.push({ id, side: placed.side, level: placed.level });
  });

  const result = new Map<string, Placement>();

  for (const { id, side, level } of assigned) {
    let offset = CONNECTOR_BASE;

    for (let j = 0; j < level; j++) {
      offset += sides[side][j].height + GAP_Y;
    }

    result.set(id, { side, connector: offset });
  }

  return { placements: result, overflowed };
}

export interface TimelineGroup<T> {
  key: string;
  // Position of the group's first item on the axis.
  left: number;
  items: T[];
}

// Merges neighbouring groups that start less than `span` pixels apart into one,
// so a crowded stretch becomes a single list card instead of overlapping cards.
export function clusterGroups<T>(groups: TimelineGroup<T>[], span: number): TimelineGroup<T>[] {
  const out: TimelineGroup<T>[] = [];

  for (const group of [...groups].sort((a, b) => a.left - b.left)) {
    const last = out[out.length - 1];

    if (last && group.left - last.left < span) {
      last.items = [...last.items, ...group.items];
      last.key = `${last.key.split("~")[0]}~${group.key}`;
    } else {
      out.push({ ...group, items: [...group.items] });
    }
  }

  return out;
}
