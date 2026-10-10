import type { CelestialEventKind } from "../services/astronomy/eventService";

export type TimelineItemType =
  | "photo"
  | "event";

export interface TimelineItem {
  id: string;

  type: TimelineItemType;

  title: string;

  timestamp: Date;

  description?: string;

  image?: string;

  filePath?: string;

  source?: string;

  hasTime?: boolean;

  visible?: boolean | null;

  visibilityNote?: string;

  favorite?: boolean;

  kind?: CelestialEventKind;

  custom?: boolean;
}