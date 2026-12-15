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

const { CARD_WIDTH, clusterGroups, layoutItems } = await server.ssrLoadModule("/src/components/timeline/layout.ts");
const { bundleLabel } = await server.ssrLoadModule("/src/components/timeline/TimelineBundleNode.tsx");
const { PageHeader } = await server.ssrLoadModule("/src/components/PageHeader.tsx");

const group = (key, left) => ({ key, left, items: [key] });

test("groups closer than the span merge into one card, further ones stay apart", () => {
  const groups = [group("a", 0), group("b", 100), group("c", 250), group("d", 500)];
  const merged = clusterGroups(groups, CARD_WIDTH);

  assert.deepEqual(merged.map((g) => g.items), [["a", "b"], ["c"], ["d"]]);
  assert.equal(merged[0].key, "a~b");
  assert.equal(merged[0].left, 0);
  // The input is left untouched, so the per-day groups can be clustered again.
  assert.deepEqual(groups[0].items, ["a"]);
});

test("a crowded week that overflowed fits once clustered", () => {
  const groups = Array.from({ length: 12 }, (_, i) => group(String(i), i * 40));
  const entries = (list) => list.map((g) => ({ id: g.key, left: g.left, height: 140 }));

  assert.equal(layoutItems(entries(groups), 330).overflowed, true);

  let layout;
  for (let span = CARD_WIDTH; span <= CARD_WIDTH * 8; span *= 2) {
    layout = layoutItems(entries(clusterGroups(groups, span)), 330);
    if (!layout.overflowed) break;
  }

  assert.equal(layout.overflowed, false);
});

test("a multi-day card is labelled with its date range", () => {
  const day = (d) => ({ id: d, type: "photo", title: d, timestamp: new Date(2026, 9, d, 22) });

  assert.match(bundleLabel([day(14), day(17)]), /14.*–.*17.*2026/);
  assert.doesNotMatch(bundleLabel([day(17), day(17)]), /–/);
});

test("every page header has the same structure", () => {
  const html = renderToStaticMarkup(createElement(PageHeader, {
    eyebrow: "Planner",
    title: "Tonight",
    subtitle: "2 targets",
    actions: createElement("button", null, "Refresh"),
  }));

  assert.match(html, /^<header class="header"><div><span class="eyebrow">Planner<\/span><h1>Tonight<\/h1><p>2 targets<\/p><\/div><div class="header-actions"><button>Refresh<\/button><\/div><\/header>$/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(PageHeader, { title: "Photos" })), /eyebrow|header-actions/);
});
