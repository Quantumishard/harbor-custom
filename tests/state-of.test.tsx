import assert from "node:assert/strict";
import test from "node:test";
import { useState } from "react";
import { act, renderElement } from "./helpers/picker-dom.tsx";

const { useStateOf } = await import("@/lib/use-state-of");

test("what belongs to somebody starts again for the next one, and only they change it", async (t) => {
  const setters: Record<string, (next: string | ((before: string) => string)) => void> = {};
  let word = "";
  let choose!: (whose: string) => void;
  function Page() {
    const [whose, setWhose] = useState("anna");
    const [held, hold] = useStateOf(whose, "nothing");
    choose = setWhose;
    word = held;
    setters[whose] = hold;
    return null;
  }
  t.after((await renderElement(<Page />)).unmount);
  await act(() => setters.anna("hers"));
  assert.equal(word, "hers");

  await act(() => choose("ben"));
  assert.equal(word, "nothing");
  await act(() => setters.ben((before) => `his after ${before}`));
  await act(() => setters.anna("late"));
  assert.equal(word, "his after nothing");
});
