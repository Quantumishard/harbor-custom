import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const FILE = "src/views/detail/trakt-comments.tsx";

test("taking back a like that Trakt does not take leaves the comment as it was", async () => {
  let unliked = 0;
  const { CommentCard } = evaluateModule(
    FILE,
    quietImports({
      "@/lib/i18n": { useT: () => (key: string) => key },
      "@/lib/trakt/comments": {
        likeComment: async () => {},
        unlikeComment: async () => {
          unliked += 1;
          throw new Error("no line");
        },
      },
    }),
    `${readFileSync(FILE, "utf8")}\nexport { CommentCard };`,
  );
  await withDomPage(async ({ document, render, act }) => {
    await render(
      <CommentCard
        comment={{ id: 1, comment: "Good", likes: 41, replies: 0, user: { username: "ann" } }}
        connected
        username="me"
        tr={{ display: (text: string) => text }}
      />,
    );
    const heart = () =>
      [...document.querySelectorAll("button")].find((b) => /4\d/.test(b.textContent!))!;
    const press = async () => {
      await act(() => heart().click());
      return [heart().textContent!.match(/\d+/)![0], heart().disabled];
    };
    assert.deepEqual(await press(), ["42", false]);
    assert.deepEqual(await press(), ["42", false], "still liked, and not waiting");
    await press();
    assert.equal(unliked, 2, "one can try again");
  });
});
