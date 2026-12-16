import { invoke } from "@tauri-apps/api/core";
import { TimelineItem } from "../types/timeline";
import { bestPhoto, groupNights } from "../components/timeline/nightLayout";
import type { Gear, PhotoGear } from "./gearService";
import type { StoredSession } from "./sessionService";
import { formatDuration } from "../utils/format";

export interface TimelineExportOptions {
  scale: 1 | 2;
  orientation: "horizontal" | "vertical";
  dates: boolean;
  descriptions: boolean;
}

export const timelineExportKey = (item: TimelineItem) => `${item.type}:${item.id}`;

export function sortExportItems(items: TimelineItem[]) {
  return [...items].sort((a, b) =>
    a.timestamp.getTime() - b.timestamp.getTime() ||
    timelineExportKey(a).localeCompare(timelineExportKey(b))
  );
}

export function timelineExportSignature(items: TimelineItem[]) {
  return JSON.stringify(
    sortExportItems(items.filter((item) => item.type === "photo")).map((item) => [
      item.id, item.title, item.timestamp.getTime(), item.filePath, item.description,
    ]),
  );
}

// What the poster knows about each night beyond its photos; any part may be missing.
export interface ExportContext {
  sessions?: readonly StoredSession[];
  gear?: readonly Gear[];
  photoGear?: readonly PhotoGear[];
}

// One card on the poster: an observing night, shown by its most finished photo.
export interface ExportNight {
  key: string;
  date: Date;
  cover: TimelineItem;
  photos: TimelineItem[];
  targets: string[];
  seconds: number;
  gear: string[];
  notes: string;
}

const GEAR_ORDER: Record<string, number> = { telescope: 0, camera: 1, mount: 2, filter: 3, accessory: 4 };

export function exportNights(items: TimelineItem[], context: ExportContext = {}): ExportNight[] {
  const sessions = new Map((context.sessions ?? []).map((session) => [session.night, session]));
  const gearById = new Map((context.gear ?? []).map((gear) => [gear.id, gear]));
  const photoGear = new Map<string, string[]>();
  for (const link of context.photoGear ?? []) {
    photoGear.set(link.photo_id, [...(photoGear.get(link.photo_id) ?? []), link.gear_id]);
  }

  return groupNights(sortExportItems(items.filter((item) => item.type === "photo"))).map((night) => {
    const session = sessions.get(night.key);
    const gearIds = new Set([
      ...(session?.gear_ids ?? []),
      ...night.photos.flatMap((photo) => photoGear.get(photo.id) ?? []),
    ]);
    // Scope and camera say what took the photo; mounts, filters and extras crowd a card.
    const gear = [...gearIds]
      .map((id) => gearById.get(id))
      .filter((g): g is Gear => !!g && (g.kind === "telescope" || g.kind === "camera"))
      .sort((a, b) => GEAR_ORDER[a.kind] - GEAR_ORDER[b.kind] || a.name.localeCompare(b.name))
      .map((g) => g.name);
    const descriptions = night.photos.map((photo) => photo.description?.trim() ?? "").filter(Boolean);

    return {
      key: night.key,
      date: night.date,
      // Prefer a photo whose original can be loaded, so one missing file does not block a night.
      cover: bestPhoto(night.photos.filter((photo) => photo.filePath)) ?? bestPhoto(night.photos),
      photos: night.photos,
      targets: [...new Set(night.photos.map((photo) => photo.title.trim() || "Untitled Target"))],
      // Photos record their own integration; the session total stands in when they do not.
      seconds: night.seconds || session?.light_seconds || 0,
      gear,
      notes: session?.notes.trim() || [...new Set(descriptions)].join(" "),
    };
  });
}

const MIN_HORIZONTAL_WIDTH = 1000;

// The axis names each night by day; the year appears on the first night and where it changes.
export function markerLabel(date: Date, previousYear: number | null) {
  return date.toLocaleDateString(undefined, previousYear === date.getFullYear()
    ? { month: "short", day: "numeric" }
    : { year: "numeric", month: "short", day: "numeric" });
}

export function nightLabel(date: Date) {
  return `Night of ${date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}`;
}

export function nightStats(night: ExportNight) {
  return [
    night.seconds > 0 ? `${formatDuration(night.seconds)} integration` : "",
    night.photos.length > 1 ? `${night.photos.length} photos` : "",
  ].filter(Boolean).join(" / ");
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = "";

  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && ctx.measureText(`${line} ${word}`).width > width) {
      lines.push(line);
      line = "";
    }

    // Split even an unbroken filename or target name without losing characters.
    for (const character of `${line ? " " : ""}${word}`) {
      if (line && ctx.measureText(line + character).width > width) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }

  if (line) lines.push(line);
  return lines;
}

function loadExportImage(item: TimelineItem, size: number): Promise<HTMLImageElement> {
  if (!item.filePath) {
    return Promise.reject(new Error(`No original file for "${item.title}". Deselect it to continue.`));
  }

  return invoke<string>("load_export_image", { path: item.filePath, size })
    .then((data) => new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Cannot decode "${item.title}". Deselect it to continue.`));
      img.src = `data:image/png;base64,${data}`;
    }));
}

export async function renderTimelineExport(
  items: TimelineItem[],
  options: TimelineExportOptions,
  onProgress: (done: number, total: number) => void = () => {},
  context: ExportContext = {},
): Promise<Blob> {
  const photos = items.filter((item) => item.type === "photo");
  if (!photos.length) throw new Error("Select at least one photo on the timeline.");
  if (photos.some((item) => !Number.isFinite(item.timestamp.getTime()))) {
    throw new Error("A selected item has an invalid date. Correct its date before exporting.");
  }
  const nights = exportNights(photos, context);

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image export is unavailable: cannot create a canvas.");

  const scale = options.scale;
  const horizontal = options.orientation === "horizontal";
  const margin = 60;
  const maxImageWidth = horizontal ? 500 : 728;
  const maxImageHeight = 640;
  const entries: {
    night: ExportNight; img: HTMLImageElement; title: string[]; details: string[]; notes: string[];
    width: number; height: number; imageWidth: number; imageHeight: number;
    x: number; y: number; side: number;
  }[] = [];

  function checkSize(width: number, height: number) {
    if (width * scale > 16000 || height * scale > 16000 ||
        width * height * scale * scale > 60_000_000) {
      throw new Error("This timeline is too large for one PNG. Select fewer photos, hide notes, or use standard resolution.");
    }
  }

  try {
    onProgress(0, nights.length);
    const next = [horizontal ? margin : 180, horizontal ? margin : 180];
    let previous = -Infinity;
    let previousWidth = 0;
    let previousMarker = -Infinity;
    let topHeight = 0;
    let bottomHeight = 0;
    let end = 0;

    for (const [index, night] of nights.entries()) {
      const item = night.cover;
      let img: HTMLImageElement;
      try {
        img = await loadExportImage(item, Math.ceil(Math.max(maxImageWidth, maxImageHeight) * scale));
      } catch (error) {
        throw new Error(`Could not export "${item.title}": ${String(error)}`);
      }
      const fit = Math.min(maxImageWidth / img.naturalWidth, maxImageHeight / img.naturalHeight);
      const imageWidth = img.naturalWidth * fit;
      const imageHeight = img.naturalHeight * fit;
      // Keep captions readable even for extremely narrow photos.
      const width = Math.max(240, imageWidth) + 32;
      ctx.font = "600 26px Helvetica, Arial, sans-serif";
      const title = wrapText(ctx, night.targets.join(" / "), width - 32);
      ctx.font = "18px Helvetica, Arial, sans-serif";
      const details = [nightStats(night), night.gear.join(" + ")]
        .filter(Boolean)
        .flatMap((line) => wrapText(ctx, line, width - 32));
      const notes = options.descriptions
        ? wrapText(ctx, night.notes, width - 32)
        : [];
      const height = imageHeight + 48 + title.length * 32 +
        (options.dates ? 32 : 0) + details.length * 24 + (notes.length ? 8 : 0) + notes.length * 24;
      const side = index % 2;
      const position = horizontal
        ? Math.max(next[side], previous + previousWidth / 2 + 40)
        : Math.max(next[side], previousMarker + 140 - imageHeight / 2 - 16);
      next[side] = position + (horizontal ? width : height) + 60;
      previous = position;
      previousWidth = width;
      previousMarker = position + imageHeight / 2 + 16;
      end = Math.max(...next);
      if (side === 0) topHeight = Math.max(topHeight, height);
      else bottomHeight = Math.max(bottomHeight, height);
      entries.push({
        night, img, title, details, notes, width, height, imageWidth, imageHeight, side,
        x: horizontal ? position : side === 0 ? 820 - width : 1100,
        y: horizontal ? 0 : position,
      });
      // Reject incrementally, before loading an unbounded number of original images.
      checkSize(horizontal ? Math.max(MIN_HORIZONTAL_WIDTH, end) : 1920,
        horizontal ? 180 + topHeight + 140 + bottomHeight + 90 : end + 90);
      onProgress(index + 1, nights.length);
    }

    const axisX = 960;
    const axisY = 180 + topHeight + 70;
    // Fit a horizontal poster to its cards instead of trailing an empty line; keep room for the title.
    const logicalWidth = horizontal ? Math.max(MIN_HORIZONTAL_WIDTH, end) : 1920;
    const logicalHeight = horizontal ? axisY + 70 + bottomHeight + 90 : end + 90;
    const footerY = logicalHeight - 60;
    checkSize(Math.ceil(logicalWidth * scale) / scale, Math.ceil(logicalHeight * scale) / scale);
    canvas.width = Math.ceil(logicalWidth * scale);
    canvas.height = Math.ceil(logicalHeight * scale);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#080e20";
    ctx.fillRect(0, 0, logicalWidth, logicalHeight);
    ctx.fillStyle = "#f1f5f9";
    ctx.font = "600 48px Helvetica, Arial, sans-serif";
    ctx.fillText("My AstroTimeline", margin, 76);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "20px Helvetica, Arial, sans-serif";
    ctx.fillText(posterSummary(nights), margin, 116);
    ctx.textBaseline = "top";

    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(horizontal ? margin : axisX, horizontal ? axisY : 160);
    ctx.lineTo(horizontal ? logicalWidth - margin : axisX, horizontal ? axisY : footerY - 30);
    ctx.stroke();

    let previousYear: number | null = null;
    for (const entry of entries) {
      const { night, img, title, details, notes, x, width, height, imageWidth, imageHeight, side } = entry;
      const y = horizontal ? side === 0 ? axisY - 70 - height : axisY + 70 : entry.y;
      const markerX = horizontal ? x + width / 2 : axisX;
      const markerY = horizontal ? axisY : y + imageHeight / 2 + 16;
      ctx.strokeStyle = "#345588";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(markerX, markerY);
      ctx.lineTo(horizontal ? markerX : side === 0 ? x + width : x,
        horizontal ? side === 0 ? y + height : y : markerY);
      ctx.stroke();
      ctx.fillStyle = "#111d35";
      ctx.fillRect(x, y, width, height);
      let textY = y + 16;

      ctx.drawImage(img, x + (width - imageWidth) / 2, textY, imageWidth, imageHeight);
      img.src = "";
      textY += imageHeight + 16;

      ctx.fillStyle = "#f1f5f9";
      ctx.font = "600 26px Helvetica, Arial, sans-serif";
      for (const line of title) {
        ctx.fillText(line, x + 16, textY);
        textY += 32;
      }
      if (options.dates) {
        ctx.fillStyle = "#93c5fd";
        ctx.font = "18px Helvetica, Arial, sans-serif";
        ctx.fillText(nightLabel(night.date), x + 16, textY + 4);
        textY += 32;
      }
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "18px Helvetica, Arial, sans-serif";
      for (const line of details) {
        ctx.fillText(line, x + 16, textY);
        textY += 24;
      }
      if (notes.length) textY += 8;
      ctx.fillStyle = "#b8c5d9";
      ctx.font = "italic 18px Helvetica, Arial, sans-serif";
      for (const line of notes) {
        ctx.fillText(line, x + 16, textY);
        textY += 24;
      }

      ctx.fillStyle = "#60a5fa";
      ctx.beginPath();
      ctx.arc(markerX, markerY, 9, 0, Math.PI * 2);
      ctx.fill();
      if (options.dates) {
        ctx.font = "600 20px Helvetica, Arial, sans-serif";
        ctx.fillText(markerLabel(night.date, previousYear), markerX + 18, markerY - 32);
        previousYear = night.date.getFullYear();
      }
    }

    ctx.fillStyle = "#94a3b8";
    ctx.font = "18px Helvetica, Arial, sans-serif";
    ctx.fillText("AstroTimeline / One card per observing night / Spacing is not to time scale", margin, footerY);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not encode the PNG. Try fewer photos or standard resolution."));
      }, "image/png");
    });
  } finally {
    for (const { img } of entries) img.src = "";
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function posterSummary(nights: ExportNight[]) {
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const targets = new Set(nights.flatMap((night) => night.targets)).size;
  const seconds = nights.reduce((total, night) => total + night.seconds, 0);

  return [
    plural(nights.length, "night"),
    plural(targets, "target"),
    seconds > 0 ? `${formatDuration(seconds)} integration` : "",
  ].filter(Boolean).join(" / ");
}

// The backend shows the save dialog and writes the file; resolves to false if cancelled.
export async function saveTimelineExport(blob: Blob): Promise<boolean> {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Could not read the exported PNG."));
      } else {
        resolve(reader.result.split(",")[1]);
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the exported PNG."));
    reader.readAsDataURL(blob);
  });
  return invoke<boolean>("save_png", { data, fileName: "AstroTimeline.png" });
}
