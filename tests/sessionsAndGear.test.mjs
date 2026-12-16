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

const sessions = await server.ssrLoadModule("/src/services/sessionService.ts");
const { mergeNights } = await server.ssrLoadModule("/src/pages/SessionsPage.tsx");
const { nightConditions, nightHours, summarizeWeather } = await server.ssrLoadModule("/src/services/nightConditions.ts");
const { imageScale, gearSummary } = await server.ssrLoadModule("/src/services/gearService.ts");
const { SessionDetail } = await server.ssrLoadModule("/src/components/sessions/SessionDetail.tsx");
const { GearPicker } = await server.ssrLoadModule("/src/components/gear/GearPicker.tsx");
const { EquipmentPage } = await server.ssrLoadModule("/src/pages/EquipmentPage.tsx");

const stored = (night, extra = {}) => ({
  id: `s-${night}`, night, location_name: "", latitude: null, longitude: null, notes: "", seeing: 0, rating: 0,
  final_photo_id: null, gear_ids: [], sub_count: 0, light_count: 0, light_seconds: 0, weather: null, ...extra,
});

test("nights from photos and imported subs merge, and subs give the integration", () => {
  const photos = [
    { id: "p1", file_path: "/a.jpg", capture_date: "2024-03-01T22:00:00", target_name: "M42", exposure_seconds: 10, exposure_count: 6 },
  ];
  const rows = mergeNights(sessions.groupSessions(photos), [
    stored("2024-03-01", { light_seconds: 3600, light_count: 12 }),
    stored("2024-04-10", { light_seconds: 600 }),
  ]);

  assert.deepEqual(rows.map((r) => r.night), ["2024-04-10", "2024-03-01"]);
  assert.equal(rows[1].seconds, 3600);
  assert.equal(rows[1].photos.length, 1);
  assert.equal(rows[0].photos.length, 0);
  assert.equal(rows[0].stored.id, "s-2024-04-10");
});

test("integration rows group per target with filters sorted by time", () => {
  const rows = [
    { target_id: "t1", target_name: "M31", filter: "Ha", frames: 10, seconds: 3000, nights: 1 },
    { target_id: "t1", target_name: "M31", filter: "OIII", frames: 20, seconds: 6000, nights: 2 },
    { target_id: null, target_name: "Unknown target", filter: "L", frames: 5, seconds: 300, nights: 1 },
  ];
  const totals = sessions.totalsByTarget(rows);

  assert.equal(totals[0].name, "M31");
  assert.equal(totals[0].seconds, 9000);
  assert.deepEqual(totals[0].filters.map((f) => f.filter), ["OIII", "Ha"]);
  assert.equal(totals[1].targetId, null);
});

test("a night's subs add up per filter, calibration counted apart", () => {
  const sub = (frame_type, filter_name, exposure_seconds) => ({ frame_type, filter_name, exposure_seconds });
  const subs = [sub("light", "Ha", 300), sub("light", "Ha", 300), sub("light", "Ha", 120), sub("light", "L", 60), sub("flat", "Ha", 1), sub("dark", null, 300)];
  const filters = sessions.subsByFilter(subs, (s) => s.filter_name ?? "No filter");

  assert.deepEqual(filters.map((f) => [f.filter, f.frames, f.seconds]), [["Ha", 3, 720], ["L", 1, 60]]);
  assert.deepEqual([...filters[0].exposures].sort(), [120, 300]);
  assert.deepEqual(sessions.calibrationCounts(subs).sort(), [["dark", 1], ["flat", 1]]);
});

test("import messages say what happened", () => {
  assert.equal(
    sessions.frameImportMessage({ added: 40, already_imported: 3, failed: 1, problems: [], nights: ["a", "b"] }),
    "Imported 40 subs into 2 nights, skipped 3 already imported, could not read 1",
  );
  assert.equal(sessions.frameImportMessage({ added: 0, already_imported: 0, failed: 0, problems: [], nights: [] }), "No FITS or XISF files found");
});

test("night conditions are offline; darkness needs a location", () => {
  const anywhere = nightConditions("2024-03-10");
  assert.ok(anywhere.moonIllumination < 5, "new moon on 10 March 2024");
  assert.equal(anywhere.darkStart, null);

  const brussels = nightConditions("2024-03-10", 50.85, 4.35);
  assert.ok(brussels.darkStart && brussels.darkEnd);
  assert.ok(brussels.darkStart < brussels.darkEnd);
  assert.ok(brussels.darkStart.getUTCHours() >= 18 && brussels.darkStart.getUTCHours() <= 20);

  // Midsummer in Brussels never gets astronomically dark.
  const june = nightConditions("2024-06-21", 50.85, 4.35);
  assert.ok(!june.darkStart || !june.darkEnd || june.darkEnd - june.darkStart > 20 * 3600 * 1000 || june.darkStart > june.darkEnd);
});

test("weather is cut to the night and summarized", () => {
  const noon = new Date(2024, 2, 10, 12).getTime() / 1000;
  const hours = Array.from({ length: 30 }, (_, i) => ({ time: noon + i * 3600, cloud_cover: i < 12 ? 0 : 80, temperature: 5 - i * 0.1, humidity: 80, wind_speed: 2 }));
  const night = nightHours({ timezone: "", hours }, "2024-03-10");

  assert.equal(night.length, 14);
  const s = summarizeWeather(night);
  assert.equal(s.clearHours, 6);
  assert.equal(s.windMax, 2);
});

const gear = [
  { id: "g1", kind: "telescope", name: "RedCat 51", notes: "", focal_length_mm: 250, aperture_mm: 51, sensor_width_mm: null, sensor_height_mm: null, pixel_size_um: null, header_names: [], retired: false, photo_count: 0, session_count: 0, sub_count: 0 },
  { id: "g2", kind: "camera", name: "ASI2600MM", notes: "", focal_length_mm: null, aperture_mm: null, sensor_width_mm: 23.5, sensor_height_mm: 15.7, pixel_size_um: 3.76, header_names: [], retired: false, photo_count: 0, session_count: 0, sub_count: 0 },
  { id: "g3", kind: "filter", name: "Old Ha", notes: "", focal_length_mm: null, aperture_mm: null, sensor_width_mm: null, sensor_height_mm: null, pixel_size_um: null, header_names: [], retired: true, photo_count: 0, session_count: 0, sub_count: 0 },
];

test("gear summaries and image scale", () => {
  assert.equal(gearSummary(gear[0]), "250 mm · f/4.9");
  assert.ok(Math.abs(imageScale(gear[0], gear[1]) - 3.1) < 0.01);
  assert.equal(imageScale(gear[0], undefined), null);
});

test("the gear picker hides retired gear unless it is chosen", () => {
  const html = renderToStaticMarkup(createElement(GearPicker, { gear, selected: ["g1"], onChange: () => {} }));

  assert.match(html, /RedCat 51/);
  assert.match(html, /aria-pressed="true"[^>]*>RedCat 51/);
  assert.doesNotMatch(html, /Old Ha/);
  assert.match(renderToStaticMarkup(createElement(GearPicker, { gear, selected: ["g3"], onChange: () => {} })), /Old Ha/);
});

test("the session view renders for a night with nothing imported yet", () => {
  const html = renderToStaticMarkup(createElement(SessionDetail, {
    night: "2024-03-10", stored: null, photos: [], allPhotos: [], gear, images: {},
    home: { latitude: 50.85, longitude: 4.35 }, onBack() {}, onChanged: async () => {}, onOpenPhoto() {},
  }));

  // Words such as "Subs" carry an explanation tooltip, so compare the visible text.
  assert.match(html.replace(/<[^>]+>/g, ""), /Subs per filter/);
  assert.match(html, /No subframes imported/);
  assert.match(html, /Load the night/);
  assert.doesNotMatch(html, /Forget this session/);
});

test("the equipment page renders its tabs", () => {
  const html = renderToStaticMarkup(createElement(EquipmentPage));

  assert.match(html, /Inventory/);
  assert.match(html, /Planner setups/);
});
