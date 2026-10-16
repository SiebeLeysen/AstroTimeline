export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;

    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);

    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function smoothstep(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));

  return t * t * (3 - 2 * t);
}

function gaussian(rnd: Rng) {
  return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
}

// Classic 2D gradient noise, roughly in -1..1.
function makeNoise(rnd: Rng) {
  const perm = new Uint8Array(512);
  const base = Array.from({ length: 256 }, (_, i) => i);

  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));

    [base[i], base[j]] = [base[j], base[i]];
  }

  for (let i = 0; i < 512; i++) perm[i] = base[i & 255];

  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

  const grad = (h: number, x: number, y: number) => {
    const u = (h & 7) < 4 ? x : y;
    const v = (h & 7) < 4 ? y : x;

    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  };

  return (x: number, y: number) => {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const X = fx & 255;
    const Y = fy & 255;

    x -= fx;
    y -= fy;

    const u = fade(x);
    const v = fade(y);

    const aa = perm[perm[X] + Y];
    const ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y];
    const bb = perm[perm[X + 1] + Y + 1];

    return (
      0.7 *
      lerp(
        lerp(grad(aa, x, y), grad(ba, x - 1, y), u),
        lerp(grad(ab, x, y - 1), grad(bb, x - 1, y - 1), u),
        v
      )
    );
  };
}

function glow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);

  g.addColorStop(0, `rgba(${color},${alpha})`);
  g.addColorStop(1, `rgba(${color},0)`);

  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");

  canvas.width = width;
  canvas.height = height;

  return canvas;
}

export const NEBULA_PALETTES = [
  ["236,72,153", "168,85,247"],
  ["20,184,166", "59,130,246"],
  ["244,63,94", "251,146,60"],
  ["56,189,248", "129,140,248"],
];

// Domain-warped noise gives curling filaments; a noisy mask gives ragged, wispy edges.
export function renderNebula(rnd: Rng, size: number, palette: string[]) {
  const canvas = newCanvas(size, size);
  const ctx = canvas.getContext("2d");

  if (!ctx) return canvas;

  const noise = makeNoise(rnd);

  const fbm = (x: number, y: number, octaves: number) => {
    let sum = 0;
    let amplitude = 0.5;

    for (let i = 0; i < octaves; i++) {
      sum += amplitude * noise(x, y);

      // Rotating each octave hides the grid alignment of the noise.
      const nx = x * 1.85 + y * 0.62 + 17.3;
      const ny = y * 1.85 - x * 0.62 + 4.1;

      x = nx;
      y = ny;
      amplitude *= 0.52;
    }

    return sum;
  };

  const [c1, c2] = palette.map((p) => p.split(",").map(Number));

  const scale = 1.6 + rnd() * 1.4;
  const ox = rnd() * 100;
  const oy = rnd() * 100;
  const warp = 1.6 + rnd() * 1.6;
  const angle = rnd() * Math.PI;
  const stretch = 1 + rnd() * 0.7;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  const image = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 2 - 1;
      const ny = (y / size) * 2 - 1;

      const px = nx * scale + ox;
      const py = ny * scale + oy;

      const qx = fbm(px, py, 4);
      const qy = fbm(px + 5.2, py + 1.3, 4);

      const body = clamp01(fbm(px + warp * qx, py + warp * qy, 4) + 0.5);
      const ridge = clamp01(1 - Math.abs(fbm(px * 1.3 + warp * qy + 9.1, py * 1.3 + warp * qx + 3.7, 3) * 2.4));

      const mx = (nx * cos + ny * sin) / stretch;
      const my = (-nx * sin + ny * cos) * stretch;
      const edge = Math.sqrt(mx * mx + my * my) + 0.4 * qx;
      const mask =
        (1 - smoothstep(0.3, 0.95, edge)) *
        // Keeps the sprite from ending in a straight edge.
        (1 - smoothstep(0.55, 1, Math.sqrt(nx * nx + ny * ny)));

      const density = (0.5 * Math.pow(body, 2.2) + 0.95 * Math.pow(ridge, 4)) * mask;
      const alpha = clamp01(density * 1.15 - 0.1);

      const mix = clamp01(qy + 0.5);
      const hot = Math.pow(alpha, 3) * 0.55;

      const i = (y * size + x) * 4;

      image.data[i] = lerp(c1[0], c2[0], mix) + (255 - lerp(c1[0], c2[0], mix)) * hot;
      image.data[i + 1] = lerp(c1[1], c2[1], mix) + (255 - lerp(c1[1], c2[1], mix)) * hot;
      image.data[i + 2] = lerp(c1[2], c2[2], mix) + (255 - lerp(c1[2], c2[2], mix)) * hot;
      image.data[i + 3] = alpha * 255 * 0.22;
    }
  }

  ctx.putImageData(image, 0, 0);

  return canvas;
}

// Rendered per pixel: a bright bulge, an exponential disc and soft, clumpy arms, with no
// individual dots to give it away. Some galaxies are smooth ellipticals instead.
export function renderGalaxy(rnd: Rng, radius: number) {
  const size = Math.ceil(radius * 2.6);
  const canvas = newCanvas(size, size);
  const ctx = canvas.getContext("2d");

  if (!ctx) return canvas;

  const c = size / 2;
  const noise = makeNoise(rnd);
  const offset = rnd() * 100;

  const elliptical = rnd() < 0.22;
  const arms = 2 + Math.floor(rnd() * 2);
  const winding = 1.6 + rnd() * 1.6;
  const direction = rnd() < 0.5 ? -1 : 1;
  const armStrength = 0.5 + rnd() * 0.4;
  const bulgeSize = elliptical ? 0.34 : 0.13 + rnd() * 0.07;

  const image = ctx.createImageData(size, size);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px - c) / radius;
      const y = (py - c) / radius;
      const r = Math.hypot(x, y);

      if (r > 1.3) continue;

      const theta = Math.atan2(y, x);

      const bulge = Math.exp(-Math.pow(r / bulgeSize, 1.25));
      const disc = elliptical ? 0 : Math.exp(-r * 3.4);

      // Logarithmic spiral, bent by low-frequency noise so no two arms match.
      const bend = noise(r * 2.2 + offset, theta * 0.8) * 1.1;
      const phase = arms * (theta + direction * (winding * Math.log(Math.max(r, 0.03)) + bend));
      const arm = Math.pow(0.5 + 0.5 * Math.cos(phase), 1.8);

      const clump = clamp01(noise(x * 11 + offset, y * 11 - offset) * 0.7 + 0.55);

      const armWeight = elliptical ? 0 : armStrength * arm * smoothstep(0.1, 0.4, r);
      const density = (disc * (0.3 + armWeight) * (0.65 + 0.7 * clump) + bulge * 1.1) *
        (1 - smoothstep(0.8, 1.25, r));

      const alpha = clamp01(density * 0.95);

      if (alpha <= 0.004) continue;

      const outer = smoothstep(0.05, 0.6, r);
      // Young blue stars in the arms, old yellow ones in the bulge.
      let red = lerp(255, 165, outer);
      let green = lerp(228, 195, outer);
      let blue = lerp(190, 255, outer);

      // A few pink star-forming knots on the arms.
      const knot = clump > 0.82 && arm > 0.5 && r > 0.3 ? 0.55 : 0;

      red = lerp(red, 255, knot);
      green = lerp(green, 150, knot);
      blue = lerp(blue, 190, knot);

      const i = (py * size + px) * 4;

      image.data[i] = red;
      image.data[i + 1] = green;
      image.data[i + 2] = blue;
      image.data[i + 3] = alpha * 255;
    }
  }

  ctx.putImageData(image, 0, 0);

  // A few foreground stars scattered over the disc.
  ctx.globalCompositeOperation = "lighter";

  for (let i = 0; i < 28; i++) {
    const x = c + gaussian(rnd) * radius * 0.35;
    const y = c + gaussian(rnd) * radius * 0.35;

    ctx.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.45})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.4 + rnd() * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  glow(ctx, c, c, radius * 0.1, "255,246,230", 0.55);

  return canvas;
}

export function renderSmudge(rnd: Rng, radius: number) {
  const size = Math.ceil(radius * 2.4);
  const canvas = newCanvas(size, size);
  const ctx = canvas.getContext("2d");

  if (ctx) {
    glow(ctx, size / 2, size / 2, radius, "230,210,190", 0.3 + rnd() * 0.2);
  }

  return canvas;
}

export interface SkyObject {
  sprite: HTMLCanvasElement;
  x: number;
  y: number;
  // Drifts along a gently curving path instead of a straight line.
  heading: number;
  speed: number;
  turn: number;
  rotation: number;
  spin: number;
  tilt: number;
  scale: number;
  alpha: number;
  // 0 to 1, so objects fade in once generated.
  fade: number;
}

export function makeSkyObject(
  rnd: Rng,
  sprite: HTMLCanvasElement,
  width: number,
  height: number,
  options: { scale: number; tilt: number; speed: number; spin: number; alpha: number }
): SkyObject {
  return {
    sprite,
    x: rnd() * width,
    y: rnd() * height,
    heading: rnd() * Math.PI * 2,
    speed: options.speed * (0.7 + rnd() * 0.6),
    turn: (rnd() - 0.5) * 0.06,
    rotation: rnd() * Math.PI * 2,
    spin: (rnd() < 0.5 ? -1 : 1) * options.spin * (0.6 + rnd() * 0.8),
    tilt: options.tilt,
    scale: options.scale,
    alpha: options.alpha,
    fade: 0,
  };
}

export function updateSkyObject(o: SkyObject, dt: number, width: number, height: number) {
  o.heading += o.turn * dt;
  o.x += Math.cos(o.heading) * o.speed * dt;
  o.y += Math.sin(o.heading) * o.speed * dt;
  o.rotation += o.spin * dt;
  o.fade = Math.min(1, o.fade + dt / 3);

  const reach = (Math.max(o.sprite.width, o.sprite.height) * o.scale) / 2;

  if (o.x < -reach) o.x = width + reach;
  else if (o.x > width + reach) o.x = -reach;

  if (o.y < -reach) o.y = height + reach;
  else if (o.y > height + reach) o.y = -reach;
}

export function drawSkyObject(ctx: CanvasRenderingContext2D, o: SkyObject) {
  const w = o.sprite.width * o.scale;
  const h = o.sprite.height * o.scale;

  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.rotate(o.rotation);
  ctx.scale(1, o.tilt);
  ctx.globalAlpha = o.alpha * o.fade;
  ctx.drawImage(o.sprite, -w / 2, -h / 2, w, h);
  ctx.restore();
}
