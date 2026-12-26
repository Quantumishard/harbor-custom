import { useEffect, useMemo, useRef, useState } from "react";
import { ContextImageViewer } from "@/components/context-image-viewer";
import { useT } from "@/lib/i18n";
import { socialImage } from "@/lib/social/client";
export function DmImage({
  image,
  visible = true,
}: {
  image: { url: string; width: number; height: number };
  visible?: boolean;
}) {
  const t = useT();
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [viewing, setViewing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = t("Shared image");
  const viewerImage = useMemo(() => (url ? { src: url, label } : null), [url, label]);
  const width = image.width > 0 ? image.width : 300;
  const height = image.height > 0 ? image.height : 300;
  useEffect(() => {
    if (!visible) setViewing(false);
  }, [visible]);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setUrl(undefined);
    setViewing(false);
    setError(false);
    if (image.url.startsWith("blob:")) {
      setUrl(image.url);
      return;
    }
    void socialImage(image.url, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image.url, retry]);
  return (
    <div
      className="mb-1 max-w-full overflow-hidden rounded-xl bg-canvas/30"
      style={{
        width: Math.min(width, 300, (300 * width) / height),
        aspectRatio: `${width} / ${height}`,
      }}
    >
      {url ? (
        <button
          ref={trigger}
          type="button"
          onClick={() => setViewing(true)}
          aria-label={t("Open image")}
          className="block size-full cursor-default focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <img src={url} alt={t("Shared image")} className="size-full object-contain" />
        </button>
      ) : (
        <div role="status" className="grid min-h-24 place-items-center p-4 text-xs text-ink-muted">
          {error ? (
            <button type="button" onClick={() => setRetry((value) => value + 1)}>
              {t("Retry image")}
            </button>
          ) : (
            t("Loading image…")
          )}
        </div>
      )}
      {visible && viewing && viewerImage && (
        <ContextImageViewer
          image={viewerImage}
          onClose={() => setViewing(false)}
          returnFocus={trigger.current}
          showZoomCursor={false}
        />
      )}
    </div>
  );
}
