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

const { photoTiles, groupPhotoTilesByTarget } =
  await server.ssrLoadModule("/src/components/photos/gallery.ts");
const { PhotoTile } = await server.ssrLoadModule("/src/components/photos/PhotoTile.tsx");
const { PhotoFilters } = await server.ssrLoadModule("/src/components/photos/PhotoFilters.tsx");
const { TimelinePage } = await server.ssrLoadModule("/src/pages/TimelinePage.tsx");
const { AppearanceProvider } = await server.ssrLoadModule("/src/components/AppearanceProvider.tsx");
const { PhotosPage } = await server.ssrLoadModule("/src/pages/PhotosPage.tsx");
const { Lightbox } = await server.ssrLoadModule("/src/components/Lightbox.tsx");
const { TargetPicker } = await server.ssrLoadModule("/src/components/TargetPicker.tsx");

const names = new Map([["M42", "Orion Nebula"], ["M31", "Andromeda Galaxy"]]);
const photo = (id, changes = {}) => ({
  id, file_path: `${id}.jpg`, target_name: "M42", target_id: "orion",
  capture_date: "2026-01-02T22:00:00", exposure_seconds: 10, exposure_count: 360,
  ...changes,
});

test("target gallery preserves version stacks and counts integration only once", () => {
  const raw = photo("raw", { group_id: "session", stage: "raw" });
  const processed = photo("processed", { group_id: "session", stage: "processed" });
  const another = photo("another", { exposure_count: 180 });
  const unassigned = photo("unknown", { target_id: undefined, target_name: undefined });
  const input = [unassigned, raw, another, processed];
  const tiles = photoTiles(input);

  assert.deepEqual(tiles.map((tile) => tile.lead.id), ["unknown", "processed", "another"]);
  assert.deepEqual(tiles[1].members.map((photo) => photo.id), ["processed", "raw"]);
  assert.deepEqual(input.map((photo) => photo.id), ["unknown", "raw", "another", "processed"]);

  const groups = groupPhotoTilesByTarget(tiles, names);
  assert.deepEqual(groups.map((group) => group.name), ["Orion Nebula", "Unassigned"]);
  assert.equal(groups[0].photoCount, 3);
  assert.equal(groups[0].tiles.length, 2);
  assert.equal(groups[0].totalSeconds, 5400);
  assert.deepEqual(groups[0].designations, ["M42"]);
  assert.equal(groups[1].photoCount, 1);
  assert.equal(raw.target_name, "M42");
});

test("grouping keeps separate saved targets and handles unnamed and unlinked photos", () => {
  const tiles = photoTiles([
    photo("one", { target_id: "one" }),
    photo("two", { target_id: "two" }),
    photo("unlinked-one", { target_id: undefined, target_name: "M 042" }),
    photo("unlinked-two", { target_id: undefined, target_name: "m_42" }),
    photo("blank", { target_id: undefined, target_name: "   " }),
  ]);
  const groups = groupPhotoTilesByTarget(tiles, names);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.slice(0, 2).map((group) => group.key), ["target:one", "target:two"]);
  assert.equal(groups[2].photoCount, 2);
  assert.equal(groups[3].name, "Unassigned");
  assert.deepEqual(groupPhotoTilesByTarget([], names), []);
});

test("photo cards show friendly names, original designations and preview states", () => {
  const lead = photo("orion", { stage: "processed", notes: "Clear winter night" });
  const props = {
    tile: { key: lead.id, lead, members: [lead] },
    targetLabel: "Orion Nebula",
    selected: false, checked: false, selectMode: false, missing: false,
    onClick() {}, onOpen() {}, onRemove() {},
  };
  const markup = renderToStaticMarkup(createElement(PhotoTile, {
    ...props, image: "data:image/jpeg;base64,example",
  }));
  assert.match(markup, /<h3 title="Orion Nebula">Orion Nebula<\/h3>/);
  assert.match(markup, /photo-catalogue-name">M42/);
  assert.match(markup, /alt="Orion Nebula"/);
  assert.match(markup, /photo-library-preview-loaded/);
  assert.equal((markup.match(/<img\b/g) ?? []).length, 1);
  assert.ok(!markup.includes("photo-library-ambient"));
  assert.match(markup, /aria-label="Remove Orion Nebula"/);
  assert.match(markup, /Processed/);
  assert.match(markup, /photo-integration/);
  assert.match(markup, /orion\.jpg/);

  const loading = renderToStaticMarkup(createElement(PhotoTile, { ...props, imageLoading: true }));
  assert.match(loading, /Loading preview/);
  assert.match(loading, /loading-shimmer/);
  const missing = renderToStaticMarkup(createElement(PhotoTile, { ...props, missing: true }));
  assert.match(missing, /File missing/);
  assert.ok(!missing.includes("Loading preview"));
});

test("timeline and library start with placeholders instead of misleading empty states", () => {
  const timeline = renderToStaticMarkup(createElement(AppearanceProvider, null, createElement(TimelinePage, {
    selectedItem: null, version: 0,
    setSelectedItem() {}, onToggleFavorite() {}, onDeleteEvent() {}, onOpenImage() {},
  })));
  assert.match(timeline, /role="status" aria-live="polite"/);
  assert.match(timeline, /Loading timeline photos and events/);
  assert.match(timeline, /class="timeline-loading" aria-hidden="true"/);
  assert.ok(!timeline.includes("No timeline items"));

  const library = renderToStaticMarkup(createElement(PhotosPage));
  assert.match(library, /Loading photos/);
  assert.match(library, /photo-gallery-skeleton/);
  assert.match(library, /aria-busy="true"/);
  assert.ok(!library.includes("No photos yet"));
});

test("filters and lightbox use friendly labels without changing saved target values", () => {
  const filters = renderToStaticMarkup(createElement(PhotoFilters, {
    query: "", target: "M42", equipment: "", year: "", sort: "newest",
    targetNames: names, facets: { targets: ["M42"], equipment: [], years: [] },
    countText: "1 photo", selectMode: false,
    onQuery() {}, onTarget() {}, onEquipment() {}, onYear() {}, onSort() {}, onToggleSelect() {},
  }));
  assert.match(filters, /Orion Nebula/);
  const saved = photo("one");
  const lightbox = renderToStaticMarkup(createElement(Lightbox, {
    photos: [saved], targetNames: names, index: 0, onIndex() {}, onClose() {},
  }));
  assert.match(lightbox, /<strong>Orion Nebula<\/strong>/);
  assert.match(lightbox, /Catalogue/);
  assert.match(lightbox, /M42/);
  assert.equal(saved.target_name, "M42");
  const picker = renderToStaticMarkup(createElement(TargetPicker, {
    targets: [{ id: "orion", name: "M42" }], targetNames: names,
    value: "orion", onChange() {}, onCreated() {},
  }));
  assert.match(picker, /Orion Nebula/);
});
