import { open } from "@tauri-apps/plugin-dialog";
import { addPhoto } from "./photoService";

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
    return;
  }

  const fileList = Array.isArray(files)
    ? files
    : [files];

  for (const file of fileList) {
    await addPhoto(file);
  }

  return fileList.length;
}