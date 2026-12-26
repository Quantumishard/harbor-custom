import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { useState, type ReactNode } from "react";
import { openWithNuvio } from "./helpers/harbor-page.tsx";
import { nuvioFamily } from "./helpers/nuvio-family.ts";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { settle } from "./helpers/window-keys.tsx";

const { enterBigPicture, pushBigPicture, useBigPictureRoute } = await import("@/lib/big-picture");
const { setActiveNuvioProfile } = await import("@/lib/nuvio/nuvio-profiles");
const { useBpLibraryFeed } = await import("@/views/big-picture/use-bp-library");
const { useBpLibraryItem } = await import("@/views/big-picture/use-bp-library-item");
const { useBpProfileReset } = await import("@/views/big-picture/use-bp-profile-reset");

/** Two people share one Nuvio account; One is there, in the middle of a film, and Two is not. */
async function atOnes(t: TestContext, page: ReactNode) {
  const film = "tt8500001";
  const { unmount } = await openWithNuvio(page, () => {
    const family = nuvioFamily();
    family.list(1, film);
    return family;
  });
  t.after(unmount);
  await settle();
  const chooses = async (slot: number) => {
    await act(() => setActiveNuvioProfile(slot, { unlocked: true }));
    await settle(600);
  };
  return {
    film,
    choosesTwo: () => chooses(2),
    choosesOne: () => chooses(1),
  };
}

test("Big Picture goes Home for the next one in the same Nuvio account", async (t) => {
  let place = "";
  function Page() {
    useBpProfileReset();
    place = useBigPictureRoute().kind;
    return null;
  }
  const home = await atOnes(t, <Page />);
  await act(() => {
    enterBigPicture();
    pushBigPicture({ kind: "library" });
  });
  assert.equal(place, "library");
  // Nuvio says so too when only something about its people has changed.
  await act(() => window.dispatchEvent(new CustomEvent("harbor:nuvio-profile-changed")));
  assert.equal(place, "library");
  for (const chooses of [home.choosesTwo, home.choosesOne]) {
    await act(() => pushBigPicture({ kind: "library" }));
    await chooses();
    assert.equal(place, "home");
  }
});

test("so do its library and the place where a film goes on", async (t) => {
  let library: string[] = [];
  let goesOn: string | null = null;
  let openFilm!: (open: boolean) => void;
  const Film = () => {
    goesOn = useBpLibraryItem("tt8500001", null)?._id ?? null;
    return null;
  };
  function Page() {
    const [open, setOpen] = useState(false);
    openFilm = setOpen;
    library = useBpLibraryFeed("library").entries.map(({ meta }) => meta.id);
    return open ? <Film /> : null;
  }
  const home = await atOnes(t, wholePage(<Page />));
  await act(() => openFilm(true));
  assert.deepEqual([library, goesOn], [[home.film], home.film]);
  await home.choosesTwo();
  assert.deepEqual([library, goesOn], [[], null]);
});
