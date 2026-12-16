import { RefObject, useEffect, useRef } from "react";

// Wheel scrolls the timeline sideways; a pinch, or Shift, Alt or Ctrl with the wheel, zooms
// around the pointer. A native listener, since React's onWheel is passive and cannot preventDefault.
export function useTimelineWheel(
  scrollRef: RefObject<HTMLDivElement | null>,
  onZoom: (factor: number, clientX: number) => void,
  resubscribeKey: unknown,
) {
  const zoom = useRef(onZoom);
  zoom.current = onZoom;

  useEffect(() => {
    const el = scrollRef.current;

    if (!el) return;

    // Ctrl+wheel may arrive without ctrlKey in the webview, so track the key itself.
    let ctrlHeld = false;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Control") ctrlHeld = e.type === "keydown";
    };

    const onBlur = () => {
      ctrlHeld = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();

      if (e.shiftKey || e.altKey || e.ctrlKey || ctrlHeld) {
        const delta = e.deltaY || e.deltaX;

        if (delta === 0) return;

        // Trackpad pinches send small deltas, mouse wheels large ones; both stay gentle.
        const factor = Math.min(1.25, Math.max(0.8, Math.exp(-delta * 0.004)));

        zoom.current(factor, e.clientX);

        return;
      }

      // Unchanged from before: the wheel moves the timeline sideways.
      el.scrollLeft -= e.deltaY || e.deltaX;
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);

    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [scrollRef, resubscribeKey]);
}
