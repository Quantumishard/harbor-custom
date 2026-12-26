import assert from "node:assert/strict";
import test from "node:test";
import { bpTrackParkLeft, bpTrackRemaining } from "../src/views/big-picture/bp-track-scroll";

test("a row reaches its end in both reading directions", () => {
  const row = (scrollLeft: number) =>
    ({ scrollWidth: 6000, clientWidth: 1000, scrollLeft }) as HTMLElement;
  assert.equal(bpTrackRemaining(row(5000)), 0);
  assert.equal(bpTrackRemaining(row(-5000)), 0);
});

test("a cell parks at the starting edge, never past the row's beginning", () => {
  const track = { left: 0, right: 1000 };
  assert.equal(bpTrackParkLeft(0, track, { left: 2000, right: 2300 }, false), 1976);
  assert.equal(bpTrackParkLeft(0, track, { left: -1300, right: -1000 }, true), -1976);
  assert.equal(bpTrackParkLeft(0, track, { left: 0, right: 300 }, false), 0);
  assert.equal(bpTrackParkLeft(0, track, { left: 700, right: 1000 }, true), 0);
});
