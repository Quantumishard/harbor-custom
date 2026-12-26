import "./helpers/picker-dom.tsx";
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

const order = await import("../src/lib/addons-store/reorder.ts");
const books = await import("../src/lib/ebook/tracking.ts");
const anilist = await import("../src/lib/anilist/session.ts");

function open(id: "anna" | "ben") {
  localStorage.setItem(
    "harbor.profiles.v1",
    JSON.stringify({ activeId: id, profiles: [{ id: "anna", isPrimary: true }, { id: "ben" }] }),
  );
  anilist.resetForProfile();
}
beforeEach(() => localStorage.clear());

const addon = (name: string) =>
  ({ transportUrl: `https://${name}.example/manifest.json`, manifest: { name } }) as never;

test("the copies of an add-on order stay with the Stremio account they are of", () => {
  for (const id of ["anna", "ben"])
    localStorage.setItem(`harbor.auth.${id}`, JSON.stringify({ user: { _id: `stremio-${id}` } }));
  open("anna");
  order.pushBackup([addon("private")]);
  open("ben");
  assert.deepEqual(order.loadBackups(), []);
  for (let n = 0; n < 7; n += 1) order.pushBackup([addon(`ben-${n}`)]);
  assert.equal(order.loadBackups().length, 5);
  open("anna");
  assert.deepEqual(
    order.loadBackups().map((copy) => copy.names),
    [["private"]],
    "and those of others do not push them out",
  );
});

test("a book marked while nobody could be asked goes to nobody else's AniList", async (t) => {
  const sent: number[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body)) as { variables: { mediaId: number } };
    sent.push(variables.mediaId);
    return Response.json({
      data: { SaveMediaListEntry: { id: 1, status: "CURRENT", progress: 3, progressVolumes: 0 } },
    });
  });
  const account = (userId: number) =>
    anilist.setSession({
      accessToken: "token",
      createdAt: 1,
      expiresAt: Date.now() + 1e9,
      userId,
      userName: "somebody",
    } as never);

  open("anna");
  await books.saveEBookTracking({ id: "anilist:7", anilistId: 7 } as never, { progress: 3 });
  open("ben");
  account(2);
  await books.flushPendingEBookTracking();
  assert.deepEqual(sent, []);
  open("anna");
  account(1);
  await books.flushPendingEBookTracking();
  assert.deepEqual(sent, [7]);
});
