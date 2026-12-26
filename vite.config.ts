import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { defineConfig, type ViteDevServer, type HttpProxy } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { olderBrowserStyles } from "./scripts/older-browser-styles.mjs";
import { leanEnglish } from "./scripts/lean-english.mjs";
import { sharedKeyframes } from "./scripts/shared-keyframes.mjs";
import { packAwards } from "./scripts/webos-awards.mjs";
import pkg from "./package.json" with { type: "json" };

declare const process: { env: Record<string, string | undefined> };

function silenceMediapipeSourcemap() {
  return {
    name: "silence-mediapipe-sourcemap",
    enforce: "pre" as const,
    load(id: string) {
      const file = id.split("?")[0];
      if (file.includes("@mediapipe") && file.endsWith(".mjs")) {
        const code = readFileSync(file, "utf-8").replace(/\/\/#\s*sourceMappingURL=[^\n]*/g, "");
        return { code, map: null };
      }
      return null;
    },
  };
}

function servePublicMediapipe() {
  return {
    name: "serve-public-mediapipe",
    apply: "serve" as const,
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        if (!path.startsWith("/mp-wasm/") || path.includes("..") || !path.endsWith(".js")) {
          next();
          return;
        }
        let body: Buffer;
        try {
          body = readFileSync(`${server.config.root}/public${path}`);
        } catch {
          next();
          return;
        }
        res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(body);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const webos = mode === "webos";
  const tvExport = mode === "android-tv";
  const phone = mode === "android-phone" || tvExport;
  const tv = webos || tvExport;
  const android = phone || mode === "android" || process.env.HARBOR_TARGET === "android";
  const devHost = process.env.TAURI_DEV_HOST;
  return {
    ...(webos ? { base: "./" } : {}),
    staged: { "*": "vp check --fix" },
    plugins: [
      react(),
      sharedKeyframes(),
      leanEnglish(),
      tailwindcss(),
      silenceMediapipeSourcemap(),
      servePublicMediapipe(),
      tv && {
        name: "harbor-tv-category-icons",
        enforce: "pre" as const,
        async load(id: string) {
          if (!/\/src\/assets\/category\/[a-z-]+\.svg$/.test(id)) return null;
          // These SVGs wrap large embedded bitmaps. Package each at its
          // intrinsic size so a TV can upload it without tainting the canvas.
          const { Resvg } = await import("@resvg/resvg-js");
          const png = new Resvg(readFileSync(id)).render().asPng();
          return 'export default "data:image/png;base64,' + png.toString("base64") + '"';
        },
      },
      {
        name: "harbor-packed-awards",
        enforce: "pre" as const,
        transform(source: string, id: string) {
          if (!id.endsWith("/src/data/awards.json")) return null;
          return { code: JSON.stringify(packAwards(JSON.parse(source))), map: null };
        },
      },
      webos && {
        name: "harbor-webos",
        // Vite handles imported assets via base. Literal paths to public artwork
        // would otherwise resolve outside the installed package.
        renderChunk(code: string) {
          return code
            .replace(
              /(["'`])\/(?=(?:avatars|awards|christmas|explore-icons|kids|player-icons|reader-icons|remote-icons|services|spooktober|universe-logos)\/|[\w-]+\.(?:png|riv|svg|webp)["'`])/g,
              "$1./",
            )
            .replace(/\.\/services\//g, "./provider-icons/");
        },
        transformIndexHtml: {
          order: "pre",
          handler: (html: string) =>
            html
              .replace("<html", "<html data-harbor-tv data-harbor-webos")
              .replace('src="/src/main.tsx"', 'src="/src/main-webos.ts"'),
        },
      },
      tv && olderBrowserStyles(webos ? "web" : "android"),
      phone && {
        name: "harbor-phone-entry",
        transformIndexHtml: {
          order: "pre",
          handler: (html: string) =>
            (tvExport
              ? html
                  .replace("<html", "<html data-harbor-tv data-harbor-tv-build")
                  // Both TV builds lay out on a 1920 pixel canvas. Android would
                  // otherwise pick 960 and scale WebGL rows up. It also zooms into a text
                  // field it focuses, and a remote has no way to zoom back out.
                  .replace("width=device-width, initial-scale=1.0", "width=1920, user-scalable=no")
              : html
            ).replace('src="/src/main.tsx"', 'src="/src/main-phone.ts"'),
        },
      },
    ],
    clearScreen: false,
    // Android and the browser preview can run concurrently from one checkout.
    // Do not let either server invalidate the other's optimized dependency URLs.
    ...(phone ? { cacheDir: "node_modules/.vite-android-phone" } : {}),
    define: {
      "import.meta.env.HARBOR_TV": JSON.stringify(tv),
      __APP_VERSION__: JSON.stringify(pkg.version),
      __IS_BETA_BUILD__: JSON.stringify(process.env.HARBOR_CHANNEL !== "stable"),
      __BUILD_ID__: JSON.stringify(
        process.env.HARBOR_BUILD_ID ||
          (() => {
            try {
              return execSync("git rev-parse --short HEAD").toString().trim();
            } catch {
              return "local";
            }
          })(),
      ),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    },
    // Both entries ship. index-tv.html is what the TV window loads; index.html
    // exists only so web_server.rs has a page to hand the phone for /remote,
    // which the QR hand-off in onboarding depends on. Listing tv alone left the
    // phone staring at "web assets are not available in this build".
    // Vite 7 defaults to baseline-widely-available, a chrome107 floor. Android
    // TV sticks and Fire TV ship a System WebView well below that, and the
    // failure is a bare SyntaxError before React mounts, with no error surface
    // on a device you cannot open devtools on. Pin a floor the hardware meets.
    // This lowers syntax only; esbuild adds no API polyfills.
    ...(android || webos
      ? {
          build: {
            ...(webos
              ? { outDir: "dist-webos/app", modulePreload: false, cssCodeSplit: false }
              : tvExport
                ? { cssCodeSplit: false }
                : {}),
            target: "chrome87",
            // Sharing the standalone TV entry with the lazy Big Picture chunk
            // can execute main-tv.tsx and mount a second React root on mode switch.
            rollupOptions: {
              ...(webos
                ? {
                    output: {
                      format: "system" as const,
                      // SystemJS otherwise discovers Yoga, its data view and the
                      // observer shim in series after the first TV layout. Bundle
                      // the main-thread engine while leaving worker code lazy.
                      onlyExplicitManualChunks: true,
                      manualChunks(id: string) {
                        if (
                          id.endsWith("/src/lib/scene/lightning-flexbox.ts") ||
                          (/@plextv\/react-lightning(?:-plugin-flexbox)?\/dist\//.test(id) &&
                            !id.includes("Worker"))
                        )
                          return "lightning-flexbox";
                      },
                    },
                  }
                : {}),
              input:
                phone || webos
                  ? { main: "index.html" }
                  : { tv: "index-tv.html", main: "index.html" },
            },
          },
        }
      : {
          build: {
            rollupOptions: {
              input: { main: "index.html", retro: "retro-player.html", tray: "tray.html" },
            },
          },
        }),
    server: {
      host: phone ? "127.0.0.1" : devHost || "127.0.0.1",
      port: phone ? 1426 : 1420,
      strictPort: true,
      ...(phone
        ? {
            warmup: {
              clientFiles: [
                "./src/main.tsx",
                "./src/App.tsx",
                "./src/index.css",
                "./src/chrome/mobile-desktop-navigation.tsx",
                "./src/chrome/mobile-desktop-navigation.css",
                "./src/components/music/music-dock.tsx",
              ],
            },
          }
        : {}),
      ...(phone
        ? { hmr: { protocol: "ws", host: "127.0.0.1", clientPort: 1426 } }
        : devHost
          ? { hmr: { protocol: "ws", host: devHost, port: 1421 } }
          : {}),
      watch: {
        ignored: [
          "**/src-tauri/**",
          "**/android-native/**",
          "**/android/**",
          "**/android-extension-compat/**",
          "**/.gradle/**",
          "**/target/**",
          "**/work/**",
          "**/scratchpad/**",
          "**/.firecrawl/**",
          "**/.diag/**",
          "**/_private/**",
          "**/harbor-install-recovery/**",
          "**/*.tmpdir/**",
        ],
      },
      proxy: Object.fromEntries(
        [
          "mcp-api.op.gg",
          "store.steampowered.com",
          "api.steampowered.com",
          "steamcommunity.com",
          "partner.steamgames.com",
          "help.steampowered.com",
          "worldofwarcraft.blizzard.com",
          "api.warframe.com",
          "www.youtube.com",
          "www.pcgamingwiki.com",
          "kick.com",
          "prosettings.net",
          "www.speedrun.com",
          "graphql.anilist.co",
          "graphql.imdb.com",
          "api.graphql.imdb.com",
          "de1.api.radio-browser.info",
          "fi1.api.radio-browser.info",
          "openlibrary.org",
          "covers.openlibrary.org",
          "www.googleapis.com",
          "www.wikidata.org",
          "api.deepseek.com",
        ].map((host) => [
          `/api-proxy/${host}`,
          {
            target: `https://${host}`,
            changeOrigin: true,
            ...(["www.youtube.com", "kick.com", "prosettings.net"].includes(host)
              ? {
                  configure(proxy: HttpProxy.ProxyServer) {
                    proxy.on("proxyReq", (request) => {
                      // Public guide fetches are server-to-server, like native Harbor.
                      // Local webview fetch metadata describes our proxy, not the source.
                      for (const name of [
                        "origin",
                        "referer",
                        "sec-fetch-site",
                        "sec-fetch-mode",
                        "sec-fetch-dest",
                      ])
                        request.removeHeader(name);
                    });
                  },
                }
              : {}),
            ...(host === "steamcommunity.com"
              ? {
                  configure(proxy: HttpProxy.ProxyServer) {
                    proxy.on("proxyRes", (response, request) => {
                      // Keep canonical achievement redirects (440 → TF2) inside the dev proxy.
                      if (
                        !/^\/stats\/[^/]+\/achievements\/?(?:\?|$)/.test(request.url ?? "") ||
                        !response.headers.location
                      )
                        return;
                      try {
                        const destination = new URL(
                          response.headers.location,
                          "https://steamcommunity.com",
                        );
                        if (
                          destination.origin === "https://steamcommunity.com" &&
                          /^\/stats\/[^/]+\/achievements\/?$/.test(destination.pathname)
                        ) {
                          response.headers.location = `/api-proxy/steamcommunity.com${destination.pathname}${destination.search}`;
                        }
                      } catch {
                        /* Leave malformed or unrelated upstream redirects unchanged. */
                      }
                    });
                  },
                }
              : {}),
            rewrite: (path: string) => path.replace(`/api-proxy/${host}`, ""),
          },
        ]),
      ),
    },
    resolve: {
      alias: [
        { find: "@", replacement: "/src" },
        ...(tv
          ? [
              {
                find: /^@lightningjs\/renderer(?:\/(?:webgl|canvas)(?:\/shaders)?)?$/,
                replacement: "/src/lib/lightning-engine.ts",
              },
            ]
          : []),
      ],
    },
    assetsInclude: ["**/*.onnx", "**/*.tflite"],
    optimizeDeps: {
      // Scan only app entries, not the installer or local HTML previews.
      entries: ["index.html", "index-tv.html"],
      // Reached only from a lazy route's own lazy child, so the scanner does not find it from an
      // entry. Discovered at runtime instead, it answers the first request with a 504 and a reload
      // the error boundary swallows, which strands that route until the dep cache is rebuilt.
      include: ["qrcode"],
      exclude: ["onnxruntime-web", "@mediapipe/tasks-vision"],
    },
    worker: { format: "es" },
  };
});
