import type { MusicTrack } from "./types";
import type { MusicPlaybackOrigin } from "./playback-origin";
import type { TransportSnapshot } from "./transport";
export type QueueSnapshot = {
  id: string;
  name: string;
  profile: string;
  savedAt: number;
  queue: MusicTrack[];
  index: number;
  position: number;
  origin: MusicPlaybackOrigin;
  transport: TransportSnapshot;
  manual: string[];
  playlistSeeds?: MusicTrack[];
};
let db: Promise<IDBDatabase> | undefined;
function openDb(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("harbor-music-queue-snapshots", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("queues", { keyPath: ["profile", "id"] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      db = undefined;
      reject(request.error);
    };
    request.onblocked = () => {
      db = undefined;
      reject(Error("Queue snapshot storage is blocked"));
    };
  }));
}
export async function listQueueSnapshots(profile: string): Promise<QueueSnapshot[]> {
  const database = await openDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("queues", "readonly");
    const request = tx
      .objectStore("queues")
      .getAll(IDBKeyRange.bound([profile, ""], [profile, "\uffff"]));
    request.onsuccess = () =>
      resolve(
        (request.result as QueueSnapshot[])
          .filter(
            (v) =>
              v.profile === profile &&
              Array.isArray(v.queue) &&
              v.queue[v.index] &&
              v.transport?.order &&
              v.transport?.modes &&
              Array.isArray(v.manual),
          )
          .sort((a, b) => b.savedAt - a.savedAt),
      );
    request.onerror = () => reject(request.error);
  });
}
async function change(run: (store: IDBObjectStore) => void): Promise<void> {
  const database = await openDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction("queues", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error("Queue snapshot could not be saved"));
    tx.onerror = () => reject(tx.error);
    run(tx.objectStore("queues"));
  });
}
export function putQueueSnapshot(snapshot: QueueSnapshot): Promise<void> {
  return change((store) => {
    store.put(snapshot);
  });
}
export function deleteQueueSnapshot(profile: string, id: string): Promise<void> {
  return change((store) => {
    store.delete([profile, id]);
  });
}
