/** Serialize read-modify-write operations per authenticated owner. Only adjacent
 * identical pending operations coalesce. An intervening mutation, particularly
 * a rewind, is an ordering boundary and must never be swallowed by deduplication. */
export function createTrackerWriteQueue() {
  type Entry = { key: string | null; result: Promise<void> };
  const accounts = new WeakMap<object, { tail: Promise<void>; last: Entry | null }>();
  return (owner: object, key: string | null, run: () => Promise<void>): Promise<void> => {
    let queue = accounts.get(owner);
    if (!queue) {
      queue = { tail: Promise.resolve(), last: null };
      accounts.set(owner, queue);
    }
    if (key != null && queue.last?.key === key) return queue.last.result;
    const result = queue.tail.then(run, run);
    const entry: Entry = { key, result };
    const settled = result.finally(() => {
      if (queue.last === entry) queue.last = null;
    });
    entry.result = settled;
    queue.last = entry;
    queue.tail = settled.catch(() => {});
    return settled;
  };
}
