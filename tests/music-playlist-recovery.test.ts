import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";

test("playlist load failure keeps Back and offers one retry before a genuine empty result", async () => {
  let requests = 0;
  let backs = 0;
  const hook = hookHarness(
    "src/views/music/music-playlist-page.tsx",
    "MusicPlaylistPage",
    {
      "react/jsx-runtime": jsx,
      "@/components/music/music-track-grid": { MusicSectionError: "load-error" },
      "@/components/music/music-playlist-toolbar": {},
      "@/components/music/music-playlist-link": {},
      "@/components/music/music-playlist-duplicate-confirm": {},
      "@/components/music/music-skeletons": { MusicPlaylistLoading: "loading" },
      "@/lib/music/use-playlist-filters": { usePlaylistFilters: () => ({ tracks: [] }) },
      "@tauri-apps/plugin-dialog": {},
      "@/components/icons/music-icons": {},
      "@/lib/section-back": { useSectionBack: () => {} },
      "@/components/music/music-library-parts": {},
      "@/components/music/music-sticky-title": {},
      "@/components/music/music-source-picker": { useMusicSourcePicker: () => ({}) },
      "@/lib/music/playback-origin": {},
      "@/components/music/music-playlist-cover": {},
      "@/components/music/music-playlist-cover-edit": {},
      "@/lib/music/use-music-playback": { useMusicPlayback: () => ({}) },
      "@/lib/music/library": {
        listMusicPlaylists: async () => {
          if (++requests === 1) throw new Error();
          return [];
        },
      },
      "@/lib/i18n": { useT: () => (key: string) => key },
      "@/lib/music/track-identity": {},
      "./music-playlist-page.css": {},
    },
    { window: { addEventListener() {}, removeEventListener() {} } },
  );
  const onBack = () => backs++;
  const render = () => hook.render({ playlistId: "p", onBack }).props.children.filter(Boolean);
  assert.equal(render()[1].type, "loading");
  await flushPromises();
  const [back, error] = render();
  assert.equal(error.type, "load-error");
  back.props.onClick();
  assert.equal(backs, 1);
  assert.equal(requests, 1);
  error.props.onRetry();
  render();
  await flushPromises();
  assert.equal(requests, 2);
  assert.equal(render()[1].props.children, "music.library.playlistEmpty");
  hook.unmount();
});
