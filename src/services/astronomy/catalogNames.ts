import type { TimelineItem } from "../../types/timeline";
import type { CatalogObject } from "../planner/plannerService";

// OpenNGC omits the Wizard name; these verified names also work with older/offline caches.
const supplementalNames = new Map([
  ["NGC7380", "Wizard Nebula"],
  ["SH2-142", "Wizard Nebula"],
  ["NGC6992", "Eastern Veil Nebula"],
  ["NGC6995", "Eastern Veil Nebula"],
  ["C33", "Eastern Veil Nebula"],
]);

export function catalogDesignationKey(name: string): string | undefined {
  const value = name.trim();
  const match = value.match(/^(M|NGC|IC|C(?:aldwell)?)[\s_-]*(\d+)([a-z]?)$/i);

  if (match) {
    const number = match[2].replace(/^0+(?=\d)/, "");
    const prefix = match[1].toUpperCase().startsWith("C") ? "C" : match[1].toUpperCase();

    return `${prefix}${number}${match[3].toUpperCase()}`;
  }

  const sharpless = value.match(/^(?:SH|SHARPLESS)[\s_-]*2[\s_-]+(\d+)([a-z]?)$/i);

  return sharpless
    ? `SH2-${sharpless[1].replace(/^0+(?=\d)/, "")}${sharpless[2].toUpperCase()}`
    : undefined;
}

export function commonNamesByDesignation(catalog: readonly CatalogObject[]): ReadonlyMap<string, string> {
  const names = new Map(supplementalNames);
  const claims = new Map<string, string>();
  const ambiguous = new Set<string>();

  for (const object of catalog) {
    const primaryKey = catalogDesignationKey(object.name);
    const name = object.common_name.trim() || (primaryKey && supplementalNames.get(primaryKey)) || "";
    const keys = new Set(
      [object.name, ...object.designations]
        .map(catalogDesignationKey)
        .filter((key): key is string => key !== undefined),
    );

    for (const key of keys) {
      if (ambiguous.has(key)) continue;

      const existing = claims.get(key);
      if (existing === undefined) {
        claims.set(key, name);
        if (name) names.set(key, name);
        else names.delete(key);
      } else if (!existing || !name || existing !== name) {
        names.delete(key);
        ambiguous.add(key);
      }
    }
  }

  return names;
}

function itemTargetName(item: TimelineItem): string | undefined {
  if (item.type === "photo") return item.targetName ?? item.catalogDesignation ?? item.title;

  return item.targetName;
}

export function commonTargetName(
  target: string | undefined,
  names: ReadonlyMap<string, string>,
): string | undefined {
  const key = target && catalogDesignationKey(target);

  return key ? names.get(key) : undefined;
}

export function targetDisplayName(
  target: string | undefined,
  names: ReadonlyMap<string, string>,
): string {
  return commonTargetName(target, names) ?? (target?.trim() || "Untitled Target");
}

export function hasCatalogDesignation(item: TimelineItem): boolean {
  const target = itemTargetName(item);

  return target !== undefined && catalogDesignationKey(target) !== undefined;
}

export function withCommonTargetName(
  item: TimelineItem,
  names: ReadonlyMap<string, string>,
): TimelineItem {
  const target = itemTargetName(item);
  const name = commonTargetName(target, names);

  if (!name || !target) {
    if (!target || !item.catalogDesignation) return item;

    const title = item.type === "photo" ? target : `Planned: ${target}`;

    return { ...item, title, catalogDesignation: undefined };
  }

  const title = item.type === "photo" ? name : `Planned: ${name}`;

  if (item.title === title && item.catalogDesignation === target) return item;

  return { ...item, title, catalogDesignation: target };
}
