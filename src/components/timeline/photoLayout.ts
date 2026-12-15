import type { TimelineItem } from "../../types/timeline";

export function isPortraitPhoto(item: TimelineItem): boolean {
  const aspect = item.imageAspect;

  return item.type === "photo" && !!item.image && aspect !== undefined &&
    Number.isFinite(aspect) && aspect > 0 && aspect < 0.9;
}
