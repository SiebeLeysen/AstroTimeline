import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const {
  bestPhoto, bucketNights, groupNights, levelFor, nightStart, overviewBars, packEventChips, tileGrid,
} = await server.ssrLoadModule("/src/components/timeline/nightLayout.ts");
const { cropBox, findSubject } = await server.ssrLoadModule("/src/services/autoCrop.ts");

const photo = (id, time, extra = {}) => ({ id, type: "photo", title: id, timestamp: new Date(time), ...extra });

test("photos after midnight belong to the evening they started", () => {
  assert.equal(nightStart(new Date("2025-03-02T02:30:00")).getDate(), 1);
  assert.equal(nightStart(new Date("2025-03-01T21:00:00")).getDate(), 1);

  const nights = groupNights([
    photo("a", "2025-03-01T21:00:00", { integrationSeconds: 3600 }),
    photo("b", "2025-03-02T02:00:00", { integrationSeconds: 1800 }),
    photo("c", "2025-03-04T22:00:00"),
  ]);

  assert.deepEqual(nights.map((n) => n.photos.map((p) => p.id)), [["a", "b"], ["c"]]);
  assert.equal(nights[0].seconds, 5400);
});

test("nights gather by month, by week from Monday, or stand alone", () => {
  const nights = groupNights([
    photo("sun", "2025-03-02T22:00:00"),
    photo("mon", "2025-03-03T22:00:00"),
    photo("apr", "2025-04-01T22:00:00"),
  ]);

  assert.deepEqual(bucketNights(nights, "years").map((b) => b.nights.length), [2, 1]);
  assert.deepEqual(bucketNights(nights, "months").map((b) => b.nights.length), [1, 1, 1]);
  assert.deepEqual(bucketNights(nights, "nights").map((b) => b.nights.length), [1, 1, 1]);
});

test("zoom levels follow the scale", () => {
  assert.equal(levelFor(3), "years");
  assert.equal(levelFor(20), "months");
  assert.equal(levelFor(110), "nights");
});

test("the most finished photo stands for a night", () => {
  const pick = bestPhoto([
    photo("raw", "2025-01-01T22:00:00", { stage: "stacked", image: "x" }),
    photo("done", "2025-01-01T21:00:00", { stage: "final", image: "x" }),
  ]);

  assert.equal(pick.id, "done");
});

test("tiles shrink to fit a busy column, then count what is left", () => {
  const roomy = tileGrid(140, 300, 1);
  assert.equal(roomy.shown, 1);
  assert.ok(roomy.size >= 120);

  const busy = tileGrid(140, 300, 5);
  assert.equal(busy.hidden, 0);
  assert.ok(busy.size < roomy.size);
  assert.ok(busy.cols * busy.rows >= 5);

  const crowded = tileGrid(80, 120, 20);
  assert.ok(crowded.hidden > 0);
  assert.equal(crowded.shown + crowded.hidden, 20);
});

test("event labels take free rows; the rest keep only their marker", () => {
  const event = (id, left) => ({ item: { id, title: "Full Moon" }, left });
  const { chips, unlabelled } = packEventChips([event("a", 0), event("b", 10), event("c", 20), event("d", 400)], 2);

  assert.deepEqual(chips.map((c) => [c.item.id, c.row]), [["a", 0], ["b", 1], ["d", 0]]);
  assert.equal(unlabelled, 1);
});

test("the overview counts hours per week, or photos when no hours are known", () => {
  const withHours = overviewBars(groupNights([
    photo("a", "2025-03-03T22:00:00", { integrationSeconds: 7200 }),
    photo("b", "2025-03-05T22:00:00", { integrationSeconds: 3600 }),
  ]));
  assert.equal(withHours.unit, "hours");
  assert.deepEqual(withHours.bars.map((b) => b.value), [3]);

  const counted = overviewBars(groupNights([photo("a", "2025-03-03T22:00:00"), photo("b", "2025-03-12T22:00:00")]));
  assert.equal(counted.unit, "photos");
  assert.equal(counted.bars.length, 2);
});

// A dark frame with stars and, optionally, a soft blob.
function frame(w, h, blob) {
  const lum = new Float32Array(w * h).fill(0.05);

  for (let i = 0; i < 60; i++) lum[(i * 7919) % (w * h)] = 1;

  if (blob) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const r2 = ((x - blob.x) / blob.r) ** 2 + ((y - blob.y) / blob.r) ** 2;
        lum[y * w + x] += 0.8 * Math.exp(-r2);
      }
    }
  }

  return lum;
}

test("a small galaxy off-centre gets a crop around it", () => {
  const crop = findSubject(frame(96, 64, { x: 70, y: 22, r: 6 }), 96, 64);

  assert.ok(crop);
  assert.ok(crop.side < 0.7);
  assert.ok(Math.abs(crop.cx * 96 - 70) < 8);
  assert.ok(Math.abs(crop.cy * 64 - 22) < 8);
});

test("stars alone, or a target filling the frame, are left uncropped", () => {
  assert.equal(findSubject(frame(96, 64), 96, 64), null);
  assert.equal(findSubject(frame(96, 64, { x: 48, y: 32, r: 60 }), 96, 64), null);
});

test("without a crop the preview simply covers the tile", () => {
  assert.deepEqual(cropBox(null, 1.5), { width: 150, height: 100, left: -25, top: 0 });
});
