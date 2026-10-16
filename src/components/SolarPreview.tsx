import { useEffect, useState } from "react";
import * as Astronomy from "astronomy-engine";

import { CatalogObject } from "../services/planner/plannerService";

const COLORS: Record<string, [string, string]> = {
  Sun: ["#fff3b0", "#f59e0b"],
  Mercury: ["#d1d5db", "#6b7280"],
  Venus: ["#fef3c7", "#d9a441"],
  Mars: ["#f0875a", "#8a2c0d"],
  Jupiter: ["#ecd2ae", "#a8794a"],
  Saturn: ["#f3e3b5", "#a88c52"],
  Uranus: ["#bdf0f7", "#4aa3b5"],
  Neptune: ["#7aa2ff", "#1e3a8a"],
};

const BANDS = new Set(["Jupiter", "Saturn"]);

const R = 70;
const C = 110;

// Lit part of the Moon: one limb is a half circle, the terminator an ellipse.
function moonLitPath(phaseAngle: number) {
  const waxing = phaseAngle <= 180;
  const angle = waxing ? phaseAngle : 360 - phaseAngle;
  const rx = Math.abs(Math.cos((angle * Math.PI) / 180)) * R;
  const sweep = angle < 90 ? 0 : 1;

  return `M${C} ${C - R} A${R} ${R} 0 0 1 ${C} ${C + R} A${rx} ${R} 0 0 ${sweep} ${C} ${C - R}Z`;
}

const WIKI_TITLES: Record<string, string> = { Mercury: "Mercury_(planet)" };

const imageCache = new Map<string, string[]>();

// Wikimedia only serves standard thumbnail widths, and never above the original size.
async function wikiImages(name: string): Promise<string[]> {
  const cached = imageCache.get(name);

  if (cached) return cached;

  try {
    const title = WIKI_TITLES[name] ?? name;
    const response = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
    );

    if (!response.ok) throw new Error(String(response.status));

    const json = await response.json();
    const source: string | undefined = json.thumbnail?.source;

    const urls = source ? [source.replace(/\/\d+px-/, "/500px-"), source] : [];

    imageCache.set(name, urls);

    return urls;
  } catch (e) {
    console.error("Planet image lookup failed:", e);

    return [];
  }
}

export function SolarPreview({ object }: { object: CatalogObject }) {
  const [urls, setUrls] = useState<string[]>([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;

    setUrls([]);
    setIndex(0);

    wikiImages(object.name).then((found) => {
      if (!cancelled) setUrls(found);
    });

    return () => {
      cancelled = true;
    };
  }, [object.name]);

  const url = urls[index];

  if (!url) return <SolarIllustration object={object} />;

  return (
    <div>
      <div className="sheet-preview solar-photo">
        <img src={url} alt={object.name} onError={() => setIndex((i) => i + 1)} />
      </div>

      <p className="muted sheet-caption">
        Reference photo from Wikipedia (NASA and other agencies).
        {object.name === "Moon" &&
          ` Tonight it is ${Math.round(Astronomy.Illumination(Astronomy.Body.Moon, new Date()).phase_fraction * 100)}% lit.`}
      </p>
    </div>
  );
}

function SolarIllustration({ object }: { object: CatalogObject }) {
  const name = object.name;
  const isMoon = name === "Moon";
  const [light, dark] = COLORS[name] ?? ["#ccc", "#555"];

  const phase = isMoon ? Astronomy.MoonPhase(new Date()) : 0;
  const waxing = phase <= 180;

  const arcmin = object.major_arcmin;
  const size = arcmin >= 1 ? `${arcmin.toFixed(1)}\u2032` : `${(arcmin * 60).toFixed(0)}\u2033`;

  return (
    <div>
      <div className="sheet-preview solar-preview">
        <svg viewBox="0 0 220 220" role="img" aria-label={name}>
          <defs>
            <radialGradient id="body-grad" cx="35%" cy="35%" r="75%">
              <stop offset="0%" stopColor={light} />
              <stop offset="100%" stopColor={dark} />
            </radialGradient>

            <radialGradient id="sun-glow">
              <stop offset="55%" stopColor="#fbbf24" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#fbbf24" stopOpacity="0" />
            </radialGradient>

            <clipPath id="body-clip">
              <circle cx={C} cy={C} r={R} />
            </clipPath>
          </defs>

          {name === "Sun" && <circle cx={C} cy={C} r={R + 36} fill="url(#sun-glow)" />}

          {name === "Saturn" && (
            <ellipse
              cx={C}
              cy={C}
              rx={R * 1.7}
              ry={R * 0.4}
              fill="none"
              stroke="#d6c28f"
              strokeWidth="9"
              opacity="0.55"
              transform={`rotate(-18 ${C} ${C})`}
            />
          )}

          {isMoon ? (
            <>
              <circle cx={C} cy={C} r={R} fill="#1f2937" />

              <g transform={waxing ? undefined : `translate(${C * 2} 0) scale(-1 1)`}>
                <path d={moonLitPath(phase)} fill="#e5e7eb" />

                <g clipPath="url(#body-clip)" opacity="0.18">
                  <circle cx={C - 22} cy={C - 18} r="12" fill="#6b7280" />
                  <circle cx={C + 24} cy={C + 8} r="16" fill="#6b7280" />
                  <circle cx={C - 8} cy={C + 34} r="9" fill="#6b7280" />
                </g>
              </g>
            </>
          ) : (
            <>
              <circle cx={C} cy={C} r={R} fill="url(#body-grad)" />

              {BANDS.has(name) && (
                <g clipPath="url(#body-clip)" opacity="0.35">
                  {[-45, -25, -5, 15, 38].map((y, i) => (
                    <rect key={y} x={C - R} y={C + y} width={R * 2} height={i % 2 ? 7 : 11} fill={dark} />
                  ))}
                </g>
              )}
            </>
          )}

          {name === "Saturn" && (
            <path
              d={`M${C - R * 1.7} ${C} A${R * 1.7} ${R * 0.4} 0 0 0 ${C + R * 1.7} ${C}`}
              fill="none"
              stroke="#d6c28f"
              strokeWidth="9"
              opacity="0.75"
              transform={`rotate(-18 ${C} ${C})`}
            />
          )}
        </svg>
      </div>

      <p className="muted sheet-caption">
        Illustration, not a photograph. Apparent size tonight is {size}
        {isMoon && `, ${Math.round(Astronomy.Illumination(Astronomy.Body.Moon, new Date()).phase_fraction * 100)}% lit`}.
      </p>
    </div>
  );
}
