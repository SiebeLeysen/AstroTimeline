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

const { TimelineNode } =
  await server.ssrLoadModule("/src/components/timeline/TimelineNode.tsx");
const { TimelineBundleNode } =
  await server.ssrLoadModule("/src/components/timeline/TimelineBundleNode.tsx");
const { TimelineDetailsCard } =
  await server.ssrLoadModule("/src/components/timeline/TimelineDetailsCard.tsx");
const { layoutItems } =
  await server.ssrLoadModule("/src/components/timeline/layout.ts");
const { isPortraitPhoto } =
  await server.ssrLoadModule("/src/components/timeline/photoLayout.ts");
const {
  catalogDesignationKey,
  commonNamesByDesignation,
  hasCatalogDesignation,
  targetDisplayName,
  withCommonTargetName,
} = await server.ssrLoadModule("/src/services/astronomy/catalogNames.ts");
const { getDeepSkyCatalog, refreshDeepSkyCatalog } =
  await server.ssrLoadModule("/src/services/planner/plannerService.ts");

const photo = {
  id: "photo-1",
  type: "photo",
  title: "Orion Nebula",
  timestamp: new Date("2025-01-02T12:00:00"),
  image: "data:image/jpeg;base64,example",
};
const event = {
  id: "event-1",
  type: "event",
  title: "Lunar eclipse",
  timestamp: new Date("2025-01-02T12:00:00"),
  source: "Observatory",
  image: "data:image/jpeg;base64,event",
};
const nodeProps = {
  left: 200,
  lane: "top",
  connectorLength: 36,
  selected: false,
  onClick() {},
};

function images(markup) {
  return [...markup.matchAll(/<img\b[^>]*>/g)].map((match) => match[0]);
}

test("photo cards keep the original preview accessible above a decorative backdrop", () => {
  const markup = renderToStaticMarkup(createElement(TimelineNode, { ...nodeProps, item: photo }));
  const [ambient, preview] = images(markup);

  assert.equal(images(markup).length, 2);
  assert.match(markup, /data-timeline-photo-id="photo-1"/);
  assert.match(markup, /class="timeline-photo-preview"/);
  assert.match(ambient, /class="timeline-photo-ambient"/);
  assert.match(ambient, /alt="" aria-hidden="true"/);
  assert.match(preview, /alt="Orion Nebula" class="thumbnail"/);
  assert.ok(ambient.includes(photo.image));
  assert.ok(preview.includes(photo.image));
  assert.match(markup, /class="timeline-card-title">Orion Nebula/);
  assert.match(markup, /class="timeline-photo-kind">Photo/);
});

test("compact future events retain their dates and use a readable card width", () => {
  const markup = renderToStaticMarkup(createElement(TimelineNode, {
    ...nodeProps, item: event, compact: true,
  }));
  assert.match(markup, /width:180px/);
  assert.match(markup, /class="timeline-card-date">/);
  assert.match(markup, /class="timeline-card-title">Lunar eclipse/);
  assert.ok(!markup.includes("thumbnail"));
});

test("portrait photos use the side-by-side layout with their aspect ratio", () => {
  const markup = renderToStaticMarkup(createElement(TimelineNode, {
    ...nodeProps, item: { ...photo, imageAspect: 1080 / 1920 },
  }));
  assert.match(markup, /photo-card-portrait/);
  assert.match(markup, /--photo-aspect:0\.5625/);

  const landscape = renderToStaticMarkup(createElement(TimelineNode, {
    ...nodeProps, item: { ...photo, imageAspect: 1.5 },
  }));
  assert.ok(!landscape.includes("photo-card-portrait"));
  assert.ok(!landscape.includes("--photo-aspect"));
});

test("photo details use a portrait layout and retain the original catalogue designation", () => {
  const portrait = {
    ...photo, imageAspect: 1080 / 1920, catalogDesignation: "NGC 1976", filePath: "orion.jpg",
  };
  const detailsProps = {
    item: portrait,
    maxHeight: 500,
    onClose() {},
    onToggleFavorite() {},
    onDelete() {},
    onOpenImage() {},
  };
  const markup = renderToStaticMarkup(createElement(TimelineDetailsCard, detailsProps));

  assert.match(markup, /details-card-portrait/);
  assert.match(markup, /alt="Orion Nebula" class="details-card-image clickable-image"/);
  assert.match(markup, /Catalogue<\/span>\s*<span>NGC 1976<\/span>/);
  assert.equal(images(markup).length, 1);

  for (const item of [
    { ...portrait, imageAspect: 1.5 },
    { ...portrait, imageAspect: undefined },
    { ...portrait, imageAspect: 0 },
    { ...portrait, imageAspect: Infinity },
    { ...portrait, image: undefined },
    { ...portrait, type: "event" },
  ]) {
    assert.equal(isPortraitPhoto(item), false);
    const other = renderToStaticMarkup(createElement(TimelineDetailsCard, {
      ...detailsProps, item,
    }));
    assert.ok(!other.includes("details-card-portrait"));
  }
});

test("common names match Messier, NGC and IC aliases without changing saved targets", () => {
  const names = commonNamesByDesignation([
    { name: "M42", common_name: "Orion Nebula", designations: ["NGC1976", "M042"] },
    { name: "NGC 1909", common_name: "Witch Head Nebula", designations: ["NGC1909", "IC2118"] },
    { name: "M31", common_name: "Andromeda Galaxy", designations: [] },
    { name: "M32", common_name: "", designations: ["NGC0221"] },
  ]);
  assert.equal(catalogDesignationKey("  ngc_01976 "), "NGC1976");
  assert.equal(catalogDesignationKey("M-0042"), "M42");
  assert.equal(catalogDesignationKey("NGC 00123a"), "NGC123A");
  assert.equal(catalogDesignationKey("M42 mosaic"), undefined);

  for (const designation of ["M42", "m 042", "NGC 1976", "ngc_01976"]) {
    const saved = { ...photo, title: designation, targetName: designation };
    const displayed = withCommonTargetName(saved, names);
    assert.equal(displayed.title, "Orion Nebula");
    assert.equal(displayed.catalogDesignation, designation);
    assert.equal(displayed.targetName, designation);
    assert.equal(saved.title, designation);
    assert.equal(hasCatalogDesignation(saved), true);
  }

  assert.equal(withCommonTargetName({ ...photo, title: "IC 2118" }, names).title, "Witch Head Nebula");
  assert.equal(withCommonTargetName({ ...photo, title: "M31" }, names).title, "Andromeda Galaxy");
  for (const title of ["M32", "NGC 9999", "M42 mosaic", "My Orion photo"]) {
    const item = { ...photo, title };
    assert.equal(withCommonTargetName(item, names), item);
  }
});

test("Wizard and Eastern Veil names work with blank, absent and offline catalogue data", () => {
  for (const catalog of [
    [],
    [
      { name: "NGC 7380", common_name: "", designations: ["NGC7380"] },
      { name: "NGC 6992", common_name: "", designations: ["NGC6992"] },
    ],
  ]) {
    const names = commonNamesByDesignation(catalog);
    for (const designation of ["NGC7380", "ngc_07380", "Sh2-142", "Sharpless 2 0142"]) {
      const saved = { ...photo, title: designation, targetName: designation };
      const displayed = withCommonTargetName(saved, names);
      assert.equal(displayed.title, "Wizard Nebula");
      assert.equal(displayed.targetName, designation);
      assert.equal(displayed.catalogDesignation, designation);
      assert.equal(targetDisplayName(designation, names), "Wizard Nebula");
      assert.equal(hasCatalogDesignation(saved), true);
      assert.equal(saved.title, designation);
    }
    for (const designation of ["NGC6992", "NGC 6995", "C33", "Caldwell-033"]) {
      assert.equal(targetDisplayName(designation, names), "Eastern Veil Nebula");
    }
    for (const title of ["NGC7380 mosaic", "Sh2-142 wide field", "C33 custom", "NGC9999"]) {
      assert.equal(targetDisplayName(title, names), title);
    }
  }
});

test("catalogue names take precedence over supplements without masking ambiguous aliases", () => {
  const names = commonNamesByDesignation([
    { name: "NGC 6992", common_name: "Eastern Veil", designations: ["NGC6992"] },
    { name: "NGC 7380", common_name: "", designations: ["NGC7380"] },
    { name: "NGC 1", common_name: "Conflicting object", designations: ["NGC7380"] },
    { name: "NGC 2", common_name: "", designations: ["NGC6995"] },
  ]);
  assert.equal(targetDisplayName("NGC6992", names), "Eastern Veil");
  assert.equal(targetDisplayName("NGC7380", names), "NGC7380");
  assert.equal(targetDisplayName("NGC6995", names), "NGC6995");
  assert.equal(catalogDesignationKey("Caldwell 0033"), "C33");
  assert.equal(catalogDesignationKey("SH 2-0142"), "SH2-142");
  assert.equal(catalogDesignationKey("SH1-142"), undefined);
  assert.equal(catalogDesignationKey("NGC7380 Wizard Nebula"), undefined);
});

test("ambiguous catalogue aliases remain unchanged and ordinary events are not renamed", () => {
  const names = commonNamesByDesignation([
    { name: "NGC 1", common_name: "First Object", designations: ["IC 1", "IC 2"] },
    { name: "NGC 2", common_name: "Second Object", designations: ["IC 1"] },
    { name: "NGC 3", common_name: "", designations: ["IC 2"] },
  ]);
  const ambiguous = { ...photo, title: "IC1" };
  assert.equal(withCommonTargetName(ambiguous, names), ambiguous);
  const unnamedConflict = { ...photo, title: "IC2" };
  assert.equal(withCommonTargetName(unnamedConflict, names), unnamedConflict);
  assert.equal(withCommonTargetName({ ...photo, title: "NGC1" }, names).title, "First Object");

  const unrelatedEvent = { ...event, title: "NGC1" };
  assert.equal(hasCatalogDesignation(unrelatedEvent), false);
  assert.equal(withCommonTargetName(unrelatedEvent, names), unrelatedEvent);
  const planned = { ...event, title: "Planned: NGC1", targetName: "NGC1" };
  const displayed = withCommonTargetName(planned, names);
  assert.equal(displayed.title, "Planned: First Object");
  assert.equal(displayed.catalogDesignation, "NGC1");
  assert.equal(planned.title, "Planned: NGC1");

  const reverted = withCommonTargetName(displayed, new Map());
  assert.equal(reverted.title, "Planned: NGC1");
  assert.equal(reverted.catalogDesignation, undefined);
  const displayedPhoto = withCommonTargetName({ ...photo, title: "NGC1" }, names);
  const revertedPhoto = withCommonTargetName(displayedPhoto, new Map());
  assert.equal(revertedPhoto.title, "NGC1");
  assert.equal(revertedPhoto.catalogDesignation, undefined);
});

test("catalogue requests share in-flight work and can retry a failed refresh", async () => {
  const previousWindow = globalThis.window;
  const calls = [];
  let resolveCatalog;
  let failRefresh = true;
  globalThis.window = {
    __TAURI_INTERNALS__: {
      invoke(command) {
        calls.push(command);
        if (command === "get_catalog") {
          return new Promise((resolve) => { resolveCatalog = resolve; });
        }
        if (command === "refresh_catalog") {
          if (failRefresh) return Promise.reject(new Error("offline"));
          return Promise.resolve([{ name: "M42" }]);
        }
        throw new Error(`Unexpected command: ${command}`);
      },
    },
  };

  try {
    const first = getDeepSkyCatalog();
    const second = getDeepSkyCatalog();
    assert.equal(first, second);
    assert.deepEqual(calls, ["get_catalog"]);
    resolveCatalog([{ name: "M42" }]);
    assert.deepEqual(await first, [{ name: "M42" }]);

    await assert.rejects(refreshDeepSkyCatalog(), /offline/);
    failRefresh = false;
    assert.deepEqual(await refreshDeepSkyCatalog(), [{ name: "M42" }]);
    assert.deepEqual(calls, ["get_catalog", "refresh_catalog", "refresh_catalog"]);
  } finally {
    globalThis.window = previousWindow;
  }
});

test("dense and imageless photos retain export selection and their titles", () => {
  const selection = { selectedIds: new Set([photo.id]), onToggle() {} };
  const dense = renderToStaticMarkup(createElement(TimelineNode, {
    ...nodeProps, item: photo, dense: true, exportSelection: selection,
  }));
  assert.match(dense, /node-card-dense/);
  assert.match(dense, /role="checkbox" aria-checked="true"/);
  assert.match(dense, /aria-label="Include Orion Nebula in export"/);

  const missing = renderToStaticMarkup(createElement(TimelineNode, {
    ...nodeProps, item: { ...photo, image: undefined }, exportSelection: selection,
  }));
  assert.match(missing, /photo-card-no-preview/);
  assert.ok(!missing.includes("timeline-photo-preview"));
  assert.equal(images(missing).length, 0);
  assert.match(missing, /Orion Nebula/);
  assert.match(missing, /aria-checked="true"/);
});

test("event cards retain their existing preview and metadata", () => {
  const markup = renderToStaticMarkup(createElement(TimelineNode, { ...nodeProps, item: event }));

  assert.ok(!markup.includes("timeline-photo-preview"));
  assert.ok(!markup.includes("timeline-photo-kind"));
  assert.ok(!markup.includes("data-timeline-photo-id"));
  assert.equal(images(markup).length, 1);
  assert.ok(images(markup)[0].includes(event.image));
  assert.match(markup, /class="timeline-card-source">Observatory/);
});

test("same-day photo previews retain individual export selection", () => {
  const markup = renderToStaticMarkup(createElement(TimelineBundleNode, {
    items: [photo, event],
    left: 200,
    lane: "top",
    connectorLength: 36,
    expanded: false,
    onToggleExpand() {},
    onSelect() {},
    exportSelection: { selectedIds: new Set([photo.id]), onToggle() {} },
  }));

  assert.match(markup, /role="checkbox" aria-checked="true"/);
  assert.match(markup, /class="bundle-thumb"[^>]*alt=""/);
  assert.ok(markup.includes(photo.image));
  assert.match(markup, /Orion Nebula/);
  assert.match(markup, /Lunar eclipse/);
});

test("crowded photo rows leave room for a measured long-title card", () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    left: i * 62.5,
    height: i === 5 ? 151 : 113,
  }));
  const { placements, overflowed } = layoutItems(entries, 377);
  assert.equal(overflowed, false);

  const boxes = entries.map((entry) => {
    const placement = placements.get(entry.id);
    const top = placement.side === "top"
      ? -placement.connector - entry.height
      : placement.connector;
    return { left: entry.left - 110, right: entry.left + 110, top, bottom: top + entry.height };
  });

  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    }
  }
});
