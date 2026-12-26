import assert from "node:assert/strict";
import test from "node:test";
import {
  MusicQueueOrder,
  queueTrackKey,
  type QueueOrderSnapshot,
} from "../src/lib/music/queue-order";
import type { MusicTrack } from "../src/lib/music/types";

const track = (id: string): MusicTrack =>
  ({ id, connectorId: "c", title: id, artist: "a" }) as unknown as MusicTrack;
const QUEUE = ["a", "b", "c", "d", "e", "f"].map(track);
const OFF = { shuffle: false, repeat: "off" as const };
const ON = { shuffle: true, repeat: "off" as const };
const ON_ALL = { shuffle: true, repeat: "all" as const };

/** Deterministic so a shuffled order can be asserted rather than merely observed. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

test("a single track ends under shuffle and repeats only with repeat all", () => {
  const order = new MusicQueueOrder();
  assert.equal(order.next([QUEUE[0]], 0, ON, true), null);
  assert.equal(order.next([QUEUE[0]], 0, ON_ALL, true), QUEUE[0]);
});

test("with shuffle off the preview is simply what comes next", () => {
  const order = new MusicQueueOrder();
  assert.deepEqual(
    order.upcoming(QUEUE, 0, OFF, 3).map((t) => t.id),
    ["b", "c", "d"],
  );
  assert.deepEqual(
    order.upcoming(QUEUE, 4, OFF, 3).map((t) => t.id),
    ["f"],
  );
});

test("repeat all wraps the preview round to the start", () => {
  const order = new MusicQueueOrder();
  const seen = order.upcoming(QUEUE, 4, { shuffle: false, repeat: "all" }, 3).map((t) => t.id);
  assert.deepEqual(seen, ["f", "a", "b"]);
});

test("with shuffle on the preview is NOT the stored order", () => {
  const order = new MusicQueueOrder();
  const seen = order.upcoming(QUEUE, 0, ON, 5, seeded(7)).map((t) => t.id);
  assert.notDeepEqual(seen, ["b", "c", "d", "e", "f"]);
  assert.equal(seen.length, 5);
  assert.equal(new Set(seen).size, 5);
  assert.equal(seen.includes("a"), false);
});

test("the shuffled preview is what actually plays next", () => {
  const order = new MusicQueueOrder();
  const preview = order.upcoming(QUEUE, 0, ON, 3, seeded(11)).map((t) => t.id);
  const played: string[] = [];
  let index = 0;
  for (let i = 0; i < 3; i += 1) {
    const next = order.next(QUEUE, index, ON, true, null, seeded(11));
    if (!next) break;
    played.push(next.id);
    index = QUEUE.findIndex((t) => queueTrackKey(t) === queueTrackKey(next));
  }
  assert.deepEqual(played, preview);
});

test("the preview is stable across repeated reads, it does not reshuffle on every render", () => {
  const order = new MusicQueueOrder();
  const first = order.upcoming(QUEUE, 0, ON, 4, seeded(3)).map((t) => t.id);
  const second = order.upcoming(QUEUE, 0, ON, 4, seeded(99)).map((t) => t.id);
  assert.deepEqual(second, first);
});

test("toggling shuffle deals a fresh order", () => {
  const order = new MusicQueueOrder();
  const before = order.upcoming(QUEUE, 0, ON, 5, seeded(3)).map((t) => t.id);
  order.reset();
  const after = order.upcoming(QUEUE, 0, ON, 5, seeded(4242)).map((t) => t.id);
  assert.equal(after.length, 5);
  assert.notDeepEqual(after, before);
});

test("Previous with no history goes nowhere", () => {
  const order = new MusicQueueOrder();
  order.upcoming(QUEUE, 0, ON, 3, seeded(5));
  const moved = order.previous(QUEUE, 2, true);
  assert.equal(moved, null);
});

test("repeat one has no up next, the same song follows itself", () => {
  const order = new MusicQueueOrder();
  assert.deepEqual(order.upcoming(QUEUE, 0, { shuffle: true, repeat: "one" }, 3), []);
});

test("shuffle still visits every track once before repeating", () => {
  const order = new MusicQueueOrder();
  const played = new Set<string>();
  let index = 0;
  for (let i = 0; i < QUEUE.length - 1; i += 1) {
    const next = order.next(QUEUE, index, ON, true, null, seeded(21));
    if (!next) break;
    assert.equal(played.has(next.id), false, `repeated ${next.id}`);
    played.add(next.id);
    index = QUEUE.findIndex((t) => queueTrackKey(t) === queueTrackKey(next));
  }
  assert.equal(played.size, QUEUE.length - 1);
});

test("an exhausted shuffle stops unless repeat all is on", () => {
  const order = new MusicQueueOrder();
  let index = 0;
  for (let i = 0; i < QUEUE.length * 2; i += 1) {
    const next = order.next(QUEUE, index, ON, true, null, seeded(31));
    if (!next) return;
    index = QUEUE.findIndex((t) => queueTrackKey(t) === queueTrackKey(next));
  }
  assert.fail("shuffle without repeat should have ended");
});

test("repeat all keeps going past the end of the order", () => {
  const order = new MusicQueueOrder();
  let index = 0;
  let plays = 0;
  for (let i = 0; i < QUEUE.length * 2; i += 1) {
    const next = order.next(QUEUE, index, ON_ALL, true, null, seeded(41));
    if (!next) break;
    plays += 1;
    index = QUEUE.findIndex((t) => queueTrackKey(t) === queueTrackKey(next));
  }
  assert.ok(plays > QUEUE.length, `only played ${plays}`);
});

const playLaps = (laps: number, random: () => number, queue = QUEUE) => {
  const order = new MusicQueueOrder();
  const played = [queue[0].id];
  let index = 0;
  for (let i = 1; i < queue.length * laps; i += 1) {
    const next = order.next(queue, index, ON_ALL, true, null, random)!;
    played.push(next.id);
    index = queue.findIndex((t) => queueTrackKey(t) === queueTrackKey(next));
  }
  return played;
};

test("repeat all with shuffle deals a fresh order for each lap", () => {
  const played = playLaps(3, seeded(41));
  const laps = [0, 1, 2].map((lap) => played.slice(lap * QUEUE.length, (lap + 1) * QUEUE.length));
  for (const lap of laps) assert.equal(new Set(lap).size, QUEUE.length, `a lap repeated: ${lap}`);
  assert.notDeepEqual(laps[1], laps[0]);
  assert.notDeepEqual(laps[2], laps[1]);
  assert.notDeepEqual(laps[2], laps[0]);
  for (let i = 1; i < played.length; i += 1) {
    assert.notEqual(played[i], played[i - 1], `the same song twice in a row at ${i}`);
  }
});

test("the last songs of a lap stay out of the first songs of the next", () => {
  for (const size of [6, 10]) {
    const queue = Array.from({ length: size }, (_, i) => track(`t${i}`));
    const gap = Math.max(1, Math.min(3, Math.floor((size - 1) / 2)));
    for (let seed = 1; seed <= 200; seed += 1) {
      const played = playLaps(3, seeded(seed), queue);
      for (let lap = 1; lap < 3; lap += 1) {
        const closing = played.slice(lap * size - gap, lap * size);
        const opening = played.slice(lap * size, lap * size + gap);
        assert.deepEqual(
          opening.filter((id) => closing.includes(id)),
          [],
          `size ${size} seed ${seed}: ${closing} then ${opening}`,
        );
      }
    }
  }
});

test("laps keep mixing: no fixed halves and no fixed ending", () => {
  for (const size of [4, 6, 10]) {
    const queue = Array.from({ length: size }, (_, i) => track(`t${i}`));
    for (let seed = 1; seed <= 50; seed += 1) {
      const played = playLaps(10, seeded(seed), queue);
      const laps = Array.from({ length: 10 }, (_, k) => played.slice(k * size, (k + 1) * size));
      const firstHalf = (lap: string[]) => String(lap.slice(0, size / 2).sort());
      const halves = new Set(laps.map(firstHalf));
      const endings = new Set(laps.map((lap) => lap.at(-1)));
      assert.ok(halves.size > 1, `size ${size} seed ${seed}: the same songs open every lap`);
      assert.ok(endings.size > 1, `size ${size} seed ${seed}: the same song closes every lap`);
    }
  }
});

test("Up next after Previous at the start of a lap is what then plays", () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const random = seeded(seed);
    const order = new MusicQueueOrder();
    let index = 0;
    for (let i = 0; i < QUEUE.length; i += 1) {
      const next = order.next(QUEUE, index, ON_ALL, true, null, random)!;
      index = QUEUE.indexOf(next);
    }
    const back = order.previous(QUEUE, index, true)!;
    index = QUEUE.indexOf(back);
    const preview = order.upcoming(QUEUE, index, ON_ALL, QUEUE.length - 1, random).map((t) => t.id);
    const played: string[] = [];
    while (played.length < preview.length) {
      const next = order.next(QUEUE, index, ON_ALL, true, null, random)!;
      // Up next never lists the playing song, so it is left out here too.
      if (next !== back) played.push(next.id);
      index = QUEUE.indexOf(next);
    }
    assert.deepEqual(preview, played, `seed ${seed}`);
  }
});

test("Up next after several Previous at the start of a lap is what then plays", () => {
  for (const presses of [2, 3]) {
    for (let seed = 1; seed <= 100; seed += 1) {
      const random = seeded(seed);
      const order = new MusicQueueOrder();
      let index = 0;
      for (let i = 0; i < QUEUE.length; i += 1) {
        index = QUEUE.indexOf(order.next(QUEUE, index, ON_ALL, true, null, random)!);
      }
      for (let i = 0; i < presses; i += 1) {
        index = QUEUE.indexOf(order.previous(QUEUE, index, true)!);
      }
      const playing = QUEUE[index].id;
      const preview = order.upcoming(QUEUE, index, ON_ALL, QUEUE.length, random).map((t) => t.id);
      const played: string[] = [];
      for (let i = 0; i < QUEUE.length * 3; i += 1) {
        index = QUEUE.indexOf(order.next(QUEUE, index, ON_ALL, true, null, random)!);
        played.push(QUEUE[index].id);
      }
      // Up next lists each song once, and the playing one only when it is also a redo pick.
      const listed = preview.includes(playing);
      const ahead = played.filter(
        (id, at) => (listed || id !== playing) && played.indexOf(id) === at,
      );
      assert.deepEqual(preview, ahead.slice(0, preview.length), `${presses} presses, seed ${seed}`);
    }
  }
});

test("a swapped track replaces the removed one in the next lap", () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const random = seeded(seed);
    const order = new MusicQueueOrder();
    let index = 0;
    for (let i = 0; i < QUEUE.length - 1; i += 1) {
      index = QUEUE.indexOf(order.next(QUEUE, index, ON_ALL, true, null, random)!);
    }
    order.upcoming(QUEUE, index, ON_ALL, QUEUE.length, random);
    const playing = QUEUE[index];
    const removed = QUEUE.find((t) => t !== playing)!;
    const swapped = QUEUE.map((t) => (t === removed ? track("z") : t));
    // The swap re-deals this lap with the playing song first, so play it to its last song.
    index = swapped.indexOf(playing);
    for (let i = 0; i < swapped.length - 1; i += 1) {
      index = swapped.indexOf(order.next(swapped, index, ON_ALL, true, null, random)!);
    }
    const ahead = order.upcoming(swapped, index, ON_ALL, swapped.length, random).map((t) => t.id);
    const expected = swapped.filter((_, at) => at !== index).map((t) => t.id);
    assert.deepEqual([...ahead].sort(), expected.sort(), `seed ${seed}: the next lap is ${ahead}`);
  }
});

test("Up next across a repeat-all wrap is what then plays", () => {
  const order = new MusicQueueOrder();
  const previews: string[][] = [];
  const played = ["a"];
  let index = 0;
  for (let i = 0; i < QUEUE.length * 3; i += 1) {
    previews.push(
      order.upcoming(QUEUE, index, ON_ALL, QUEUE.length, seeded(19 + i)).map((t) => t.id),
    );
    const next = order.next(QUEUE, index, ON_ALL, true, null, seeded(97 + i))!;
    played.push(next.id);
    index = QUEUE.findIndex((t) => queueTrackKey(t) === queueTrackKey(next));
  }
  for (let i = 0; i + QUEUE.length < played.length; i += 1) {
    // Up next lists each song once and never the one playing, so compare against that view.
    const ahead = played
      .slice(i + 1, i + 1 + QUEUE.length)
      .filter((id, at, all) => id !== played[i] && all.indexOf(id) === at);
    assert.deepEqual(previews[i], ahead, `step ${i} previewed something that did not play`);
  }
});

test("a jump inside a shuffled queue still plays the tracks it skipped", () => {
  const order = new MusicQueueOrder();
  const dealt = ["a", ...order.upcoming(QUEUE, 0, ON, QUEUE.length, seeded(7)).map((t) => t.id)];
  const second = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  const target = QUEUE.find((t) => t.id === dealt[4])!;
  order.leave(QUEUE, QUEUE.indexOf(second));
  const played = ["a", second.id, target.id];
  let index = QUEUE.indexOf(target);
  for (let next = order.next(QUEUE, index, ON, true, null, seeded(7)); next;) {
    played.push(next.id);
    index = QUEUE.indexOf(next);
    next = order.next(QUEUE, index, ON, true, null, seeded(7));
  }
  assert.equal(played.length, QUEUE.length, `played ${played.join("")}`);
  assert.equal(new Set(played).size, QUEUE.length, `played ${played.join("")}`);
});

test("Previous after a jump returns to the track that was left", () => {
  const order = new MusicQueueOrder();
  const second = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  order.leave(QUEUE, QUEUE.indexOf(second));
  const target = QUEUE.find((t) => t !== second && t !== QUEUE[0])!;
  assert.equal(order.previous(QUEUE, QUEUE.indexOf(target), true), second);
});

test("a jump after Previous drops the redo stack", () => {
  const order = new MusicQueueOrder();
  const dealt = ["a", ...order.upcoming(QUEUE, 0, ON, QUEUE.length, seeded(7)).map((t) => t.id)];
  const second = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  assert.equal(second.id, dealt[1]);
  assert.equal(order.previous(QUEUE, QUEUE.indexOf(second), true), QUEUE[0]);
  order.leave(QUEUE, 0);
  const target = QUEUE.find((t) => t.id === dealt[2])!;
  assert.equal(order.next(QUEUE, QUEUE.indexOf(target), ON, true, null, seeded(7))?.id, dealt[3]);
});

test("Up next after a jump lists the skipped tracks it will still play", () => {
  const order = new MusicQueueOrder();
  const second = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  const dealt = [
    "a",
    second.id,
    ...order.upcoming(QUEUE, 1, ON, QUEUE.length, seeded(7)).map((t) => t.id),
  ];
  const target = QUEUE.find((t) => t.id === dealt[4])!;
  order.leave(QUEUE, QUEUE.indexOf(second));
  const preview = order.upcoming(QUEUE, QUEUE.indexOf(target), ON, QUEUE.length, seeded(7));
  const played: string[] = [];
  let index = QUEUE.indexOf(target);
  for (let next = order.next(QUEUE, index, ON, true, null, seeded(7)); next;) {
    played.push(next.id);
    index = QUEUE.indexOf(next);
    next = order.next(QUEUE, index, ON, true, null, seeded(7));
  }
  assert.deepEqual(
    preview.map((t) => t.id),
    played,
  );
});

test("Up next after a jump and then Previous is what then plays", () => {
  const order = new MusicQueueOrder();
  const dealt = ["a", ...order.upcoming(QUEUE, 0, ON, QUEUE.length, seeded(7)).map((t) => t.id)];
  const second = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  const target = QUEUE.find((t) => t.id === dealt[4])!;
  order.leave(QUEUE, QUEUE.indexOf(second));
  const back = order.previous(QUEUE, QUEUE.indexOf(target), true)!;
  assert.equal(back, second);
  const preview = order.upcoming(QUEUE, QUEUE.indexOf(back), ON, QUEUE.length, seeded(7));
  const played: string[] = [];
  let index = QUEUE.indexOf(back);
  for (let next = order.next(QUEUE, index, ON, true, null, seeded(7)); next;) {
    played.push(next.id);
    index = QUEUE.indexOf(next);
    next = order.next(QUEUE, index, ON, true, null, seeded(7));
  }
  assert.deepEqual(
    preview.map((t) => t.id),
    played,
  );
});

test("a Play-next pick inside a shuffled queue still plays every song once", () => {
  const order = new MusicQueueOrder();
  const dealt = ["a", ...order.upcoming(QUEUE, 0, ON, QUEUE.length, seeded(7)).map((t) => t.id)];
  const second = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  const pick = QUEUE.find((t) => t.id === dealt[5])!;
  const played = ["a", second.id];
  let index = QUEUE.indexOf(second);
  for (let next = order.next(QUEUE, index, ON, false, pick, seeded(7)); next;) {
    played.push(next.id);
    index = QUEUE.indexOf(next);
    next = order.next(QUEUE, index, ON, true, null, seeded(7));
  }
  assert.equal(new Set(played).size, QUEUE.length, `played ${played.join("")}`);
});

test("with repeat one, Next past the end of the order reaches a song the jump skipped", () => {
  const ONE = { shuffle: true, repeat: "one" as const };
  const order = new MusicQueueOrder();
  const dealt = ["a", ...order.upcoming(QUEUE, 0, ON, QUEUE.length, seeded(7)).map((t) => t.id)];
  const second = order.next(QUEUE, 0, ONE, false, null, seeded(7))!;
  order.leave(QUEUE, QUEUE.indexOf(second));
  const last = QUEUE.find((t) => t.id === dealt[5])!;
  assert.equal(order.next(QUEUE, QUEUE.indexOf(last), ONE, false, null, seeded(7))?.id, dealt[2]);
});

test("peeking at the previous track does not consume the history", () => {
  const order = new MusicQueueOrder();
  const first = order.next(QUEUE, 0, ON, true, null, seeded(7));
  assert.ok(first);
  const at = QUEUE.findIndex((t) => queueTrackKey(t) === queueTrackKey(first!));

  const peeked = order.peekPrevious(QUEUE, at, true);
  assert.equal(peeked?.id, "a");
  assert.equal(order.peekPrevious(QUEUE, at, true)?.id, "a");
  assert.equal(order.previous(QUEUE, at, true)?.id, "a");
});

test("the warm preview matches the track shuffle actually advances to", () => {
  const warm = new MusicQueueOrder();
  const play = new MusicQueueOrder();
  let index = 0;
  for (let i = 0; i < QUEUE.length - 1; i += 1) {
    const predicted = warm.upcoming(QUEUE, index, ON, 3, seeded(19))[0];
    const actual = play.next(QUEUE, index, ON, true, null, seeded(19));
    assert.ok(actual, `advance stopped at step ${i}`);
    assert.equal(predicted?.id, actual!.id, `step ${i} warmed the wrong track`);
    index = QUEUE.findIndex((t) => queueTrackKey(t) === queueTrackKey(actual!));
  }
});

test("a play-next pick plays before the next track in order", () => {
  assert.equal(new MusicQueueOrder().next(QUEUE, 0, OFF, false, QUEUE[4]), QUEUE[4]);
  assert.equal(
    new MusicQueueOrder().next(QUEUE, 0, ON, false, QUEUE[4], () => 0),
    QUEUE[4],
  );
});

test("queue keys separate providers and follow the collection origin", () => {
  const local = { ...track("a"), connectorId: "local" };
  assert.notEqual(queueTrackKey(local), queueTrackKey({ ...local, connectorId: "soundcloud" }));
  const replacement = {
    id: "replacement",
    connectorId: "youtube",
    collectionOrigin: { id: "a", connectorId: "local" },
  } as unknown as MusicTrack;
  assert.equal(queueTrackKey(replacement), queueTrackKey(local));
});

const at = (queue: MusicTrack[], track: MusicTrack) =>
  queue.findIndex((t) => queueTrackKey(t) === queueTrackKey(track));

test("repeat one replays only on an automatic advance; Next still moves on", () => {
  const ONE = { shuffle: false, repeat: "one" as const };
  assert.equal(new MusicQueueOrder().next(QUEUE, 0, ONE, true), QUEUE[0]);
  assert.equal(new MusicQueueOrder().next(QUEUE, 0, ONE, false), QUEUE[1]);
  const shuffled = new MusicQueueOrder().next(
    QUEUE,
    0,
    { ...ONE, shuffle: true },
    false,
    null,
    seeded(7),
  );
  assert.notEqual(shuffled, QUEUE[0]);
});

test("Next after Previous replays the play-next pick that the preview shows first", () => {
  const order = new MusicQueueOrder();
  assert.equal(order.next(QUEUE, 0, ON, false, QUEUE[4], seeded(7)), QUEUE[4]);
  assert.equal(order.previous(QUEUE, 4, true), QUEUE[0]);
  assert.equal(order.upcoming(QUEUE, 0, ON, 1, seeded(7))[0], QUEUE[4]);
  assert.equal(order.next(QUEUE, 0, ON, false, null, seeded(7)), QUEUE[4]);
});

test("a new play-next pick drops the redo stack", () => {
  const order = new MusicQueueOrder();
  order.next(QUEUE, 0, ON, false, QUEUE[4], seeded(7));
  order.previous(QUEUE, 4, true);
  assert.equal(order.next(QUEUE, 0, ON, false, QUEUE[2], seeded(7)), QUEUE[2]);
  assert.notEqual(order.next(QUEUE, 2, ON, false, null, seeded(7)), QUEUE[4]);
});

test("Previous and its peek skip removed entries and land on the last one still queued", () => {
  const order = new MusicQueueOrder();
  const second = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  const third = order.next(QUEUE, at(QUEUE, second), ON, true, null, seeded(7))!;
  const without = QUEUE.filter((t) => t !== second);
  assert.equal(order.peekPrevious(without, at(without, third), true), QUEUE[0]);
  assert.equal(order.previous(without, at(without, third), true), QUEUE[0]);
});

test("a new play intent forgets the old history and what was already heard", () => {
  const order = new MusicQueueOrder();
  const first = order.next(QUEUE, 0, ON, true, null, seeded(7))!;
  order.reset();
  assert.equal(order.previous(QUEUE, at(QUEUE, first), true), null);
  let index = at(QUEUE, first);
  let plays = 0;
  for (let next = order.next(QUEUE, index, ON, true, null, seeded(3)); next; plays += 1) {
    index = at(QUEUE, next);
    next = order.next(QUEUE, index, ON, true, null, seeded(3));
  }
  assert.equal(plays, QUEUE.length - 1);
});

test("restore keeps only string keys that are still in the queue", () => {
  const order = new MusicQueueOrder();
  order.restore(
    {
      visited: ["c:a", 5, "x:gone"],
      history: ["c:b", "x:gone"],
      forward: [null, "c:c"],
      order: ["c:a", "x:gone"],
      signature: 3,
    } as unknown as QueueOrderSnapshot,
    QUEUE,
  );
  assert.deepEqual(order.snapshot(QUEUE, 0, false), {
    visited: ["c:a"],
    history: ["c:b"],
    forward: ["c:c"],
    order: ["c:a"],
    signature: "",
  });
});

test("shuffle history stays bounded on a long session", () => {
  const pair = QUEUE.slice(0, 2);
  const order = new MusicQueueOrder();
  let index = 0;
  for (let i = 0; i < 600; i += 1) {
    index = at(pair, order.next(pair, index, ON_ALL, true, null, seeded(5))!);
  }
  let steps = 0;
  for (let back = order.previous(pair, index, true); back; steps += 1) {
    back = order.previous(pair, at(pair, back), true);
  }
  assert.equal(steps, 500);
});

for (const switchAfter of [false, true]) {
  const when = switchAfter ? "after" : "before";
  test(`repeat off preserves the new cycle ${when} the old tail`, () => {
    const order = new MusicQueueOrder();
    const random = seeded(11);
    const last = order.upcoming(QUEUE, 0, ON_ALL, QUEUE.length - 1, random).at(-1)!;
    let current = order.next(QUEUE, QUEUE.indexOf(last), ON_ALL, true, null, random)!;
    const heard = [current];
    while (switchAfter && current !== last && heard.length < QUEUE.length) {
      current = order.next(QUEUE, QUEUE.indexOf(current), ON_ALL, true, null, random)!;
      heard.push(current);
    }
    assert.equal(heard.includes(last), switchAfter);
    const rest = order.upcoming(QUEUE, QUEUE.indexOf(current), ON, QUEUE.length);
    assert.deepEqual(new Set([...heard, ...rest]), new Set(QUEUE));
    assert.equal(heard.length + rest.length, QUEUE.length);
    for (const track of rest) {
      assert.equal(order.next(QUEUE, QUEUE.indexOf(current), ON, true), track);
      current = track;
    }
    assert.equal(order.next(QUEUE, QUEUE.indexOf(current), ON, true), null);
  });
}
