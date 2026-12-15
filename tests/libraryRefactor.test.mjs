import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { filterPhotos, photoFacets, groupRuns } = await server.ssrLoadModule("/src/components/photos/filterPhotos.ts");
const { placeExpandedCard, getTicks } = await server.ssrLoadModule("/src/components/timeline/timelineScale.ts");
const { makeIntent } = await server.ssrLoadModule("/src/navigation.ts");

const photos = [
  { id: "a", file_path: "/a.jpg", target_name: "M31", capture_date: "2024-10-01T22:00:00", equipment: "RedCat", exposure_seconds: 60, exposure_count: 10 },
  { id: "b", file_path: "/b.jpg", target_name: "M42", capture_date: "2023-01-05T22:00:00", notes: "windy", exposure_seconds: 30, exposure_count: 100 },
  { id: "c", file_path: "/c.jpg", capture_date: "2024-02-01T22:00:00" },
];
const none = { query: "", target: "", equipment: "", year: "", sort: "newest" };

test("photos filter by target, year and free text, and sort as asked", () => {
  const names = new Map();

  assert.deepEqual(filterPhotos(photos, none, names).map((p) => p.id), ["a", "c", "b"]);
  assert.deepEqual(filterPhotos(photos, { ...none, sort: "oldest" }, names).map((p) => p.id), ["b", "c", "a"]);
  assert.deepEqual(filterPhotos(photos, { ...none, sort: "integration" }, names).map((p) => p.id)[0], "b");
  assert.deepEqual(filterPhotos(photos, { ...none, year: "2024" }, names).map((p) => p.id), ["a", "c"]);
  assert.deepEqual(filterPhotos(photos, { ...none, query: "WINDY" }, names).map((p) => p.id), ["b"]);
  assert.deepEqual(filterPhotos(photos, { ...none, target: "M31" }, names).map((p) => p.id), ["a"]);
  // The input order is left alone.
  assert.deepEqual(photos.map((p) => p.id), ["a", "b", "c"]);
});

test("facets list each value once, newest year first", () => {
  const f = photoFacets(photos);

  assert.deepEqual(f.targets, ["M31", "M42"]);
  assert.deepEqual(f.equipment, ["RedCat"]);
  assert.deepEqual(f.years, ["2024", "2023"]);
});

test("single-capture targets share a run, bigger targets stand alone", () => {
  const g = (key, n) => ({ key, tiles: Array.from({ length: n }) });
  const runs = groupRuns([g("a", 1), g("b", 1), g("c", 3), g("d", 1)]);

  assert.deepEqual(runs.map((r) => [r.single, r.groups.map((x) => x.key)]), [
    [true, ["a", "b"]],
    [false, ["c"]],
    [true, ["d"]],
  ]);
});

test("an enlarged card stays inside the visible area", () => {
  const item = { id: "x", type: "photo", title: "M31", timestamp: new Date(), description: "" };
  const place = (nodeLeft, lane, connector, measuredHeight) =>
    placeExpandedCard({ item, nodeLeft, lane, connector, bound: 300, viewLeft: 1000, viewWidth: 800, measuredHeight });

  // Near the left edge it shifts right, near the right edge it shifts left.
  const left = place(1010, "top", 40, 200);
  assert.ok(left.left + left.shiftX >= 1012);
  const right = place(1790, "top", 40, 200);
  assert.ok(right.left + right.shiftX + right.cardWidth <= 1788);

  // Too tall for its connector: it pins to the edge of the lane instead of leaving it.
  const tall = place(1400, "top", 200, 250);
  assert.equal(tall.transform, "translateY(-300px)");
  const fits = place(1400, "bottom", 40, 100);
  assert.equal(fits.transform, "translateY(40px)");
});

test("ticks get coarser as the timeline zooms out", () => {
  const start = new Date(2024, 0, 1).getTime();
  const end = new Date(2024, 2, 1).getTime();

  assert.equal(getTicks(start, end, 50).length, 61);
  assert.ok(getTicks(start, end, 10).length < 12);
  assert.equal(getTicks(start, end, 3).length, 3);
});

test("each navigation request has its own id", () => {
  const a = makeIntent({ tab: "photos", query: "M31" });
  const b = makeIntent({ tab: "photos", query: "M31" });

  assert.notEqual(a.id, b.id);
  assert.equal(a.query, "M31");
});
