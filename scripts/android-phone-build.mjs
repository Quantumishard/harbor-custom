import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { preparePhone, prepareAndroidMedia } from "./android-phone-project.mjs";

const tv = process.argv.includes("--tv");
const env = { ...process.env, HARBOR_PHONE: "1", HARBOR_TV: tv ? "1" : "0" };
const target = process.argv.indexOf("--target");
const abi = target >= 0 ? process.argv[target + 1] : "aarch64";
preparePhone(env);
const args = process.argv.slice(2).filter((arg) => arg !== "--tv");
const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
const restore = prepareAndroidMedia(env, abi);
try {
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "android",
      "build",
      "--features",
      "phone",
      "--config",
      tv ? "src-tauri/tauri.tv.conf.json" : "src-tauri/tauri.phone.conf.json",
      "--apk",
      ...(args.includes("--target") ? [] : ["--target", "aarch64"]),
      ...args,
    ],
    { stdio: "inherit", env },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  restore();
}
