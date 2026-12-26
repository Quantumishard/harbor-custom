import { useEffect } from "react";
import { subscribeAuthor } from "@/lib/theme-auth";
import { subscribeLists } from "@/lib/custom-lists";
import { changeFeaturedLists, readLocalLists, type PickableList } from "./featured-lists";
import { followedList, itemsSignature, linkEqualLists, linkSavedLists } from "./featured-links";

const MIGRATED_KEY = "harbor.featured.postermigrated.v1";

/**
 * Takes note of the lists on this PC that the public ones equal. Once, all of them are sent again,
 * and with that they get their default posters.
 */
async function link(): Promise<void> {
  try {
    const migrated = localStorage.getItem(MIGRATED_KEY);
    const sent = await changeFeaturedLists((served) => {
      linkEqualLists(served, readLocalLists());
      return served.length && !migrated ? [...served] : served;
    });
    if (sent) localStorage.setItem(MIGRATED_KEY, "1");
  } catch {
    /* ignore */
  }
}

async function resync(): Promise<void> {
  const published: PickableList[] = [];
  try {
    const saved = await changeFeaturedLists((served) => {
      const lists = readLocalLists();
      const next = served.map((f) => {
        const local = followedList(f, lists);
        if (
          !local ||
          (itemsSignature(f.items) === itemsSignature(local.items) &&
            f.description === local.description)
        )
          return f;
        published.push(local);
        return { ...f, description: local.description, items: local.items };
      });
      return published.length ? next : served;
    });
    if (saved) linkSavedLists(saved, published);
  } catch {
    /* ignore */
  }
}

export function useFeaturedListsSync(): void {
  useEffect(() => {
    void link();
    return subscribeAuthor(() => void link());
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    const off = subscribeLists(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void resync(), 1500);
    });
    return () => {
      window.clearTimeout(timer);
      off();
    };
  }, []);
}
