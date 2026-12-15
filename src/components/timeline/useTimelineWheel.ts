import { Dispatch, RefObject, SetStateAction, useEffect } from "react";

import { BASE_WIDTH } from "./timelineScale";

// Wheel scrolls the timeline sideways; Shift, Alt or Ctrl with the wheel zooms.
// A native listener, since React's onWheel is passive and cannot preventDefault.
export function useTimelineWheel(
  scrollRef: RefObject<HTMLDivElement | null>,
  setZoom: Dispatch<SetStateAction<number>>,
  resubscribeKey: unknown,
) {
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
      // Expanded photo bundles must scroll too, so every image remains selectable.
      const card = (e.target as HTMLElement).closest?.(".details-card, .bundle-rows-expanded") as HTMLElement | null;

      if (card && card.scrollHeight > card.clientHeight) {
        // Scrolled by hand: the browser blocks native scrolling once a gesture began on the timeline.
        e.preventDefault();
        card.scrollTop += e.deltaY;

        return;
      }

      e.preventDefault();

      const delta = e.deltaY || e.deltaX;

      if (delta === 0) return;

      if (e.shiftKey || e.altKey || e.ctrlKey || ctrlHeld) {
        setZoom((z) =>
          delta < 0
            ? Math.min(z * 1.1, 10)
            : Math.max(z / 1.1, Math.max(el.clientWidth, 600) / BASE_WIDTH)
        );

        return;
      }

      el.scrollLeft -= delta;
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
  }, [scrollRef, setZoom, resubscribeKey]);
}
