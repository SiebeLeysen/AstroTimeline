import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
const previous = { window: globalThis.window, localStorage: globalThis.localStorage };
after(async () => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
  await server.close();
});

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
};

let network;
const window = new EventTarget();
window.__TAURI_INTERNALS__ = {
  invoke: async (command) => {
    if (command === "fetch_celestial_events") return network.promise;
    return [];
  },
};
globalThis.window = window;

const { loadEvents, REMOTE_EVENTS_UPDATED } =
  await server.ssrLoadModule("/src/services/astronomy/eventService.ts");

function deferred() {
  let resolve;
  const promise = new Promise((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

const soon = new Date(Date.now() + 5 * 86400000).toISOString();
const event = (id) => ({
  id, kind: "season", title: id, date: soon, description: "", source: "Test",
  has_time: true, visible: null, visibility_note: "",
});
const ids = (loaded) => loaded.events.filter((e) => e.kind === "season").map((e) => e.id);

test("the timeline draws from stored events while the network is still pending", async () => {
  network = deferred();
  store.set("celestial-events-cache", JSON.stringify([event("stored")]));
  let updates = 0;
  window.addEventListener(REMOTE_EVENTS_UPDATED, () => updates++);

  // Resolves although the network request never has.
  const first = await loadEvents(false, false, true);
  assert.deepEqual(ids(first), ["stored"]);
  assert.equal(updates, 0);

  network.resolve([event("fresh")]);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(updates, 1);
  assert.deepEqual(JSON.parse(store.get("celestial-events-cache")).map((e) => e.id), ["fresh"]);
  assert.deepEqual(ids(await loadEvents(false, false, true)), ["fresh"]);

  // The same answer again is no reason to redraw.
  await loadEvents(true);
  assert.equal(updates, 1);
});
