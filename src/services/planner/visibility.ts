import * as Astronomy from "astronomy-engine";

export interface NightOutlook {
  date: Date;
  altitude: number;
  hoursHigh: number;
  moonIllumination: number;
  score: number;
}

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));

// Ranks the coming nights for a fixed sky position by altitude in true darkness and Moon interference.
export function bestNights(
  raHours: number,
  decDegrees: number,
  lat: number,
  lon: number,
  days = 60,
  from = new Date()
): NightOutlook[] {
  const observer = new Astronomy.Observer(lat, lon, 0);
  const results: NightOutlook[] = [];

  for (let d = 0; d < days; d++) {
    let best: { altitude: number; moonPenalty: number; illumination: number } | null = null;
    let high = 0;

    for (let h = 18; h <= 30; h++) {
      const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + d, h, 0, 0);

      const sun = Astronomy.Equator(Astronomy.Body.Sun, date, observer, true, true);

      if (Astronomy.Horizon(date, observer, sun.ra, sun.dec, "normal").altitude > -12) continue;

      const altitude = Astronomy.Horizon(date, observer, raHours, decDegrees, "normal").altitude;

      if (altitude >= 30) high++;

      if (!best || altitude > best.altitude) {
        const moon = Astronomy.Equator(Astronomy.Body.Moon, date, observer, true, true);
        const moonAlt = Astronomy.Horizon(date, observer, moon.ra, moon.dec, "normal").altitude;
        const illumination = Astronomy.Illumination(Astronomy.Body.Moon, date).phase_fraction;

        const dRa = (raHours - moon.ra) * 15 * (Math.PI / 180);
        const d1 = decDegrees * (Math.PI / 180);
        const d2 = moon.dec * (Math.PI / 180);
        const cos = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(dRa);
        const separation = (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;

        best = {
          altitude,
          illumination,
          moonPenalty: moonAlt > 0 ? illumination * clamp(moonAlt / 20) * Math.max(0, 1 - separation / 90) : 0,
        };
      }
    }

    if (!best || best.altitude < 20) continue;

    results.push({
      date: new Date(from.getFullYear(), from.getMonth(), from.getDate() + d),
      altitude: best.altitude,
      hoursHigh: high,
      moonIllumination: Math.round(best.illumination * 100),
      score: clamp((best.altitude - 20) / 50) * (1 - 0.8 * best.moonPenalty),
    });
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 3);
}
