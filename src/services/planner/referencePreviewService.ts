import { invoke } from "@tauri-apps/api/core";
import { catalogDesignationKey } from "../astronomy/catalogNames";

export interface ReferencePhoto {
  url: string;
  fileUrl: string;
  author: string;
  license: string;
  licenseUrl: string | null;
}

export interface ReferenceTarget {
  name: string;
  commonName: string;
  kind?: string;
}

interface PendingReference {
  promise: Promise<ReferencePhoto[]>;
  resolve: (photos: ReferencePhoto[]) => void;
  reject: (error: unknown) => void;
  controller: AbortController;
  consumers: number;
  started: boolean;
  finished: boolean;
  key: string;
  target: ReferenceTarget;
  categories: string[];
}

const cache = new Map<string, ReferencePhoto[]>();
const pending = new Map<string, PendingReference>();
const queue: PendingReference[] = [];
const MAX_CACHE = 100;
// Wikimedia refuses bursts of parallel API requests ("too busy"), so cards fill in two at a time.
const MAX_ACTIVE = 2;
// Up to three requests per name: search, category listing, broader search.
const TIMEOUT_MS = 12000;
const RETRY_DELAY_MS = 2000;
let active = 0;

function categoryName(name: string) {
  const cleaned = name.trim().replace(/\s+/g, " ");
  return cleaned.length <= 100 && /^[\p{L}\p{N} ()'._+-]+$/u.test(cleaned)
    ? cleaned
    : null;
}

export function referenceCategories(target: ReferenceTarget): string[] {
  const designation = catalogDesignationKey(target.name);
  const match = designation?.match(/^(NGC|IC|M|C)(\d+[A-Z]?)$/);
  const category = match && categoryName(
    `${match[1] === "M" ? "Messier" : match[1] === "C" ? "Caldwell" : match[1]} ${match[2]}`,
  );
  const common = categoryName(target.commonName);
  const qualifier = /cluster/i.test(target.kind ?? "") ? "star cluster"
    : /galaxy/i.test(target.kind ?? "") ? "galaxy"
      : /nebula/i.test(target.kind ?? "") ? "nebula" : "";
  const qualified = common && qualifier && !/\b(?:galaxy|nebula|cluster)\b/i.test(common)
    ? categoryName(`${common} (${qualifier})`) : null;
  // Commons often files a short common name under its full form: "Beehive Cluster".
  const suffix = qualifier === "star cluster" ? "Cluster" : qualifier ? qualifier[0].toUpperCase() + qualifier.slice(1) : "";
  const full = common && suffix && !/\b(?:galaxy|nebula|cluster)\b/i.test(common)
    ? categoryName(`${common} ${suffix}`) : null;
  const preferred = match?.[1] === "M"
    ? [common, full, qualified, category] : [category, common, full, qualified];
  return [...new Set(preferred.filter((value): value is string => Boolean(value)))];
}

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  if (typeof value !== "string") return "";
  const content = /[<&]/.test(value)
    ? new DOMParser().parseFromString(value, "text/html").body.textContent ?? ""
    : value;
  return content.replace(/\s+/g, " ").trim();
}

function metadataValue(metadata: Record<string, unknown>, key: string): string {
  return text(object(metadata[key])?.value);
}

function trustedUrl(value: unknown, hosts: readonly string[]): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && hosts.includes(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

function titleMatches(title: string, target: ReferenceTarget): boolean {
  const designation = catalogDesignationKey(target.name);
  const match = designation?.match(/^(NGC|IC|M|C)(\d+)([A-Z]?)$/);
  if (match) {
    const prefix = match[1] === "M" ? "(?:M|Messier)" : match[1] === "C" ? "(?:C|Caldwell)" : match[1];
    const expression = new RegExp(`(?:^|[^a-z0-9])${prefix}[\\s_-]*0*${match[2]}${match[3]}(?![a-z0-9])`, "i");
    if (expression.test(title)) return true;
  }

  const normalise = (value: string) =>
    value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const common = normalise(target.commonName);
  return common !== "" && ` ${normalise(title)} `.includes(` ${common} `);
}

// A file listed from the object's own category belongs to it whatever its name ("Heart and
// Soul nebulae.jpg" for IC 1848), so the name check applies only to search results.
function photoFromPage(
  page: unknown,
  target: ReferenceTarget,
  requireColourEvidence: boolean,
  fromCategory = false,
): ReferencePhoto | null {
  const item = object(page);
  if (!item || typeof item.title !== "string" || (!fromCategory && !titleMatches(item.title, target)) ||
      !Array.isArray(item.imageinfo)) return null;
  const info = object(item.imageinfo[0]);
  const metadata = info && object(info.extmetadata);
  if (!info || !metadata || typeof info.width !== "number" || info.width < 96 ||
      typeof info.height !== "number" || info.height < 96 ||
      !["image/jpeg", "image/png", "image/tiff", "image/webp"].includes(String(info.mime))) return null;

  const description = metadataValue(metadata, "ImageDescription");
  const unsuitableTitle = /\b(?:map|finder|stellarium|screenshot|observatory|vlt|paranal|landscape|dome|infrared|infrarouge|nircam|nir|mir|near[\s-]?ir|mid[\s-]?ir|irac|spitzer|wise|2mass|ultraviolet|x[\s-]?ray|false[\s-]?colou?r|hubble[\s-]+palette|narrow[\s-]?band|sho|sii|oiii|pan[\s-]?starrs?|pans|dss|diagram|chart|drawing|illustration|simulation)\b/i;
  const unsuitableDescription = /\b(?:(?:star |finder |sky )?(?:map|chart) of|stellarium|screenshot|very large telescope|paranal|landscape|telescope (?:building|dome|enclosure)|false[\s-]?colou?r|hubble[\s-]+palette|narrow[\s-]?band|s[\s-]?ii|sho|infrared (?:image|view|photograph)|pan[\s-]?starrs?|x[\s-]?rays?|gamma[\s-]?rays?|ultraviolet|radio (?:image|data|emission)|chandra)\b/i;
  const mentionsInfrared = /\b(?:infrared|infrarouge|nircam|near[\s-]?ir|mid[\s-]?ir|spitzer|wise|2mass)\b/i;
  const opticalChannels = /\b(?:assembled|generated|made|produced) from (?:the )?red,? green,? (?:and )?blue\b/i;
  const author = metadataValue(metadata, "Attribution") || metadataValue(metadata, "Artist");
  const colourEvidence = /\b(?:l?rgb|true[\s-]?colou?r|natural[\s-]?colou?r|visible light|optical (?:image|photograph)|colou?r(?:s|ed|ful)?)\b/i;
  if (unsuitableTitle.test(item.title) || unsuitableDescription.test(`${description} ${author}`) ||
      (requireColourEvidence && !colourEvidence.test(`${item.title} ${description}`)) ||
      (mentionsInfrared.test(description) && !opticalChannels.test(description))) return null;

  const license = metadataValue(metadata, "LicenseShortName");
  const publicDomain = license === "Public domain" || license === "CC0";
  if (!publicDomain && !/^CC BY(?:-SA)? (?:1\.0|2\.0|2\.5|3\.0|4\.0)$/.test(license)) return null;

  const fileUrl = trustedUrl(info.descriptionurl, ["commons.wikimedia.org"]);
  const url = trustedUrl(info.thumburl, ["thumb.wikimedia.org", "upload.wikimedia.org"]);
  const licenseUrl = trustedUrl(object(metadata.LicenseUrl)?.value, ["creativecommons.org"]);
  if (!url || !fileUrl || (!publicDomain && (!author || !licenseUrl)) || author.length > 100) return null;
  if (!publicDomain && licenseUrl) {
    const version = license.match(/(\d\.\d)$/)?.[1];
    const kind = license.startsWith("CC BY-SA") ? "by-sa" : "by";
    const expected = `/licenses/${kind}/${version}`;
    const path = new URL(licenseUrl).pathname.replace(/\/$/, "");
    if (path !== expected && !path.startsWith(`${expected}/deed`)) return null;
  }

  return { url, fileUrl, author, license, licenseUrl };
}

export function referencePhotosFromResponse(
  response: unknown,
  target: ReferenceTarget,
  requireColourEvidence = false,
  fromCategory = false,
): ReferencePhoto[] {
  const root = object(response);
  if (!root) throw new Error("Invalid Wikimedia Commons response");
  const apiError = object(root.error);
  if (apiError) throw new Error(`Wikimedia Commons error: ${text(apiError.info) || text(apiError.code)}`);
  if (root.query === undefined && "batchcomplete" in root) return [];
  const query = object(root.query);
  if (!query) throw new Error("Invalid Wikimedia Commons query result");
  if (query.pages === undefined) return [];
  const pages = object(query.pages);
  if (!pages) throw new Error("Invalid Wikimedia Commons image results");

  // In a category listing, files that name the object ("NGC752.jpg") come first: the others
  // may show it only as a speck above a landscape or a telescope.
  const named = (page: unknown) => {
    const title = object(page)?.title;
    return fromCategory && typeof title === "string" && titleMatches(title, target) ? 0 : 1;
  };
  return Object.values(pages)
    .sort((a, b) => {
      const aIndex = object(a)?.index;
      const bIndex = object(b)?.index;
      return named(a) - named(b) || (typeof aIndex === "number" ? aIndex : Infinity) -
        (typeof bIndex === "number" ? bIndex : Infinity);
    })
    .map((page) => photoFromPage(page, target, requireColourEvidence, fromCategory))
    .filter((photo): photo is ReferencePhoto => photo !== null);
}

const SEARCH_TOO_BUSY = /too busy|HTTP 50[234]/i;

// Search for files in the object's category whose names identify it. The first pass asks
// for "RGB" files; a later pass accepts any file whose metadata shows colour.
function searchCategory(
  category: string,
  target: ReferenceTarget,
  signal: AbortSignal,
  requireColourEvidence: boolean,
) {
  return queryCommons({
    generator: "search",
    gsrsearch: `incategory:"${category}"${requireColourEvidence ? "" : " RGB"}`,
    gsrnamespace: "6",
    gsrlimit: "10",
  }, target, signal, requireColourEvidence);
}

// Every file in the object's own category belongs to it whatever its name ("Heart and Soul
// nebulae.jpg" for IC 1848), which search's name check misses. Listing is also not rationed
// like full-text search, which answers "Search is currently too busy" under load. The
// infrared, false-colour, diagram and licence checks still apply.
// A catalogue category ("Messier 44") or one that says what the object is ("Beehive Cluster",
// "Pleiades (star cluster)") is the object's own. A bare common name such as "Beehive" can be
// about something else entirely, so its files must still name the object.
const CATALOGUE_CATEGORY = /^(?:(?:Messier|NGC|IC|Caldwell) \d+[A-Z]?|.+\b(?:Cluster|Nebula|Galaxy)|.+ \((?:star cluster|nebula|galaxy)\))$/;

function listCategory(category: string, target: ReferenceTarget, signal: AbortSignal) {
  const ownCategory = CATALOGUE_CATEGORY.test(category);
  return queryCommons({
    generator: "categorymembers",
    gcmtitle: `Category:${category}`,
    gcmtype: "file",
    gcmlimit: "30",
  }, target, signal, !ownCategory, ownCategory);
}

interface CommonsResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

// In the app the request goes through Rust: the macOS web view held these requests for many
// seconds while a plain HTTPS client answers in a fraction of one. Elsewhere (tests, a plain
// browser) it falls back to fetch.
async function commonsRequest(url: URL, signal: AbortSignal): Promise<CommonsResponse> {
  const inApp = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (!inApp) {
    return fetch(url, {
      signal,
      referrerPolicy: "no-referrer",
      headers: { "Api-User-Agent": "AstroTimeline/1.0.1 (https://github.com/SiebeLeysen/AstroTimeline)" },
    });
  }
  const aborted = new Promise<never>((_, reject) => {
    const onAbort = () => reject(new DOMException("Reference photo no longer needed", "AbortError"));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  const reply = await Promise.race([
    invoke<{ status: number; retry_after: string | null; body: string }>("commons_query", { query: url.search.slice(1) }),
    aborted,
  ]);
  return {
    ok: reply.status >= 200 && reply.status < 300,
    status: reply.status,
    headers: { get: (name) => (name.toLowerCase() === "retry-after" ? reply.retry_after : null) },
    json: async () => JSON.parse(reply.body),
  };
}

async function queryCommons(
  generator: Record<string, string>,
  target: ReferenceTarget,
  signal: AbortSignal,
  requireColourEvidence: boolean,
  fromCategory = false,
) {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    ...generator,
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "250",
    origin: "*",
    format: "json",
  }).toString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await commonsRequest(url, signal);
    if (response.ok) {
      const data: unknown = await response.json();
      return referencePhotosFromResponse(data, target, requireColourEvidence, fromCategory);
    }
    if (response.status !== 429 || attempt > 0) {
      throw new Error(`Wikimedia Commons returned HTTP ${response.status}`);
    }
    const retryAfter = Number(response.headers.get("retry-after") ?? "1");
    if (!Number.isFinite(retryAfter) || retryAfter > 2) {
      throw new Error(`Wikimedia Commons rate limited the reference photo lookup`);
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, Math.max(retryAfter, 1) * 1000);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException("Reference photo no longer needed", "AbortError"));
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
  }
  throw new Error("Wikimedia Commons reference photo lookup failed");
}

async function findPhotos(owner: PendingReference): Promise<ReferencePhoto[]> {
  // Each attempt has its own time budget, so a timed-out attempt can be retried; closing the
  // card still cancels whichever attempt is running.
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (owner.controller.signal.aborted) cancel();
  owner.controller.signal.addEventListener("abort", cancel, { once: true });
  const entry = { ...owner, controller };
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);
  try {
    const errors: string[] = [];
    let categories = entry.categories;
    // Search for RGB files, then list each remaining category, then search for any colour file.
    for (const step of ["rgb", "list", "colour"] as const) {
      const emptyCategories: string[] = [];
      for (const category of categories) {
        try {
          const signal = entry.controller.signal;
          const found = step === "list"
            ? await listCategory(category, entry.target, signal)
            : await searchCategory(category, entry.target, signal, step === "colour");
          if (entry.controller.signal.aborted) {
            if (timedOut) throw new Error("Wikimedia Commons reference photo lookup timed out");
            throw new DOMException("Reference photo no longer needed", "AbortError");
          }
          const photos = found.filter((photo, index) =>
            found.findIndex((other) => other.url === photo.url) === index);
          if (photos.length) {
            if (errors.length) console.warn("Some reference photo searches failed:", errors.join("; "));
            return photos.slice(0, 5);
          }
          emptyCategories.push(category);
        } catch (error) {
          if (entry.controller.signal.aborted) {
            if (timedOut) throw new Error("Wikimedia Commons reference photo lookup timed out");
            throw new DOMException("Reference photo no longer needed", "AbortError");
          }
          // A busy search is not a failure while the category listing can still answer.
          if (step !== "colour" && SEARCH_TOO_BUSY.test(String(error))) emptyCategories.push(category);
          else errors.push(String(error));
        }
      }
      categories = emptyCategories;
    }
    if (errors.length) throw new Error(`Could not find a reference photo: ${errors.join("; ")}`);
    return [];
  } finally {
    clearTimeout(timer);
    owner.controller.signal.removeEventListener("abort", cancel);
  }
}

// A refused or failed lookup is tried once more after a pause before the card says it is
// unavailable; Commons often refuses only for a moment. A long rate limit is not retried.
async function findPhotosWithRetry(entry: PendingReference): Promise<ReferencePhoto[]> {
  try {
    return await findPhotos(entry);
  } catch (error) {
    if (entry.controller.signal.aborted || /rate limited/i.test(String(error))) throw error;
    console.warn("Retrying the reference photo lookup:", entry.target.name, error);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        entry.controller.signal.removeEventListener("abort", onAbort);
        resolve();
      }, RETRY_DELAY_MS);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException("Reference photo no longer needed", "AbortError"));
      };
      entry.controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    return findPhotos(entry);
  }
}

function drainQueue() {
  while (active < MAX_ACTIVE && queue.length) {
    const entry = queue.shift();
    if (!entry) return;
    entry.started = true;
    active++;
    const complete = () => {
      entry.finished = true;
      if (pending.get(entry.key) === entry) pending.delete(entry.key);
    };
    void findPhotosWithRetry(entry).then(
      (photos) => {
        cache.delete(entry.key);
        cache.set(entry.key, photos);
        if (cache.size > MAX_CACHE) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        complete();
        entry.resolve(photos);
      },
      (error) => {
        complete();
        entry.reject(error);
      },
    ).finally(() => {
      active--;
      drainQueue();
    });
  }
}

export function acquireReferencePhotos(target: ReferenceTarget) {
  const categories = referenceCategories(target);
  if (categories.length === 0) return { promise: Promise.resolve([]), release() {} };
  const key = JSON.stringify([target.name, target.commonName, categories]);
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return { promise: Promise.resolve(cached), release() {} };
  }

  let entry = pending.get(key);
  if (!entry) {
    let resolve!: (photos: ReferencePhoto[]) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<ReferencePhoto[]>((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });
    entry = {
      promise, resolve, reject, controller: new AbortController(), consumers: 0,
      started: false, finished: false, key, target, categories,
    };
    pending.set(key, entry);
    queue.push(entry);
    drainQueue();
  }

  const current = entry;
  current.consumers++;
  let released = false;
  return {
    promise: current.promise,
    release() {
      if (released) return;
      released = true;
      current.consumers--;
      queueMicrotask(() => {
        if (current.consumers !== 0 || current.finished) return;
        if (pending.get(key) === current) pending.delete(key);
        if (current.started) {
          current.controller.abort();
        } else {
          const index = queue.indexOf(current);
          if (index >= 0) queue.splice(index, 1);
          current.finished = true;
          current.reject(new DOMException("Reference photo no longer needed", "AbortError"));
        }
      });
    },
  };
}
