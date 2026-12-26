import assert from "node:assert/strict";
import test from "node:test";
import type { ComponentType } from "react";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

type Props = Record<string, unknown>;

const groups = evaluateModule("src/views/settings/groups.ts", {});
const registry = evaluateModule(
  "src/views/settings/tab-registry.ts",
  new Proxy({}, { get: () => ({ default: "logo.png" }), has: () => true }),
);
const { SettingsSidebar } = evaluateModule(
  "src/views/settings/settings-sidebar.tsx",
  quietImports({
    "./groups": groups,
    "./tab-registry": registry,
    "./nav": { useNavSearch: () => ({ matches: null, optionMatches: null }) },
    "./section-icons": { SECTION_ICONS: {} },
    "@/assets/nav-icons/download.svg?raw": { default: "" },
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/auth": { useAuth: () => ({ user: null }) },
    "@/lib/theme-auth": { currentAuthor: () => null, subscribeAuthor: () => () => {} },
    "@/lib/profiles": { useProfiles: () => ({ activeProfile: null, updateProfile() {} }) },
    "@/lib/settings": { useSettings: () => ({ settings: {}, update() {} }) },
  }),
) as { SettingsSidebar: ComponentType<Props> };

const meta = new Proxy({}, { get: (_, id) => ({ label: String(id), sub: "" }) });
const TOP = 200;
const HEIGHT = 400;
const ROW = 40;

/**
 * The menu in a window of 400 pixels, every shown button 40 high. Says after each step how far
 * the list is scrolled and whether the marked row is in sight.
 */
async function menu(
  run: (tools: {
    open: (props: Props) => Promise<void>;
    press: (find: (button: HTMLElement) => boolean) => Promise<void>;
    scrollTo: (top: number) => void;
    state: () => { marked: string | undefined; inSight: boolean; top: number };
  }) => Promise<void>,
) {
  await withDomPage(async ({ document, window, render, act }) => {
    let drawn = true;
    const list = () => document.querySelector<HTMLElement>(".hset-rail-nav")!;
    const rows = () =>
      [...list().querySelectorAll<HTMLElement>("button")].filter((row) => !row.closest("[hidden]"));
    const box = (top: number, height: number) =>
      drawn ? { top, bottom: top + height, height } : { top: 0, bottom: 0, height: 0 };
    window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this === list()) return box(TOP, HEIGHT) as DOMRect;
      const at = rows().indexOf(this);
      return (at < 0 ? box(0, 0) : box(TOP + at * ROW - list().scrollTop, ROW)) as DOMRect;
    };
    const marked = () => list().querySelector<HTMLElement>("[aria-current=page]");
    await run({
      open: (props) => {
        drawn = props.shown !== false;
        return render(
          <SettingsSidebar meta={meta} activeTab={null} onSelect={() => {}} {...props} />,
        );
      },
      press: (find) => act(() => rows().find(find)!.click()),
      scrollTo: (top) => {
        list().scrollTop = top;
      },
      state: () => {
        const row = marked();
        const at = row?.getBoundingClientRect();
        return {
          marked: row?.textContent ?? undefined,
          inSight: !!at && at.height > 0 && at.top >= TOP && at.bottom <= TOP + HEIGHT,
          top: list().scrollTop,
        };
      },
    });
  });
}

test("Settings opened at a page far down the menu shows that page in it", () =>
  menu(async ({ open, state }) => {
    await open({ active: "library", activeTab: "providers", shown: true });
    assert.deepEqual([state().marked, state().inSight], ["Metadata providers", true]);
  }));

test("the menu follows when a link leads to another page or tab", () =>
  menu(async ({ open, scrollTo, state }) => {
    await open({ active: "account", shown: true });
    assert.equal(state().top, 0, "what is in sight does not move");
    await open({ active: "advanced", activeTab: "system", shown: true });
    assert.equal(state().inSight, true);
    await open({ active: "account", shown: true });
    assert.equal(state().inSight, true, "and back up");
    await open({ active: "library", activeTab: "cards", shown: true });
    scrollTo(0);
    await open({ active: "library", activeTab: "providers", shown: true });
    assert.equal(state().inSight, true, "another tab of the same page");
  }));

test("opening or closing a group by hand never moves the menu", () =>
  menu(async ({ open, press, scrollTo, state }) => {
    await open({ active: "account", shown: true });
    await press((button) => button.textContent!.includes("Appearance"));
    scrollTo(300);
    await press((button) => button.textContent!.includes("Sources & library"));
    assert.equal(state().top, 300);
  }));

test("a link that comes while Settings is hidden shows its place once it is seen", () =>
  menu(async ({ open, scrollTo, state }) => {
    await open({ active: "library", activeTab: "providers", shown: false });
    assert.equal(state().top, 0);
    await open({ active: "library", activeTab: "providers", shown: true });
    assert.equal(state().inSight, true);
    scrollTo(0);
    await open({ active: "library", activeTab: "providers", shown: false });
    await open({ active: "library", activeTab: "providers", shown: true });
    assert.equal(state().inSight, true, "the same page asked for again");
  }));

test("a search that is emptied, or a group that was closed, does not lose the place", () =>
  menu(async ({ open, press, state }) => {
    const place = { active: "library", activeTab: "providers" };
    await open({ ...place, query: "card", shown: true });
    await open({ ...place, query: "", shown: true });
    assert.equal(state().inSight, true, "after a search");
    await press((button) => button.textContent!.includes("Sources & library"));
    assert.equal(state().inSight, false);
    await open({ ...place, shown: false });
    await open({ ...place, shown: true });
    assert.equal(state().inSight, true, "after its group was closed");
  }));

test("a row cut by the edge of the list moves only as far as it must", () =>
  menu(async ({ open, scrollTo, state }) => {
    const row = { active: "library", activeTab: "providers", shown: true };
    await open(row);
    // The row was brought to the middle, so half a list away it lies half over an edge.
    const middle = state().top;
    for (const [edge, moved] of [
      [middle - HEIGHT / 2, ROW / 2],
      [middle + HEIGHT / 2, -ROW / 2],
    ]) {
      await open({ ...row, shown: false });
      scrollTo(edge);
      await open(row);
      assert.equal(state().top - edge, moved);
    }
  }));
