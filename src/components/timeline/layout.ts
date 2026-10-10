import { TimelineItem } from "../../types/timeline";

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

function estimateHeight(item: TimelineItem) {
  if (item.type === "event") return 135;

  return item.image ? 185 : 95;
}

// Cards go on whichever side and row is free, so items spread over the whole height.
export function layoutItems(
  entries: { item: TimelineItem; left: number }[],
  halfHeight: number
): Map<string, Placement> {
  const sides: Record<"top" | "bottom", Level[]> = { top: [], bottom: [] };
  const assigned: { id: string; side: "top" | "bottom"; level: number }[] = [];

  const used = (side: "top" | "bottom") =>
    sides[side].reduce((sum, l) => sum + l.height + GAP_Y, CONNECTOR_BASE);

  const sorted = [...entries].sort((a, b) => a.left - b.left);

  sorted.forEach(({ item, left }, index) => {
    const height = estimateHeight(item);
    const start = left - CARD_WIDTH / 2;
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

        if (isNext && used(side) + height <= halfHeight) {
          sides[side].push({ right: -Infinity, height: 0 });
          placed = { side, level: i };
          break;
        }
      }
    }

    // No free slot: overlap the row that frees up soonest.
    if (!placed) {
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

    level.right = Math.max(level.right, start + CARD_WIDTH);
    level.height = Math.max(level.height, height);

    assigned.push({ id: item.id, side: placed.side, level: placed.level });
  });

  const result = new Map<string, Placement>();

  for (const { id, side, level } of assigned) {
    let offset = CONNECTOR_BASE;

    for (let j = 0; j < level; j++) {
      offset += sides[side][j].height + GAP_Y;
    }

    result.set(id, { side, connector: offset });
  }

  return result;
}
