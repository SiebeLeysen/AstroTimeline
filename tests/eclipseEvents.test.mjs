import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { eclipseEvents } = await server.ssrLoadModule("/src/services/astronomy/eclipseEvents.ts");

const range = [new Date("2026-01-01T00:00:00Z"), new Date("2027-12-31T00:00:00Z")];
const brussels = { latitude: 50.85, longitude: 4.35, elevation: 0 };

test("the 12 August 2026 solar eclipse is found and is visible from Brussels", () => {
  const events = eclipseEvents(...range, brussels);
  const solar = events.find((e) => e.id === "eclipse-solar-2026-08-12");

  assert.ok(solar, "eclipse of 12 Aug 2026 listed");
  assert.equal(solar.kind, "eclipse");
  assert.equal(solar.visible, true);
  assert.match(solar.title, /Solar eclipse/i);
});

test("lunar eclipses are listed with stable ids, sorted by date", () => {
  const events = eclipseEvents(...range, brussels);
  const lunar = events.filter((e) => e.id.startsWith("eclipse-lunar-"));

  assert.ok(lunar.some((e) => e.id === "eclipse-lunar-2026-03-03"), "lunar eclipse of 3 Mar 2026 listed");
  const times = events.map((e) => e.date.getTime());
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
});

test("without a location eclipses are global and visibility is unknown", () => {
  const events = eclipseEvents(...range, null);

  assert.ok(events.length > 0);
  assert.ok(events.every((e) => e.visible === null));
});
