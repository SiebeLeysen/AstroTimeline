import type { CatalogObject } from "../../services/planner/plannerService";
import { catalogDesignationKey } from "../../services/astronomy/catalogNames";
import { SOLAR_NAMES } from "../../services/planner/solarSystem";
import linesData from "../../data/constellationLines.json";

// The 88 IAU constellations, by the abbreviations the catalogue and line data use.
export const CONSTELLATION_NAMES: Record<string, string> = {
  And: "Andromeda", Ant: "Antlia", Aps: "Apus", Aqr: "Aquarius", Aql: "Aquila", Ara: "Ara", Ari: "Aries",
  Aur: "Auriga", Boo: "Boötes", Cae: "Caelum", Cam: "Camelopardalis", Cnc: "Cancer", CVn: "Canes Venatici",
  CMa: "Canis Major", CMi: "Canis Minor", Cap: "Capricornus", Car: "Carina", Cas: "Cassiopeia", Cen: "Centaurus",
  Cep: "Cepheus", Cet: "Cetus", Cha: "Chamaeleon", Cir: "Circinus", Col: "Columba", Com: "Coma Berenices",
  CrA: "Corona Australis", CrB: "Corona Borealis", Crv: "Corvus", Crt: "Crater", Cru: "Crux", Cyg: "Cygnus",
  Del: "Delphinus", Dor: "Dorado", Dra: "Draco", Equ: "Equuleus", Eri: "Eridanus", For: "Fornax", Gem: "Gemini",
  Gru: "Grus", Her: "Hercules", Hor: "Horologium", Hya: "Hydra", Hyi: "Hydrus", Ind: "Indus", Lac: "Lacerta",
  Leo: "Leo", LMi: "Leo Minor", Lep: "Lepus", Lib: "Libra", Lup: "Lupus", Lyn: "Lynx", Lyr: "Lyra", Men: "Mensa",
  Mic: "Microscopium", Mon: "Monoceros", Mus: "Musca", Nor: "Norma", Oct: "Octans", Oph: "Ophiuchus", Ori: "Orion",
  Pav: "Pavo", Peg: "Pegasus", Per: "Perseus", Phe: "Phoenix", Pic: "Pictor", Psc: "Pisces", PsA: "Piscis Austrinus",
  Pup: "Puppis", Pyx: "Pyxis", Ret: "Reticulum", Sge: "Sagitta", Sgr: "Sagittarius", Sco: "Scorpius", Scl: "Sculptor",
  Sct: "Scutum", Ser: "Serpens", Sex: "Sextans", Tau: "Taurus", Tel: "Telescopium", Tri: "Triangulum",
  TrA: "Triangulum Australe", Tuc: "Tucana", UMa: "Ursa Major", UMi: "Ursa Minor", Vel: "Vela", Vir: "Virgo",
  Vol: "Volans", Vul: "Vulpecula",
};

export const CONSTELLATION_COUNT = Object.keys(CONSTELLATION_NAMES).length;

export interface AtlasTarget {
  key: string;
  name: string;
  seconds: number;
  goalHours: number;
}

export interface PlacedTarget extends AtlasTarget {
  object: CatalogObject;
}

export interface ConstellationCoverage {
  id: string;
  name: string;
  targets: PlacedTarget[];
  seconds: number;
}

export interface Coverage {
  placed: PlacedTarget[];
  // Targets with no catalogue match have no position, so they are counted but not drawn.
  unplaced: AtlasTarget[];
  constellations: ConstellationCoverage[];
}

const squash = (name: string) => name.replace(/\s+/g, "").toUpperCase();
const nameKey = (name: string) => catalogDesignationKey(name) ?? squash(name);

export function coverage(catalog: readonly CatalogObject[], targets: readonly AtlasTarget[]): Coverage {
  const byName = new Map<string, CatalogObject>();
  for (const object of catalog) {
    for (const name of [object.name, ...object.designations, object.common_name]) {
      if (name && !byName.has(nameKey(name))) byName.set(nameKey(name), object);
    }
  }

  const placed: PlacedTarget[] = [];
  const unplaced: AtlasTarget[] = [];
  for (const target of targets) {
    const object = byName.get(nameKey(target.name));
    // Planets move, so they belong to no constellation for long.
    if (object && !SOLAR_NAMES.has(object.name) && CONSTELLATION_NAMES[object.constellation]) placed.push({ ...target, object });
    else unplaced.push(target);
  }

  const groups = new Map<string, ConstellationCoverage>();
  for (const target of placed) {
    const id = target.object.constellation;
    const group = groups.get(id) ?? { id, name: CONSTELLATION_NAMES[id], targets: [], seconds: 0 };
    group.targets.push(target);
    group.seconds += target.seconds;
    groups.set(id, group);
  }

  return {
    placed,
    unplaced,
    constellations: [...groups.values()]
      .map((group) => ({ ...group, targets: group.targets.sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name)) }))
      .sort((a, b) => b.seconds - a.seconds || b.targets.length - a.targets.length || a.name.localeCompare(b.name)),
  };
}

// Bright, reasonably large deep-sky objects in a constellation that are not yet targets.
export function ideasFor(constellation: string, catalog: readonly CatalogObject[], placed: readonly PlacedTarget[], limit = 6) {
  const taken = new Set(placed.map((target) => target.object.name));

  return catalog
    .filter((o) => o.constellation === constellation && !taken.has(o.name) && o.magnitude !== null && o.major_arcmin >= 2)
    .sort((a, b) => (a.magnitude ?? 99) - (b.magnitude ?? 99))
    .slice(0, limit);
}

// Equirectangular chart, like a printed star atlas: north up, right ascension growing to the left.
export const ATLAS_WIDTH = 1440;
export const ATLAS_HEIGHT = 720;

export function atlasPoint(raHours: number, decDeg: number) {
  const ra = ((raHours % 24) + 24) % 24;

  return { x: ((24 - ra) / 24) * ATLAS_WIDTH, y: ((90 - decDeg) / 180) * ATLAS_HEIGHT };
}

interface LineFeature {
  id: string;
  geometry: { coordinates: [number, number][][] };
}

export interface ConstellationFigure {
  id: string;
  name: string;
  path: string;
  label: { x: number; y: number };
}

// Line data gives longitude in degrees (-180..180); segments that cross RA 0h are dropped
// rather than drawn across the whole chart.
export function constellationFigures(features = (linesData as unknown as { features: LineFeature[] }).features) {
  const figures = new Map<string, { segments: string[]; ra: [number, number]; dec: number; count: number }>();

  for (const feature of features) {
    const figure = figures.get(feature.id) ?? { segments: [], ra: [0, 0], dec: 0, count: 0 };
    for (const line of feature.geometry.coordinates) {
      const points = line.map(([lon, lat]) => ({ ra: (((lon % 360) + 360) % 360) / 15, dec: lat }));
      for (let i = 1; i < points.length; i++) {
        if (Math.abs(points[i].ra - points[i - 1].ra) > 12) continue;
        const a = atlasPoint(points[i - 1].ra, points[i - 1].dec);
        const b = atlasPoint(points[i].ra, points[i].dec);
        figure.segments.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
      }
      for (const point of points) {
        // Average right ascension on the circle so figures across 0h get a sensible label.
        const angle = (point.ra / 24) * 2 * Math.PI;
        figure.ra[0] += Math.cos(angle);
        figure.ra[1] += Math.sin(angle);
        figure.dec += point.dec;
        figure.count++;
      }
    }
    figures.set(feature.id, figure);
  }

  return [...figures.entries()].map(([id, figure]): ConstellationFigure => {
    const ra = ((Math.atan2(figure.ra[1], figure.ra[0]) / (2 * Math.PI)) * 24 + 24) % 24;

    return {
      id,
      name: CONSTELLATION_NAMES[id] ?? id,
      path: figure.segments.join(""),
      label: atlasPoint(ra, figure.count ? figure.dec / figure.count : 0),
    };
  });
}
