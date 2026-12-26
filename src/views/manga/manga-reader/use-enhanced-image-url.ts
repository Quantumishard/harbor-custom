import { useEffect, useState } from "react";
import { croppedPageBlob, type BorderCrop } from "@/lib/manga/border-crop";

// Present SDR PNGs through the same image path as the original page on HDR
// displays. Only crop the display copy, never the cached model output.
export function useEnhancedImageUrl({ blob, crop }: { blob: Blob | null; crop?: BorderCrop }) {
  const [image, setImage] = useState<{ blob: Blob; crop?: BorderCrop; url: string } | null>(null);
  useEffect(() => {
    if (!blob) {
      setImage(null);
      return;
    }
    let disposed = false;
    let url: string | undefined;
    const publish = (page: Blob) => {
      if (disposed) return;
      url = URL.createObjectURL(page);
      setImage({ blob, crop, url });
    };
    if (crop) {
      // Keep the cropped canvas if encoding a full-resolution PNG fails.
      void croppedPageBlob(blob, crop).then(publish, () => {});
    } else publish(blob);
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [blob, crop]);
  return image && image.blob === blob && image.crop === crop ? image.url : null;
}
