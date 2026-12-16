import type { CelestialEventKind } from "../services/astronomy/eventService";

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

  source?: string;

  hasTime?: boolean;

  visible?: boolean | null;

  visibilityNote?: string;

  favorite?: boolean;

  kind?: CelestialEventKind;

  custom?: boolean;
}