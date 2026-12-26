# Harbor on LG webOS TV

This experimental package targets webOS TV 22 and newer (Chromium 87+). Run `pnpm run build:webos` from the repository root. Vite writes the app into `dist-webos/app` and LG's CLI produces `dist-webos/app.harbor.tv_<version>_all.ipk`. The build uses the same Standard and Big Picture components as desktop. A fresh profile starts in Big Picture. Back opens the switch to Standard from the home screen.

## WebGL rendering

webOS builds draw catalog rows, grids and controls in WebGL by default. To compare with the DOM version, build with `VITE_TV_SCENE=0`. In PowerShell, run

```powershell
$env:VITE_TV_SCENE = "0"
try { pnpm run build:webos } finally { Remove-Item Env:VITE_TV_SCENE }
```

Adding `?sceneHome=0` or `?sceneHome=1` to the page address overrides the build's choice. Both builds use the same package name and output directory. Copy the IPK elsewhere before rebuilding if you want to compare them. Installing one replaces the other.

The app shares React views with desktop. It draws supported catalog rows, grids and controls in WebGL using Harbor's CSS and theme values. Editable fields, video, and controls that need native interaction can stay in the DOM. Themes can use palette, font, radius and spacing variables. Right-to-left layouts, custom HTML or scripts, and unsupported CSS use the DOM fallback.

For a glow or vignette over the interface, use a fixed `::before` or `::after` on `body`, `html`, `:root`, `#root` or `[data-bp-root]`. Each rule must include `position: fixed` and `pointer-events: none`. The browser composites this layer over the canvas. Keep the gradient static and animate its opacity or transform with keyframes named `theme-*` or `harbor-theme-*`. For example, this glow stays static when the viewer prefers reduced motion.

```css
body::after {
  content: "";
  position: fixed;
  pointer-events: none;
  inset: 0;
  z-index: 200;
  opacity: 0.45;
  background: radial-gradient(ellipse at 0 0, rgba(33, 228, 172, 0.28), transparent 60%);
}
@media (prefers-reduced-motion: no-preference) {
  @keyframes theme-glow {
    from {
      opacity: 0.45;
    }
    to {
      opacity: 0.8;
    }
  }
  body::after {
    position: fixed;
    pointer-events: none;
    animation: theme-glow 6s ease-in-out infinite alternate;
  }
}
```

For comparisons, use the same profile and theme. Try a cold launch, a second visit, sustained directional navigation, wheel scrolling, and a fresh search in both layouts. Check the slowest frames and gaps between presented frames alongside the average. Watch for late artwork, mismatched focus rings, and differences after switching themes.

To repeat a navigation test, forward your TV's debugging endpoint to `http://127.0.0.1:9998` or set `HARBOR_TV_CDP` to its local HTTP address. Open Harbor and focus the first poster of a long Big Picture catalog. Run `node scripts/benchmark-webos.mjs vertical` for three four-row round trips, `deep` for twelve rows down and back, or `horizontal` for four four-card round trips. Use `wheel` at the top of a scrollable Standard catalog. The script sends real navigation inputs, so leave the remote alone during a run.

Run `node scripts/benchmark-webos.mjs cadence` on a stationary page before and after playing a video. Keep the remote still for nine seconds. The first half measures idle animation callbacks. The second half draws a moving line in a 96 × 96 canvas at the top left. Compare the second half's swaps and frame gaps with the navigation test. Idle callbacks can run at 60 even when the browser submits fewer than 50 frames per second during drawing. Few or no swaps during the idle phase are normal.

From Home in either layout, run `node scripts/benchmark-webos.mjs tabs` for three trips to Anime and back. Each visit lasts 4.45 seconds. Compare the first visit with the repeats. `selectedMs` and `mountedMs` record when an animation callback first observes the selected tab and the catalog host, respectively. `selectedSwapMs` and `mountedSwapMs` give the elapsed time from activation to the first browser swap at or after each observation. A swap can include unrelated updates. These times cannot confirm when a particular change reached the panel. `firstTextureMs` records the first frame with a bound catalog texture. `firstTextureSwapMs` records the next browser swap. Neither establishes when a poster first became visible. `readyMs` tracks the catalog, which can start below the screen. Standard Anime reports the Top Picks strip separately in `heroReadyMs`. Each has a corresponding time to the first subsequent swap. When Retry controls split the page, `stripReadyMs` records the first independent Anime shelf observed ready while the combined catalog is absent. A null value means the test did not observe the event during that visit. This can also happen if the strip is absent or uses the DOM fallback.

From Big Picture Home, `node scripts/benchmark-webos.mjs mixed --cold=movies` bypasses the browser cache for the page and its poster workers while opening Movies and sending arrow inputs. It keeps the local catalog and resident textures. Check the network counts to confirm that artwork was fetched.

For the show-page test, open a series with episodes and several additional rows in Big Picture. Focus Play or Resume and run `node scripts/benchmark-webos.mjs episodes`. It sends 20 arrow presses at 450 ms intervals through the action buttons, episode strip and lower rows. It never activates a button. The test counts both changes of focus and changes to a selection within a WebGL row, so one press may generate multiple motion events. Use the same series, starting action and season when comparing runs.

The report covers the first through last observed selection change or scroll event. Compare the target input interval with the maximum command round trip and observed input gap. A long pause between inputs can include idle time after an animation finishes. Check the event count against the input count for missed navigation or scroll coalescing. Append `--local` to an arrow test to send synthetic keyboard events from the page itself. This isolates the app from debug network delays and skips the browser's input dispatch path. Use the default mode for browser input and wheel scrolling.

The report separates animation callbacks from compositor buffer swaps, including the lowest count in any full second, frame gaps in milliseconds and counts above 25 and 50 ms. A missing trace series appears as `null`. Swaps cannot confirm physical panel presentation or whether artwork arrived in time. Check the picture as well.

## Updates

Use **Settings → Updates** in Big Picture or **Settings → Updates & backup** in Standard. Harbor checks GitHub's latest release after startup and every six hours while the app is active. It also checks on resume if due. A new version appears as an in-app notice outside playback. Settings shows the package name and a QR code that opens the release page. Install the IPK from a paired computer using the commands below.

A `v*` tag builds `app.harbor.tv_<version>_all.ipk` and attaches it to the release (`webos` job in `tauri-build.yml`). The numeric version must match the release tag, including for tags like `v1.0.4-beta`. Drafts, GitHub prereleases, and releases without a matching package do not trigger notifications.

## Installation

Enable Developer Mode on the TV and pair it with the computer using [LG's instructions](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app). With the LG CLI installed and the device named `tv`, run the following commands, substituting the built version if needed.

```sh
ares-install -d tv dist-webos/app.harbor.tv_1.0.4_all.ipk
ares-launch -d tv app.harbor.tv
```

## Phone setup

Scan the QR in the walkthrough or Connect screen, or enter the code at [harborcommunity.site/themes/api/tv](https://harborcommunity.site/themes/api/tv). Both devices need internet access. The phone and TV encrypt messages end to end. Codes expire after 10 minutes, including after a scan. Leaving setup or hiding the TV app closes the room. You can also type on the TV.

The LG service only handles device discovery and pairing. While **Your Devices** is open, it announces the TV on the local network and accepts desktop pairing requests on port 11471. It stops when you leave the page.

## Direct MP4 playback

On some LG TVs a direct seek can report the requested time and then resume at the preceding keyframe. Harbor can instead read the MP4 index, request the bytes around a seek and repackage the encoded audio and video in a worker. The TV decodes those fragments through Media Source Extensions. This runs locally and requires no paired processor or re-encoding.

This path applies to direct HTTP or HTTPS URLs ending in `.mp4`, including URLs with a query string. It handles indexed SDR H.264 with either no audio or one AAC track. The host must support byte ranges and expose `Content-Range` to the app. Extra tracks, embedded captions, incompatible codecs, oversized fragments and failed range requests leave playback with the native player. External captions still use Harbor’s subtitle controls. Native playback can still land early on files with widely spaced keyframes.

For a seek test, pause a file with visible timestamps, jump outside the buffered range and resume. Compare the picture and playback clock after playback advances. Repeat with a backward seek and with the remote’s skip control. A successful `seeked` event alone does not establish the resume position.

## Video processing

1. On the computer, open **Settings → Remotes → Devices and video processing**. Enable network sharing and **Process video for paired devices**. Keep Harbor open. GPU encoding is the default. HDR and mpv shaders need a Vulkan device and FFmpeg with libplacebo. On Windows the processor can use a full FFmpeg build installed on PATH if the bundled build lacks libplacebo.
2. On the TV, open **Settings → Devices and video processing** in Big Picture or **Settings → Remotes** in Standard. To pair, open **Your Devices** on the TV, then on the computer choose **Your Devices → Pair device**, pick the TV and type the code the TV shows. You can also start from the TV with the computer's LAN IPv4 address and the code shown on the computer. Use a trusted network. Pair additional computers in preference order for fallback.
3. Turn on **Process HTML5 video**. Select HDR10 only on displays that can play HEVC Main 10 in HDR. Choose **Boost SDR to HDR** for inverse tone mapping. Select Anime4K, a mode and a quality tier, or a shader pack. Custom GLSL files must also be installed under `shaders/custom` in the processor's Harbor data directory with matching filenames.
4. Start a direct HTTP or HTTPS video. The processor fetches the URL, runs FFmpeg with libplacebo, and sends HLS back to Harbor. This path supports public media files without cookies or special request headers. Live streams, playlists and private network addresses do not go through the processor.
5. In **Subtitles**, choose an ASS track. **Auto-sync on processor** matches cue times to speech activity. Builds with Silero VAD use the model, other builds use the speech heuristic. **Burn in ASS subtitles** uses libass to render the styling into the picture. With burn-in off, Harbor retains the ASS source and displays parsed text. Picture changes and burn-in restart encoding near the current position.

The processor targets the receiver's chosen output size and color space. Dolby Vision stays on direct playback unless you agree to convert the current video to HDR10. The processed stream carries the first audio track as stereo AAC. Hardware encoders and filters vary by device.

To manage settings on a paired TV, turn on **Let paired devices edit settings** on the TV. On the paired computer or phone, select the TV in **Settings → Remotes → Devices and video processing**. The usual Settings pages and search now target the TV. The **Changing settings on [device]** pill stays visible while you edit. Use its × to return to local settings. If the TV goes offline, editing pauses until it reconnects. This permission is independent of processing. Credentials, local paths, scripts and pairing permissions stay on the device.

### Reproducing the processor test

From Windows PowerShell, run `./scripts/test-video-processor.ps1` with Python 3, FFmpeg, FFprobe and the Harbor Anime4K pack installed. The script uses Windows speech synthesis to generate an SDR Matroska file with FFV1 video, FLAC audio and styled ASS captions deliberately 1.75 seconds early. It runs the native test with Silero VAD and Anime4K A Fast, contrast +18, saturation +12 and inverse tone mapping to 1080p HEVC Main 10 PQ. It prints the timing, stream properties and output directory. The test uses a loopback fixture server and needs no TV.

For a TV test, host the synthetic source at a reachable public HTTPS URL you control. Confirm the baseline, then repeat with processing and the options above. Check the television's HDR picture mode, subtitle styling and timing, seeking, the burn-in switch, and playback after switching processors. The TV's display mode gives an independent check of the encoded color tags.

## Testing

- Start with a clean profile. Verify onboarding, arrow navigation, OK, Back, and switching between Standard and Big Picture.
- Check Home and Discover artwork, text entry, opening a title and browsing sources.
- Use a direct HTTPS stream supported by the TV. Check Play, Pause, seek, subtitles, returning from Home, and Back.
- Check profile and setting persistence after relaunching.

This build uses Harbor's HTML5 player. Codec support depends on the television. The package has no Tauri backend, local torrent engine, mpv, native Discord SDK, or phone remote server. When playing directly, requests go to providers, so providers that block browser requests may fail. The IPK requests no Luna API permissions.
