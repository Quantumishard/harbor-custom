import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, runnerImport } from "vite";
import tailwindcss from "@tailwindcss/vite";

const destination = fileURLToPath(
  new URL("../../title-site/services/harbor-themes/src/ecosystem/tv-page/", import.meta.url),
);
const onboard = "src/views/mobile/onboard";
const sources = [
  "src/main-webos-setup.tsx",
  "src/lib/stremio.ts",
  ...readdirSync(onboard).map((file) => onboard + "/" + file),
]
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

const { output } = await build({
  configFile: false,
  envDir: false,
  cacheDir: ".tv-setup-cache",
  base: "/themes/api/tv/",
  publicDir: false,
  resolve: { alias: { "@": resolve("src") } },
  esbuild: { jsx: "automatic" },
  plugins: [
    {
      name: "tv-setup-page",
      enforce: "pre",
      async load(id) {
        if (id.includes("/src/assets/theme-previews/")) return 'export default ""';
        if (id.endsWith("/src/index.css")) {
          // Use the app's tokens without loading the desktop themes, fonts or artwork.
          const css = readFileSync(id, "utf8");
          return (
            '@import "tailwindcss" source(none);\n@source "./views/mobile/onboard";\n@source "./main-webos-setup.tsx";\n' +
            css.slice(css.indexOf("@theme inline"), css.indexOf("html[data-mpv-embed"))
          );
        }
        if (/\/src\/lib\/i18n\/locales\/[a-z]{2}\.ts$/.test(id)) {
          const { module } = await runnerImport(id);
          const phrases = Object.entries(module.default).filter(([key]) => sources.includes(key));
          return "export default " + JSON.stringify(Object.fromEntries(phrases));
        }
      },
    },
    tailwindcss(),
  ],
  build: {
    write: false,
    target: "chrome87",
    sourcemap: false,
    rollupOptions: {
      input: "webos/setup.html",
      output: {
        manualChunks(id) {
          if (id.endsWith("/@tauri-apps/api/core.js")) return "core";
        },
      },
    },
  },
});

mkdirSync(resolve(destination, "assets"), { recursive: true });
for (const file of output) {
  const name = file.fileName === "webos/setup.html" ? "index.html" : file.fileName;
  writeFileSync(resolve(destination, name), file.type === "chunk" ? file.code : file.source);
  console.log(name);
}
const built = new Set(output.map((file) => file.fileName));
for (const name of readdirSync(resolve(destination, "assets"))) {
  if (/^[\w-]+-[\w-]{8}\.(?:css|js|png)$/.test(name) && !built.has("assets/" + name)) {
    unlinkSync(resolve(destination, "assets", name));
  }
}
