import { useMemo, useState } from "react";
import { SiderealTime } from "astronomy-engine";

import { CatalogObject } from "../services/planner/plannerService";
import linesData from "../data/constellationLines.json";

export interface CoverageTarget {
  key: string;
  name: string;
  seconds: number;
  goalHours: number;
}

export interface TonightWindow {
  lat: number;
  lon: number;
  // Local midnight, when tonight's sky is centred on the meridian.
  date: Date;
}

interface ConstellationLines {
  features: {
    id: string;
    geometry: { coordinates: [number, number][][] };
  }[];
}

const SIZE = 520;
const C = SIZE / 2;
const R = 230;

const RAD = Math.PI / 180;

const normalise = (name: string) => name.replace(/\s+/g, "").toUpperCase();

const constellations = (linesData as unknown as ConstellationLines).features;

export function SkyCoverage({
  catalog,
  targets,
  tonight,
  onSelect,
}: {
  catalog: CatalogObject[];
  targets: CoverageTarget[];
  tonight?: TonightWindow | null;
  onSelect?: (key: string) => void;
}) {
  const [hovered, setHovered] = useState<CoverageTarget | null>(null);

  // Without a location the view looks straight up from the north pole.
  const view = tonight ?? { lat: 90, lon: 0, date: new Date() };

  const lst = useMemo(
    () => (SiderealTime(view.date) + view.lon / 15 + 48) % 24,
    [view.date, view.lon]
  );

  // Azimuthal projection: zenith at the centre, horizon at the rim, east on the left.
  function project(raHours: number, decDeg: number) {
    const dec = decDeg * RAD;
    const lat = view.lat * RAD;
    const ha = (lst - raHours) * 15 * RAD;

    const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));

    const az = Math.atan2(
      -Math.cos(dec) * Math.sin(ha),
      Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha)
    );

    const r = ((90 - alt / RAD) / 90) * R;

    return { x: C - r * Math.sin(az), y: C - r * Math.cos(az), up: alt > 0 };
  }

  const byName = new Map(targets.map((t) => [normalise(t.name), t]));

  const match = (o: CatalogObject) =>
    byName.get(normalise(o.name)) ??
    (o.common_name ? byName.get(normalise(o.common_name)) : undefined);

  const shot = catalog.filter((o) => match(o));
  const active = new Set(shot.map((o) => o.constellation));

  const visibleShot = shot.filter((o) => project(o.ra_hours, o.dec_degrees).up);
  const hiddenCount = shot.length - visibleShot.length;

  const background = catalog.filter(
    (o) => !match(o) && (o.magnitude ?? 99) < 11 && project(o.ra_hours, o.dec_degrees).up
  );

  const figures = constellations.map((f) => {
    const segments: string[] = [];
    let sumX = 0;
    let sumY = 0;
    let count = 0;

    for (const line of f.geometry.coordinates) {
      const pts = line.map(([lon, lat]) => project(((lon + 360) % 360) / 15, lat));

      for (let i = 1; i < pts.length; i++) {
        if (!pts[i - 1].up || !pts[i].up) continue;

        segments.push(`M${pts[i - 1].x.toFixed(1)} ${pts[i - 1].y.toFixed(1)}L${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`);
      }

      for (const p of pts) {
        if (!p.up) continue;

        sumX += p.x;
        sumY += p.y;
        count++;
      }
    }

    return {
      id: f.id,
      path: segments.join(""),
      labelX: count ? sumX / count : 0,
      labelY: count ? sumY / count : 0,
      shown: segments.length > 0,
    };
  });

  const ring = (altitude: number) => ((90 - altitude) / 90) * R;

  const compass: [string, number][] = [["N", 0], ["E", 90], ["S", 180], ["W", 270]];

  return (
    <div className="sky-coverage">
      <h3>Sky coverage</h3>

      <svg
        className="sky-dome"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label="Photographed targets on the night sky"
      >
        <circle className="sky-disc" cx={C} cy={C} r={R} />

        {[30, 60].map((a) => (
          <circle key={a} className="sky-grid" cx={C} cy={C} r={ring(a)} fill="none" />
        ))}

        {compass.map(([label, deg]) => (
          <text
            key={label}
            className="sky-label sky-compass"
            x={C - (R + 14) * Math.sin(deg * RAD)}
            y={C - (R + 14) * Math.cos(deg * RAD) + 4}
            textAnchor="middle"
          >
            {label}
          </text>
        ))}

        {background.map((o) => {
          const p = project(o.ra_hours, o.dec_degrees);

          return <circle key={o.name} className="sky-dot" cx={p.x} cy={p.y} r={1.4} />;
        })}

        {figures.map((f) => (
          <path
            key={f.id}
            d={f.path}
            className={`sky-figure ${active.has(f.id) ? "sky-figure-active" : ""}`}
          />
        ))}

        {figures
          .filter((f) => f.shown)
          .map((f) => (
            <text
              key={f.id}
              className={`sky-constellation ${active.has(f.id) ? "sky-constellation-active" : ""}`}
              x={f.labelX}
              y={f.labelY}
              textAnchor="middle"
            >
              {f.id}
            </text>
          ))}

        {visibleShot.map((o) => {
          const t = match(o)!;
          const hours = t.seconds / 3600;
          const under = t.goalHours > 0 && hours < t.goalHours;
          const p = project(o.ra_hours, o.dec_degrees);

          return (
            <g
              key={o.name}
              className="sky-target"
              onMouseEnter={() => setHovered(t)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelect?.(t.key)}
            >
              {under && <circle className="sky-under" cx={p.x} cy={p.y} r={9} />}

              <circle className="sky-shot" cx={p.x} cy={p.y} r={3 + Math.min(4, hours)} />

              {/* Larger invisible hit area for easier hovering. */}
              <circle cx={p.x} cy={p.y} r={10} fill="transparent" />

              {hovered?.key === t.key && (
                <text className="sky-name" x={p.x} y={p.y - 12} textAnchor="middle">
                  {t.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <p className="muted">
        {hovered
          ? `${hovered.name}: ${(hovered.seconds / 3600).toFixed(1)} h${hovered.goalHours > 0 ? ` of ${hovered.goalHours} h goal` : ""}. Click to open.`
          : tonight
            ? "The sky around midnight tonight: zenith in the centre, horizon at the edge."
            : "No location set, so this shows the sky above the north pole. Add your location in Settings for tonight's view."}{" "}
        Green: photographed (larger = more integration). Amber ring: below goal. Highlighted
        constellations contain a target.
        {hiddenCount > 0 &&
          ` ${hiddenCount} photographed target${hiddenCount === 1 ? " is" : "s are"} below the horizon.`}
      </p>
    </div>
  );
}
