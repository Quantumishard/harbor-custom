import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const helper = fileURLToPath(new URL("../scripts/shipyard-ort-runtime.ps1", import.meta.url));
const quote = (path) => `'${path.replaceAll("'", "''")}'`;
const run = (fn, releaseDir, fail = false) => {
  let output;
  try {
    output = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        `. ${quote(helper)}; ${fn} -ReleaseDir ${quote(releaseDir)}`,
      ],
      { encoding: "utf8", timeout: 15000 },
    );
  } catch (error) {
    if (fail) return String(error.stderr ?? error.message);
    throw error;
  }
  if (fail) assert.fail(`${fn} should fail without DirectML.dll`);
  return output;
};

test("every sidecar core build stages the ONNX Runtime DLLs after cargo", () => {
  for (const script of ["build-shipyard-modules.ps1", "build-shipyard-modular-music.ps1"]) {
    const text = readFileSync(new URL(`../scripts/${script}`, import.meta.url), "utf8");
    const cargo = text.indexOf("asr-whisper");
    const stage = text.indexOf("Stage-OrtRuntimeDlls -ReleaseDir (Join-Path $coreDir 'release')");
    assert.ok(cargo >= 0 && stage > cargo, script);
    assert.match(text, /\. \(Join-Path \$PSScriptRoot 'shipyard-ort-runtime\.ps1'\)/, script);
  }
});

test(
  "Shipyard replaces ort-sys runtime DLL symlinks with real copies",
  { skip: process.platform !== "win32" },
  (t) => {
    const scratch = mkdtempSync(join(tmpdir(), "harbor-ort-link-"));
    try {
      const cache = join(scratch, "ort-cache");
      const releaseDir = join(scratch, "release");
      mkdirSync(cache);
      mkdirSync(releaseDir);
      writeFileSync(join(cache, "DirectML.dll"), "DirectML sample");
      writeFileSync(join(cache, "onnxruntime.dll"), "ONNX runtime sample");
      try {
        for (const name of ["DirectML.dll", "onnxruntime.dll"]) {
          symlinkSync(join(cache, name), join(releaseDir, name), "file");
        }
      } catch (error) {
        if (error.code === "EPERM") return t.skip("creating symlinks needs Developer Mode");
        throw error;
      }

      run("Stage-OrtRuntimeDlls", releaseDir);
      for (const [name, text] of [
        ["DirectML.dll", "DirectML sample"],
        ["onnxruntime.dll", "ONNX runtime sample"],
      ]) {
        assert.equal(lstatSync(join(releaseDir, name)).isSymbolicLink(), false, name);
        assert.equal(readFileSync(join(releaseDir, name), "utf8"), text);
        assert.equal(readFileSync(join(cache, name), "utf8"), text);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);

test(
  "Shipyard accepts statically linked ONNX Runtime with only DirectML.dll",
  { skip: process.platform !== "win32" },
  () => {
    const scratch = mkdtempSync(join(tmpdir(), "harbor-ort-static-"));
    try {
      const releaseDir = join(scratch, "release");
      mkdirSync(releaseDir);
      writeFileSync(join(releaseDir, "DirectML.dll"), "DirectML sample");
      run("Stage-OrtRuntimeDlls", releaseDir);
      assert.equal(readFileSync(join(releaseDir, "DirectML.dll"), "utf8"), "DirectML sample");
      assert.equal(existsSync(join(releaseDir, "onnxruntime.dll")), false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);

test(
  "Shipyard refuses a missing or empty DirectML runtime",
  { skip: process.platform !== "win32" },
  () => {
    const scratch = mkdtempSync(join(tmpdir(), "harbor-ort-missing-"));
    try {
      const releaseDir = join(scratch, "release");
      mkdirSync(releaseDir);
      const error = run("Stage-OrtRuntimeDlls", releaseDir, true);
      assert.match(error, /did not stage a valid DirectML\.dll/);
      writeFileSync(join(releaseDir, "DirectML.dll"), "");
      const emptyError = run("Stage-OrtRuntimeDlls", releaseDir, true);
      assert.match(emptyError, /did not stage a valid DirectML\.dll/);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);
