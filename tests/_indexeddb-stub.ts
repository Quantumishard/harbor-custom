type Handler = (() => void) | null;

class FakeRequest<T> {
  result: T | undefined;
  error: unknown = null;
  onsuccess: Handler = null;
  onerror: Handler = null;

  succeed(result: T): void {
    this.result = result;
    queueMicrotask(() => this.onsuccess?.());
  }
}

class FakeObjectStore {
  data: Map<string, unknown>;

  constructor(data: Map<string, unknown>) {
    this.data = data;
  }

  get(key: string): FakeRequest<unknown> {
    const req = new FakeRequest<unknown>();
    req.succeed(this.data.get(key));
    return req;
  }

  getAll(): FakeRequest<unknown[]> {
    const req = new FakeRequest<unknown[]>();
    req.succeed([...this.data.values()]);
    return req;
  }

  /** An index is named after the field it reads here. */
  index(field: string) {
    return {
      getAll: (wanted: unknown): FakeRequest<unknown[]> => {
        const req = new FakeRequest<unknown[]>();
        const rows = [...this.data.values()] as Record<string, unknown>[];
        req.succeed(rows.filter((row) => row[field] === wanted));
        return req;
      },
    };
  }

  openCursor() {
    const rows = [...this.data];
    type Cursor = { key: string; value: unknown; continue: () => void };
    const req = new FakeRequest<Cursor | null>();
    const next = () => {
      const row = rows.shift();
      req.succeed(row ? { key: row[0], value: row[1], continue: next } : null);
    };
    next();
    return req;
  }

  /** A store that takes its key out of the value has every value once. */
  put(value: unknown, key = JSON.stringify(value)): FakeRequest<string> {
    const req = new FakeRequest<string>();
    // As a browser does it: a function anywhere in the value is refused.
    this.data.set(key, structuredClone(value));
    req.succeed(key);
    return req;
  }

  delete(key: string): FakeRequest<undefined> {
    const req = new FakeRequest<undefined>();
    this.data.delete(key);
    req.succeed(undefined);
    return req;
  }
}

class FakeTransaction {
  stores: Map<string, Map<string, unknown>>;
  onerror: Handler = null;
  onabort: Handler = null;
  oncomplete: Handler = null;

  constructor(stores: Map<string, Map<string, unknown>>) {
    this.stores = stores;
    queueMicrotask(() => this.oncomplete?.());
  }

  objectStore(name: string): FakeObjectStore {
    let store = this.stores.get(name);
    if (!store) {
      store = new Map();
      this.stores.set(name, store);
    }
    return new FakeObjectStore(store);
  }
}

class FakeDatabase {
  stores = new Map<string, Map<string, unknown>>();
  objectStoreNames = { contains: (name: string) => this.stores.has(name) };

  createObjectStore(name: string) {
    this.stores.set(name, new Map());
    return { createIndex() {} };
  }

  close(): void {}

  transaction(_storeNames: string | string[], _mode: string): FakeTransaction {
    return new FakeTransaction(this.stores);
  }
}

class FakeOpenRequest {
  result: FakeDatabase | undefined;
  onupgradeneeded: Handler = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
  onblocked: Handler = null;
}

let sharedDb: FakeDatabase | null = null;

function open(_name: string, _version: number): FakeOpenRequest {
  const req = new FakeOpenRequest();
  queueMicrotask(() => {
    const isNew = !sharedDb;
    sharedDb ??= new FakeDatabase();
    req.result = sharedDb;
    if (isNew) req.onupgradeneeded?.();
    req.onsuccess?.();
  });
  return req;
}

(globalThis as { indexedDB?: unknown }).indexedDB ??= { open };

export {};
