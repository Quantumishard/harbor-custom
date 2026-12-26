import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";
import { activeScopedProfileId } from "@/lib/active-profile-id";
import { onPersonEvent } from "@/lib/who-is-there";

// UI state that should survive the layer's idle eviction within one app
// session, but must not persist across restarts. Not settings-backed.
// Everybody has their own: what one person typed is not for the next one.
const memory = new Map<string, unknown>();
const placeOf = (key: string, person = activeScopedProfileId()) => `${person}:${key}`;

export function readSessionState<T>(key: string): T | undefined {
  return memory.get(placeOf(key)) as T | undefined;
}

export function writeSessionState<T>(key: string, value: T): void {
  memory.set(placeOf(key), value);
}

export function useSessionState<T>(
  key: string,
  initial: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const person = useSyncExternalStore(onPersonEvent, activeScopedProfileId, activeScopedProfileId);
  const place = placeOf(key, person);
  const begin = () => {
    if (memory.has(place)) return { place, value: memory.get(place) as T };
    return { place, value: typeof initial === "function" ? (initial as () => T)() : initial };
  };
  const [held, hold] = useState(begin);
  const now = held.place === place ? held : begin();
  if (now !== held) hold(now);
  useEffect(() => {
    memory.set(now.place, now.value);
  }, [now]);
  const setValue = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    hold((before) => {
      const value = typeof next === "function" ? (next as (value: T) => T)(before.value) : next;
      return Object.is(value, before.value) ? before : { ...before, value };
    });
  }, []);
  return [now.value, setValue];
}
