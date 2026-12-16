import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { libraryJson, sessionsCsv, toCsv, SESSION_COLUMNS } = await server.ssrLoadModule("/src/services/dataExport.ts");

const gear = [
  { id: "scope", kind: "telescope", name: "RedCat 51" },
  { id: "cam", kind: "camera", name: "ASI2600MC" },
  { id: "l", kind: "filter", name: "L-eXtreme" },
];
const session = (night, extra = {}) => ({
  id: night, night, location_name: "Backyard", latitude: 51.2, longitude: 4.4, notes: "",
  seeing: 3, rating: 4, final_photo_id: null, gear_ids: [], sub_count: 0, light_count: 0,
  light_seconds: 0, weather: null, ...extra,
});

test("CSV quotes commas, quotes and line breaks, and defuses spreadsheet formulas", () => {
  assert.equal(toCsv([["a,b", 'say "hi"', "two\nlines", "=SUM(A1)", -3, "-5 °C"]]),
    '"a,b","say ""hi""","two\nlines",\'=SUM(A1),-3,-5 °C\r\n');
});

test("sessions CSV has one sorted row per night with gear named by kind", () => {
  const csv = sessionsCsv({
    gear,
    sessions: [
      session("2025-02-01"),
      session("2025-01-10", { gear_ids: ["scope", "cam", "l"], light_count: 60, light_seconds: 10800, notes: "Clear" }),
    ],
  });
  const rows = csv.trim().split("\r\n").map((row) => row.split(","));
  assert.deepEqual(rows[0], SESSION_COLUMNS);
  assert.equal(rows[1][0], "2025-01-10");
  assert.deepEqual(rows[1].slice(7, 12), ["60", "3.00", "RedCat 51", "ASI2600MC", ""]);
  assert.equal(rows[1][12], "L-eXtreme");
  assert.equal(rows[2][0], "2025-02-01");
});

test("JSON export is versioned and names the gear of sessions and photos", () => {
  const json = JSON.parse(libraryJson({
    gear,
    sessions: [session("2025-01-10", { gear_ids: ["scope", "gone"] })],
    photoGear: [{ photo_id: "p", gear_id: "cam" }],
    photos: [{ id: "p", file_path: "/m42.tif" }, { id: "q", file_path: "/m31.tif" }],
    integration: [],
  }, new Date("2025-03-01T00:00:00Z")));
  assert.equal(json.format, "astrotimeline-export");
  assert.equal(json.version, 1);
  assert.equal(json.exported_at, "2025-03-01T00:00:00.000Z");
  assert.deepEqual(json.sessions[0].gear, ["RedCat 51", "gone"]);
  assert.deepEqual(json.photos.map((p) => p.gear), [["ASI2600MC"], []]);
});

test("each night lists its targets from light subs and from photos taken that night", () => {
  const csv = sessionsCsv({
    gear: [],
    sessions: [session("2025-01-10"), session("2025-01-11")],
    targets: [{ id: "t42", name: "M42", description: "", goal_hours: 0 }],
    subs: {
      "2025-01-10": [
        { frame_type: "Light", target_id: "t42", object_name: "m 42" },
        { frame_type: "Light", target_id: null, object_name: "NGC 2024" },
        { frame_type: "Dark", target_id: null, object_name: "Flat panel" },
      ],
    },
    photos: [
      { id: "p", file_path: "/m31.tif", capture_date: "2025-01-12T01:30:00", target_name: "M31" },
    ],
  });
  const rows = csv.trim().split("\r\n").map((row) => row.split(","));
  assert.equal(rows[1][1], "M42; NGC 2024");
  assert.equal(rows[2][1], "M31", "a photo after midnight belongs to the evening before");
});
