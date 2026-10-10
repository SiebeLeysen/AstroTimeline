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

  const extension =
    path.toLowerCase().endsWith(".png")
      ? "png"
      : "jpeg";

  return `data:image/${extension};base64,${data}`;
}

export function openImageWindow(path: string, title: string) {
  return invoke("open_image_window", { path, title });
}