import { getPhotos } from "./photoService";
import { loadImage } from "./imageService";

import { TimelineItem } from "../types/timeline";
import { loadEvents } from "./astronomy/eventService";

async function getEventItems(): Promise<TimelineItem[]> {
  try {
    const { events } = await loadEvents();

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
        image = await loadImage(
          photo.file_path
        );
      } catch {
        image = undefined;
      }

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

        timestamp,

        description:
          photo.file_path,

        image,
        filePath: photo.file_path,
      };
    })
  );

  return [...items, ...events];
}