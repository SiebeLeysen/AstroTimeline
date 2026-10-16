import * as Astronomy from "astronomy-engine";

export interface PlanetEvent {
  id: string;
  kind: "planet";
  title: string;
  date: Date;
  description: string;
  source: string;
  has_time: boolean;
  visible: null;
  visibility_note: string;
}

const DAY_MS = 86400000;

const OUTER = [
  Astronomy.Body.Mars,
  Astronomy.Body.Jupiter,
  Astronomy.Body.Saturn,
  Astronomy.Body.Uranus,
  Astronomy.Body.Neptune,
];

const INNER = [Astronomy.Body.Mercury, Astronomy.Body.Venus];

const BRIGHT = [...INNER, Astronomy.Body.Mars, Astronomy.Body.Jupiter, Astronomy.Body.Saturn];

function make(
  body: string,
  kind: string,
  date: Date,
  title: string,
  description: string
): PlanetEvent {
  return {
    id: `planet-${kind}-${body}-${Math.floor(date.getTime() / 1000)}`,
    kind: "planet",
    title,
    date,
    description,
    source: "Computed locally (astronomy-engine)",
    has_time: true,
    visible: null,
    visibility_note: "",
  };
}

// Oppositions, greatest elongations and close planet pairings, all computed offline.
export function planetEvents(start: Date, end: Date): PlanetEvent[] {
  const events: PlanetEvent[] = [];

  for (const body of OUTER) {
    let from = start;

    for (let i = 0; i < 3; i++) {
      const t = Astronomy.SearchRelativeLongitude(body, 180, from).date;

      if (t > end) break;

      events.push(
        make(
          body,
          "opposition",
          t,
          `${body} at opposition`,
          `${body} is opposite the Sun: closest, brightest and up all night, the best time to image it.`
        )
      );

      from = new Date(t.getTime() + 30 * DAY_MS);
    }
  }

  for (const body of INNER) {
    let from = start;

    for (let i = 0; i < 12; i++) {
      const e = Astronomy.SearchMaxElongation(body, from);
      const t = e.time.date;

      if (t > end) break;

      if (t >= start) {
        events.push(
          make(
            body,
            "elongation",
            t,
            `${body} greatest ${e.visibility} elongation`,
            `${body} is ${e.elongation.toFixed(0)}\u00b0 from the Sun, its best ${e.visibility} view.`
          )
        );
      }

      from = new Date(t.getTime() + 10 * DAY_MS);
    }
  }

  // Daily sampling is enough to find the closest approach between two planets.
  const days = Math.ceil((end.getTime() - start.getTime()) / DAY_MS);
  const vectors = new Map<string, Astronomy.Vector[]>();

  for (const body of BRIGHT) {
    vectors.set(
      body,
      Array.from({ length: days + 1 }, (_, d) =>
        Astronomy.GeoVector(body, new Date(start.getTime() + d * DAY_MS), true)
      )
    );
  }

  for (let a = 0; a < BRIGHT.length; a++) {
    for (let b = a + 1; b < BRIGHT.length; b++) {
      const va = vectors.get(BRIGHT[a])!;
      const vb = vectors.get(BRIGHT[b])!;
      const sep = va.map((v, d) => Astronomy.AngleBetween(v, vb[d]));

      for (let d = 1; d < sep.length - 1; d++) {
        if (sep[d] < 3 && sep[d] < sep[d - 1] && sep[d] <= sep[d + 1]) {
          events.push(
            make(
              `${BRIGHT[a]}-${BRIGHT[b]}`,
              "conjunction",
              new Date(start.getTime() + d * DAY_MS),
              `${BRIGHT[a]} and ${BRIGHT[b]} close together`,
              `The two planets pass within ${sep[d].toFixed(1)}\u00b0 of each other.`
            )
          );
        }
      }
    }
  }

  return events;
}
