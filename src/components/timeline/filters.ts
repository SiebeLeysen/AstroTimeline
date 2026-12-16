import { CelestialEventKind } from "../../services/astronomy/eventService";
import { TimelineItem } from "../../types/timeline";

export type FilterKey = "photo" | CelestialEventKind;

export const TIMELINE_FILTERS: { key: FilterKey; label: string }[] = [
  { key: "photo", label: "Photos" },
  { key: "eclipse", label: "Eclipses" },
  { key: "meteor_shower", label: "Meteor showers" },
  { key: "planet", label: "Planets" },
  { key: "season", label: "Seasons" },
  { key: "custom", label: "My events" },
];

export function timelineFilterKey(item: TimelineItem): FilterKey {
  return item.type === "photo" ? "photo" : (item.kind ?? "custom");
}
