import { Photo } from "../types/photo";
import { groupPhotos } from "./photoService";
import { nightKey } from "./sessionService";

// Photos of the same target on the same night are one session, whatever their versions.
export async function autoGroupNew(before: Photo[], after: Photo[]) {
  const known = new Set(before.map((p) => p.id));

  const keyOf = (p: Photo) =>
    p.target_name?.trim() && p.capture_date
      ? `${p.target_name.replace(/\s+/g, "").toUpperCase()}|${nightKey(new Date(p.capture_date))}`
      : null;

  const buckets = new Map<string, Photo[]>();

  for (const p of after) {
    const key = keyOf(p);

    if (key) buckets.set(key, [...(buckets.get(key) ?? []), p]);
  }

  let grouped = 0;

  for (const members of buckets.values()) {
    const hasNew = members.some((p) => !known.has(p.id));
    const alreadyOne = members.every((p) => p.group_id && p.group_id === members[0].group_id);

    if (members.length < 2 || !hasNew || alreadyOne) continue;

    await groupPhotos(members.map((p) => p.id));

    grouped++;
  }

  return grouped;
}
