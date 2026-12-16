import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
});
after(() => server.close());

const {
  exportNights, nightStats, renderTimelineExport, saveTimelineExport, sortExportItems, timelineExportKey, timelineExportSignature,
} =
  await server.ssrLoadModule("/src/services/timelineExport.ts");
const { timelineFilterKey } =
  await server.ssrLoadModule("/src/components/timeline/filters.ts");
const { TimelineExportDialog } =
  await server.ssrLoadModule("/src/components/timeline/TimelineExportDialog.tsx");
const { NightColumn } =
  await server.ssrLoadModule("/src/components/timeline/NightTiles.tsx");
const { bucketNights, groupNights } =
  await server.ssrLoadModule("/src/components/timeline/nightLayout.ts");

const options = { scale: 2, orientation: "vertical", dates: true, descriptions: false };
// Each photo without a date gets a night of its own, one day after the last.
let nextDay = 0;
const photo = (id, date = new Date(Date.UTC(2025, 0, 2 + nextDay++, 21))) => ({
  id, type: "photo", title: `Target ${id}`, timestamp: new Date(date),
  filePath: `${id}.tiff`, description: "Example notes",
});
const event = (id) => ({
  id, type: "event", title: `Event ${id}`, timestamp: new Date("2025-01-01"),
  kind: "custom",
});

let calls;
let texts;
let drawings;
let canvas;
let lines;
let markers;
let imageSizes;
let panels;

beforeEach(() => {
  nextDay = 0;
  calls = [];
  texts = [];
  drawings = [];
  lines = [];
  markers = [];
  imageSizes = {};
  panels = [];
  const ctx = {
    measureText: (text) => ({ width: [...text].length * 14 }),
    scale() {}, fillRect: (x, y, w, h) => panels.push({ x, y, w, h }),
    beginPath() {}, moveTo: (x, y) => lines.push(["from", x, y]),
    lineTo: (x, y) => lines.push(["to", x, y]),
    stroke() {}, arc: (x, y) => markers.push([x, y]), fill() {},
    fillText: (text) => texts.push(text),
    drawImage: (_img, x, y, w, h) => drawings.push({ x, y, w, h }),
  };
  canvas = {
    width: 0, height: 0, getContext: () => ctx,
    toBlob(callback, type) {
      callback(new Blob([JSON.stringify({ width: this.width, height: this.height })], { type }));
    },
  };
  globalThis.document = { createElement: () => canvas };
  globalThis.Image = class {
    naturalWidth = 1200;
    naturalHeight = 800;
    set src(value) {
      if (value) {
        const size = imageSizes[value.split(",")[1]];
        if (size) [this.naturalWidth, this.naturalHeight] = size;
        queueMicrotask(() => this.onload());
      }
    }
  };
  globalThis.window = {
    __TAURI_INTERNALS__: {
      invoke: async (command, args) => {
        calls.push({ command, args });
        if (command === "load_export_image") return args.path;
        if (command === "plugin:dialog|save") return null;
        throw new Error(`Unexpected command: ${command}`);
      },
    },
  };
});

test("sorts chronologically without mutating input and namespaces IDs", () => {
  const input = [photo("same"), event("same")];
  assert.deepEqual(sortExportItems(input).map(timelineExportKey), ["event:same", "photo:same"]);
  assert.equal(input[0].type, "photo");
  assert.equal(timelineFilterKey(input[0]), "photo");
  assert.equal(timelineFilterKey(input[1]), "custom");
});

test("export signatures change with photo details but ignore non-photo items", () => {
  const original = photo("a");
  const signature = timelineExportSignature([original]);
  assert.equal(timelineExportSignature([original, event("b")]), signature);

  for (const change of [
    { title: "Orion Nebula" },
    { timestamp: new Date("2025-02-01") },
    { filePath: "other.tiff" },
    { description: "Different notes" },
  ]) {
    assert.notEqual(timelineExportSignature([{ ...original, ...change }]), signature);
  }
});

test("dialog only configures the photos chosen on the timeline", () => {
  const markup = renderToStaticMarkup(createElement(TimelineExportDialog, {
    items: [photo("a"), photo("b"), event("custom"), { ...event("planned"), planned: true }],
    onClose() {},
  }));
  const checkboxStates = [...markup.matchAll(/<input\b([^>]*type="checkbox"[^>]*)>/g)]
    .map((match) => match[1].includes('checked=""'));
  assert.deepEqual(checkboxStates, [true, false]);
  assert.match(markup.replace(/<[^>]*>/g, ""), /2 selected photos from 2 nights/);
  assert.match(markup, /Sessions CSV/);
  assert.match(markup, /Full JSON/);
  assert.ok(!markup.includes("Event custom"));
  assert.ok(!markup.includes("Event planned"));
  assert.match(markup, /<button[^>]*disabled=""[^>]*>Save PNG/);
  assert.match(markup, /<button[^>]*aria-label="Close export"[^>]*>/);
  const radios = [...markup.matchAll(/<input\b([^>]*type="radio"[^>]*)>/g)]
    .map((match) => ({
      name: match[1].match(/name="([^"]+)"/)[1],
      value: match[1].match(/value="([^"]+)"/)[1],
      checked: match[1].includes('checked=""'),
    }));
  assert.deepEqual(radios, [
    { name: "export-orientation", value: "horizontal", checked: true },
    { name: "export-orientation", value: "vertical", checked: false },
    { name: "export-resolution", value: "1", checked: false },
    { name: "export-resolution", value: "2", checked: true },
  ]);
  assert.ok(!markup.includes("<select"));
  assert.ok(markup.includes("Lossless PNG in both modes"));
});

function column(items, level, selectedIds) {
  const [bucket] = bucketNights(groupNights(items), level);

  return renderToStaticMarkup(createElement(NightColumn, {
    bucket, level, left: 0, width: 600, bottom: 600, height: 600,
    onZoomInto() {}, onSelect() {},
    exportSelection: { selectedIds: new Set(selectedIds), onToggle() {} },
  }));
}

test("in export mode every photo tile is a toggle showing whether it is included", () => {
  const items = [photo("a", "2025-01-02T22:00:00"), photo("b", "2025-01-02T23:00:00")];
  const markup = column(items, "nights", ["b"]);

  assert.equal([...markup.matchAll(/aria-pressed=/g)].length, 2);
  assert.equal([...markup.matchAll(/aria-pressed="true"/g)].length, 1);
  assert.match(markup, /export-checked/);
});

test("a night tile toggles all its photos and shows when only some are included", () => {
  const items = [photo("a", "2025-01-02T22:00:00"), photo("b", "2025-01-02T23:00:00"), photo("c", "2025-01-05T22:00:00")];
  const markup = column(items, "months", ["a"]);

  assert.equal([...markup.matchAll(/aria-pressed=/g)].length, 2);
  assert.match(markup, /export-partial/);
  assert.ok(!markup.includes("export-checked"));
});

test("month mosaics are not selectable; they zoom in instead", () => {
  const markup = column([photo("a", "2025-01-02T22:00:00")], "years", ["a"]);

  assert.ok(!markup.includes("aria-pressed"));
});

test("renders a 3840px PNG from original files, in order, without cropping", async () => {
  const progress = [];
  const blob = await renderTimelineExport([photo("later", "2025-02-01"), event("excluded"), photo("first")], options,
    (done, total) => progress.push([done, total]));
  assert.equal(blob.type, "image/png");
  const dimensions = JSON.parse(await blob.text());
  assert.equal(dimensions.width, 3840);
  assert.ok(dimensions.height > 1000 && dimensions.height < 16000);
  assert.deepEqual(calls, ["first", "later"].map((id) => ({
    command: "load_export_image", args: { path: `${id}.tiff`, size: 1456 },
  })));
  assert.ok(texts.indexOf("Target first") < texts.indexOf("Target later"));
  assert.ok(!texts.includes("Event excluded"));
  assert.equal(drawings.length, 2);
  assert.ok(Math.abs(drawings[0].w / drawings[0].h - 1.5) < 0.00001);
  assert.ok(drawings[0].x < 960 && drawings[1].x > 960);
  assert.ok(drawings[0].y < drawings[1].y);
  assert.deepEqual(lines[0], ["from", 960, 160]);
  assert.equal(lines[1][1], 960, "continuous vertical spine");
  assert.deepEqual(markers.map(([x]) => x), [960, 960]);
  assert.deepEqual(progress, [[0, 2], [1, 2], [2, 2]]);
  assert.equal(canvas.width, 0, "releases canvas allocation");
});

test("horizontal export follows a left-to-right axis with tightly fitted portrait cards", async () => {
  imageSizes = { "a.tiff": [800, 1200], "b.tiff": [600, 1400], "c.tiff": [1200, 800] };
  const blob = await renderTimelineExport([photo("a"), photo("b"), photo("c")], {
    ...options, orientation: "horizontal",
  });
  const { width } = JSON.parse(await blob.text());
  const rightEdge = Math.max(...panels.slice(1).map((panel) => panel.x + panel.w));
  assert.ok(Math.abs(width / 2 - (rightEdge + 60)) <= 1, "the poster ends just after its last card");
  assert.equal(lines[0][2], lines[1][2], "axis is horizontal");
  assert.ok(lines[1][1] > lines[0][1]);
  assert.ok(markers[0][0] < markers[1][0] && markers[1][0] < markers[2][0]);
  assert.equal(new Set(markers.map((marker) => marker[1])).size, 1);
  assert.ok(drawings[0].y < markers[0][1] && drawings[1].y > markers[1][1]);
  assert.equal(drawings[0].h, 640, "portrait fills its height rather than a landscape slot");
  assert.ok(Math.abs(drawings[0].w / drawings[0].h - 2 / 3) < 0.00001);
  for (let i = 0; i < drawings.length; i++) {
    assert.ok(Math.abs(panels[i + 1].w - drawings[i].w - 32) < 0.00001, "only 16px side padding");
    assert.equal(drawings[i].y - panels[i + 1].y, 16, "no empty image slot above photo");
  }
  assert.ok(panels[1].x + panels[1].w < panels[3].x, "same-lane cards do not overlap");
});

test("vertical mixed-aspect photos retain chronological markers and never overlap in one lane", async () => {
  imageSizes = { "a.tiff": [200, 1600], "b.tiff": [1800, 100], "c.tiff": [600, 1200] };
  await renderTimelineExport([photo("a"), photo("b"), photo("c")], options);
  assert.ok(markers[0][1] < markers[1][1] && markers[1][1] < markers[2][1]);
  assert.ok(panels[1].y + panels[1].h < panels[3].y);
  for (let i = 0; i < drawings.length; i++) {
    assert.equal(drawings[i].y - panels[i + 1].y, 16);
    assert.ok(drawings[i].x >= panels[i + 1].x + 16);
  }
});

test("high resolution doubles both PNG dimensions in either orientation", async () => {
  for (const orientation of ["horizontal", "vertical"]) {
    const items = [photo("a"), photo("b"), photo("c")];
    const standard = JSON.parse(await (await renderTimelineExport(items, {
      ...options, orientation, scale: 1,
    })).text());
    const high = JSON.parse(await (await renderTimelineExport(items, {
      ...options, orientation, scale: 2,
    })).text());
    assert.ok(Math.abs(high.width - standard.width * 2) <= 1);
    assert.ok(Math.abs(high.height - standard.height * 2) <= 1);
  }
});

test("wraps full long target names, including unbroken names", async () => {
  const title = "ABC".repeat(100);
  await renderTimelineExport([{ ...photo("long"), title }, event("a"), event("b")], options);
  assert.equal(texts.filter((text) => /^[ABC]+$/.test(text)).join(""), title);
});

test("date and description options control exported text", async () => {
  await renderTimelineExport([photo("a")], { ...options, scale: 1, dates: false, descriptions: true });
  assert.ok(texts.includes("Example notes"));
  assert.ok(!texts.some((text) => text.startsWith("Night of")));
});

test("rejects empty selections and invalid dates before loading files, stops oversized exports early", async () => {
  await assert.rejects(renderTimelineExport([], options), /Select at least one/);
  await assert.rejects(renderTimelineExport([{ ...photo("bad"), timestamp: new Date("bad") }], options),
    /invalid date/);
  assert.equal(calls.length, 0);
  await assert.rejects(renderTimelineExport(Array.from({ length: 200 }, (_, i) => photo(String(i))), options),
    /too large/);
  assert.ok(calls.length < 200);
  assert.equal(canvas.width, 0);
});

test("enforces both-axis and pixel-area limits in either orientation and resolution", async () => {
  const items = Array.from({ length: 200 }, (_, i) => photo(String(i)));
  for (const orientation of ["vertical", "horizontal"]) {
    for (const scale of [1, 2]) {
      const blob = await renderTimelineExport(items.slice(0, 10), { ...options, orientation, scale });
      const { width, height } = JSON.parse(await blob.text());
      assert.ok(width <= 16000 && height <= 16000 && width * height <= 60_000_000);
      await assert.rejects(renderTimelineExport(items, { ...options, orientation, scale }), /too large/);
      assert.equal(canvas.width, 0);
    }
  }
});

test("checks the vertical high-resolution size boundary against actual output dimensions", async () => {
  const items = Array.from({ length: 23 }, (_, i) => photo(String(i)));
  const blob = await renderTimelineExport(items.slice(0, 22), options);
  assert.deepEqual(JSON.parse(await blob.text()), { width: 3840, height: 15282 });
  await assert.rejects(renderTimelineExport(items, options), /too large/);
});

test("non-photo objects are never exported, even with images or invalid dates", async () => {
  await assert.rejects(renderTimelineExport([event("only")], options), /Select at least one photo/);
  await renderTimelineExport([photo("a"), {
    ...event("invalid"), timestamp: new Date("invalid"), filePath: "event.jpg", image: "event-image",
  }], options);
  assert.equal(drawings.length, 1);
  assert.equal(calls.length, 1);
  assert.ok(!texts.includes("Event invalid"));
});

test("never replaces missing originals with thumbnails or blank cards", async () => {
  await assert.rejects(renderTimelineExport([{ ...photo("absent"), filePath: undefined }], options),
    /No original file/);
  window.__TAURI_INTERNALS__.invoke = async () => { throw new Error("File not found"); };
  await assert.rejects(renderTimelineExport([photo("missing")], options), /Target missing.*File not found/);
  assert.equal(canvas.width, 0);
});

test("surfaces canvas creation and PNG encoding failures", async () => {
  canvas.getContext = () => null;
  await assert.rejects(renderTimelineExport([photo("a")], options), /cannot create a canvas/);
  canvas.getContext = () => ({
    measureText: () => ({ width: 10 }), scale() {}, fillRect() {}, fillText() {},
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, drawImage() {},
  });
  canvas.toBlob = (callback) => callback(null);
  await assert.rejects(renderTimelineExport([photo("a")], options), /Could not encode/);
  assert.equal(canvas.width, 0);
});

const gear = [
  { id: "scope", kind: "telescope", name: "RedCat 51" },
  { id: "cam", kind: "camera", name: "ASI2600MC" },
  { id: "mount", kind: "mount", name: "AM5" },
];

test("one card per observing night, with its targets, integration, setup and night date", async () => {
  const items = [
    photo("m42", "2025-01-10T21:00:00"),
    { ...photo("m43", "2025-01-11T02:00:00"), integrationSeconds: 5400, stage: "final" },
    photo("m31", "2025-01-12T21:00:00"),
  ];
  const progress = [];
  await renderTimelineExport(items, options, (done, total) => progress.push([done, total]), {
    sessions: [{ night: "2025-01-10", gear_ids: ["scope", "mount"], light_seconds: 0, notes: "Clear and calm" }],
    gear,
    photoGear: [{ photo_id: "m43", gear_id: "cam" }],
  });

  assert.equal(drawings.length, 2, "two nights, two cards");
  assert.deepEqual(calls.map((call) => call.args.path), ["m43.tiff", "m31.tiff"], "the most finished photo stands for the night");
  assert.ok(texts.includes("Target m42 / Target m43"));
  assert.ok(texts.includes(`Night of ${new Date(2025, 0, 10).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}`));
  assert.ok(texts.includes("1h 30m integration / 2 photos"));
  assert.ok(texts.includes("RedCat 51 + ASI2600MC"), "scope and camera, not the mount");
  assert.ok(texts.includes("2 nights / 3 targets / 1h 30m integration"));
  assert.ok(!texts.includes("Clear and calm"), "notes only when asked for");
  assert.deepEqual(progress, [[0, 2], [1, 2], [2, 2]]);
});

test("axis labels name each night, with the year only where it starts or changes", async () => {
  const items = [photo("a", "2024-12-30T21:00:00"), photo("b", "2025-01-03T21:00:00"), photo("c", "2025-01-09T21:00:00")];
  await renderTimelineExport(items, options);
  const label = (d, withYear) => new Date(d).toLocaleDateString(undefined, withYear
    ? { year: "numeric", month: "short", day: "numeric" } : { month: "short", day: "numeric" });
  for (const expected of [label("2024-12-30T12:00", true), label("2025-01-03T12:00", true), label("2025-01-09T12:00", false)]) {
    assert.ok(texts.includes(expected), expected);
  }
  assert.ok(!texts.includes("2025"));
});

test("session notes and totals fill in what the photos do not record", () => {
  const [night] = exportNights([photo("a", "2025-01-10T21:00:00")], {
    sessions: [{ night: "2025-01-10", gear_ids: [], light_seconds: 7200, notes: "  Windy  " }],
  });
  assert.equal(night.seconds, 7200);
  assert.equal(night.notes, "Windy");
  assert.equal(nightStats(night), "2h 0m integration");
});

test("a night is drawn from a photo with an original file when its best one has none", () => {
  const [night] = exportNights([
    { ...photo("final", "2025-01-10T22:00:00"), stage: "final", filePath: undefined },
    photo("raw", "2025-01-10T21:00:00"),
  ]);
  assert.equal(night.cover.id, "raw");
});

function installFileReader() {
  globalThis.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((bytes) => {
        this.result = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
        this.onload();
      });
    }
  };
}

test("cancelling the backend save dialog reports nothing saved", async () => {
  installFileReader();
  window.__TAURI_INTERNALS__.invoke = async (command, args) => {
    calls.push({ command, args });
    return false;
  };
  assert.equal(await saveTimelineExport(new Blob(["PNG"])), false);
  assert.deepEqual(calls.map((call) => call.command), ["save_png"]);
});

test("sends the exact preview bytes to the backend and surfaces write errors", async () => {
  installFileReader();
  window.__TAURI_INTERNALS__.invoke = async (command, args) => {
    calls.push({ command, args });
    return true;
  };
  assert.equal(await saveTimelineExport(new Blob(["exact preview"])), true);
  assert.deepEqual(calls[0], {
    command: "save_png",
    args: { data: Buffer.from("exact preview").toString("base64"), fileName: "AstroTimeline.png" },
  });
  window.__TAURI_INTERNALS__.invoke = async () => {
    throw new Error("Permission denied");
  };
  await assert.rejects(saveTimelineExport(new Blob(["PNG"])), /Permission denied/);
});
