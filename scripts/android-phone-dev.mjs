import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const cli = require.resolve("@tauri-apps/cli/tauri.js");
const serial = process.argv[2] ?? process.env.ANDROID_SERIAL;
if (!serial || !/^emulator-\d+$/.test(serial)) {
  console.error("Usage: pnpm android:phone:dev emulator-5556 (select an explicit emulator)");
  process.exit(1);
}
const sdk =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  (process.platform === "win32" && process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, "Android", "Sdk")
    : "");
if (!sdk || !existsSync(sdk)) {
  console.error("Set ANDROID_HOME to the installed Android SDK.");
  process.exit(1);
}
const ndk =
  process.env.NDK_HOME ||
  (existsSync(join(sdk, "ndk", "27.1.12297006")) ? join(sdk, "ndk", "27.1.12297006") : "");
if (!ndk || !existsSync(ndk)) {
  console.error("Install NDK 27.1.12297006 or set NDK_HOME.");
  process.exit(1);
}
const env = {
  HARBOR_PHONE: "1",
  ...process.env,
  ANDROID_HOME: sdk,
  ANDROID_SDK_ROOT: sdk,
  NDK_HOME: ndk,
  ANDROID_SERIAL: serial,
};
const { preparePhone, prepareAndroidMedia } = await import("./android-phone-project.mjs");
preparePhone(env);
const adb = join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
function checked(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
checked(adb, ["-s", serial, "get-state"]);
const avd = spawnSync(adb, ["-s", serial, "emu", "avd", "name"], { encoding: "utf8", env });
const name = avd.stdout?.split(/\r?\n/)[0]?.trim();
if (avd.status !== 0 || !name || !/^[\w.-]+$/.test(name)) {
  console.error("Could not resolve the selected emulator's AVD name.");
  process.exit(1);
}

checked(adb, ["-s", serial, "reverse", "tcp:1426", "tcp:1426"]);
const cpu = spawnSync(adb, ["-s", serial, "shell", "getprop", "ro.product.cpu.abi"], {
  encoding: "utf8",
  env,
}).stdout?.trim();
const restore = prepareAndroidMedia(env, cpu === "arm64-v8a" ? "aarch64" : cpu);
process.once("exit", restore);
const child = spawn(
  process.execPath,
  [
    cli,
    "android",
    "dev",
    "--features",
    "phone",
    "--config",
    "src-tauri/tauri.phone.conf.json",
    "--host",
    "127.0.0.1",
    name,
  ],
  { stdio: "inherit", env },
);
child.on("error", (error) => {
  console.error("Unable to start Android development:", error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  spawnSync(adb, ["-s", serial, "reverse", "--remove", "tcp:1426"], { stdio: "inherit", env });
  process.exitCode = code ?? 1;
});
