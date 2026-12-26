import { builtinModules, createRequire } from "node:module";
import { build } from "vite";
import { cpSync, mkdirSync, copyFileSync, renameSync, readFileSync, writeFileSync } from "node:fs";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const output = "dist-webos/app";
// LG reserves the services directory for Luna services and omits it from web apps.
renameSync(output + "/services", output + "/provider-icons");

// LG loads IPKs from file://, where module script requests can fail CORS.
// Keep lazy routes by loading Rollup's System.register chunks as classic scripts.
const require = createRequire(import.meta.url);
copyFileSync(require.resolve("systemjs/dist/s.min.js"), output + "/system.js");
copyFileSync("node_modules/systemjs/LICENSE", output + "/systemjs-license.txt");
const html = readFileSync(output + "/index.html", "utf8");
const entry = html.match(/<script type="module"[^>]*src="(\.\/assets\/[^"]+\.js)"[^>]*><\/script>/);
if (!entry) throw new Error("Missing webOS entry script");
writeFileSync(
  output + "/index.html",
  html
    .replace(
      entry[0],
      `<script src="./system.js"></script>
<script>
  const createScript = System.createScript;
  System.createScript = function(url) {
    const script = createScript.call(this, url);
    if (url.startsWith("file:")) script.removeAttribute("crossorigin");
    return script;
  };
  window.addEventListener("DOMContentLoaded", () => System.import("${entry[1]}"));
</script>`,
    )
    .replaceAll('rel="stylesheet" crossorigin href="./', 'rel="stylesheet" href="./'),
);
for (const asset of ["icon.png", "largeIcon.png"]) {
  copyFileSync("webos/" + asset, output + "/" + asset);
}
writeFileSync(
  output + "/appinfo.json",
  JSON.stringify(
    {
      id: "app.harbor.tv",
      title: "Harbor",
      vendor: "Harbor Community",
      version,
      type: "web",
      main: "index.html",
      icon: "icon.png",
      largeIcon: "largeIcon.png",
      iconColor: "#111214",
      resolution: "1920x1080",
      disableBackHistoryAPI: true,
      requiredACG: [],
    },
    null,
    2,
  ),
);

// Bundle the pure JS WebSocket implementation. webos-service is provided by LG.
const service = "dist-webos/setup";
mkdirSync(service, { recursive: true });
for (const name of ["package.json", "services.json"]) {
  copyFileSync("webos/setup/" + name, service + "/" + name);
}
copyFileSync("webos/setup/service.cjs", service + "/service.js");
await build({
  configFile: false,
  publicDir: false,
  build: {
    outDir: service,
    emptyOutDir: false,
    target: "node12",
    lib: { entry: "webos/setup/discovery.mjs", formats: ["cjs"], fileName: () => "discovery.cjs" },
    rollupOptions: { external: builtinModules },
  },
});
const ws = require.resolve("ws/package.json").replace(/package\.json$/, "");
cpSync(ws, service + "/node_modules/ws", { recursive: true });
