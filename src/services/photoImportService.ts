import { open } from "@tauri-apps/plugin-dialog";
import { addPhoto } from "./photoService";

export const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "tif", "tiff"];

export const isImagePath = (path: string) =>
  IMAGE_EXTENSIONS.includes(path.split(".").pop()?.toLowerCase() ?? "");

export interface ImportSummary {
  added: number;
  duplicates: number;
}

export async function importPaths(paths: string[]): Promise<ImportSummary> {
  let added = 0;

  for (const path of paths) {
    if (await addPhoto(path)) added++;
  }

  return { added, duplicates: paths.length - added };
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