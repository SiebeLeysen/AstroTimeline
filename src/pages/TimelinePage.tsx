import { useEffect, useState } from "react";

import { HorizontalTimeline }
  from "../components/timeline/HorizontalTimeline";

import { getTimelineItems }
  from "../services/timelineService";

import { TimelineItem }
  from "../types/timeline";

import { CelestialEventKind }
  from "../services/astronomy/eventService";

type FilterKey = "photo" | CelestialEventKind;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "photo", label: "Photos" },
  { key: "eclipse", label: "Eclipses" },
  { key: "meteor_shower", label: "Meteor showers" },
  { key: "planet", label: "Planets" },
  { key: "season", label: "Seasons" },
  { key: "custom", label: "My events" },
];

const STORAGE_KEY = "timeline-hidden";

// Nothing is hidden by default.
function loadHidden(): Set<FilterKey> {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);

    if (stored) return new Set(JSON.parse(stored) as FilterKey[]);
  } catch {
    // Fall through to the default.
  }

  return new Set<FilterKey>();
}

function itemKey(item: TimelineItem): FilterKey {
  return item.type === "photo" ? "photo" : (item.kind ?? "custom");
}

interface TimelinePageProps {
  selectedItem: TimelineItem | null;

  setSelectedItem: (
    item: TimelineItem | null
  ) => void;

  // Bumped by the parent when events change, to reload the timeline.
  version: number;

  onToggleFavorite: () => void;
  onDeleteEvent: () => void;
  onOpenImage: () => void;
}

export function TimelinePage({
  selectedItem,
  setSelectedItem,
  version,
  onToggleFavorite,
  onDeleteEvent,
  onOpenImage,
}: TimelinePageProps) {
  const [items, setItems] = useState<
    TimelineItem[]
  >([]);

  const [hidden, setHidden] = useState<Set<FilterKey>>(loadHidden);
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  function toggle(key: FilterKey) {
    setHidden((current) => {
      const next = new Set(current);

      if (next.has(key)) next.delete(key);
      else next.add(key);

      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));

      return next;
    });
  }

  const counts = new Map<FilterKey, number>();

  for (const item of items) {
    counts.set(itemKey(item), (counts.get(itemKey(item)) ?? 0) + 1);
  }

  const visibleItems = items.filter(
    (item) =>
      !hidden.has(itemKey(item)) &&
      (item.type === "photo" || !favoritesOnly || item.favorite)
  );

  async function loadTimeline() {
    const timeline =
      await getTimelineItems();

    setItems(timeline);
  }

  useEffect(() => {
    loadTimeline();
  }, [version]);

  return (
    <div className="timeline-page">
        <header className="header header-compact">
        <h1>Timeline</h1>
        </header>

        <div className="timeline-filters">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={`filter-chip ${f.key === "photo" ? "photo" : "event"} ${hidden.has(f.key) ? "" : "active"}`}
              onClick={() => toggle(f.key)}
            >
              {f.label}
              <span className="filter-count">{counts.get(f.key) ?? 0}</span>
            </button>
          ))}

          <button
            className={`filter-chip favorites ${favoritesOnly ? "active" : ""}`}
            onClick={() => setFavoritesOnly((v) => !v)}
          >
            {"\u2605"} Favorite events only
          </button>
        </div>

        <HorizontalTimeline
        items={visibleItems}
        selectedItem={selectedItem}
        onSelect={setSelectedItem}
        onToggleFavorite={onToggleFavorite}
        onDeleteEvent={onDeleteEvent}
        onOpenImage={onOpenImage}
        />
    </div>
    );
}