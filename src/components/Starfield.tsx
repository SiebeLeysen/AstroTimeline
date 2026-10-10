import { useEffect, useRef } from "react";

import {
  drawSkyObject,
  makeSkyObject,
  mulberry32,
  NEBULA_PALETTES,
  renderGalaxy,
  renderNebula,
  renderSmudge,
  SkyObject,
  updateSkyObject,
} from "./skyObjects";

interface Star {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  drift: number;
  twinkleSpeed: number;
  phase: number;
  color: string;
  glow: boolean;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

const COLORS = ["255,255,255", "190,210,255", "255,236,200", "165,185,255"];

export default function Starfield() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");

    if (!canvas || !ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let stars: Star[] = [];
    let objects: SkyObject[] = [];
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let meteors: Meteor[] = [];
    let nextMeteor = performance.now() + 6000;
    let frame = 0;
    let last = performance.now();

    function build() {
      // Density follows the screen area; depth gives small dim stars and a few bright ones.
      const count = Math.round((width * height) / 3200);

      stars = Array.from({ length: count }, () => {
        const depth = Math.random();
        const bright = Math.random() < 0.025;

        return {
          x: Math.random() * width,
          y: Math.random() * height,
          radius: bright ? 1.4 + Math.random() * 0.8 : 0.3 + depth * 0.9,
          alpha: bright ? 0.9 : 0.25 + depth * 0.55,
          // Nearer (larger) stars drift a little faster.
          drift: 1.5 + depth * 5,
          twinkleSpeed: 0.6 + Math.random() * 1.8,
          phase: Math.random() * Math.PI * 2,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          glow: bright,
        };
      });
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      width = window.innerWidth;
      height = window.innerHeight;

      canvas!.width = width * dpr;
      canvas!.height = height * dpr;

      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

      build();
    }

    // A new random sky every launch, generated one object at a time to keep startup smooth.
    function buildSky() {
      const rnd = mulberry32(Math.floor(Math.random() * 2147483647));
      const unit = Math.max(Math.min(width, height) / 900, 0.7);

      const steps: (() => void)[] = [];

      // const palettes = [...NEBULA_PALETTES].sort(() => rnd() - 0.5).slice(0, 3);

      // for (const palette of palettes) {
      //   steps.push(() =>
      //     objects.push(
      //       makeSkyObject(rnd, renderNebula(rnd, 200, palette), width, height, {
      //         scale: (2.2 + rnd() * 1.2) * unit,
      //         tilt: 1,
      //         speed: 5,
      //         spin: 0.004,
      //         alpha: 0.85,
      //       })
      //     )
      //   );
      // }

      const galaxyCount = 2 + Math.floor(rnd() * 4);

      for (let i = 0; i < galaxyCount; i++) {
        steps.push(() =>
          objects.push(
            makeSkyObject(rnd, renderGalaxy(rnd, (20 + rnd() * 40) * unit), width, height, {
              scale: 0.3 + rnd() * 0.4,
              tilt: 0.2 + rnd() * 0.8,
              speed: 1.0 + rnd() * 2,
              spin: 0.004 + rnd() * 0.01,
              alpha: 0.2 + rnd() * 0.4,
            })
          )
        );
      }

      const smudgeCount = 4 + Math.floor(rnd() * 9);

      for (let i = 0; i < smudgeCount; i++) {
        steps.push(() =>
          objects.push(
            makeSkyObject(rnd, renderSmudge(rnd, (5 + rnd() * 14) * unit), width, height, {
              scale: 1,
              tilt: 0.3 + rnd() * 0.5,
              speed: 1 + rnd() * 3,
              spin: 0.004 + rnd() * 0.016,
              alpha: 0.5 + rnd() * 0.5,
            })
          )
        );
      }

      steps.forEach((step, i) => {
        timers.push(
          setTimeout(() => {
            if (!cancelled) step();
          }, i * 40)
        );
      });
    }

    function draw(now: number) {
      const dt = Math.min((now - last) / 1000, 0.1);

      last = now;

      ctx!.clearRect(0, 0, width, height);

      const t = now / 1000;

      if (objects.length > 0) {
        ctx!.globalCompositeOperation = "lighter";

        for (const o of objects) {
          if (!reduceMotion) updateSkyObject(o, dt, width, height);
          else o.fade = 1;

          drawSkyObject(ctx!, o);
        }

        ctx!.globalCompositeOperation = "source-over";
      }

      for (const s of stars) {
        if (!reduceMotion) {
          s.x -= s.drift * dt;

          if (s.x < -4) s.x = width + 4;
        }

        const twinkle = reduceMotion ? 1 : 0.7 + 0.3 * Math.sin(t * s.twinkleSpeed + s.phase);
        const alpha = s.alpha * twinkle;

        if (s.glow) {
          const glow = ctx!.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.radius * 7);

          glow.addColorStop(0, `rgba(${s.color},${alpha * 0.55})`);
          glow.addColorStop(1, `rgba(${s.color},0)`);

          ctx!.fillStyle = glow;
          ctx!.beginPath();
          ctx!.arc(s.x, s.y, s.radius * 7, 0, Math.PI * 2);
          ctx!.fill();
        }

        ctx!.fillStyle = `rgba(${s.color},${alpha})`;
        ctx!.beginPath();
        ctx!.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx!.fill();
      }

      if (!reduceMotion) {
        if (now > nextMeteor) {
          meteors.push({
            x: Math.random() * width * 0.8 + width * 0.2,
            y: Math.random() * height * 0.4,
            vx: -(500 + Math.random() * 300),
            vy: 250 + Math.random() * 150,
            life: 1,
          });

          nextMeteor = now + 9000 + Math.random() * 14000;
        }

        meteors = meteors.filter((m) => m.life > 0);

        for (const m of meteors) {
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          m.life -= dt * 1.4;

          const tail = ctx!.createLinearGradient(m.x, m.y, m.x - m.vx * 0.12, m.y - m.vy * 0.12);

          tail.addColorStop(0, `rgba(255,255,255,${Math.max(m.life, 0)})`);
          tail.addColorStop(1, "rgba(255,255,255,0)");

          ctx!.strokeStyle = tail;
          ctx!.lineWidth = 1.5;
          ctx!.beginPath();
          ctx!.moveTo(m.x, m.y);
          ctx!.lineTo(m.x - m.vx * 0.12, m.y - m.vy * 0.12);
          ctx!.stroke();
        }
      }

      frame = requestAnimationFrame(draw);
    }

    resize();
    buildSky();
    frame = requestAnimationFrame(draw);

    window.addEventListener("resize", resize);

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="starfield">
      <canvas ref={canvasRef} />
    </div>
  );
}