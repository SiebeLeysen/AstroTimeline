import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { TimelineItem } from "../types/timeline";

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
): Promise<Blob> {
  const sorted = sortExportItems(items.filter((item) => item.type === "photo"));
  if (!sorted.length) throw new Error("Select at least one photo on the timeline.");
  if (sorted.some((item) => !Number.isFinite(item.timestamp.getTime()))) {
    throw new Error("A selected item has an invalid date. Correct its date before exporting.");
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image export is unavailable: cannot create a canvas.");

  const scale = options.scale;
  const horizontal = options.orientation === "horizontal";
  const margin = 60;
  const maxImageWidth = horizontal ? 500 : 728;
  const maxImageHeight = 640;
  const entries: {
    item: TimelineItem; img: HTMLImageElement; title: string[]; notes: string[];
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
    onProgress(0, sorted.length);
    const next = [horizontal ? margin : 180, horizontal ? margin : 180];
    let previous = -Infinity;
    let previousWidth = 0;
    let previousMarker = -Infinity;
    let topHeight = 0;
    let bottomHeight = 0;
    let end = 0;

    for (const [index, item] of sorted.entries()) {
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
      const title = wrapText(ctx, item.title.trim() || "Untitled Target", width - 32);
      ctx.font = "18px Helvetica, Arial, sans-serif";
      const notes = options.descriptions
        ? wrapText(ctx, item.description ?? "", width - 32)
        : [];
      const height = imageHeight + 48 + title.length * 32 +
        (options.dates ? 32 : 0) + notes.length * 24;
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
        item, img, title, notes, width, height, imageWidth, imageHeight, side,
        x: horizontal ? position : side === 0 ? 820 - width : 1100,
        y: horizontal ? 0 : position,
      });
      // Reject incrementally, before loading an unbounded number of original images.
      checkSize(horizontal ? Math.max(1920, end) : 1920,
        horizontal ? 180 + topHeight + 140 + bottomHeight + 90 : end + 90);
      onProgress(index + 1, sorted.length);
    }

    const axisX = 960;
    const axisY = 180 + topHeight + 70;
    const logicalWidth = horizontal ? Math.max(1920, end) : 1920;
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
    ctx.fillText(`${sorted.length} photos / A journey through the night sky`, margin, 116);
    ctx.textBaseline = "top";

    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(horizontal ? margin : axisX, horizontal ? axisY : 160);
    ctx.lineTo(horizontal ? logicalWidth - margin : axisX, horizontal ? axisY : footerY - 30);
    ctx.stroke();

    for (const entry of entries) {
      const { item, img, title, notes, x, width, height, imageWidth, imageHeight, side } = entry;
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
        ctx.fillText(item.timestamp.toLocaleDateString(undefined, {
          year: "numeric", month: "short", day: "numeric",
        }), x + 16, textY + 4);
        textY += 32;
      }
      ctx.fillStyle = "#b8c5d9";
      ctx.font = "18px Helvetica, Arial, sans-serif";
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
        ctx.fillText(String(item.timestamp.getFullYear()), markerX + 18, markerY - 32);
      }
    }

    ctx.fillStyle = "#94a3b8";
    ctx.font = "18px Helvetica, Arial, sans-serif";
    ctx.fillText("AstroTimeline / Original-file images / Spacing is not to time scale", margin, footerY);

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

export async function saveTimelineExport(blob: Blob): Promise<boolean> {
  const path = await save({
    defaultPath: "AstroTimeline.png",
    filters: [{ name: "PNG image", extensions: ["png"] }],
  });
  if (!path) return false;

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
  await invoke("write_binary_file", { path, data });
  return true;
}
