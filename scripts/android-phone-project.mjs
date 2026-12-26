import { prepareWhisper } from "./android-whisper.mjs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

// Keep the generated Tauri project disposable and the TV variant independent.
export function preparePhone(env) {
  const base = "src-tauri/gen/android/";
  if (!existsSync(base + "app/build.gradle.kts")) {
    const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
    const init = spawnSync(
      process.execPath,
      [cli, "android", "init", "--ci", "--skip-targets-install"],
      { env, stdio: "inherit" },
    );
    if (init.status !== 0) throw new Error("Android project initialization failed");
  }
  // `marker` recognises an earlier edit that a Tauri plugin has since written into.
  function patch(path, pattern, replacement, marker = replacement) {
    const file = base + path;
    const source = readFileSync(file, "utf8");
    if (source.includes(marker)) return;
    const next = source.replace(pattern, replacement);
    if (next === source) throw new Error("Unexpected Android template in " + path);
    writeFileSync(file, next);
  }
  patch(
    "app/src/main/AndroidManifest.xml",
    "<application",
    '<uses-feature android:name="android.hardware.touchscreen" android:required="false" />\n    <application',
  );
  patch(
    "app/src/main/AndroidManifest.xml",
    'android:name=".MainActivity"',
    'android:name=".MainActivity"\n            android:supportsPictureInPicture="${harborPip}"',
  );
  // Android recreates the window for any change not listed here, which reloads
  // the page. Foldables and the display size setting change the density.
  patch(
    "app/src/main/AndroidManifest.xml",
    'android:configChanges="orientation|keyboardHidden|',
    'android:configChanges="density|fontScale|navigation|layoutDirection|orientation|keyboardHidden|',
  );
  patch(
    "app/build.gradle.kts",
    "defaultConfig {",
    'defaultConfig {\n        manifestPlaceholders["harborPip"] = (System.getenv("HARBOR_PHONE") == "1").toString()',
  );
  patch(
    "build.gradle.kts",
    /classpath\("org.jetbrains.kotlin:kotlin-gradle-plugin:[^"]+"\)/,
    'classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:" + if (System.getenv("HARBOR_PHONE") == "1") "2.2.10" else "1.9.25")',
  );
  patch(
    "app/build.gradle.kts",
    /compileSdk = \d+/,
    'compileSdk = if (System.getenv("HARBOR_PHONE") == "1") 37 else 36',
  );
  patch(
    "app/build.gradle.kts",
    /minSdk = \d+/,
    'minSdk = if (System.getenv("HARBOR_PHONE") == "1") 26 else 24',
  );
  patch(
    "app/build.gradle.kts",
    "dependencies {",
    'android.sourceSets.getByName("main").java.apply { if (System.getenv("HARBOR_PHONE") == "1") srcDir("../../../android-phone") }\n\ndependencies {\n    if (System.getenv("HARBOR_PHONE") == "1") implementation("dev.jdtech.mpv:libmpv:1.1.0")',
  );
  patch(
    "app/build.gradle.kts",
    'implementation("dev.jdtech.mpv:libmpv:1.1.0")',
    'implementation("dev.jdtech.mpv:libmpv:1.1.0")\n    if (System.getenv("HARBOR_PHONE") == "1") implementation("ai.moonshine:moonshine-voice:0.1.6")',
  );
  patch(
    "app/build.gradle.kts",
    /(?:if \(System\.getenv\("HARBOR_PHONE"\) == "1"\) \{\s*android\.sourceSets[^\n]+android-mpv"\)\s*android\.packaging[^\n]+\s*\}\s*)?(?=if \(System\.getenv\("HARBOR_PHONE"\) == "1" && System\.getenv\("HARBOR_TV"\)|android\.sourceSets\.getByName\("main"\)\.java\.apply)/,
    `if (System.getenv("HARBOR_PHONE") == "1") {
    android.sourceSets.getByName("main").jniLibs.srcDir("../../../android-mpv")
    android.packaging.jniLibs.pickFirsts.add("**/libmpv.so")
    android.sourceSets.getByName("main").jniLibs.srcDir("../../../android-tools")
    android.packaging.jniLibs.useLegacyPackaging = true
    android.packaging.jniLibs.keepDebugSymbols.add("**/libharbor_ff*.so")
}

`,
  );
  // Migrate projects generated with the optional Social SDK.
  const gradle = base + "app/build.gradle.kts";
  const previous = readFileSync(gradle, "utf8");
  const migrated = previous.replace(
    /    if \(System\.getenv\("HARBOR_PHONE"\) == "1" && file\("[./]+android-discord\/discord_partner_sdk\.aar"\).exists\(\)\) \{[\s\S]*?\n    \}\r?\n/,
    "",
  );
  if (previous !== migrated) writeFileSync(gradle, migrated);
  patch(
    "app/build.gradle.kts",
    'android.sourceSets.getByName("main").java.apply',
    `if (System.getenv("HARBOR_PHONE") == "1" && System.getenv("HARBOR_TV") != "1") {
    android.productFlavors.all {
        android.sourceSets.getByName(name).manifest.srcFile("../../../android-phone/CameraManifest.xml")
    }
}

android.sourceSets.getByName("main").java.apply`,
  );
  patch(
    "app/src/main/AndroidManifest.xml",
    '<uses-permission android:name="android.permission.INTERNET" />',
    `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />`,
  );
  patch(
    "app/src/main/AndroidManifest.xml",
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  );
  patch(
    "app/src/main/res/xml/file_paths.xml",
    "</paths>",
    '  <files-path name="recordings" path="Harbor DVR/" />\n</paths>',
  );
  patch(
    "app/src/main/AndroidManifest.xml",
    "        <provider",
    `        <activity-alias android:name=".StremioLinks" android:targetActivity=".MainActivity"
            android:enabled="\${harborPip}" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="stremio" />
            </intent-filter>
        </activity-alias>
        <service android:name=".HarborBackgroundService" android:exported="false"
            android:enabled="\${harborPip}" android:foregroundServiceType="connectedDevice|dataSync" />
        <provider`,
  );
  patch(
    "app/src/main/AndroidManifest.xml",
    "        <activity-alias",
    '        <activity android:name=".DiscordCallback" android:enabled="${harborPip}" android:exported="true" android:noHistory="true" android:excludeFromRecents="true">\n            <intent-filter>\n                <action android:name="android.intent.action.VIEW" />\n                <category android:name="android.intent.category.DEFAULT" />\n                <category android:name="android.intent.category.BROWSABLE" />\n                <data android:scheme="discord-1560796168663859263" />\n            </intent-filter>\n        </activity>\n        <activity-alias',
    'android:name=".DiscordCallback"',
  );
  patch(
    "app/src/main/AndroidManifest.xml",
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />\n    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />\n    <uses-permission android:name="android.permission.WAKE_LOCK" />',
    "FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  );
  patch(
    "app/src/main/AndroidManifest.xml",
    '        <service android:name=".HarborBackgroundService"',
    '        <service android:name=".HarborMusicService" android:exported="false"\n            android:enabled="${harborPip}" android:foregroundServiceType="mediaPlayback" />\n        <service android:name=".HarborBackgroundService"',
    'android:name=".HarborMusicService"',
  );
  // Build-type resources take precedence over Tauri's generated launcher artwork.
  patch(
    "app/src/main/AndroidManifest.xml",
    "    </application>",
    '        <receiver android:name=".HarborAlarm" android:exported="false" android:enabled="${harborPip}" />\n    </application>',
  );
  patch(
    "app/build.gradle.kts",
    "    buildTypes {",
    `    if (System.getenv("HARBOR_PHONE") == "1") {
        for (variant in listOf("debug", "release")) {
            sourceSets.getByName(variant).res.srcDir("../../../icons/android")
        }
    }
    buildTypes {`,
  );
  // Pairing and home servers use plain ws:// and http:// on the local network, which Tauri
  // only allows in debug builds. Android cannot limit the exception to local addresses.
  patch(
    "app/build.gradle.kts",
    'manifestPlaceholders["usesCleartextTraffic"] = "false"',
    'manifestPlaceholders["usesCleartextTraffic"] = (System.getenv("HARBOR_PHONE") == "1").toString()',
  );
  // Android drops its start screen at the app's first frame, a second or more before the page
  // has anything to show. Holding that frame until the page has its own logo leaves no blank
  // window between the two. The limit stays under the five seconds after which Android calls
  // an app stuck.
  patch(
    "app/src/main/java/app/harbor/MainActivity.kt",
    /    super\.onCreate\(savedInstanceState\)\r?\n  \}/,
    `    super.onCreate(savedInstanceState)
    if (savedInstanceState == null) holdStartScreen()
  }

  private fun holdStartScreen() {
    val root = window.decorView
    val until = android.os.SystemClock.uptimeMillis() + 4000
    var ready = false
    var asking = false
    root.viewTreeObserver.addOnPreDrawListener(object : android.view.ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (!ready && android.os.SystemClock.uptimeMillis() < until) {
          val page = webView(root)
          if (page != null && !asking) {
            asking = true
            page.evaluateJavascript("!!document.getElementById('hb-mark-template')") {
              ready = it == "true"
              asking = false
            }
          }
          return false
        }
        root.viewTreeObserver.removeOnPreDrawListener(this)
        return true
      }
    })
  }

  private fun webView(view: android.view.View): android.webkit.WebView? {
    if (view is android.webkit.WebView) return view
    val group = view as? android.view.ViewGroup ?: return null
    for (i in 0 until group.childCount) webView(group.getChildAt(i))?.let { return it }
    return null
  }`,
    "holdStartScreen",
  );
  // Until the page has Android's focus, the first arrow press goes to handing it over, and the
  // highlight jumps to the first button of the page.
  patch(
    "app/src/main/java/app/harbor/MainActivity.kt",
    /removeOnPreDrawListener\(this\)\r?\n/,
    "removeOnPreDrawListener(this)\n        webView(root)?.requestFocus()\n",
    "requestFocus()",
  );
  // yt-dlp and the Python that runs it. TV builds have no music player.
  patch(
    "app/build.gradle.kts",
    `    if (System.getenv("HARBOR_PHONE") == "1") {
        for (variant in listOf("debug", "release")) {`,
    `    if (System.getenv("HARBOR_PHONE") == "1" && System.getenv("HARBOR_TV") != "1") {
        sourceSets.getByName("main").jniLibs.srcDir("../../../android-python")
        packaging.jniLibs.keepDebugSymbols.addAll(listOf("**/libharbor_py*.so", "**/libharbor_ytdlp.so"))
    }
    if (System.getenv("HARBOR_PHONE") == "1") {
        for (variant in listOf("debug", "release")) {`,
  );
}

export function prepareAndroidMedia(env, abi) {
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
  if (!env.NDK_HOME && sdk) env.NDK_HOME = join(sdk, "ndk", "27.1.12297006");
  if (!env.NDK_HOME || !existsSync(join(env.NDK_HOME, "build/cmake/android.toolchain.cmake")))
    throw Error("Set NDK_HOME to your Android NDK");
  const stage = (script, name) => {
    const result = spawnSync(
      process.platform === "win32" ? "python" : "python3",
      [script, abi === "aarch64" ? "arm64-v8a" : abi],
      { env, stdio: "inherit" },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error("Could not prepare Android " + name);
  };
  stage("scripts/prepare-android-tools.py", "FFmpeg");
  if (env.HARBOR_TV !== "1") stage("scripts/prepare-android-python.py", "yt-dlp");

  return prepareWhisper(env, abi);
}
