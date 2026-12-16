import { useEffect, useMemo, useState } from "react";
import { commonNamesByDesignation } from "../services/astronomy/catalogNames";
import {
  getDeepSkyCatalog,
  refreshDeepSkyCatalog,
  type CatalogObject,
} from "../services/planner/plannerService";

export function useCatalogNames(enabled: boolean) {
  const [catalog, setCatalog] = useState<CatalogObject[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);

    async function load() {
      try {
        const cached = await getDeepSkyCatalog();

        if (!active) return;
        setCatalog(cached);

        if (cached.some((object) => object.designations.length === 0)) {
          const refreshed = await refreshDeepSkyCatalog();

          if (active) setCatalog(refreshed);
        }
      } catch (error) {
        console.error("Could not load target catalogue names:", error);
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => { active = false; };
  }, [enabled]);

  const commonNames = useMemo(() => commonNamesByDesignation(catalog), [catalog]);

  return { commonNames, loading };
}
