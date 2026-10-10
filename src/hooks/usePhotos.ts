import { useEffect, useState } from "react";

import { getPhotos } from "../services/photoService";
import { Photo } from "../types/photo";

export function usePhotos() {
  const [photos, setPhotos] = useState<
    Photo[]
  >([]);

  async function refresh() {
    const data = await getPhotos();

    setPhotos(data);
  }

  useEffect(() => {
    refresh();
  }, []);

  return {
    photos,
    refresh,
  };
}