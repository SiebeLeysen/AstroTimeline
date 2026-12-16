import { useEffect, useRef, useState } from "react";

import { TimelineItem } from "../../types/timeline";
import { COMPACT_WIDTH } from "./TimelineNode";
import { CARD_WIDTH, clusterGroups, layoutItems, TimelineGroup } from "./layout";
import { bundleHeight, dayKey, isCompact, itemHeight, photoHeightKey } from "./timelineScale";

export interface NodeSnapshot {
  id: string;
  left: number;
  lane: "top" | "bottom";
  connector: number;
  height: number;
  // A single item, or a bundle of everything that happened on one day.
  item?: TimelineItem;
  bundle?: { key: string; items: TimelineItem[] };
}

// Places every item on the canvas. Items from the same day share one card; photo cards shrink
// only when full-size ones cannot stack without overlapping; still crowded, nearby days merge
// into one list card, each pass widening the stretch a card may cover.
export function layoutTimeline(options: {
  items: TimelineItem[];
  position: (date: Date) => number;
  halfHeight: number;
  photoHeights: ReadonlyMap<string, number>;
  expandedDays: ReadonlySet<string>;
}): { nodes: NodeSnapshot[]; dense: boolean } {
  const { items, position, halfHeight, photoHeights, expandedDays } = options;
  const dayGroups: TimelineGroup<TimelineItem>[] = [];

  [...items]
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
    .forEach((item) => {
      const key = dayKey(item.timestamp);
      const last = dayGroups[dayGroups.length - 1];

      if (last && last.key === key) last.items.push(item);
      else dayGroups.push({ key, left: position(item.timestamp), items: [item] });
    });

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
            width: undefined,
            bundle: { key, items: list },
          }
    );

  const run = (list: ReturnType<typeof makeEntries>) =>
    layoutItems(list.map(({ id, left, height, width }) => ({ id, left, height, width })), halfHeight);

  let dense = false;
  let entries = makeEntries(dayGroups, false);
  let layout = run(entries);

  if (layout.overflowed) {
    dense = true;
    entries = makeEntries(dayGroups, true);
    layout = run(entries);
  }

  for (let span = CARD_WIDTH; layout.overflowed && span <= CARD_WIDTH * 8; span *= 2) {
    entries = makeEntries(clusterGroups(dayGroups, span), true);
    layout = run(entries);
  }

  const nodes = entries.map(({ width: _width, ...entry }) => {
    const placement = layout.placements.get(entry.id);

    return { ...entry, lane: placement?.side ?? "top", connector: placement?.connector ?? 36 } as NodeSnapshot;
  });

  return { nodes, dense };
}

// Nodes filtered out stay on screen briefly so they can fade instead of vanishing.
export function useLeavingNodes(current: NodeSnapshot[], items: TimelineItem[]) {
  const snapshots = useRef(new Map<string, NodeSnapshot>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [leaving, setLeaving] = useState<NodeSnapshot[]>([]);

  useEffect(() => {
    const ids = new Set(current.map((s) => s.id));
    const removed = [...snapshots.current.values()].filter((s) => !ids.has(s.id));

    if (removed.length > 0) {
      setLeaving(removed);

      if (timer.current) clearTimeout(timer.current);

      timer.current = setTimeout(() => setLeaving([]), 300);
    }
    // Only a new item list can remove nodes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  useEffect(() => {
    snapshots.current = new Map(current.map((s) => [s.id, s]));
  });

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return leaving.filter((node) => !current.some((c) => c.id === node.id));
}
