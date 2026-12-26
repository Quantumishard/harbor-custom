import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

test("a group photo that cannot be read says so and sends nothing", async () => {
  let sent = 0;
  let group: any;
  const { useGroup } = evaluateModule("src/views/group/use-group.ts", {
    "@/lib/social/groups": {
      fetchGroup: async () => ({ name: "Friends" }),
      setGroupAvatar: async () => {
        sent += 1;
        return { name: "Friends" };
      },
    },
    "@/views/profile/group-image-utils": {
      fileToWebp: async (file: { broken?: boolean }) => {
        if (file.broken) throw new Error("That image could not be read.");
        return "picture";
      },
    },
  });
  function Page() {
    group = useGroup("1", () => {});
    return null;
  }
  await withDomPage(async ({ render, act }) => {
    await render(<Page />);
    await act(() => group.changePhoto({ broken: true }));
    assert.equal(group.error, "That image could not be read.");
    assert.deepEqual([group.busy, sent], [false, 0]);
    await act(() => group.changePhoto({}));
    assert.deepEqual([group.error, sent], [null, 1], "a good one goes up");
  });
});
