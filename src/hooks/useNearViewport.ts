import { useEffect, useRef, useState } from "react";

export function useNearViewport(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(!enabled);

  useEffect(() => {
    if (!enabled) {
      setNear(true);
      return;
    }
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      const current = entries.find((entry) => entry.target === element);
      if (current) setNear(current.isIntersecting);
    }, { rootMargin: "400px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled]);

  return { ref, near };
}
