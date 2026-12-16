import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { atlasPoint, constellationFigures, coverage, ideasFor, CONSTELLATION_COUNT, ATLAS_WIDTH } =
  await server.ssrLoadModule("/src/components/sky/skyAtlasData.ts");
const { SkyAtlas } = await server.ssrLoadModule("/src/components/sky/SkyAtlas.tsx");

const obj = (name, constellation, ra, dec, extra = {}) => ({
  name, common_name: "", designations: [name], kind: "Galaxy", constellation,
  ra_hours: ra, dec_degrees: dec, major_arcmin: 10, minor_arcmin: 5, magnitude: 8, ...extra,
});
const catalog = [
  obj("M42", "Ori", 5.59, -5.4, { common_name: "Orion Nebula", kind: "Nebula", magnitude: 4 }),
  obj("M78", "Ori", 5.78, 0.05, { magnitude: 8.3 }),
  obj("NGC2024", "Ori", 5.69, -1.85, { magnitude: 10 }),
  obj("M31", "And", 0.71, 41.27, { magnitude: 3.4 }),
  obj("Jupiter", "Gem", 7, 22),
];
const target = (key, name, seconds = 3600, goalHours = 0) => ({ key, name, seconds, goalHours });

test("there are 88 constellations and Serpens' two halves form one figure", () => {
  assert.equal(CONSTELLATION_COUNT, 88);
  const figures = constellationFigures();
  assert.equal(figures.length, 88);
  assert.equal(figures.filter((f) => f.id === "Ser").length, 1);
});

test("the chart puts north up and right ascension increasing to the left", () => {
  assert.deepEqual(atlasPoint(0, 90), { x: ATLAS_WIDTH, y: 0 });
  assert.ok(atlasPoint(6, 0).x > atlasPoint(18, 0).x);
  assert.equal(atlasPoint(24, 0).x, atlasPoint(0, 0).x);
});

test("lines that cross 0h are not drawn across the whole chart", () => {
  const [figure] = constellationFigures([{ id: "And", geometry: { coordinates: [[[-5, 40], [5, 42]]] } }]);
  assert.equal(figure.path, "");
  // Its label still sits near 0h, not at 12h.
  assert.ok(figure.label.x < 50 || figure.label.x > ATLAS_WIDTH - 50);
});

test("targets match by designation or common name, group by constellation, and planets stay off the map", () => {
  const result = coverage(catalog, [
    target("a", "M 42", 7200), target("b", "orion nebula", 0), target("c", "M78", 3600),
    target("d", "Andromeda Galaxy?", 0), target("e", "M31", 1800), target("f", "Jupiter"),
  ]);
  assert.deepEqual(result.placed.map((t) => t.key), ["a", "b", "c", "e"]);
  assert.deepEqual(result.unplaced.map((t) => t.key), ["d", "f"]);
  assert.deepEqual(result.constellations.map((c) => [c.id, c.name, c.targets.length, c.seconds]),
    [["Ori", "Orion", 3, 10800], ["And", "Andromeda", 1, 1800]]);
});

test("ideas are the brightest objects in a constellation that are not yet targets", () => {
  const { placed } = coverage(catalog, [target("a", "M42")]);
  assert.deepEqual(ideasFor("Ori", catalog, placed).map((o) => o.name), ["M78", "NGC2024"]);
});

test("the atlas shows coverage, the busiest constellation's targets, and below-goal rings", () => {
  const markup = renderToStaticMarkup(createElement(SkyAtlas, {
    catalog, targets: [target("a", "M42", 7200, 10), target("e", "M31", 1800)],
  }));
  const text = markup.replace(/<[^>]*>/g, " ");
  assert.match(text, /2\s+of 88 constellations/);
  assert.match(markup, /<h3>Orion<\/h3>/);
  assert.match(markup, /sky-atlas-under/);
  assert.match(text, /Also in Orion/);
  assert.match(markup, /sky-atlas-figure covered/);
  assert.match(markup, /sky-atlas-figure selected/);
});

test("the sky map counts integration from imported subs, without adding it to the photo's", async () => {
  const { subSecondsByTarget } = await server.ssrLoadModule("/src/pages/SkyPage.tsx");
  const totals = subSecondsByTarget([
    { target_id: "m42", target_name: "M42", filter: "L", frames: 60, seconds: 3600, nights: 1 },
    { target_id: "m42", target_name: "M42", filter: "Ha", frames: 30, seconds: 5400, nights: 2 },
    { target_id: null, target_name: "Unfiled", filter: "L", frames: 5, seconds: 300, nights: 1 },
  ]);
  assert.deepEqual([...totals], [["m42", 9000]]);
});
