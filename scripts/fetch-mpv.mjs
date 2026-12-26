import { fileURLToPath } from "node:url";
import { installWindowsMedia } from "./windows-media.mjs";

if (process.platform !== "win32") {
  console.log("[mpv] not Windows, skipping bundled mpv.exe");
} else {
  // tauri.windows.conf.json maps this resource to mpv.exe.
  await installWindowsMedia(
    "mpv",
    fileURLToPath(new URL("../src-tauri/binaries/mpv-x86_64-pc-windows-msvc.exe", import.meta.url)),
  );
}
