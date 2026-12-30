import { useEffect, useMemo, useRef, useState } from "react";

import { getPhotos, photoEquipment } from "../services/photoService";
import { getTargets } from "../services/targetService";
import { Photo } from "../types/photo";
import { Target } from "../services/targetService";
import { LibraryRequest, Page } from "../navigation";

export interface Destination {
  page: Page;
  library?: LibraryRequest;
}

interface Result {
  key: string;
  group: string;
  label: string;
  sub?: string;
  destination: Destination;
}

const PAGES: Result[] = [
  { key: "p-timeline", group: "Go to", label: "Timeline", destination: { page: "timeline" } },
  { key: "p-planner", group: "Go to", label: "Planner", destination: { page: "planner" } },
  { key: "p-photos", group: "Go to", label: "Photos", destination: { page: "library", library: { tab: "photos" } } },
  { key: "p-targets", group: "Go to", label: "Targets", destination: { page: "library", library: { tab: "targets" } } },
  { key: "p-sessions", group: "Go to", label: "Sessions", destination: { page: "library", library: { tab: "sessions" } } },
  { key: "p-events", group: "Go to", label: "Events", destination: { page: "events" } },
  { key: "p-equipment", group: "Go to", label: "Equipment", destination: { page: "equipment" } },
  { key: "p-settings", group: "Go to", label: "Settings", destination: { page: "settings" } },
];

export function SearchPalette({
  onClose,
  onNavigate,
}: {
  onClose: () => void;
  onNavigate: (d: Destination) => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();

    Promise.all([getPhotos(), getTargets()]).then(([p, t]) => {
      setPhotos(p);
      setTargets(t);
    });
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (!q) return PAGES;

    const out: Result[] = PAGES.filter((p) => p.label.toLowerCase().includes(q));

    for (const t of targets) {
      if (`${t.name} ${t.description}`.toLowerCase().includes(q)) {
        out.push({
          key: `t-${t.id}`,
          group: "Targets",
          label: t.name,
          sub: t.description || undefined,
          destination: { page: "library", library: { tab: "targets", targetId: t.id } },
        });
      }
    }

    // One row per matching text, not per photo, so a target with 40 frames stays one line.
    const seen = new Set<string>();

    for (const p of photos) {
      const haystack = [p.target_name, p.notes, ...photoEquipment(p), p.location_name].filter(Boolean);
      const hit = haystack.find((h) => h!.toLowerCase().includes(q));

      if (!hit || seen.has(hit)) continue;

      seen.add(hit);

      const count = photos.filter((x) =>
        [x.target_name, x.notes, ...photoEquipment(x), x.location_name].some((h) => h === hit)
      ).length;

      out.push({
        key: `ph-${hit}`,
        group: "Photos",
        label: hit.length > 60 ? `${hit.slice(0, 60)}...` : hit,
        sub: `${count} photo${count === 1 ? "" : "s"}`,
        destination: { page: "library", library: { tab: "photos", query: hit } },
      });
    }

    return out.slice(0, 30);
  }, [query, photos, targets]);

  useEffect(() => setIndex(0), [query]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && results[index]) {
      onNavigate(results[index].destination);
      onClose();
    }
  }

  let lastGroup = "";

  return (
    <div className="palette-overlay" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="palette-input"
          placeholder="Search targets, photos, notes, pages..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
        />

        <div className="palette-results">
          {results.length === 0 && <p className="muted palette-empty">No matches.</p>}

          {results.map((r, i) => {
            const header = r.group !== lastGroup;

            lastGroup = r.group;

            return (
              <div key={r.key}>
                {header && <div className="palette-group">{r.group}</div>}

                <button
                  className={`palette-item ${i === index ? "active" : ""}`}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => {
                    onNavigate(r.destination);
                    onClose();
                  }}
                >
                  <span>{r.label}</span>

                  {r.sub && <span className="muted">{r.sub}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
