import { getPhotos } from "./photoService";
import { Photo } from "../types/photo";
import { loadThumbnail } from "./imageService";

import { TimelineItem } from "../types/timeline";
import { loadEvents } from "./astronomy/eventService";
import { getPlannedSessions, isPlanDone } from "./sessionService";
import { Crop, measureCrop } from "./autoCrop";

// Decodes the thumbnail once so tiles know its shape and where the target sits before they render.
async function inspectImage(src: string): Promise<{ aspect?: number; crop: Crop | null }> {
  try {
    const img = new Image();

    img.src = src;
    await img.decode();

    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { aspect: img.naturalWidth / img.naturalHeight, crop: measureCrop(img) };
    }

    console.error("Decoded timeline thumbnail has no dimensions.");
    return { crop: null };
  } catch (error) {
    console.error("Could not decode timeline thumbnail dimensions:", error);
    return { crop: null };
  }
}

async function getEventItems(): Promise<TimelineItem[]> {
  try {
    const { events } = await loadEvents(false, false, true);

    // The timeline page decides which kinds to show.
    return events
      .map((event) => ({
        id: event.id,
        type: "event" as const,
        title: event.title,
        timestamp: event.date,
        description: event.description,
        source: event.source,
        hasTime: event.has_time,
        visible: event.visible,
        visibilityNote: event.visibility_note,
        favorite: event.favorite,
        kind: event.kind,
        custom: event.kind === "custom",
      }));
  } catch (error) {
    console.error("Failed to load celestial events:", error);

    return [];
  }
}

export async function getTimelineItems(): Promise<TimelineItem[]> {
  const [photos, events] = await Promise.all([
    getPhotos(),
    getEventItems(),
  ]);

  const items = await Promise.all(
    photos.map(async (photo): Promise<TimelineItem> => {
      let image: string | undefined;

      try {
        image = await loadThumbnail(
          photo.file_path,
          800
        );
      } catch (error) {
        console.error("Could not load timeline thumbnail:", photo.file_path, error);
      }

      const { aspect, crop } = image ? await inspectImage(image) : { aspect: undefined, crop: null };

      const timestamp =
        photo.capture_date
          ? new Date(photo.capture_date)
          : photo.imported_at
          ? new Date(photo.imported_at)
          : new Date();

      return {
        id: photo.id,

        type: "photo",

        title:
          photo.target_name ??
          "Untitled Target",

        targetName: photo.target_name,

        timestamp,

        description:
          photo.notes ?? undefined,

        image,
        imageAspect: aspect,
        crop,
        filePath: photo.file_path,
        stage: photo.stage ?? undefined,
        integrationSeconds:
          photo.exposure_seconds && photo.exposure_count
            ? photo.exposure_seconds * photo.exposure_count
            : undefined,
      };
    })
  );

  return [...items, ...events, ...(await getPlannedItems(photos))];
}

async function getPlannedItems(photos: Photo[]): Promise<TimelineItem[]> {
  try {
    const planned = await getPlannedSessions();

    return planned
      .filter((p) => !isPlanDone(p, photos))
      .map((p) => {
        const [y, m, d] = p.night.split("-").map(Number);

        return {
          id: `planned-${p.id}`,
          type: "event" as const,
          title: `Planned: ${p.target_name}`,
          targetName: p.target_name,
          timestamp: new Date(y, m - 1, d, 21, 0, 0),
          description: p.notes || "Planned imaging session.",
          source: "Planned session",
          hasTime: false,
          kind: "custom" as const,
        };
      });
  } catch (error) {
    console.error("Failed to load planned sessions:", error);

    return [];
  }
}