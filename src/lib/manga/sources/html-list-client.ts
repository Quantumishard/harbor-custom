import type { ListRequest, ListResult } from "./html-list";

// A full XML/HTML tree on the webOS UI thread can interrupt typing for
// multiple frames. Keep the source headers and networking in the app.
let idle: Worker | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
export async function parseHtmlListOffThread(
  html: string,
  list: ListRequest["list"],
): Promise<ListResult | null> {
  if (!import.meta.env.HARBOR_TV || typeof Worker === "undefined") return null;
  try {
    const { default: ListWorker } = await import("./html-list.worker?worker&inline");
    const worker = idle ?? new ListWorker();
    idle = undefined;
    clearTimeout(expiry);
    return await new Promise((resolve) => {
      const timeout = setTimeout(() => finish(null), 5000);
      function finish(value: ListResult | null) {
        clearTimeout(timeout);
        worker.onerror = worker.onmessage = worker.onmessageerror = null;
        if (value && !idle) {
          idle = worker;
          expiry = setTimeout(() => {
            idle?.terminate();
            idle = undefined;
          }, 15000);
        } else worker.terminate();
        resolve(value);
      }
      worker.onmessage = (event: MessageEvent<ListResult | null>) => finish(event.data);
      worker.onerror = worker.onmessageerror = () => finish(null);
      worker.postMessage({ html, list });
    });
  } catch {
    return null;
  }
}
