import type { Photo } from "../../types/photo";
import type { Tile } from "./PhotoTile";
import { catalogDesignationKey, targetDisplayName } from "../../services/astronomy/catalogNames";
import { integrationSeconds } from "../../services/sessionService";

export interface PhotoTargetGroup {
  key: string;
  name: string;
  designations: string[];
  tiles: Tile[];
  photoCount: number;
  totalSeconds: number;
}

export function photoTiles(photos: Photo[]): Tile[] {
  const rank = (photo: Photo) =>
    photo.stage === "processed" ? 0 : photo.stage === "stacked" ? 1 : photo.stage === "raw" ? 2 : 3;
  const byGroup = new Map<string, Photo[]>();
  const order: { key: string; members: Photo[] }[] = [];

  for (const photo of photos) {
    if (photo.group_id) {
      let members = byGroup.get(photo.group_id);

      if (!members) {
        members = [];
        byGroup.set(photo.group_id, members);
        order.push({ key: photo.group_id, members });
      }
      members.push(photo);
    } else {
      order.push({ key: photo.id, members: [photo] });
    }
  }

  return order.map(({ key, members }) => {
    const versions = [...members].sort((a, b) => rank(a) - rank(b));

    return { key, members: versions, lead: versions[0] };
  });
}

export function groupPhotoTilesByTarget(
  tiles: Tile[],
  names: ReadonlyMap<string, string>,
): PhotoTargetGroup[] {
  const groups = new Map<string, PhotoTargetGroup>();

  for (const tile of tiles) {
    const target = tile.lead.target_name?.trim();
    const key = tile.lead.target_id
      ? `target:${tile.lead.target_id}`
      : target
        ? `name:${catalogDesignationKey(target) ?? target.toLowerCase()}`
        : "unassigned";
    let group = groups.get(key);

    if (!group) {
      group = {
        key,
        name: target ? targetDisplayName(target, names) : "Unassigned",
        designations: [],
        tiles: [],
        photoCount: 0,
        totalSeconds: 0,
      };
      groups.set(key, group);
    }
    group.tiles.push(tile);
    group.photoCount += tile.members.length;
    if (target && target !== group.name && !group.designations.includes(target)) {
      group.designations.push(target);
    }
  }

  const result = [...groups.values()];
  for (const group of result) {
    group.totalSeconds = integrationSeconds(group.tiles.flatMap((tile) => tile.members));
  }

  return [
    ...result.filter((group) => group.key !== "unassigned"),
    ...result.filter((group) => group.key === "unassigned"),
  ];
}
