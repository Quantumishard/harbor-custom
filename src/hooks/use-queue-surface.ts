import { useView } from "@/lib/view";

export function useQueueSurface(): boolean {
  const { topKind, meta, metaLiveContext } = useView();

  switch (topKind) {
    case "home":
    case "movies":
    case "shows":
    case "anime":
    case "discover":
    case "catalogs":
      return true;

    case "meta":
      return (
        !metaLiveContext &&
        (meta?.type === "movie" || meta?.type === "series" || meta?.type === "anime")
      );

    case "episode-detail":
      return true;

    default:
      return false;
  }
}

const ALSO_QUEUES = new Set([
  "library",
  "queue",
  "calendar",
  "service",
  "person",
  "list",
  "collection",
  "collections",
  "collections-hub",
  "filter",
  "grid",
  "brands",
  "folder-hub",
  "addon-collection",
  "award",
]);

/** Pages where a title can be added to the queue. Not all of them have the queue button. */
export function useCanQueueHere(): boolean {
  const { topKind } = useView();
  return useQueueSurface() || ALSO_QUEUES.has(topKind);
}
