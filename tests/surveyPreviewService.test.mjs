import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
const previousWindow = globalThis.window;
after(async () => {
  if (previousWindow === undefined) delete globalThis.window;
  else globalThis.window = previousWindow;
  await server.close();
});

const { acquireSurveyPreview, getCachedSurveyPreview, invalidateSurveyPreview } =
  await server.ssrLoadModule("/src/services/planner/surveyPreviewService.ts");

const request = (raDeg, size = 192) => ({ raDeg, decDeg: 20, fovArcmin: 120, size });
const image = (source = "cds", data = "image") => ({ data, source });
const tick = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
}

function mockTauri(invoke) {
  globalThis.window = { __TAURI_INTERNALS__: { invoke } };
}

test("deduplicates in-flight cache reads and reuses the result in memory", async () => {
  const cache = deferred();
  const calls = [];
  mockTauri((command, args) => {
    calls.push({ command, args });
    assert.equal(command, "get_cached_survey_preview");
    return cache.promise;
  });
  const first = acquireSurveyPreview(request(11));
  const second = acquireSurveyPreview(request(11));
  assert.equal(first.promise, second.promise);
  first.release();
  cache.resolve(image());
  assert.deepEqual(await second.promise, image());
  second.release();
  const third = acquireSurveyPreview(request(11));
  assert.deepEqual(await third.promise, image());
  third.release();
  assert.equal(calls.length, 1);
});

test("returns the first successful provider without waiting for the others", async () => {
  const providers = new Map();
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") return Promise.resolve(null);
    assert.equal(command, "download_survey_preview");
    const result = deferred();
    providers.set(args.source, result);
    return result.promise;
  });
  const subscription = acquireSurveyPreview(request(12));
  await tick();
  assert.equal(providers.size, 2);
  providers.get("skyview").resolve(image("skyview", "fast"));
  assert.deepEqual(await subscription.promise, image("skyview", "fast"));
  providers.get("cds").reject(new Error("slow provider failed"));
  assert.deepEqual(await subscription.settled, image("skyview", "fast"));
  subscription.release();
  await tick();
});

test("shows the red survey immediately and upgrades it when the colour survey arrives", async () => {
  const providers = new Map();
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") return Promise.resolve(null);
    const result = deferred();
    providers.set(args.source, result);
    return result.promise;
  });
  const subscription = acquireSurveyPreview(request(16));
  await tick();
  providers.get("skyview").resolve(image("skyview", "quick"));
  assert.deepEqual(await subscription.promise, image("skyview", "quick"));
  assert.deepEqual(await getCachedSurveyPreview(request(16)), image("skyview", "quick"));
  const second = acquireSurveyPreview(request(16));
  assert.deepEqual(await second.promise, image("skyview", "quick"));
  providers.get("cds").resolve(image("cds", "colour"));
  assert.deepEqual(await subscription.settled, image("cds", "colour"));
  assert.deepEqual(await second.settled, image("cds", "colour"));
  assert.deepEqual(await getCachedSurveyPreview(request(16)), image("cds", "colour"));
  subscription.release();
  second.release();
});

test("ignores a legacy cached infrared image and fetches only optical sources", async () => {
  const providers = new Map();
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") return Promise.resolve(image("unwise", "cached"));
    const result = deferred();
    providers.set(args.source, result);
    return result.promise;
  });
  const subscription = acquireSurveyPreview(request(17));
  await tick();
  assert.deepEqual([...providers.keys()], ["cds", "skyview"]);
  providers.get("cds").resolve(image("cds", "colour"));
  assert.deepEqual(await subscription.promise, image("cds", "colour"));
  providers.get("skyview").reject(new Error("offline"));
  assert.deepEqual(await subscription.settled, image("cds", "colour"));
  subscription.release();
});

test("uses a cached monochrome image while refreshing the colour survey", async () => {
  const providers = new Map();
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") return Promise.resolve(image("skyview", "cached"));
    const result = deferred();
    providers.set(args.source, result);
    return result.promise;
  });
  const subscription = acquireSurveyPreview(request(18));
  assert.deepEqual(await subscription.promise, image("skyview", "cached"));
  await tick();
  assert.deepEqual([...providers.keys()], ["cds"]);
  providers.get("cds").resolve(image("cds", "colour"));
  assert.deepEqual(await subscription.settled, image("cds", "colour"));
  subscription.release();
});

test("reports provider failures and retries with new requests", async () => {
  let downloads = 0;
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") return Promise.resolve(null);
    assert.equal(command, "download_survey_preview");
    downloads++;
    return downloads <= 2
      ? Promise.reject(new Error(`${args.source} offline`))
      : Promise.resolve(image(args.source, "recovered"));
  });
  const failed = acquireSurveyPreview(request(13));
  await assert.rejects(failed.promise, /cds:.*offline.*skyview:.*offline/);
  failed.release();
  const retry = acquireSurveyPreview(request(13));
  assert.equal((await retry.promise).data, "recovered");
  retry.release();
  await tick();
  assert.equal(downloads, 4);
});

test("supports Strict Mode remounts and cancels work abandoned during the cache read", async () => {
  const caches = new Map();
  const downloads = [];
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") {
      const result = deferred();
      caches.set(args.raDeg, result);
      return result.promise;
    }
    downloads.push(args);
    return Promise.resolve(image(args.source));
  });
  const first = acquireSurveyPreview(request(14));
  first.release();
  const remounted = acquireSurveyPreview(request(14));
  assert.equal(first.promise, remounted.promise);
  caches.get(14).resolve(null);
  await remounted.promise;
  remounted.release();
  assert.equal(downloads.length, 2);

  const abandoned = acquireSurveyPreview(request(15));
  const rejected = assert.rejects(abandoned.promise, { name: "AbortError" });
  abandoned.release();
  caches.get(15).resolve(null);
  await rejected;
  assert.equal(downloads.length, 2);
  await tick();
});

test("bounds provider downloads, prioritizes details, and cancels abandoned queued work", async () => {
  const downloads = [];
  const active = { cds: 0, skyview: 0 };
  const peak = { cds: 0, skyview: 0 };
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") return Promise.resolve(null);
    assert.equal(command, "download_survey_preview");
    const result = deferred();
    downloads.push({ ...args, ...result });
    active[args.source]++;
    peak[args.source] = Math.max(peak[args.source], active[args.source]);
    return result.promise.then(
      (value) => { active[args.source]--; return value; },
      (error) => { active[args.source]--; throw error; },
    );
  });
  const compact = [21, 22, 23, 24, 25, 26].map((ra) => acquireSurveyPreview(request(ra)));
  await tick();
  assert.equal(downloads.length, 8);
  assert.deepEqual([...new Set(downloads.map((call) => call.raDeg))], [21, 22, 23, 24]);

  compact[4].release();
  const remounted = acquireSurveyPreview(request(25));
  assert.equal(compact[4].promise, remounted.promise);
  await tick();
  const cancelled = assert.rejects(remounted.promise, { name: "AbortError" });
  remounted.release();
  await cancelled;

  const detail = acquireSurveyPreview(request(27, 500), true);
  await tick();
  assert.equal(downloads.length, 10);
  assert.deepEqual(downloads.filter((call) => call.raDeg === 27).map((call) => call.source), ["cds", "skyview"]);
  assert.equal(downloads.some((call) => call.raDeg === 25 || call.raDeg === 26), false);

  for (const call of downloads.filter((item) => item.raDeg === 21)) {
    call.resolve(image(call.source));
  }
  await tick();
  assert.equal(downloads.filter((call) => call.raDeg === 26).length, 0);
  for (const call of downloads.filter((item) => item.raDeg === 27)) {
    call.resolve(image(call.source));
  }
  await tick();
  assert.equal(downloads.filter((call) => call.raDeg === 26).length, 2);

  for (let i = 0; i < 5; i++) {
    for (const call of downloads) call.resolve(image(call.source));
    await tick();
  }
  await Promise.all([...compact.filter((_, index) => index !== 4).map((item) => item.promise), detail.promise]);
  await Promise.all([...compact.filter((_, index) => index !== 4).map((item) => item.settled), detail.settled]);
  for (const item of compact) item.release();
  detail.release();
  await tick();
  assert.equal(downloads.some((call) => call.raDeg === 25), false);
  assert.deepEqual(peak, { cds: 5, skyview: 5 });
});

test("invalidating a failed image removes memory and disk entries", async () => {
  const commands = [];
  let cached = image("cds", "bad");
  mockTauri((command, args) => {
    commands.push({ command, source: args.source });
    if (command === "get_cached_survey_preview") return Promise.resolve(cached);
    assert.equal(command, "delete_cached_survey_preview");
    cached = null;
    return Promise.resolve();
  });
  assert.deepEqual(await getCachedSurveyPreview(request(31)), image("cds", "bad"));
  await invalidateSurveyPreview(request(31), image("cds", "bad"));
  assert.equal(await getCachedSurveyPreview(request(31)), null);
  assert.deepEqual(commands.map((call) => call.command), [
    "get_cached_survey_preview", "delete_cached_survey_preview", "get_cached_survey_preview",
  ]);
  assert.equal(commands[1].source, "cds");
});

test("repairing a stale monochrome preview preserves a newer colour result", async () => {
  const providers = new Map();
  const deletes = [];
  mockTauri((command, args) => {
    if (command === "get_cached_survey_preview") return Promise.resolve(null);
    if (command === "delete_cached_survey_preview") {
      deletes.push(args);
      return Promise.resolve();
    }
    const result = deferred();
    providers.set(args.source, result);
    return result.promise;
  });
  const subscription = acquireSurveyPreview(request(32));
  await tick();
  const monochrome = image("skyview", "bad");
  providers.get("skyview").resolve(monochrome);
  assert.deepEqual(await subscription.promise, monochrome);
  providers.get("cds").resolve(image("cds", "good"));
  await tick();
  await invalidateSurveyPreview(request(32), monochrome);
  assert.deepEqual(await getCachedSurveyPreview(request(32)), image("cds", "good"));
  assert.equal(deletes[0].source, "skyview");
  assert.deepEqual(await subscription.settled, image("cds", "good"));
  subscription.release();
});
