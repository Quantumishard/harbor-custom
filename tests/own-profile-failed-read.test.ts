import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { hiccups, inNuvio, settled } from "./helpers/addon-accounts";
import { evaluateModule } from "./helpers/module-dom";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { reloadSession } = await import("../src/lib/theme-auth.ts");

const { useProfile } = evaluateModule("src/views/profile/use-profile.ts", {
  "@/lib/auth": { useAuth: () => ({ authKey: null }) },
  "@/lib/theme-auth": await import("../src/lib/theme-auth.ts"),
  "@/lib/active-profile-id": await import("../src/lib/active-profile-id.ts"),
  "@/lib/nuvio/nuvio-client": await import("../src/lib/nuvio/nuvio-client.ts"),
  "@/lib/nuvio/nuvio-profiles": await import("../src/lib/nuvio/nuvio-profiles.ts"),
  "@/lib/social/open-profile": await import("../src/lib/social/open-profile.ts"),
  "./profile-api": await import("../src/views/profile/profile-api.ts"),
});

/** What the page of `handle` shows when Harbor's server answers `answer`. */
async function openProfile(
  handle: string,
  answer: () => Response,
  signedIn: boolean,
  provider = "nuvio",
) {
  inNuvio([], []);
  localStorage.setItem("harbor.account-provider", provider);
  if (signedIn) {
    const user = { id: "me", username: "me", handle: "me-and-myself" };
    localStorage.setItem("harbor.theme-session.nuvio", JSON.stringify({ token: "made-up", user }));
  }
  reloadSession(true);
  const others = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    String(input).includes("/social/u/") ? answer() : others(input, init)) as typeof fetch;
  let shown: { state: string; summary: { alias?: string; isOwner?: boolean } | null };
  const Page = () => {
    shown = useProfile(handle);
    return null;
  };
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(createElement(Page)));
  await act(settled);
  await act(async () => root.unmount());
  return shown!;
}

for (const kind of ["an answer 503", "no connection", "half an answer"]) {
  test(`${kind}: your own profile is not shown as an empty one that can be saved`, async () => {
    const { state, summary } = await openProfile("me-and-myself", hiccups[kind], true);
    assert.deepEqual([state, summary], ["error", null]);
  });
}

const gone = () => new Response("", { status: 404 });

for (const handle of ["me-and-myself", "me"])
  test(`a profile that is gone is not shown as an empty one either, as "${handle}"`, async () => {
    const { state, summary } = await openProfile(handle, gone, true);
    assert.deepEqual([state, summary], ["empty", null]);
  });

test("without a Harbor account the Nuvio profile stands in for it", async () => {
  const { state, summary } = await openProfile("me", gone, false);
  assert.deepEqual([state, summary?.alias, summary?.isOwner], ["ready", "One", true]);
});

test("without Nuvio nothing stands in for it", async () => {
  const { state, summary } = await openProfile("me", gone, false, "stremio");
  assert.deepEqual([state, summary], ["empty", null]);
});
