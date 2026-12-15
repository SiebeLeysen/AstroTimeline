import type { Photo } from "../../types/photo";
import { catalogDesignationKey } from "../astronomy/catalogNames";
import { integrationSeconds } from "../sessionService";
import type { CatalogObject } from "./plannerService";

function targetKey(name: string) {
  return catalogDesignationKey(name) ?? name.trim().replace(/\s+/g, " ").toLowerCase();
}

function catalogAliasOwners(catalog: readonly CatalogObject[]) {
  const owners = new Map<string, string | null>();

  for (const object of catalog) {
    for (const name of [object.name, object.common_name, ...object.designations]) {
      if (!name.trim()) continue;
      const key = targetKey(name);
      const owner = owners.get(key);
      if (owner === undefined) owners.set(key, object.name);
      else if (owner !== object.name) owners.set(key, null);
    }
  }

  return owners;
}

export function unambiguousCommonTargetNames(catalog: readonly CatalogObject[]) {
  const owners = catalogAliasOwners(catalog);

  return new Set(catalog
    .filter((object) => object.common_name.trim() &&
      owners.get(targetKey(object.common_name)) === object.name)
    .map((object) => object.name));
}

export function targetPhotoPreviews(catalog: readonly CatalogObject[], photos: readonly Photo[]) {
  const owners = catalogAliasOwners(catalog);
  const result = new Map<string, Photo[]>();

  for (const photo of photos) {
    if (!photo.target_name?.trim()) continue;
    const owner = owners.get(targetKey(photo.target_name));
    if (!owner) continue;
    const list = result.get(owner) ?? [];
    list.push(photo);
    result.set(owner, list);
  }

  const rank = (photo: Photo) =>
    photo.stage === "processed" ? 0 : photo.stage === "stacked" ? 1 : photo.stage === "raw" ? 2 : 3;
  for (const list of result.values()) {
    list.sort((a, b) =>
      rank(a) - rank(b) ||
      (b.capture_date ?? b.imported_at ?? "").localeCompare(a.capture_date ?? a.imported_at ?? ""),
    );
  }
  return result;
}

export function targetPhotoStatus(photos: Photo[] | undefined) {
  return {
    fresh: !photos?.length,
    hours: photos ? integrationSeconds(photos) / 3600 : 0,
  };
}
