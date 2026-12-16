import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
const previousFetch = globalThis.fetch;
after(async () => {
  globalThis.fetch = previousFetch;
  await server.close();
});

const { acquireReferencePhotos, referenceCategories, referencePhotosFromResponse } =
  await server.ssrLoadModule("/src/services/planner/referencePreviewService.ts");

const target = { name: "M42", commonName: "Orion Nebula" };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const value = (item) => ({ value: item });

function page(title, overrides = {}) {
  const metadata = {
    Artist: value("Alex Example"),
    LicenseShortName: value("CC BY 4.0"),
    LicenseUrl: value("https://creativecommons.org/licenses/by/4.0"),
    ImageDescription: value("An optical RGB photograph."),
    ...overrides.metadata,
  };
  return {
    index: overrides.index ?? 1,
    title,
    imageinfo: [{
      width: 1200,
      height: 900,
      mime: "image/jpeg",
      descriptionurl: "https://commons.wikimedia.org/wiki/File:Example.jpg",
      thumburl: "https://upload.wikimedia.org/example.jpg",
      ...overrides.info,
      extmetadata: metadata,
    }],
  };
}

function response(...pages) {
  return { query: { pages: Object.fromEntries(pages.map((item, index) => [index, item])) } };
}

function deferredFetch() {
  const calls = [];
  globalThis.fetch = (url, options) => new Promise((resolve, reject) => {
    const call = { url: String(url), options, resolve, reject };
    calls.push(call);
    options.signal.addEventListener("abort", () => {
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
  return calls;
}

function ok(data) {
  return { ok: true, status: 200, json: async () => data };
}

test("builds safe exact-category searches from target identifiers and unique names", () => {
  assert.deepEqual(referenceCategories(target), ["Orion Nebula", "Messier 42"]);
  assert.deepEqual(referenceCategories({ name: "NGC 06992", commonName: "" }), ["NGC 6992"]);
  assert.deepEqual(referenceCategories({ name: "M45", commonName: "Pleiades", kind: "Open cluster" }), [
    "Pleiades", "Pleiades Cluster", "Pleiades (star cluster)", "Messier 45",
  ]);
  assert.deepEqual(referenceCategories({ name: "M42", commonName: 'Orion" OR anything' }), ["Messier 42"]);
  assert.deepEqual(referenceCategories({ name: "unknown", commonName: "" }), []);
});

test("accepts only exact-target optical photos with usable credits and trusted URLs", () => {
  const items = response(
    page("File:M420 infrared.jpg", { index: 1 }),
    page("File:Orion Nebula infrared view.jpg", { index: 2 }),
    page("File:Orion Nebula Hubble palette.jpg", { index: 3 }),
    page("File:M42 MIR-RGB.jpg", { index: 3 }),
    page("File:M42 X-ray composite.jpg", { index: 3 }),
    page("File:M42 black hole.jpg", {
      index: 3, metadata: { Artist: value("X-ray (NASA)"), LicenseShortName: value("Public domain") },
    }),
    page("File:Orion Nebula RGB.jpg", { index: 4 }),
    page("File:Orion Nebula RGB telescope.jpg", {
      index: 5, info: { thumburl: "https://example.com/image.jpg" },
    }),
    page("File:Orion Nebula RGB noncommercial.jpg", {
      index: 6, metadata: { LicenseShortName: value("CC BY-NC 4.0") },
    }),
    page("File:Orion Nebula RGB without author.jpg", {
      index: 7, metadata: { Artist: value("") },
    }),
    page("File:Orion Nebula RGB wrong license link.jpg", {
      index: 8, metadata: { LicenseUrl: value("https://creativecommons.org/licenses/by/2.0") },
    }),
  );
  assert.deepEqual(referencePhotosFromResponse(items, target), [{
    url: "https://upload.wikimedia.org/example.jpg",
    fileUrl: "https://commons.wikimedia.org/wiki/File:Example.jpg",
    author: "Alex Example",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0",
  }]);

  const veil = { name: "NGC 6992", commonName: "" };
  const results = referencePhotosFromResponse(response(
    page("File:Western Veil Nebula RGB.jpg"),
    page("File:NGC 69920 RGB.jpg"),
    page("File:Eastern Veil NGC6992 RGB.jpg"),
  ), veil);
  assert.equal(results.length, 1);
});

test("rejects false-colour and narrowband composites without rejecting an RGB study", () => {
  const results = referencePhotosFromResponse(response(
    page("File:M42 RGB.jpg", {
      metadata: { ImageDescription: value("The study included infrared data. This image was assembled from the red, green, and blue channels.") },
    }),
    page("File:M42 RGB composite.jpg", {
      metadata: { ImageDescription: value("An SHO Hubble palette with RGB stars.") },
    }),
    page("File:M42 RGB survey.jpg", {
      metadata: { ImageDescription: value("An infrared image from Pan-STARRS.") },
    }),
  ), target);
  assert.equal(results.length, 1);
});

test("handles public-domain images and rejects malformed API results", () => {
  const results = referencePhotosFromResponse(response(page("File:M42 RGB.jpg", {
    metadata: {
      Artist: value(""),
      LicenseShortName: value("Public domain"),
      LicenseUrl: undefined,
    },
  })), target);
  assert.equal(results[0].license, "Public domain");
  assert.equal(results[0].author, "");
  assert.equal(results[0].licenseUrl, null);
  assert.deepEqual(referencePhotosFromResponse({ batchcomplete: "" }, target), []);
  assert.throws(() => referencePhotosFromResponse({}, target), /Invalid Wikimedia Commons/);
  assert.throws(() => referencePhotosFromResponse({ error: { info: "rate limited" } }, target), /rate limited/);
});

test("broader searches require evidence that the photograph has colour", () => {
  const results = referencePhotosFromResponse(response(
    page("File:NGC 6503.jpg", { metadata: { ImageDescription: value("A rich set of colours in this galaxy.") } }),
    page("File:NGC 6503 HST.jpg", { metadata: { ImageDescription: value("Pink-coloured puffs of stars.") } }),
    page("File:NGC 6503 diagram.jpg", { metadata: { ImageDescription: value("A colour diagram of this galaxy.") } }),
  ), { name: "NGC 6503", commonName: "" }, true);
  assert.equal(results.length, 2);
});

test("deduplicates searches, reuses results, and retains per-image credits", async () => {
  const calls = deferredFetch();
  const query = { name: "NGC 1380", commonName: "Example Galaxy" };
  const first = acquireReferencePhotos(query);
  first.release();
  const second = acquireReferencePhotos(query);
  assert.equal(first.promise, second.promise);
  assert.equal(calls.length, 1);
  assert.match(new URL(calls[0].url).searchParams.get("gsrsearch"), /incategory:"NGC 1380" RGB/);
  assert.equal(new URL(calls[0].url).searchParams.get("origin"), "*");
  assert.match(calls[0].options.headers["Api-User-Agent"], /^AstroTimeline\//);
  calls[0].resolve(ok({ batchcomplete: "" }));
  await tick();
  assert.equal(calls.length, 2);
  const found = page("File:NGC 1380 RGB.jpg");
  calls[1].resolve(ok(response(found, found)));
  const photos = await second.promise;
  assert.equal(photos.length, 1);
  assert.equal(photos[0].author, "Alex Example");
  second.release();
  const third = acquireReferencePhotos(query);
  assert.deepEqual(await third.promise, photos);
  third.release();
  assert.equal(calls.length, 2);
  await tick();
});

test("limits concurrent searches and cancels abandoned queued or active work", async () => {
  const calls = deferredFetch();
  const requests = [2001, 2002, 2003, 2004, 2005].map((number) =>
    acquireReferencePhotos({ name: `NGC ${number}`, commonName: "" }),
  );
  assert.equal(calls.length, 2);

  const cancelledQueued = assert.rejects(requests[4].promise, { name: "AbortError" });
  requests[4].release();
  await cancelledQueued;
  assert.equal(calls.length, 2);

  const cancelledActive = assert.rejects(requests[0].promise, { name: "AbortError" });
  requests[0].release();
  await cancelledActive;
  await tick();
  assert.equal(calls.length, 3);
  assert.match(new URL(calls[2].url).searchParams.get("gsrsearch"), /NGC 2003/);
  calls[1].resolve(ok(response(page("File:NGC 2002 RGB.jpg"))));
  await tick();
  assert.equal(calls.length, 4);
  assert.match(new URL(calls[3].url).searchParams.get("gsrsearch"), /NGC 2004/);
  assert.ok(calls.every((call) => !call.url.includes("2005")));
  calls[2].resolve(ok(response(page("File:NGC 2003 RGB.jpg"))));
  calls[3].resolve(ok(response(page("File:NGC 2004 RGB.jpg"))));
  await Promise.all(requests.slice(1, 4).map((request) => request.promise));
  requests.forEach((request) => request.release());
  await tick();
});

test("surfaces API failures and retries rather than caching them", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    return attempts === 1
      ? { ok: false, status: 429, headers: new Headers({ "retry-after": "3" }) }
      : ok({ batchcomplete: "" });
  };
  const query = { name: "NGC 3001", commonName: "" };
  const failed = acquireReferencePhotos(query);
  await assert.rejects(failed.promise, /rate limited/);
  failed.release();
  const retry = acquireReferencePhotos(query);
  assert.deepEqual(await retry.promise, []);
  retry.release();
  assert.equal(attempts, 4, "one failed search, then search, category listing and broader search");
  await tick();
});

test("falls back to a broader search when its metadata confirms a colour photograph", async () => {
  const queries = [];
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams;
    const query = params.get("generator") === "categorymembers" ? "list" : params.get("gsrsearch");
    queries.push(query);
    return query.endsWith(" RGB") || query === "list"
      ? ok({ batchcomplete: "" })
      : ok(response(page("File:NGC 3002.jpg", {
        metadata: { ImageDescription: value("An optical image showing the galaxy's colours.") },
      })));
  };
  const subscription = acquireReferencePhotos({ name: "NGC 3002", commonName: "" });
  assert.equal((await subscription.promise).length, 1);
  subscription.release();
  assert.deepEqual(queries, ['incategory:"NGC 3002" RGB', "list", 'incategory:"NGC 3002"']);
  await tick();
});

test("retries a short Wikimedia rate limit and can cancel the wait", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    return attempts === 1
      ? { ok: false, status: 429, headers: new Headers({ "retry-after": "1" }) }
      : ok(response(page("File:NGC 3003 RGB.jpg")));
  };
  const retrying = acquireReferencePhotos({ name: "NGC 3003", commonName: "" });
  assert.equal((await retrying.promise).length, 1);
  retrying.release();
  assert.equal(attempts, 2);

  attempts = 0;
  const cancelled = acquireReferencePhotos({ name: "NGC 3004", commonName: "" });
  const rejected = assert.rejects(cancelled.promise, { name: "AbortError" });
  await tick();
  cancelled.release();
  await rejected;
  assert.equal(attempts, 1);
  await tick();
});

test("lists the category's files when Commons search is too busy", async () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams;
    urls.push(params.get("generator"));
    if (params.get("generator") === "search") {
      return ok({ error: { code: "search-too-busy", info: "Search is currently too busy. Please try again later." } });
    }
    assert.equal(params.get("gcmtitle"), "Category:IC 1848");
    assert.equal(params.get("gcmtype"), "file");
    return ok(response(
      page("File:Heart and Soul nebulae.jpg", {
        metadata: { ImageDescription: value("A wide view.") },
        info: { thumburl: "https://upload.wikimedia.org/heart.jpg" },
      }),
      page("File:Ic1848s.jpg", { info: { thumburl: "https://upload.wikimedia.org/ic1848s.jpg" } }),
      page("File:IC 1848 Spitzer infrared.jpg"),
      page("File:IC 1848 unlicensed.jpg", { metadata: { LicenseShortName: value("All rights reserved") } }),
    ));
  };
  const subscription = acquireReferencePhotos({ name: "IC 1848", commonName: "" });
  const photos = await subscription.promise;
  subscription.release();
  assert.equal(photos.length, 2, "any name in the object's category, but still no infrared or unlicensed files");
  assert.deepEqual(urls, ["search", "categorymembers"]);
  await tick();
});

test("lists the category when search finds nothing whose name matches", async () => {
  const steps = [];
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams;
    steps.push(params.get("generator"));
    return params.get("generator") === "search"
      ? ok({ batchcomplete: "" })
      : ok(response(page("File:Heart and Soul nebulae.jpg")));
  };
  const subscription = acquireReferencePhotos({ name: "IC 1849", commonName: "" });
  assert.equal((await subscription.promise).length, 1);
  subscription.release();
  assert.deepEqual(steps, ["search", "categorymembers"]);
  await tick();
});

test("a common-name category must name the object; maps and planetarium screenshots are skipped", async () => {
  globalThis.fetch = async (url) => {
    const params = new URL(url).searchParams;
    if (params.get("generator") === "search") return ok({ batchcomplete: "" });
    const category = params.get("gcmtitle");
    if (category === "Category:Beehive") {
      return ok(response(
        page("File:Beekeeper at hives.jpg", { info: { thumburl: "https://upload.wikimedia.org/bees.jpg" } }),
        page("File:M44 Beehive Cluster RGB.jpg", { info: { thumburl: "https://upload.wikimedia.org/m44.jpg" } }),
      ));
    }
    return ok(response(
      page("File:NGC 2632 map.png", { info: { thumburl: "https://upload.wikimedia.org/map.png" } }),
      page("File:Praesepe in Stellarium.jpg", { info: { thumburl: "https://upload.wikimedia.org/st.jpg" } }),
    ));
  };
  const subscription = acquireReferencePhotos({ name: "M44", commonName: "Beehive", kind: "Open cluster" });
  const photos = await subscription.promise;
  subscription.release();
  assert.deepEqual(photos.map((p) => p.url), ["https://upload.wikimedia.org/m44.jpg"]);
  await tick();
});

test("in a catalogue category, files that name the object come first and landscapes are skipped", () => {
  const photos = referencePhotosFromResponse(response(
    page("File:ESO sky above an observatory.jpg", { info: { thumburl: "https://upload.wikimedia.org/eso.jpg" } }),
    page("File:Starry night.jpg", { info: { thumburl: "https://upload.wikimedia.org/sky.jpg" } }),
    page("File:NGC752.jpg", { info: { thumburl: "https://upload.wikimedia.org/ngc752.jpg" } }),
  ), { name: "NGC 752", commonName: "" }, false, true);
  assert.deepEqual(photos.map((p) => p.url), ["https://upload.wikimedia.org/ngc752.jpg", "https://upload.wikimedia.org/sky.jpg"]);
});

test("a refused lookup is retried once after a pause before it is reported", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    return attempts === 1
      ? { ok: false, status: 403, headers: new Headers() }
      : ok(response(page("File:NGC 3010 RGB.jpg")));
  };
  const subscription = acquireReferencePhotos({ name: "NGC 3010", commonName: "" });
  assert.equal((await subscription.promise).length, 1);
  subscription.release();
  assert.equal(attempts, 2);
  await tick();
});
