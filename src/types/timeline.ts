import type { CelestialEventKind } from "../services/astronomy/eventService";
import type { Crop } from "../services/autoCrop";

export type TimelineItemType =
  | "photo"
  | "event";

export interface TimelineItem {
  id: string;

  type: TimelineItemType;

  title: string;

  // The saved target remains unchanged when a catalogue common name is displayed.
  targetName?: string;
  catalogDesignation?: string;

  timestamp: Date;

  description?: string;

  image?: string;

  // Width divided by height of the preview image, when known.
  imageAspect?: number;

  filePath?: string;

  // Where the target sits in the preview, so small tiles can zoom in on it.
  crop?: Crop | null;

  // Total exposure behind a photo, when its subs were recorded.
  integrationSeconds?: number;

  // Processing stage of a photo (final, processed, stacked…).
  stage?: string;

  source?: string;

  hasTime?: boolean;

  visible?: boolean | null;

  visibilityNote?: string;

  favorite?: boolean;

  kind?: CelestialEventKind;

  custom?: boolean;
}