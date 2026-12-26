import { v4 } from "uuid";

// LAN HTTP pages and older webOS browsers expose getRandomValues but lack
// randomUUID. Passing options keeps uuid from calling this fallback recursively.
if (
  typeof globalThis.crypto?.getRandomValues === "function" &&
  typeof crypto.randomUUID !== "function"
) {
  Object.defineProperty(crypto, "randomUUID", {
    configurable: true,
    writable: true,
    value: () => v4({}),
  });
}
