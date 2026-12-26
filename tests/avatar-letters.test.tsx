import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as letters from "../src/lib/avatar-letters.ts";
import { contrastRatio } from "../src/lib/tray-menu-state.ts";

const nothing = () => {};
Object.assign(globalThis, { window: { innerWidth: 100, innerHeight: 100 } });
const profile = { id: "1", name: "Guest 1234", avatar: null, color: "" };
const nuvio = { activeProfileIndex: 2, profiles: [{ profile_index: 1, name: "Guest 1234" }] };
const phone: { profile: typeof profile | null } = { profile: null };
const modules: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": jsx,
  "@/lib/avatar-letters": letters,
  "@/lib/i18n": { useT: () => (key: string) => key },
  "@/lib/settings": {
    useSettings: () => ({ settings: { accountProvider: "nuvio", uiLanguage: "en" } }),
  },
  "@/lib/profiles": { useProfiles: () => ({}) },
  "@/lib/profiles/privileges": { getSecondaryPrivileges: () => ({}) },
  "@/lib/nuvio/nuvio-client": { loadNuvioState: () => nuvio, isNuvioSignedIn: () => true },
  "@/lib/auth": { useAuth: () => ({}) },
  "./mobile-remote": { useMobileRemote: () => ({ snapshot: phone }) },
  "./mobile-sheet-lock": { useSheetLock: () => ({}) },
  "../appearance": { useAppearance: () => ({ palette: "x" }), PALETTE_NAME: { x: {} } },
  "../hero-style": { useHero: () => ({ style: "x" }), HERO_STYLE_NAME: { x: {} } },
  "../runtime": { useRuntime: () => ({}) },
  "@/components/mobile-tab-bar-surface": {
    MobileTabBarSurface: ({ children }: React.PropsWithChildren) => children,
    MobileTabHighlight: ({ children }: React.PropsWithChildren) => children,
  },
  "../shared": { Section: ({ children }: React.PropsWithChildren) => children },
  "../kit": { SettingGroup: ({ children }: React.PropsWithChildren) => children },
};
const idle = new Proxy({}, { get: (_, name) => (name === "__esModule" ? true : nothing) });
/** Takes one component out of a screen file; what the file imports beyond the modules above draws
 *  and does nothing. */
function component(path: string, name: string): React.ComponentType<Record<string, unknown>> {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  return new Function("require", "exports", `${outputText}\nreturn ${name};`)(
    (id: string) => modules[id] ?? idle,
    {},
  );
}
const ProfileAvatar = component("chrome/account-menu/account-menu-parts.tsx", "ProfileAvatar");
const AccountMenuPanel = component(
  "chrome/account-menu/account-menu-panel.tsx",
  "AccountMenuPanel",
);
const MidnightAccountPanel = component(
  "themes/midnight/components/MidnightAccountMenu.tsx",
  "MidnightAccountPanel",
);
const NuvioAvatarDisplay = component(
  "components/profile-picker/picker-modal.tsx",
  "NuvioAvatarDisplay",
);
const NuvioProfilesTab = component(
  "views/settings/account/nuvio-profiles-tab.tsx",
  "NuvioProfilesTab",
);
const BottomTabBar = component("views/mobile/bottom-tab-bar.tsx", "BottomTabBar");
const MobileProfile = component("views/mobile/mobile-profile.tsx", "MobileProfile");
const ProfileTile = component("views/mobile/mobile-whos-watching.tsx", "ProfileTile");
const RemotePointer = component("components/together-cursors.tsx", "RemotePointer");

const menu = { ctrl: { profiles: [] } };
const places: Record<string, (color: string) => React.ReactNode> = {
  "the account button": (color) => (
    <ProfileAvatar profile={{ ...profile, color }} user={null} fallbackAvatar={null} />
  ),
  "the profile picker": (color) => <NuvioAvatarDisplay url={null} color={color} name="Guest" />,
  "the account menu": () => <AccountMenuPanel {...menu} />,
  "Midnight's account menu": () => <MidnightAccountPanel {...menu} />,
  "the profile settings": () => <NuvioProfilesTab />,
  "the phone's tab bar": () => <BottomTabBar />,
  "the phone's profile page": () => <MobileProfile />,
  "the phone's profile picker": (color) => <ProfileTile profile={{ ...profile, color }} />,
};

const rgb = (hex: string) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});
const LETTERS = { "text-white": "#ffffff", "text-black": "#000000" };

/** The letters' colour on the avatar a place draws. */
function lettersOn(place: string, color: string): string {
  Object.assign(nuvio.profiles[0], { avatar_color_hex: color });
  phone.profile = { ...profile, color };
  const { document } = new JSDOM(renderToStaticMarkup(places[place](color))).window;
  const { r, g, b } = rgb(color);
  const [avatar] = [...document.querySelectorAll<HTMLElement>("[style]")]
    .reverse()
    .filter(
      (el) =>
        el.style.backgroundColor === `rgb(${r}, ${g}, ${b})` &&
        /^GU?$/i.test(el.textContent!.trim()),
    );
  const name = Object.keys(LETTERS).find((letter) => avatar?.classList.contains(letter));
  return name ? LETTERS[name as keyof typeof LETTERS] : "no letters found";
}

for (const place of Object.keys(places)) {
  test(`letters in ${place} can be read on light colours and stay white on others`, () => {
    for (const light of ["#7dd3fc", "#fbbf24", "#ffffff"])
      assert.equal(lettersOn(place, light), "#000000", light);
    for (const dark of ["#1e88e5", "#3949ab", "#000000"])
      assert.equal(lettersOn(place, dark), "#ffffff", dark);
  });
}

test("a phone without a profile shows its letter in black on the light default colour", () => {
  phone.profile = null;
  const { document } = new JSDOM(renderToStaticMarkup(<MobileProfile />)).window;
  const avatar = [...document.querySelectorAll("span")].find((el) => el.textContent === "G");
  assert.equal(avatar?.classList.contains("text-black"), true);
});

test("the name at a Watch Together cursor can be read on its colour", () => {
  const nameOn = (peerColor: string | null) => {
    const pointer = (
      <RemotePointer cursor={{ name: "Ada", x: 0, y: 0 }} main={null} peerColor={peerColor} />
    );
    const { document } = new JSDOM(renderToStaticMarkup(pointer)).window;
    const name = [...document.querySelectorAll("span")].find((el) => el.textContent === "Ada")!;
    return Object.keys(LETTERS).filter((letter) => name.classList.contains(letter));
  };
  for (const light of ["#7dd3fc", "#fbbf24", "#ffffff"])
    assert.deepEqual(nameOn(light), ["text-black"], light);
  for (const dark of ["#1e88e5", "#3949ab", "#000000"])
    assert.deepEqual(nameOn(dark), ["text-white"], dark);
  assert.deepEqual(nameOn(null), ["text-black"], "the light colour made from the name");
});

test("letters reach 3 to 1 on every colour, and white ones stay wherever they do", () => {
  const steps = Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, "0"));
  const wrong: string[] = [];
  for (const r of steps)
    for (const g of steps)
      for (const b of steps) {
        const color = `#${r}${g}${b}`;
        const chosen = LETTERS[letters.avatarLetters(color)];
        const white = contrastRatio(rgb(color), rgb("#ffffff"));
        const reached = contrastRatio(rgb(color), rgb(chosen));
        if (reached < 3 || (white >= 3 && chosen !== "#ffffff")) wrong.push(color);
      }
  assert.equal(wrong.length, 0, `${wrong.length} colours, ${wrong[0]} for one`);
});
