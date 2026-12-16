import { useEffect, useMemo, useState } from "react";

import { HorizontalTimeline }
  from "../components/timeline/HorizontalTimeline";

import { getTimelineItems }
  from "../services/timelineService";

import { TimelineItem }
  from "../types/timeline";

import {
  hasCatalogDesignation,
  withCommonTargetName,
} from "../services/astronomy/catalogNames";
import { useCatalogNames } from "../hooks/useCatalogNames";
import { TimelineLoading } from "../components/timeline/TimelineLoading";
import { CurrentSky } from "../components/CurrentSky";
import { GettingStarted } from "../components/GettingStarted";

import { FilterKey, TIMELINE_FILTERS, timelineFilterKey }
  from "../components/timeline/filters";
import { TimelineExportDialog } from "../components/timeline/TimelineExportDialog";
import { PageHeader } from "../components/PageHeader";
import { REMOTE_EVENTS_UPDATED } from "../services/astronomy/eventService";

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

interface TimelinePageProps {
  selectedItem: TimelineItem | null;

  setSelectedItem: (
    item: TimelineItem | null
  ) => void;

  // Bumped by the parent when events change, to reload the timeline.
  version: number;

  onToggleFavorite: () => void;
  onDeleteEvent: () => void;
  onOpenImage: (item: TimelineItem) => void;
  onImportPhotos: () => void;
  onImportScope?: () => void;
  onOpenSettings: () => void;
  // Left out when the Equipment page is turned off.
  onOpenEquipment?: () => void;
}

export function TimelinePage({
  selectedItem,
  setSelectedItem,
  version,
  onToggleFavorite,
  onDeleteEvent,
  onOpenImage,
  onImportPhotos,
  onImportScope,
  onOpenSettings,
  onOpenEquipment,
}: TimelinePageProps) {
  const [timelineItems, setTimelineItems] = useState<
    TimelineItem[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [hidden, setHidden] = useState<Set<FilterKey>>(loadHidden);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState(false);
  const [exportIds, setExportIds] = useState<Set<string>>(new Set());
  const { commonNames } = useCatalogNames(
    timelineItems.some(hasCatalogDesignation),
  );
  const items = useMemo(
    () => timelineItems.map((item) => withCommonTargetName(item, commonNames)),
    [timelineItems, commonNames],
  );
  const displayedSelection = useMemo(
    () => selectedItem ? withCommonTargetName(selectedItem, commonNames) : null,
    [selectedItem, commonNames],
  );
  const photos = useMemo(() => items.filter((item) => item.type === "photo"), [items]);
  const exportPhotos = photos.filter((item) => exportIds.has(item.id));

  function startExport() {
    setSelectedItem(null);
    setExportIds(new Set());
    setExportMode(true);
  }

  function toggleExportPhoto(id: string) {
    setExportIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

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
    counts.set(timelineFilterKey(item), (counts.get(timelineFilterKey(item)) ?? 0) + 1);
  }

  const visibleItems = useMemo(
    () => items.filter((item) =>
      !hidden.has(timelineFilterKey(item)) &&
      (item.type === "photo" || !favoritesOnly || item.favorite)
    ),
    [items, hidden, favoritesOnly],
  );

  // Fresh online events arrive after the first draw; fold them in without the loader.
  useEffect(() => {
    const refresh = () => setReload((value) => value + 1);
    window.addEventListener(REMOTE_EVENTS_UPDATED, refresh);
    return () => window.removeEventListener(REMOTE_EVENTS_UPDATED, refresh);
  }, []);

  // Only the first load shows the loader; later reloads swap the items in place.
  useEffect(() => {
    let active = true;
    setLoadError(null);

    getTimelineItems()
      .then((timeline) => {
        if (active) setTimelineItems(timeline);
      })
      .catch((error) => {
        console.error("Could not load timeline:", error);
        if (active) setLoadError(String(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [version, reload]);

  return (
    <div className="timeline-page">
      <PageHeader
        eyebrow="Your observing journal"
        title="Timeline"
        subtitle={!loading && !loadError && <>
          {photos.length} {photos.length === 1 ? "photo" : "photos"}
          {" \u00b7 "}{items.length - photos.length} {items.length - photos.length === 1 ? "event" : "events"}
        </>}
        actions={<button className="close-button timeline-export-trigger" disabled={loading || !photos.length}
          hidden={exportMode} onClick={startExport}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12m-4-4 4 4 4-4M5 16v5h14v-5" />
          </svg>
          Export
        </button>}
      />

        <CurrentSky />

        {!loading && !loadError && (
          <GettingStarted
            photoCount={photos.length}
            onImport={onImportPhotos}
            onImportScope={onImportScope}
            onOpenSettings={onOpenSettings}
            onOpenEquipment={onOpenEquipment}
          />
        )}

        {exportMode ? (
          <div className="timeline-export-toolbar">
            <span>Select photos on the timeline <strong>{exportPhotos.length} selected</strong></span>
            <button className="close-button" onClick={() => setExportIds(new Set(photos.map((item) => item.id)))}>
              Select all
            </button>
            <button className="close-button" onClick={() => setExportIds(new Set())}>Deselect all</button>
            <button className="close-button" disabled={!exportPhotos.length} onClick={() => setExportOpen(true)}>
              Preview export
            </button>
            <button className="close-button" onClick={() => setExportMode(false)}>Cancel</button>
          </div>
        ) : <div className="timeline-filters">
          {TIMELINE_FILTERS.map((f) => (
            <button
              key={f.key}
              className={`filter-chip ${f.key === "photo" ? "photo" : "event"} ${hidden.has(f.key) ? "" : "active"}`}
              aria-pressed={!hidden.has(f.key)}
              onClick={() => toggle(f.key)}
            >
              {f.label}
              <span className="filter-count">{counts.get(f.key) ?? 0}</span>
            </button>
          ))}

          <button
            className={`filter-chip favorites ${favoritesOnly ? "active" : ""}`}
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly((v) => !v)}
          >
            {"\u2605"} Favorite events only
          </button>
        </div>}

        <div className="sr-only" role="status" aria-live="polite">
          {loading ? "Loading your timeline" : ""}
        </div>
        {loadError && (
          <div className="timeline-load-error" role="alert">
            <span>Could not load the timeline: {loadError}</span>
            <button className="close-button" onClick={() => { setLoading(true); setReload((value) => value + 1); }}>Retry</button>
          </div>
        )}
        {loading && timelineItems.length === 0 ? <TimelineLoading /> : (
        (timelineItems.length > 0 || !loadError) && <HorizontalTimeline
        items={exportMode ? photos : visibleItems}
        selectedItem={exportMode ? null : displayedSelection}
        exportSelection={exportMode ? { selectedIds: exportIds, onToggle: toggleExportPhoto } : undefined}
        onSelect={setSelectedItem}
        onToggleFavorite={onToggleFavorite}
        onDeleteEvent={onDeleteEvent}
        onOpenImage={() => displayedSelection && onOpenImage(displayedSelection)}
        />
        )}
        {exportOpen && <TimelineExportDialog items={exportPhotos} onClose={() => setExportOpen(false)} />}
    </div>
    );
}