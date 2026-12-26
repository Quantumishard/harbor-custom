import { useCallback, useState, type SetStateAction } from "react";

/**
 * State that belongs to somebody, such as what their account holds. When `whose` changes it starts
 * again with `initial`, before anything is drawn, and what comes late for the one before is left out.
 */
export function useStateOf<T>(
  whose: string | null,
  initial: T,
): [T, (next: SetStateAction<T>) => void] {
  const [held, setHeld] = useState({ whose, value: initial });
  let now = held;
  if (held.whose !== whose) {
    now = { whose, value: initial };
    setHeld(now);
  }
  const setValue = useCallback(
    (next: SetStateAction<T>) =>
      setHeld((before) => {
        if (before.whose !== whose) return before;
        const value = next instanceof Function ? next(before.value) : next;
        return Object.is(value, before.value) ? before : { whose, value };
      }),
    [whose],
  );
  return [now.value, setValue];
}
