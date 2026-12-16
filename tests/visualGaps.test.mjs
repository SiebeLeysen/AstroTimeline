import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
after(() => server.close());

const { chooseSetup } = await server.ssrLoadModule("/src/services/planner/defaultSetup.ts");

const seestar = { id: "seestar-s50", name: "Seestar S50", focal_length_mm: 250 };
const redcat = { id: "su1", name: "RedCat + 2600MC", focal_length_mm: 250 };
const newt = { id: "su2", name: "Newtonian 200P", focal_length_mm: 1000 };
const scope = (name, focal, sessions, retired = false) =>
  ({ kind: "telescope", name, focal_length_mm: focal, session_count: sessions, retired });

test("the planner keeps the setup picked last time", () => {
  assert.equal(chooseSetup([seestar, redcat, newt], [], "su2"), "su2");
});

test("without a saved pick, the planner opens with the setup of the most used telescope", () => {
  const gear = [scope("Seestar S50", 250, 3), scope("Sky-Watcher 200P", 1000, 40)];
  assert.equal(chooseSetup([seestar, redcat, newt], gear, null), "su2");
});

test("a focal length shared with a Seestar preset picks the person's own setup", () => {
  const gear = [scope("William Optics RedCat 51", 250, 80)];
  assert.equal(chooseSetup([seestar, redcat], gear, null), "su1");
});

test("own setups come before the Seestar presets, and a stale saved pick is ignored", () => {
  assert.equal(chooseSetup([seestar, redcat], [], "deleted"), "su1");
  assert.equal(chooseSetup([seestar], [], null), "seestar-s50");
  assert.equal(chooseSetup([], [], null), "");
});

test("component styles use colour tokens, so light mode needs no per-screen overrides", () => {
  const dir = new URL("../src/styles/", import.meta.url);
  const appearance = readFileSync(new URL("appearance.css", dir), "utf8");
  assert.ok(!appearance.includes("Keep image previews dark"), "the old light-mode override list is gone");

  // Dark slate surfaces and pale text written as literals are what leaked into light mode.
  const leaks = /rgba\(\s*(17,\s*24,\s*39|15,\s*23,\s*42|8,\s*15,\s*35|5,\s*8,\s*16)\s*,|#(bfdbfe|93c5fd|a7f3d0|f8fafc|f1f5f9)\b|(?<![-\w])color:\s*white\b/gi;
  // Controls and captions drawn on top of photos stay dark on purpose, as does the sky atlas.
  const onPhoto = /night-tile|tile-|photo-check|delete-button|compare-|sky-atlas|planner-reference-photo|stack-badge/;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".css") && f !== "base.css" && f !== "appearance.css")) {
    const css = readFileSync(new URL(file, dir), "utf8");
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => !onPhoto.test(selector));
    const found = rules.flatMap(([, , body]) => body.match(leaks) ?? []);
    assert.deepEqual(found, [], `${file} uses literal dark-theme colours`);
  }
});

test("the full-resolution window follows the app's theme", () => {
  const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
  assert.match(main, /followSharedTheme\(\)/);
});
