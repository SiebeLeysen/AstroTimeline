import { Dispatch, SetStateAction, useEffect, useState } from "react";

const PREFIX = "persist:";

// Written directly so another page can pre-set what a page will show when it opens.
export function setPersisted(key: string, value: unknown) {
  localStorage.setItem(PREFIX + key, JSON.stringify(value));
}

// State that survives leaving the page and restarting the app.
export function usePersisted<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(PREFIX + key);

      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    setPersisted(key, value);
  }, [key, value]);

  return [value, setValue];
}
