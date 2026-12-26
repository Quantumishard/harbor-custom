/** Short-lived, profile-scoped descriptors for chapters whose first image
 * has already been warmed. Expired signed URLs are never retained indefinitely. */
export class PreparedChapters<T> {
  private entries = new Map<string, { value: T; expiresAt: number }>();
  private readonly ttlMs: number;
  private readonly capacity: number;
  private readonly now: () => number;
  constructor(ttlMs = 90_000, capacity = 4, now = Date.now) {
    this.ttlMs = ttlMs;
    this.capacity = capacity;
    this.now = now;
  }

  put(key: string, value: T) {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  take(key: string): T | undefined {
    const entry = this.entries.get(key);
    this.entries.delete(key);
    return entry && entry.expiresAt > this.now() ? entry.value : undefined;
  }

  discard(key: string) {
    this.entries.delete(key);
  }
}
