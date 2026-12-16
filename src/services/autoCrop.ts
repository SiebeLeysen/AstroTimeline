// Finds the bright, extended part of an astrophoto so small previews can show the target
// instead of a field of stars. Only the preview is cropped: the stored image never changes.

// A square crop: its centre as fractions of the image's width and height, and its side as a
// fraction of the image's shorter side.
export interface Crop {
  cx: number;
  cy: number;
  side: number;
}

export const FULL_FRAME: Crop = { cx: 0.5, cy: 0.5, side: 1 };

// The analysis size: big enough to find a galaxy, small enough to be instant.
const ANALYSIS_SIZE = 72;

// Stars are one or two pixels at the analysis size, so a 3×3 median removes them and keeps
// nebulae and galaxies.
function median3x3(src: Float32Array, w: number, h: number) {
  const out = new Float32Array(src.length);
  const v = new Float32Array(9);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));

        for (let dx = -1; dx <= 1; dx++) {
          const value = src[yy * w + Math.min(w - 1, Math.max(0, x + dx))];
          let i = n++;

          // Insertion sort: nine values.
          while (i > 0 && v[i - 1] > value) {
            v[i] = v[i - 1];
            i--;
          }

          v[i] = value;
        }
      }

      out[y * w + x] = v[4];
    }
  }

  return out;
}

function quantile(sorted: Float32Array, q: number) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
}

// Where a weighted mass reaches the fraction q along one axis.
function massQuantile(profile: Float64Array, total: number, q: number) {
  let sum = 0;

  for (let i = 0; i < profile.length; i++) {
    sum += profile[i];
    if (sum >= q * total) return i;
  }

  return profile.length - 1;
}

// Brightness values 0–1, row by row. Returns null when the frame is already a good preview:
// nothing stands out, or the target fills most of it.
export function findSubject(lum: Float32Array, w: number, h: number): Crop | null {
  if (w < 8 || h < 8 || lum.length !== w * h) return null;

  const smooth = median3x3(lum, w, h);
  const sorted = Float32Array.from(smooth).sort();
  const background = quantile(sorted, 0.2);
  const peak = quantile(sorted, 0.995);

  if (peak - background < 0.04) return null;

  const threshold = background + 0.3 * (peak - background);
  const columns = new Float64Array(w);
  const rows = new Float64Array(h);
  let total = 0;
  let count = 0;
  let sumX = 0;
  let sumY = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const weight = smooth[y * w + x] - threshold;

      if (weight <= 0) continue;

      columns[x] += weight;
      rows[y] += weight;
      total += weight;
      sumX += weight * x;
      sumY += weight * y;
      count++;
    }
  }

  const fraction = count / (w * h);

  if (total === 0 || fraction < 0.002 || fraction > 0.45) return null;

  const boxW = massQuantile(columns, total, 0.97) - massQuantile(columns, total, 0.03) + 1;
  const boxH = massQuantile(rows, total, 0.97) - massQuantile(rows, total, 0.03) + 1;
  const shorter = Math.min(w, h);
  const side = Math.min(1, Math.max(0.35, (Math.max(boxW, boxH) * 1.5) / shorter));

  // Barely tighter than the whole frame is not worth it.
  if (side >= 0.85) return null;

  return clampCrop({ cx: (sumX / total + 0.5) / w, cy: (sumY / total + 0.5) / h, side }, w / h);
}

// Keeps the crop square inside the image.
export function clampCrop(crop: Crop, aspect: number): Crop {
  const halfX = (crop.side / 2) * (aspect >= 1 ? 1 / aspect : 1);
  const halfY = (crop.side / 2) * (aspect >= 1 ? 1 : aspect);

  return {
    side: crop.side,
    cx: Math.min(1 - halfX, Math.max(halfX, crop.cx)),
    cy: Math.min(1 - halfY, Math.max(halfY, crop.cy)),
  };
}

// Size and offset of an image inside a square box, in percent of the box, so the crop fills it.
export function cropBox(crop: Crop | null | undefined, aspect: number | undefined) {
  const a = aspect && aspect > 0 ? aspect : 1;
  const c = clampCrop(crop ?? FULL_FRAME, a);
  // Image size in units of the crop's side.
  const width = (a >= 1 ? a : 1) / c.side;
  const height = (a >= 1 ? 1 : 1 / a) / c.side;

  return {
    width: width * 100,
    height: height * 100,
    left: (0.5 - c.cx * width) * 100,
    top: (0.5 - c.cy * height) * 100,
  };
}

// Reads a decoded preview through a small canvas. Null when the browser refuses or nothing is found.
export function measureCrop(image: HTMLImageElement): Crop | null {
  try {
    const scale = ANALYSIS_SIZE / Math.max(image.naturalWidth, image.naturalHeight);
    const w = Math.max(1, Math.round(image.naturalWidth * Math.min(1, scale)));
    const h = Math.max(1, Math.round(image.naturalHeight * Math.min(1, scale)));
    const canvas = document.createElement("canvas");

    canvas.width = w;
    canvas.height = h;

    const context = canvas.getContext("2d", { willReadFrequently: true });

    if (!context) return null;

    context.drawImage(image, 0, 0, w, h);

    const { data } = context.getImageData(0, 0, w, h);
    const lum = new Float32Array(w * h);

    for (let i = 0; i < lum.length; i++) {
      lum[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
    }

    return findSubject(lum, w, h);
  } catch (error) {
    console.warn("Could not analyse a preview for cropping:", error);

    return null;
  }
}
