import { useEffect, useMemo, useState } from "react";

import { PageHeader } from "../components/PageHeader";
import { SkyAtlas } from "../components/sky/SkyAtlas";
import { getPhotos } from "../services/photoService";
import { CatalogObject, getCatalog } from "../services/planner/plannerService";
import { getTargets, Target } from "../services/targetService";
import { Photo } from "../types/photo";
import { groupTargets } from "./TargetsPage";

// Every target on one chart of the sky, grouped by constellation.
export function SkyPage({ onOpenTarget }: { onOpenTarget?: (key: string) => void }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [catalog, setCatalog] = useState<CatalogObject[]>([]);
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

  const atlasTargets = useMemo(
    () => groupTargets(photos, targets)
      .filter((g) => g.target)
      .map((g) => ({ key: g.key, name: g.name, seconds: g.totalSeconds, goalHours: g.target!.goal_hours })),
    [photos, targets],
  );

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
