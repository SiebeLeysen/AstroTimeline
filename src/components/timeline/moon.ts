import * as Astronomy from "astronomy-engine";

export interface MoonMarker {
  time: number;
  // 0 new, 1 first quarter, 2 full, 3 last quarter.
  quarter: number;
}

export const QUARTER_NAMES = ["New Moon", "First Quarter", "Full Moon", "Last Quarter"];

export function moonQuarters(startMs: number, endMs: number): MoonMarker[] {
  const markers: MoonMarker[] = [];

  let mq = Astronomy.SearchMoonQuarter(new Date(startMs));

  for (let guard = 0; guard < 600 && mq.time.date.getTime() <= endMs; guard++) {
    markers.push({ time: mq.time.date.getTime(), quarter: mq.quarter });

    mq = Astronomy.NextMoonQuarter(mq);
  }

  return markers;
}

export function moonStatus(date: Date) {
  const angle = Astronomy.MoonPhase(date);
  const illumination = Astronomy.Illumination(Astronomy.Body.Moon, date).phase_fraction;

  const name =
    angle < 6 || angle > 354 ? "New Moon"
    : angle < 84 ? "Waxing crescent"
    : angle < 96 ? "First quarter"
    : angle < 174 ? "Waxing gibbous"
    : angle < 186 ? "Full Moon"
    : angle < 264 ? "Waning gibbous"
    : angle < 276 ? "Last quarter"
    : "Waning crescent";

  return { name, angle, illumination: Math.round(illumination * 100) };
}
