import * as Astronomy from "astronomy-engine";

import { CatalogObject } from "./plannerService";

export const SOLAR_KINDS = ["Planet", "Moon", "Star"];

// Mean diameters in km; Saturn includes its rings.
const BODIES: { body: Astronomy.Body; name: string; kind: string; diameterKm: number }[] = [
  { body: Astronomy.Body.Sun, name: "Sun", kind: "Star", diameterKm: 1392700 },
  { body: Astronomy.Body.Moon, name: "Moon", kind: "Moon", diameterKm: 3474.8 },
  { body: Astronomy.Body.Mercury, name: "Mercury", kind: "Planet", diameterKm: 4879 },
  { body: Astronomy.Body.Venus, name: "Venus", kind: "Planet", diameterKm: 12104 },
  { body: Astronomy.Body.Mars, name: "Mars", kind: "Planet", diameterKm: 6779 },
  { body: Astronomy.Body.Jupiter, name: "Jupiter", kind: "Planet", diameterKm: 139820 },
  { body: Astronomy.Body.Saturn, name: "Saturn", kind: "Planet", diameterKm: 283000 },
  { body: Astronomy.Body.Uranus, name: "Uranus", kind: "Planet", diameterKm: 50724 },
  { body: Astronomy.Body.Neptune, name: "Neptune", kind: "Planet", diameterKm: 49244 },
];

const AU_KM = 149597870.7;

export const SOLAR_NAMES = new Set(BODIES.map((b) => b.name));

// Positions are for the given moment, so they are only valid around tonight.
export function solarSystemObjects(date = new Date()): CatalogObject[] {
  const observer = new Astronomy.Observer(0, 0, 0);

  return BODIES.map(({ body, name, kind, diameterKm }) => {
    const eq = Astronomy.Equator(body, date, observer, false, true);
    const arcmin = ((2 * Math.atan(diameterKm / 2 / (eq.dist * AU_KM))) * 180 * 60) / Math.PI;

    return {
      name,
      common_name: "",
      designations: [],
      kind,
      constellation: Astronomy.Constellation(eq.ra, eq.dec).symbol,
      ra_hours: eq.ra,
      dec_degrees: eq.dec,
      major_arcmin: arcmin,
      minor_arcmin: arcmin,
      magnitude: Astronomy.Illumination(body, date).mag,
    };
  });
}
