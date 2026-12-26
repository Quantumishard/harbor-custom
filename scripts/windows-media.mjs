import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// mpv and its SDK must come from the same build. The first digest checks the
// archive before extraction, the second also identifies stale installed files.
const MPV_RELEASE = "20261210";
const MPV_COMMIT = "afd386480c";
const MPV = {
  x64: {
    arch: "x86_64",
    mpv: {
      archive: "f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a",
      binary: "96339a3869bdbaeb4dde87bd38bada73dfdd7ac36a9b8b3139a27d947e5dc1f0",
    },
    libmpv: {
      archive: "9f7cb0c52e4e1297aa5ab2e33fe59273b81646a8d93b9361042d8d4c875d3af5",
      binary: "0cdea144d82472c0fa7b74e6184d30cbea123d2bcad9f4f8dec9bded4fccb62a",
    },
  },
  arm64: {
    arch: "aarch64",
    mpv: {
      archive: "203edeadd55bc82ccf2ef4cd64ce9030d80d2811eb1b7ca50386e5951db70ddd",
      binary: "929c0f9da78a312843d28acb5b919dca33168c05902c9e0327b9f050f0f0fb9f",
    },
    libmpv: {
      archive: "2d6c2be4386b90a7f93340df0382272b16769849e1002a055a85dbc7a31786d9",
      binary: "afb339384ce58c636581c82e01b8d67418e3091a1ba828027bf1a7b32948227b",
    },
  },
};

const FFMPEG_VERSION = "9.1";
const FFMPEG_BUILD = `ffmpeg-${FFMPEG_VERSION}-essentials_build`;
const FFMPEG = {
  archive: "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd",
  ffmpeg: "ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07",
  ffprobe: "df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08",
};

function source(name) {
  if (name === "ffmpeg" || name === "ffprobe") {
    return {
      url: `https://github.com/GyanD/codexffmpeg/releases/download/${FFMPEG_VERSION}/${FFMPEG_BUILD}.zip`,
      member: `${FFMPEG_BUILD}/bin/${name}.exe`,
      archive: FFMPEG.archive,
      binary: FFMPEG[name],
    };
  }
  const build = MPV[process.arch];
  if (!build) throw new Error(`[${name}] unsupported Windows architecture: ${process.arch}`);
  const sdk = name === "libmpv";
  const tag = process.env.HARBOR_LIBMPV_TAG;
  const mirror =
    process.env.HARBOR_LIBMPV_URL ||
    (tag && `https://github.com/HarborCommunity/Harbor/releases/download/${tag}/libmpv-2.dll`);
  if (sdk && mirror) return { url: mirror, binary: build.libmpv.binary };

  const asset = `${sdk ? "mpv-dev" : "mpv"}-${build.arch}-${MPV_RELEASE}-git-${MPV_COMMIT}.7z`;
  return {
    url: `https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/${MPV_RELEASE}/${asset}`,
    member: sdk ? "libmpv-2.dll" : "mpv.exe",
    ...build[name],
  };
}

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const archives = new Map();

async function download(url, expected) {
  if (archives.has(expected)) return archives.get(expected);
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`download failed (${response.status} ${response.statusText})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (digest(data) !== expected) throw new Error("download checksum mismatch");
  archives.set(expected, data);
  return data;
}

export async function installWindowsMedia(name, dest) {
  const spec = source(name);
  if (existsSync(dest) && digest(readFileSync(dest)) === spec.binary) {
    console.log(`[${name}] already installed and verified`);
    return;
  }
  console.log(`[${name}] fetching pinned Windows build`);
  const data = await download(spec.url, spec.archive ?? spec.binary);
  mkdirSync(dirname(dest), { recursive: true });
  if (!spec.archive) {
    writeFileSync(dest, data);
    return;
  }

  const temp = mkdtempSync(join(tmpdir(), "harbor-media-"));
  try {
    const archive = join(temp, spec.url.endsWith(".7z") ? "media.7z" : "media.zip");
    writeFileSync(archive, data);
    const tar =
      process.platform === "win32"
        ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
        : "tar";
    try {
      execFileSync(tar, ["-xf", archive, "-C", temp, spec.member]);
    } catch {
      // Older Windows builds of bsdtar cannot read every 7z compression method.
      execFileSync("7z", ["x", "-y", archive, `-o${temp}`, spec.member]);
    }
    const file = join(temp, spec.member);
    if (digest(readFileSync(file)) !== spec.binary)
      throw new Error(`[${name}] binary checksum mismatch`);
    copyFileSync(file, dest);
    console.log(`[${name}] installed and verified`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
