import { invoke }
from "@tauri-apps/api/core";

export async function loadImage(
  path: string
): Promise<string> {

  const data =
    await invoke<string>(
      "load_image",
      { path }
    );

  // The backend sends TIFFs as PNG, since not every web view can show a TIFF.
  const extension = /\.(png|tiff?)$/i.test(path) ? "png" : "jpeg";

  return `data:image/${extension};base64,${data}`;
}

const thumbnailCache = new Map<string, Promise<string>>();

// Small cached JPEG, far cheaper than loading the full image.
export function loadThumbnail(path: string, size = 480): Promise<string> {
  const key = `${size}:${path}`;
  let pending = thumbnailCache.get(key);

  if (!pending) {
    pending = invoke<string>("load_thumbnail", { path, size })
      .then((data) => `data:image/jpeg;base64,${data}`)
      .catch((e) => {
        thumbnailCache.delete(key);

        throw e;
      });

    thumbnailCache.set(key, pending);
  }

  return pending;
}

// Loads a few at a time so the interface stays responsive.
export async function loadThumbnails(
  items: { id: string; file_path: string }[],
  onEach: (id: string, image: string) => void,
  isCancelled: () => boolean = () => false,
  concurrency = 4
) {
  let next = 0;

  async function worker() {
    while (next < items.length && !isCancelled()) {
      const item = items[next++];

      try {
        onEach(item.id, await loadThumbnail(item.file_path));
      } catch (e) {
        console.error("Failed to load thumbnail:", item.file_path, e);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));
}

export function openImageWindow(path: string, title: string) {
  return invoke("open_image_window", { path, title });
}