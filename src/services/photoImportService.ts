import { open } from "@tauri-apps/plugin-dialog";
import { addPhoto } from "./photoService";

export const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "tif", "tiff"];

export const isImagePath = (path: string) =>
  IMAGE_EXTENSIONS.includes(path.split(".").pop()?.toLowerCase() ?? "");

export interface ImportSummary {
  added: number;
  duplicates: number;
  failed: number;
}

// One unreadable file does not stop the rest of the import.
export async function importPaths(paths: string[]): Promise<ImportSummary> {
  let added = 0;
  let duplicates = 0;
  let failed = 0;

  for (const path of paths) {
    try {
      if (await addPhoto(path)) added++;
      else duplicates++;
    } catch (error) {
      console.error("Could not import", path, error);
      failed++;
    }
  }

  return { added, duplicates, failed };
}

export async function importPhotos() {
  const files = await open({
    multiple: true,

    filters: [
      {
        name: "Images",
        extensions: [
          "jpg",
          "jpeg",
          "png",
          "tif",
          "tiff",
        ],
      },
    ],
  });

  if (!files) {
    return null;
  }

  const fileList = Array.isArray(files)
    ? files
    : [files];

  return importPaths(fileList);
}