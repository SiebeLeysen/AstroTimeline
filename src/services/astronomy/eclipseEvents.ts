import * as Astronomy from "astronomy-engine";

export interface EclipseEvent {
  id: string;
  kind: "eclipse";
  title: string;
  date: Date;
  description: string;
  source: string;
  has_time: boolean;
  visible: boolean | null;
  visibility_note: string;
}

export interface Place {
  latitude: number;
  longitude: number;
  elevation?: number;
}

const SOURCE = "Computed locally (astronomy-engine)";
const MINUTE = 60000;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dayId = (d: Date) => d.toISOString().slice(0, 10);
const degrees = (n: number) => `${Math.abs(n).toFixed(0)}°`;

function moonAltitude(date: Date, observer: Astronomy.Observer) {
  const eq = Astronomy.Equator(Astronomy.Body.Moon, date, observer, true, true);

  return Astronomy.Horizon(date, observer, eq.ra, eq.dec, "normal").altitude;
}

function lunarEclipses(start: Date, end: Date, observer: Astronomy.Observer | null): EclipseEvent[] {
  const events: EclipseEvent[] = [];
  let eclipse = Astronomy.SearchLunarEclipse(start);

  for (let guard = 0; guard < 20 && eclipse.peak.date <= end; guard++) {
    const peak = eclipse.peak.date;
    const kind = eclipse.kind as string;
    // Semi-durations are in minutes; the deepest phase that happens sets the length quoted.
    const minutes = kind === "total" ? eclipse.sd_total : kind === "partial" ? eclipse.sd_partial : eclipse.sd_penum;
    let visible: boolean | null = null;
    let note = "Seen from wherever the Moon is up. Set your location in Settings to check it from there.";

    if (observer) {
      const altitude = moonAltitude(peak, observer);
      const first = moonAltitude(new Date(peak.getTime() - minutes * MINUTE), observer);
      const last = moonAltitude(new Date(peak.getTime() + minutes * MINUTE), observer);

      visible = altitude > 0 || first > 0 || last > 0;
      note = altitude > 0
        ? `Moon ${degrees(altitude)} above the horizon at peak`
        : visible
          ? "Moon is below the horizon at peak but up for part of it"
          : `Moon ${degrees(altitude)} below the horizon at peak`;
    }

    events.push({
      id: `eclipse-lunar-${dayId(peak)}`,
      kind: "eclipse",
      title: `${capital(kind)} lunar eclipse`,
      date: peak,
      description: `${capital(kind)} eclipse of the Moon, about ${Math.round(minutes * 2)} minutes of the ${kind} phase.`,
      source: SOURCE,
      has_time: true,
      visible,
      visibility_note: note,
    });

    eclipse = Astronomy.NextLunarEclipse(eclipse.peak);
  }

  return events;
}

function solarEclipses(start: Date, end: Date, observer: Astronomy.Observer | null): EclipseEvent[] {
  // Eclipses seen from the place, matched to the global list by date.
  const local: Astronomy.LocalSolarEclipseInfo[] = [];

  if (observer) {
    let found = Astronomy.SearchLocalSolarEclipse(start, observer);

    for (let guard = 0; guard < 20 && found.peak.time.date <= end; guard++) {
      local.push(found);
      found = Astronomy.NextLocalSolarEclipse(found.peak.time, observer);
    }
  }

  const events: EclipseEvent[] = [];
  let eclipse = Astronomy.SearchGlobalSolarEclipse(start);

  for (let guard = 0; guard < 20 && eclipse.peak.date <= end; guard++) {
    const peak = eclipse.peak.date;
    const kind = eclipse.kind as string;
    const here = local.find((l) => Math.abs(l.peak.time.date.getTime() - peak.getTime()) < 86400000);
    let visible: boolean | null = null;
    let note = "Global event. Set your location in Settings to check it from there.";
    let date = peak;
    let title = `${capital(kind)} solar eclipse`;
    let description = `${capital(kind)} eclipse of the Sun, greatest where it is central.`;

    if (observer) {
      if (here && here.peak.altitude > 0) {
        visible = true;
        date = here.peak.time.date;
        note = `${degrees(here.peak.altitude)} above the horizon at peak`;
        description = `Peak as seen from your location, obscuration ${Math.round(here.obscuration * 100)}%.`;

        if (here.kind !== eclipse.kind) title += ` (${here.kind} here)`;
      } else {
        visible = false;
        note = "Not visible from your location";
      }
    }

    events.push({
      id: `eclipse-solar-${dayId(peak)}`,
      kind: "eclipse",
      title,
      date,
      description,
      source: SOURCE,
      has_time: true,
      visible,
      visibility_note: note,
    });

    eclipse = Astronomy.NextGlobalSolarEclipse(eclipse.peak);
  }

  return events;
}

// Solar and lunar eclipses between two dates, offline. With a place, each says whether it can be seen from there.
export function eclipseEvents(start: Date, end: Date, place: Place | null): EclipseEvent[] {
  const observer = place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
    ? new Astronomy.Observer(place.latitude, place.longitude, place.elevation ?? 0)
    : null;

  return [...solarEclipses(start, end, observer), ...lunarEclipses(start, end, observer)]
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}
