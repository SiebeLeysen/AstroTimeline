import { TimelineItem } from "../types/timeline";

export const mockTimeline: TimelineItem[] = [
  {
    id: "photo-1",
    type: "photo",
    title: "M31 Andromeda Galaxy",
    date: new Date("2026-08-15"),

    description:
      "Captured with RedCat 51. 40 × 180s exposures.",

    image: "/images/andromeda.jpg",
  },

  {
    id: "photo-2",
    type: "photo",
    title: "M42 Orion Nebula",
    date: new Date("2026-01-12"),

    description:
      "Winter target captured under Bortle 4 skies.",

    image: "/images/orion.jpg",
  },

  {
    id: "photo-3",
    type: "photo",
    title: "North America Nebula",
    date: new Date("2026-07-22"),

    description:
      "Dual narrowband processing workflow.",

    image: "/images/north-america.jpg",
  },

  {
    id: "event-1",
    type: "event",
    title: "Geminids Peak",
    date: new Date("2026-12-14"),

    description:
      "Meteor shower maximum. Visibility depends on local conditions.",
  },

  {
    id: "event-2",
    type: "event",
    title: "Total Lunar Eclipse",
    date: new Date("2027-03-03"),

    description:
      "Check local visibility and timing before planning a session.",
  },

  {
    id: "event-3",
    type: "event",
    title: "Jupiter Opposition",
    date: new Date("2027-09-25"),

    description:
      "Best planetary imaging opportunity of the apparition.",
  },
];