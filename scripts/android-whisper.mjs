import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// whisper-rs-sys 0.13.1 checks the host before passing /utf-8 and linking
// advapi32. Use a path override for Android without editing Cargo's registry.
export function prepareWhisper(env, arch) {
  const abi = { aarch64: "arm64-v8a", x86_64: "x86_64" }[arch];
  if (!abi) throw Error("Unsupported Android ABI");
  const root = resolve("src-tauri/target/android-whisper", abi);
  mkdirSync(root, { recursive: true });
  env.WHISPER_DONT_GENERATE_BINDINGS = "1";
  env.CMAKE_GENERATOR = "Ninja";
  env.CMAKE_TOOLCHAIN_FILE = resolve(root, "android.cmake").replaceAll("\\", "/");
  writeFileSync(
    env.CMAKE_TOOLCHAIN_FILE,
    [
      "set(ANDROID_ABI " + abi + ' CACHE STRING "" FORCE)',
      'set(ANDROID_PLATFORM android-26 CACHE STRING "" FORCE)',
      'set(GGML_NATIVE OFF CACHE BOOL "" FORCE)',
      'set(GGML_AVX OFF CACHE BOOL "" FORCE)',
      'set(GGML_AVX2 OFF CACHE BOOL "" FORCE)',
      'set(GGML_FMA OFF CACHE BOOL "" FORCE)',
      'set(GGML_F16C OFF CACHE BOOL "" FORCE)',
      'set(GGML_OPENMP OFF CACHE BOOL "" FORCE)',
      'include("$ENV{NDK_HOME}/build/cmake/android.toolchain.cmake")',
    ].join("\n"),
  );
  if (process.platform !== "win32") return () => {};
  const config = "src-tauri/.cargo/config.toml";
  if (existsSync(config) || existsSync("src-tauri/.cargo/config"))
    throw Error(
      "Existing Cargo config detected. Apply the whisper-rs-sys Android path override manually.",
    );
  const sys = resolve(root, "whisper-rs-sys");
  const metadata = JSON.parse(
    execFileSync(
      "cargo",
      [
        "metadata",
        "--locked",
        "--manifest-path",
        "src-tauri/Cargo.toml",
        "--format-version",
        "1",
        "--features",
        "phone",
        "--filter-platform",
        arch + "-linux-android",
      ],
      { env, maxBuffer: 64 * 1024 * 1024 },
    ),
  );
  const pkg = metadata.packages.find((p) => p.name === "whisper-rs-sys" && p.version === "0.13.1");
  if (!pkg) throw Error("Check if the Whisper cross-compilation workaround is still needed");
  const source = resolve(pkg.manifest_path, "..");
  const build = readFileSync(resolve(source, "build.rs"), "utf8").replace(
    'cfg!(target_os = "windows")',
    'target.contains("windows")',
  );
  if (
    !existsSync(resolve(sys, "build.rs")) ||
    readFileSync(resolve(sys, "build.rs"), "utf8") !== build
  ) {
    cpSync(source, sys, { recursive: true });
    writeFileSync(resolve(sys, "build.rs"), build);
  }
  mkdirSync("src-tauri/.cargo", { recursive: true });
  const override = "paths = " + JSON.stringify([sys]) + "\n";
  writeFileSync(config, override, { flag: "wx" });
  return () => {
    if (existsSync(config) && readFileSync(config, "utf8") === override) unlinkSync(config);
  };
}
