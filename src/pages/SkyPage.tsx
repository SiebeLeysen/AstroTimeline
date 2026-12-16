import { useEffect, useMemo, useState } from "react";

import { PageHeader } from "../components/PageHeader";
import { SkyAtlas } from "../components/sky/SkyAtlas";
import { getPhotos } from "../services/photoService";
import { CatalogObject, getCatalog } from "../services/planner/plannerService";
import { getTargets, Target } from "../services/targetService";
import { getIntegrationTotals, IntegrationRow } from "../services/sessionService";
import { Photo } from "../types/photo";
import { groupTargets } from "./TargetsPage";

// Light-frame seconds recorded per target from imported subs, over all filters.
export function subSecondsByTarget(rows: readonly IntegrationRow[]) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.target_id) totals.set(row.target_id, (totals.get(row.target_id) ?? 0) + row.seconds);
  }
  return totals;
}

// Every target on one chart of the sky, grouped by constellation.
export function SkyPage({ onOpenTarget }: { onOpenTarget?: (key: string) => void }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [catalog, setCatalog] = useState<CatalogObject[]>([]);
  const [subTotals, setSubTotals] = useState<IntegrationRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([getPhotos(), getTargets()])
      .then(([p, t]) => {
        if (active) {
          setPhotos(p);
          setTargets(t);
        }
      })
      .catch((e) => {
        console.error("Could not load targets for the sky map:", e);
        if (active) setError("Could not load your targets.");
      });
    // Subs are optional: without them the map still shows the photos' own integration.
    getIntegrationTotals()
      .then((rows) => active && setSubTotals(rows))
      .catch((e) => console.error("Could not load integration from subs:", e));
    getCatalog()
      .then((c) => active && setCatalog(c))
      .catch((e) => {
        console.error("Catalogue unavailable:", e);
        if (active) setError("The object catalogue is unavailable, so targets cannot be placed on the sky.");
      });
    return () => {
      active = false;
    };
  }, []);

  const atlasTargets = useMemo(() => {
    const subs = subSecondsByTarget(subTotals);
    // A stacked photo and the subs behind it are the same exposure, so take the larger, not the sum.
    return groupTargets(photos, targets)
      .filter((g) => g.target)
      .map((g) => ({
        key: g.key, name: g.name, seconds: Math.max(g.totalSeconds, subs.get(g.key) ?? 0), goalHours: g.target!.goal_hours,
      }));
  }, [photos, targets, subTotals]);

  return (
    <div className="sky-page">
      <PageHeader title="Sky" />
      {error && <div className="events-error">{error}</div>}
      {!error && catalog.length === 0
        ? <p className="muted sky-page-loading">Loading the object catalogue...</p>
        : <SkyAtlas catalog={catalog} targets={atlasTargets} onOpenTarget={onOpenTarget} />}
    </div>
  );
}
