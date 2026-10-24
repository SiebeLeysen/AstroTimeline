import { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent, useCallback, useEffect, useRef, useState } from "react";

const MIN = 0.05;
const MAX = 16;

// Smooth wheel zoom towards the cursor and drag-to-pan, applied as a CSS transform.
export function usePanZoom(natural: { w: number; h: number } | null) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // null fits the window; otherwise a multiple of the real pixel size.
  const [zoom, setZoom] = useState<number | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const moved = useRef(false);

  useEffect(() => {
    const el = stageRef.current;

    if (!el) return;

    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const observer = new ResizeObserver(update);

    update();
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  const fit = natural && size.w ? Math.min((size.w - 48) / natural.w, (size.h - 48) / natural.h, 1) : 1;
  const scale = zoom ?? fit;

  const reset = useCallback(() => {
    setZoom(null);
    setOffset({ x: 0, y: 0 });
  }, []);

  const actualSize = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  // Keeps the point under (cx, cy), measured from the stage centre, fixed while scaling.
  function zoomAt(factor: number, cx = 0, cy = 0) {
    const next = Math.min(Math.max(scale * factor, MIN), MAX);
    const ratio = next / scale;

    setZoom(next);
    setOffset((o) => ({ x: cx - (cx - o.x) * ratio, y: cy - (cy - o.y) * ratio }));
  }

  function onWheel(e: ReactWheelEvent) {
    if (e.deltaY === 0) return;

    const rect = e.currentTarget.getBoundingClientRect();

    zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
  }

  function onPointerDown(e: ReactPointerEvent) {
    if (e.button !== 0 || !natural) return;

    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    moved.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: ReactPointerEvent) {
    const d = drag.current;

    if (!d) return;

    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;

    if (!moved.current && Math.hypot(dx, dy) < 4) return;

    moved.current = true;
    setDragging(true);
    setOffset({ x: d.ox + dx, y: d.oy + dy });
  }

  function onPointerUp() {
    drag.current = null;
    setDragging(false);
  }

  return {
    stageRef,
    zoom,
    scale,
    offset,
    dragging,
    moved,
    reset,
    actualSize,
    zoomAt,
    stageProps: { onWheel, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
    imageStyle: natural
      ? {
          width: natural.w,
          height: natural.h,
          transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          transition: dragging ? "none" : "transform 0.12s ease-out",
        }
      : undefined,
  };
}
