import { listen } from "@tauri-apps/api/event";

// Ids sent by the native menu bar (src-tauri/src/app_menu.rs).
export type MenuCommand = `page:${string}` | "search" | "report";

// Calls back for each menu command; returns a function that stops listening.
export function onMenuCommand(callback: (command: MenuCommand) => void): () => void {
  let stop: (() => void) | undefined;
  let stopped = false;

  listen<MenuCommand>("menu", (event) => callback(event.payload))
    .then((unlisten) => {
      if (stopped) unlisten();
      else stop = unlisten;
    })
    // Outside Tauri (tests, plain browser) there is no menu bar.
    .catch(() => undefined);

  return () => {
    stopped = true;
    stop?.();
  };
}
