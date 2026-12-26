/** Stop waiting on a lane even when its transport keeps running. */
export function settleSearchSource<T>(
  request: Promise<T>,
  fallback: T,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve) => {
    const finish = (value: T) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      resolve(value);
    };
    const cancel = () => finish(fallback);
    const timer = setTimeout(cancel, timeoutMs);
    request.then(finish, cancel);
    if (signal?.aborted) cancel();
    else signal?.addEventListener("abort", cancel, { once: true });
  });
}

// A search can fill several rows in consecutive frames. Leave time for
// those rows to paint before admitting the next partial provider snapshot.
// An empty opening pass must not delay the first usable answer.
export function searchPaintQueue(
  publish: () => boolean,
  clock: Pick<
    Window,
    "requestAnimationFrame" | "cancelAnimationFrame" | "setTimeout" | "clearTimeout" | "performance"
  > = window,
) {
  let frame: number | undefined;
  let timer: number | undefined;
  let next = 0;
  function paint() {
    frame = undefined;
    if (publish()) next = clock.performance.now() + 160;
  }
  function enqueue() {
    timer = undefined;
    frame = clock.requestAnimationFrame(paint);
  }
  function cancel() {
    const pending = frame !== undefined || timer !== undefined;
    if (frame !== undefined) clock.cancelAnimationFrame(frame);
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = frame = undefined;
    return pending;
  }
  return {
    schedule() {
      if (timer !== undefined || frame !== undefined) return;
      const remaining = next - clock.performance.now();
      if (remaining > 0) timer = clock.setTimeout(enqueue, remaining);
      else enqueue();
    },
    cancel,
  };
}
