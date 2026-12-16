import { invoke } from "@tauri-apps/api/core";

export interface SurveyRequest {
  raDeg: number;
  decDeg: number;
  fovArcmin: number;
  size: number;
  // Wide star-cluster fields come from the Mellinger mosaic rather than DSS2.
  wideField?: boolean;
}

export interface SurveyPreview {
  data: string;
  source: "cds" | "skyview";
}

type SurveySource = SurveyPreview["source"];

interface PendingPreview {
  promise: Promise<SurveyPreview>;
  settled: Promise<SurveyPreview | null>;
  consumers: number;
  best: SurveyPreview | null;
  cancelQueued: Map<SurveySource, () => void>;
}

interface QueuedPreview {
  priority: boolean;
  start: () => void;
}

interface ProviderQueue {
  limit: number;
  active: number;
  jobs: QueuedPreview[];
}

const memory = new Map<string, SurveyPreview>();
const pending = new Map<string, PendingPreview>();
const providers: Record<SurveySource, ProviderQueue> = {
  cds: { limit: 4, active: 0, jobs: [] },
  skyview: { limit: 4, active: 0, jobs: [] },
};
const MAX_MEMORY = 100;

const sourceRank: Record<SurveySource, number> = { skyview: 1, cds: 2 };

function opticalPreview(value: unknown): SurveyPreview | null {
  if (value === null) return null;
  if (typeof value !== "object" || !("source" in value) || !("data" in value)) {
    throw new Error("Invalid survey preview");
  }
  if (value.source === "unwise") return null;
  if ((value.source !== "cds" && value.source !== "skyview") ||
      typeof value.data !== "string" || !value.data) {
    throw new Error("Invalid optical survey preview");
  }
  return { source: value.source, data: value.data };
}

function requestKey(request: SurveyRequest) {
  return [
    request.raDeg.toFixed(5),
    request.decDeg.toFixed(5),
    (request.fovArcmin / 60).toFixed(4),
    request.size,
    ...(request.wideField ? ["mellinger"] : []),
  ].join(":");
}

function remember(key: string, preview: SurveyPreview) {
  const existing = memory.get(key);
  const best = existing && sourceRank[existing.source] > sourceRank[preview.source] ? existing : preview;
  memory.delete(key);
  memory.set(key, best);
  if (memory.size > MAX_MEMORY) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
}

export async function getCachedSurveyPreview(request: SurveyRequest): Promise<SurveyPreview | null> {
  const key = requestKey(request);
  const existing = memory.get(key);
  if (existing) {
    remember(key, existing);
    return existing;
  }

  const cached = opticalPreview(await invoke<unknown>("get_cached_survey_preview", { ...request }));
  if (cached) remember(key, cached);
  return memory.get(key) ?? null;
}

export async function invalidateSurveyPreview(request: SurveyRequest, preview: SurveyPreview): Promise<void> {
  const key = requestKey(request);
  const matches = (image: SurveyPreview | null | undefined) =>
    image?.source === preview.source && image.data === preview.data;
  if (matches(memory.get(key))) memory.delete(key);
  if (matches(pending.get(key)?.best)) pending.delete(key);
  await invoke("delete_cached_survey_preview", { ...request, source: preview.source });
}

function drainQueue(queue: ProviderQueue) {
  while (queue.jobs.length > 0) {
    const next = queue.jobs[0];
    if (queue.active >= queue.limit && (!next.priority || queue.active >= queue.limit + 1)) return;
    queue.jobs.shift();
    queue.active++;
    next.start();
  }
}

function downloadFromProvider(
  request: SurveyRequest,
  entry: PendingPreview,
  priority: boolean,
  source: SurveySource,
): Promise<SurveyPreview> {
  return new Promise((resolve, reject) => {
    const queue = providers[source];
    const job: QueuedPreview = {
      priority,
      start() {
        entry.cancelQueued.delete(source);
        const attempt = invoke<unknown>("download_survey_preview", { ...request, source })
          .then((value) => {
            const preview = opticalPreview(value);
            if (!preview || preview.source !== source) {
              throw new Error(`Invalid ${source} survey response`);
            }
            return preview;
          });
        attempt.then(resolve, reject);
        const finish = () => {
          queue.active--;
          drainQueue(queue);
        };
        void attempt.then(finish, finish);
      },
    };

    entry.cancelQueued.set(source, () => {
      const index = queue.jobs.indexOf(job);
      if (index < 0) return;
      queue.jobs.splice(index, 1);
      entry.cancelQueued.delete(source);
      reject(new DOMException("Survey preview no longer needed", "AbortError"));
    });
    if (priority) {
      const firstCompact = queue.jobs.findIndex((queued) => !queued.priority);
      queue.jobs.splice(firstCompact < 0 ? queue.jobs.length : firstCompact, 0, job);
    } else {
      queue.jobs.push(job);
    }
    drainQueue(queue);
  });
}

function downloadPreview(
  request: SurveyRequest,
  entry: PendingPreview,
  priority: boolean,
  sources: readonly SurveySource[],
  offer: (preview: SurveyPreview) => void,
): Promise<SurveyPreview> {
  const attempts = sources.map((source) => downloadFromProvider(request, entry, priority, source));
  const errors: string[] = [];
  attempts.forEach((attempt, index) => {
    attempt.then(
      (preview) => {
        offer(preview);
      },
      (error) => { errors[index] = `${sources[index]}: ${String(error)}`; },
    );
  });
  return Promise.allSettled(attempts).then(() => {
    if (entry.best) {
      if (entry.best.source === "skyview" && errors.length && entry.consumers > 0) {
        console.warn("Colour survey preview unavailable:", errors.filter(Boolean).join("; "));
      }
      return entry.best;
    }
    if (entry.consumers === 0) {
      throw new DOMException("Survey preview no longer needed", "AbortError");
    }
    throw new Error(`Survey preview unavailable (${errors.filter(Boolean).join("; ")})`);
  });
}

export function acquireSurveyPreview(request: SurveyRequest, priority = false) {
  const key = requestKey(request);
  let entry = pending.get(key);

  if (!entry) {
    let resolveFirst!: (preview: SurveyPreview) => void;
    let rejectFirst!: (error: unknown) => void;
    let resolveSettled!: (preview: SurveyPreview | null) => void;
    const promise = new Promise<SurveyPreview>((onResolve, onReject) => {
      resolveFirst = onResolve;
      rejectFirst = onReject;
    });
    const settled = new Promise<SurveyPreview | null>((resolve) => { resolveSettled = resolve; });
    const created: PendingPreview = { promise, settled, consumers: 0, best: null, cancelQueued: new Map() };
    entry = created;
    pending.set(key, created);

    const offer = (preview: SurveyPreview) => {
      const previous = created.best;
      if (!previous || sourceRank[preview.source] > sourceRank[previous.source]) {
        created.best = preview;
        remember(key, preview);
      }
      if (!previous) resolveFirst(preview);
    };

    void (async () => {
      let cached: SurveyPreview | null = null;
      try {
        cached = await getCachedSurveyPreview(request);
      } catch (error) {
        console.error("Could not read the survey preview cache:", error);
      }
      if (cached) {
        offer(cached);
        if (cached.source === "cds" || created.consumers === 0) return cached;
      }
      if (created.consumers === 0) {
        throw new DOMException("Survey preview no longer needed", "AbortError");
      }
      const sources: SurveySource[] = cached ? ["cds"] : ["cds", "skyview"];
      return downloadPreview(request, created, priority, sources, offer);
    })().then(
      (best) => {
        resolveSettled(best);
        if (pending.get(key) === created) pending.delete(key);
      },
      (error) => {
        if (!created.best) rejectFirst(error);
        else if (!(error instanceof DOMException && error.name === "AbortError")) {
          console.error("Could not refresh the optical survey preview:", error);
        }
        resolveSettled(created.best);
        if (pending.get(key) === created) pending.delete(key);
      },
    );
  }

  const current = entry;
  current.consumers++;
  let released = false;
  return {
    promise: current.best ? Promise.resolve(current.best) : current.promise,
    settled: current.settled,
    release() {
      if (released) return;
      released = true;
      current.consumers--;
      queueMicrotask(() => {
        if (current.consumers === 0) {
          for (const cancel of current.cancelQueued.values()) cancel();
        }
      });
    },
  };
}
