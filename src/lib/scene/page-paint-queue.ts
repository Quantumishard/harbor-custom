// Style compilation and glyph rasterization are expensive on TV CPUs.
// Budget a single result across all columns, letting native scrolling and
// the existing artwork loader run ahead of the handoff to GL.
export function pagePaintQueue(
  clock: Pick<
    Window,
    "requestAnimationFrame" | "cancelAnimationFrame" | "setTimeout" | "clearTimeout"
  > &
    Partial<Pick<Window, "requestIdleCallback" | "cancelIdleCallback">> & {
      performance?: Pick<Performance, "now">;
    },
  page?: HTMLElement,
) {
  const pending = new Map<object, () => unknown>();
  const timer = clock.performance ?? performance;
  const shelves = new WeakMap<object, object>();
  const lightweight = new Set<object>();
  let idle: number | undefined;
  let frame: number | undefined;
  let quiet: number | undefined;
  // Sample CSS after the browser lays out any incoming content. Rearm from
  // rAF to avoid running more than one paint per frame on resize loops.
  const layout = page && new ResizeObserver(step);
  function afterLayout() {
    if (layout && page) layout.observe(page);
    else step();
  }
  function schedule() {
    if (!pending.size || frame !== undefined || idle !== undefined) return;
    if (quiet === undefined) frame = clock.requestAnimationFrame(afterLayout);
    else if (lightweight.size && clock.requestIdleCallback && clock.cancelIdleCallback)
      idle = clock.requestIdleCallback(spare);
  }
  function cancelIdle() {
    if (idle !== undefined) clock.cancelIdleCallback?.(idle);
    idle = undefined;
  }
  // Never force an idle task through a timeout during a gesture. Each
  // scroll event gives us another chance if this frame has no headroom.
  function spare(deadline: IdleDeadline) {
    idle = undefined;
    if (deadline.timeRemaining() < 8) return;
    const key = lightweight.values().next().value;
    if (!key) return;
    const paint = pending.get(key);
    lightweight.delete(key);
    pending.delete(key);
    paint?.();
  }
  function resume() {
    cancelIdle();
    quiet = undefined;
    schedule();
  }
  function step() {
    layout?.disconnect();
    frame = undefined;
    // A texture handoff or small atlas cell can share a frame with its
    // neighbors. Full card paints always end the batch.
    let shelf: object | undefined;
    let deadline = 0;
    for (let i = 0; i < 4; i++) {
      const next = pending.entries().next().value;
      if (!next) break;
      const [key, paint] = next;
      const group = shelves.get(key);
      if (i && group !== shelf) break;
      if (!i && group) deadline = timer.now() + 3;
      lightweight.delete(key);
      pending.delete(key);
      if (paint() !== true || !group || quiet !== undefined || timer.now() >= deadline) break;
      shelf = group;
    }

    schedule();
  }
  return {
    // A compositor scroll can continue for several frames between
    // main-thread events. Leave native results and image fetches running.
    moving() {
      layout?.disconnect();
      if (frame !== undefined) clock.cancelAnimationFrame(frame);
      frame = undefined;
      if (quiet !== undefined) clock.clearTimeout(quiet);
      quiet = clock.setTimeout(resume, 240);
      schedule();
    },
    get busy() {
      return quiet !== undefined;
    },
    add(key: object, paint: () => unknown, small = false, shelf?: object) {
      if (shelf) shelves.set(key, shelf);
      else shelves.delete(key);
      if (small) lightweight.add(key);
      else lightweight.delete(key);
      pending.set(key, paint);
      schedule();
    },
    remove(key: object) {
      lightweight.delete(key);
      pending.delete(key);
    },
    close() {
      layout?.disconnect();
      if (frame !== undefined) clock.cancelAnimationFrame(frame);
      if (quiet !== undefined) clock.clearTimeout(quiet);
      cancelIdle();
      lightweight.clear();
      pending.clear();
    },
  };
}
