import assert from "node:assert/strict";
import test from "node:test";
import { MusicQueueOrder, queueTrackKey } from "../src/lib/music/queue-order";
import {
  captureMusicTransport,
  restoreMusicTransport,
  musicUpcoming,
  musicAdvance,
  toggleMusicShuffle,
  cycleMusicRepeat,
  getMusicTransport,
  setMusicPriorityNext,
  resetMusicOrder,
  musicLeaveTrack,
  musicPrevious,
} from "../src/lib/music/transport";
import {
  markManuallyQueued,
  snapshotManualQueue,
  restoreManualQueue,
  queueInsertIndex,
} from "../src/lib/music/queue-insert";
import type { MusicTrack } from "../src/lib/music/types";
const song = (id: string): MusicTrack => ({
  id,
  title: id,
  artist: "Artist",
  connectorId: "local",
  artwork: "",
  durationSeconds: 180,
  durationLabel: "3:00",
});
test("saved shuffle preserves exact upcoming order, history, visited and forward after restart", () => {
  const queue = ["a", "b", "c", "d", "e"].map(song),
    order = new MusicQueueOrder(),
    mode = { shuffle: true, repeat: "off" as const };
  const second = order.next(queue, 0, mode, true, null, () => 0.7)!;
  let at = queue.indexOf(second);
  const third = order.next(queue, at, mode, true)!;
  at = queue.indexOf(third);
  const prev = order.previous(queue, at, true)!;
  at = queue.indexOf(prev);
  const saved = structuredClone(order.snapshot(queue, at, true));
  const expected = order.upcoming(queue, at, mode, 10);
  const restored = new MusicQueueOrder();
  restored.restore(saved, queue);
  assert.deepEqual(restored.upcoming(queue, at, mode, 10), expected);
  assert.deepEqual(restored.next(queue, at, mode, true), order.next(queue, at, mode, true));
});
test("transport snapshot preserves repeat, shuffle, play next and manually queued block", () => {
  const queue = ["a", "b", "c", "d"].map(song);
  resetMusicOrder();
  if (!getMusicTransport().shuffle) toggleMusicShuffle();
  while (getMusicTransport().repeat !== "all") cycleMusicRepeat();
  setMusicPriorityNext(queue[2]);
  restoreManualQueue([], queue);
  markManuallyQueued(queue[1]);
  const manual = snapshotManualQueue();
  const next = musicUpcoming(queue, 0, 4);
  const saved = captureMusicTransport(queue, 0);
  resetMusicOrder();
  toggleMusicShuffle();
  cycleMusicRepeat();
  restoreManualQueue([], queue);
  restoreMusicTransport(saved, queue);
  restoreManualQueue(manual, queue);
  assert.deepEqual(getMusicTransport(), saved.modes);
  assert.deepEqual(musicUpcoming(queue, 0, 4), next);
  assert.equal(queueInsertIndex(queue, 0), 2);
  assert.equal(queueTrackKey(musicAdvance(queue, 0, true)!), queueTrackKey(queue[2]));
});

test("leaving a song through the transport marks it heard and keeps it in Previous", () => {
  const queue = ["a", "b", "c", "d"].map(song);
  resetMusicOrder();
  if (!getMusicTransport().shuffle) toggleMusicShuffle();
  while (getMusicTransport().repeat !== "off") cycleMusicRepeat();
  const [first, second, last] = musicUpcoming(queue, 0, 3);
  musicLeaveTrack(queue, 0);
  const index = queue.indexOf(last);
  // The jump left "a", so only the two songs it skipped come back.
  assert.deepEqual(musicUpcoming(queue, index, 3), [first, second]);
  assert.equal(musicPrevious(queue, index), queue[0]);
});

test("a restored repeat-all preview uses the pending shuffle without dealing again", () => {
  const queue = ["a", "b", "c", "d"].map(song);
  const order = new MusicQueueOrder();
  const mode = { shuffle: true, repeat: "all" as const };
  const last = order.upcoming(queue, 0, mode, 3)[2];
  const index = queue.indexOf(last);
  const preview = order.upcoming(queue, index, mode, 3);
  const saved = structuredClone(order.snapshot(queue, index, true));
  const restored = new MusicQueueOrder();
  restored.restore(saved, queue);
  const noDeal = () => assert.fail("already previewed");
  assert.deepEqual(restored.upcoming(queue, index, mode, 3, noDeal), preview);
  assert.equal(restored.next(queue, index, mode, true, null, noDeal), preview[0]);
  const duplicate = saved.order.map(() => "local:a");
  for (const nextLap of [undefined, [], [...saved.order, "gone"], duplicate]) {
    restored.restore({ ...saved, nextLap }, queue);
    assert.equal(restored.snapshot(queue, index, true).nextLap, undefined);
  }
});
