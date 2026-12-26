import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { openHarbor, openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { click, settle } from "./helpers/window-keys.tsx";

const { BpWhoIsWatching } = await import("@/views/big-picture/bp-who-is-watching");
const { openBpWho, useBpWhoLayer } = await import("@/views/big-picture/bp-who-is-watching-layer");
const { clearNuvioSessionUnlocks, pullNuvioProfiles } = await import("@/lib/nuvio/nuvio-profiles");
const { updateNuvioState } = await import("@/lib/nuvio/nuvio-client");
const { hashProfilePassword } = await import("@/lib/profile-password");
const { useProfiles } = await import("@/lib/profiles");

const PIN = await hashProfilePassword("1234");

let open: string | null;
/** "Who's watching?" as the TV view shows it. */
function Tv() {
  const who = useBpWhoLayer();
  open = useProfiles().activeId;
  return who.open ? <BpWhoIsWatching onClose={who.close} /> : null;
}
const asks = () => document.querySelector("[data-bp-who]") !== null;

async function givesPin(name: RegExp, pin: string) {
  await click(name);
  await settle();
  for (const digit of pin) await click(digit);
  for (let waits = 0; asks() && waits < 50; waits++) await settle();
}

test("on a TV the Nuvio profile that takes over opens with its PIN", async (t: TestContext) => {
  clearNuvioSessionUnlocks();
  const { family, unmount } = await openWithNuvio(<Tv />, () => {
    const made = nuvioFamily({ one: "1111" });
    updateNuvioState({ activeProfileIndex: 2 });
    return made;
  });
  t.after(unmount);
  assert.equal(asks(), false);
  family.leave(2);
  await act(() => pullNuvioProfiles());
  await settle();
  assert.equal(asks(), true);
  await givesPin(/One/, "1111");
  assert.deepEqual([asks(), open], [false, "nuvio-1"]);
});

test("on a TV the open profile opens with its PIN at the start", async (t: TestContext) => {
  const { unmount } = await openHarbor(<Tv />, () => {
    const ann = { id: "p-ann", name: "Ann", isPrimary: true, passwordHash: PIN };
    const profile = { ...ann, avatar: null, color: "#888888", createdAt: 1, kid: null };
    localStorage.clear();
    localStorage.setItem(
      "harbor.profiles.v1",
      JSON.stringify({ profiles: [profile], activeId: "p-ann" }),
    );
  });
  t.after(unmount);
  assert.equal(asks(), true);
  await givesPin(/Ann/, "1234");
  assert.deepEqual([asks(), open], [false, "p-ann"]);

  // Later nobody has to give it again only to go back.
  await act(() => openBpWho());
  assert.equal(asks(), true);
  await click(/Ann/);
  await settle();
  assert.equal(asks(), false);
});
