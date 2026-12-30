import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { rankTargets, makeObserver, getNightWindow } = await server.ssrLoadModule("/src/services/planner/planner.ts");
const { solarSystemObjects } = await server.ssrLoadModule("/src/services/planner/solarSystem.ts");
const { fovArcmin } = await server.ssrLoadModule("/src/services/planner/plannerService.ts");
const { photoEquipment } = await server.ssrLoadModule("/src/services/photoService.ts");
const { photoFacets, filterPhotos } = await server.ssrLoadModule("/src/components/photos/filterPhotos.ts");
const { problemUrl } = await server.ssrLoadModule("/src/services/reportProblem.ts");
const { SessionsPage } = await server.ssrLoadModule("/src/pages/SessionsPage.tsx");

const night = new Date("2026-12-16T19:30:00Z");
const deepSky = (name, ra_hours, dec_degrees, major_arcmin, magnitude) => ({
  name, common_name: "", designations: [name], kind: "Nebula", constellation: "", ra_hours, dec_degrees,
  major_arcmin, minor_arcmin: major_arcmin * 0.7, magnitude,
});
const catalog = [
  deepSky("IC 1805", 2.55, 61.45, 120, 6.5), deepSky("M45", 3.78, 24.12, 108, 1.6), deepSky("M33", 1.56, 30.66, 60, 5.7),
];

function ranking(focal, sensorWidth, sensorHeight) {
  const observer = makeObserver(50.85, 4.35, 60);
  const fov = { widthArcmin: fovArcmin(sensorWidth, focal), heightArcmin: fovArcmin(sensorHeight, focal) };

  return rankTargets([...catalog, ...solarSystemObjects(night)], observer, getNightWindow(observer, night), fov);
}

test("a wide setup ranks deep-sky targets above planets it shows as a dot", () => {
  const top = ranking(250, 23.5, 15.7).filter((t) => !["Moon", "Sun"].includes(t.object.name));
  const firstPlanet = top.findIndex((t) => t.object.kind === "Planet");

  assert.deepEqual(new Set(top.slice(0, 3).map((t) => t.object.name)), new Set(["IC 1805", "M45", "M33"]));
  assert.ok(firstPlanet >= 3);
});

test("a long focal length still puts Jupiter first", () => {
  assert.equal(ranking(2800, 11.1, 6.3)[0].object.name, "Jupiter");
});

test("photo equipment comes from linked gear, plus an older note that matched none", () => {
  const photos = [
    { id: "a", file_path: "/a.jpg", gear: ["RedCat 51", "ASI2600MC"] },
    { id: "b", file_path: "/b.jpg", gear: ["RedCat 51"], equipment: "borrowed mount" },
    { id: "c", file_path: "/c.jpg", equipment: "  " },
  ];
  const all = { query: "", target: "", equipment: "", year: "", sort: "newest" };

  assert.deepEqual(photos.map(photoEquipment), [["RedCat 51", "ASI2600MC"], ["RedCat 51", "borrowed mount"], []]);
  assert.deepEqual(photoFacets(photos).equipment, ["ASI2600MC", "RedCat 51", "borrowed mount"]);
  assert.equal(filterPhotos(photos, { ...all, equipment: "RedCat 51" }, new Map()).length, 2);
  assert.equal(filterPhotos(photos, { ...all, query: "borrowed" }, new Map()).length, 1);
});

test("sessions have one import button", () => {
  const html = renderToStaticMarkup(createElement(SessionsPage));

  assert.equal(html.match(/import-button/g).length, 1);
  assert.match(html, /aria-expanded="false"/);
});

test("the problem report opens an existing form and shares only the version", () => {
  const url = new URL(problemUrl("1.2.3"));

  assert.deepEqual([...url.searchParams.keys()], ["template", "version"]);
  const template = `.github/ISSUE_TEMPLATE/${url.searchParams.get("template")}`;
  assert.ok(existsSync(template));
  assert.match(readFileSync(template, "utf8"), /id: version/);
});
