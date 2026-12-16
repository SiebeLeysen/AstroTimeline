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

const { PageHeader } = await server.ssrLoadModule("/src/components/PageHeader.tsx");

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
