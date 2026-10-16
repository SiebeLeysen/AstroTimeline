import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

export interface CardData {
  title: string;
  subtitle?: string;
  imageUrl?: string;
  stats: { label: string; value: string }[];
}

const W = 1200;
const H = 630;

function loadImg(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();

    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Fixed seed so the same card always gets the same background stars.
function stars(ctx: CanvasRenderingContext2D) {
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  for (let i = 0; i < 140; i++) {
    ctx.globalAlpha = 0.2 + rand() * 0.6;
    ctx.fillStyle = "#fff";
    ctx.fillRect(rand() * W, rand() * H, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }

  ctx.globalAlpha = 1;
}

export async function renderCard(data: CardData) {
  const canvas = document.createElement("canvas");

  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext("2d")!;
  const bg = ctx.createLinearGradient(0, 0, W, H);

  bg.addColorStop(0, "#070b18");
  bg.addColorStop(1, "#12204a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  stars(ctx);

  const panel = { x: 40, y: 40, w: 520, h: 550 };

  if (data.imageUrl) {
    const img = await loadImg(data.imageUrl);
    const scale = Math.max(panel.w / img.width, panel.h / img.height);
    const sw = panel.w / scale;
    const sh = panel.h / scale;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(panel.x, panel.y, panel.w, panel.h, 24);
    ctx.clip();
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, panel.x, panel.y, panel.w, panel.h);
    ctx.restore();
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.beginPath();
    ctx.roundRect(panel.x, panel.y, panel.w, panel.h, 24);
    ctx.fill();
  }

  const left = 610;

  ctx.fillStyle = "#fff";
  ctx.font = "600 64px -apple-system, Helvetica, Arial, sans-serif";
  ctx.fillText(data.title.length > 18 ? `${data.title.slice(0, 17)}...` : data.title, left, 130);

  if (data.subtitle) {
    ctx.fillStyle = "#93c5fd";
    ctx.font = "400 30px -apple-system, Helvetica, Arial, sans-serif";
    ctx.fillText(data.subtitle.length > 34 ? `${data.subtitle.slice(0, 33)}...` : data.subtitle, left, 180);
  }

  data.stats.slice(0, 6).forEach((s, i) => {
    const x = left + (i % 2) * 280;
    const y = 270 + Math.floor(i / 2) * 120;

    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = "400 22px -apple-system, Helvetica, Arial, sans-serif";
    ctx.fillText(s.label.toUpperCase(), x, y);

    ctx.fillStyle = "#fff";
    ctx.font = "600 40px -apple-system, Helvetica, Arial, sans-serif";
    ctx.fillText(s.value.length > 12 ? `${s.value.slice(0, 11)}...` : s.value, x, y + 48);
  });

  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.font = "400 22px -apple-system, Helvetica, Arial, sans-serif";
  ctx.fillText("AstroTimeline", left, 585);

  return canvas.toDataURL("image/png").split(",")[1];
}

export async function exportCard(data: CardData) {
  const dest = await save({
    defaultPath: `${data.title.replace(/[^\w-]+/g, "_")}-card.png`,
    filters: [{ name: "PNG image", extensions: ["png"] }],
  });

  if (!dest) return false;

  await invoke("write_binary_file", { path: dest, data: await renderCard(data) });

  return true;
}
