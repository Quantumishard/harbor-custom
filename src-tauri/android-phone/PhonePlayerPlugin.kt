package app.harbor

import android.app.Activity
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.session.MediaSession
import android.os.Handler
import android.os.ParcelFileDescriptor
import android.net.Uri
import android.content.Intent
import android.content.pm.PackageManager
import android.util.Base64
import java.io.File
import java.security.KeyStore
import android.os.Looper
import android.view.*
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import dev.jdtech.mpv.MPVLib
import org.json.JSONObject

@TauriPlugin
class PhonePlayerPlugin(private val host: Activity) : Plugin(host) {
    private var active: Playback? = null
    private lateinit var web: WebView
    private val captures = PhoneCaptures(host)
    private val presence = PhoneDiscord(host)

    @Command
    fun moonshine(invoke: Invoke) = PhoneMoonshine.run(host, invoke)

    @Command
    fun consoleCommand(invoke: Invoke) {
        host.runOnUiThread {
            try {
                val cmd = JSONObject(invoke.getRawArgs()).getJSONArray("cmd")
                val player = requireNotNull(active)
                player.mpv.command(Array(cmd.length()) { cmd.getString(it) })
                invoke.resolve()
            } catch (_: Exception) { invoke.reject("Command failed") }
        }
    }

    @Command
    fun systemAction(invoke: Invoke) {
        host.runOnUiThread {
            try {
                val data = JSONObject(invoke.getRawArgs())
                when (data.getString("action")) {
                    "log" -> {
                        invoke.resolve(JSObject().apply { put("text", PhoneLog.read()) })
                        return@runOnUiThread
                    }
                    "abi" -> {
                        invoke.resolve(JSObject().apply { put("abi", if (android.os.Build.SUPPORTED_ABIS.first() == "x86_64") "x86_64" else "arm64") })
                        return@runOnUiThread
                    }
                    "install" -> {
                        HarborUpdate.install(host, data, invoke)
                        return@runOnUiThread
                    }
                    "recording" -> {
                        val file = File(data.getString("path")).canonicalFile
                        require(file.parentFile == File(host.filesDir, "Harbor DVR").canonicalFile && file.isFile && file.extension == "ts")
                        val uri = androidx.core.content.FileProvider.getUriForFile(host, host.packageName+".fileprovider", file)
                        host.startActivity(Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"video/mp2t")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
                    }
                    "external" -> {
                        val uri = Uri.parse(data.getString("url"))
                        require(uri.scheme in listOf("http","https") && !uri.host.isNullOrEmpty() && uri.userInfo == null)
                        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "video/*")
                        host.startActivity(Intent.createChooser(view, null))
                    }
                    "bars" -> paintBars(Color.rgb(data.getInt("r"), data.getInt("g"), data.getInt("b")), data.getBoolean("light"))
                    // Swipes that start here belong to the page, not to Android's back gesture.
                    "swipe-area" -> web.let { view ->
                        val scale = data.getDouble("scale")
                        fun px(key: String) = (data.getDouble(key) * scale).toInt()
                        androidx.core.view.ViewCompat.setSystemGestureExclusionRects(view,
                            if (data.has("left")) listOf(android.graphics.Rect(px("left"), px("top"), px("right"), px("bottom")))
                            else emptyList())
                    }
                    "background" -> HarborBackgroundService.sync(host, data)
                    "alarms" -> HarborAlarm.refresh(host, data)
                    "notify" -> HarborBackgroundService.alert(host, data)
                    "stremio" -> {
                        val component = android.content.ComponentName(host, host.packageName + ".StremioLinks")
                        val state = if (data.getBoolean("enabled")) PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                            else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
                        if (host.packageManager.getComponentEnabledSetting(component) != state)
                            host.packageManager.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
                    }
                    else -> error("Unknown Android action")
                }
                invoke.resolve(JSObject())
            } catch (_: Exception) { invoke.reject("Android action unavailable") }
        }
    }

    @Command
    fun discord(invoke: Invoke) {
        host.runOnUiThread { presence.handle(invoke) }
    }

    private var generation = 0
    private val anchors = lazy {
        // FFmpeg cannot read Android's hashed certificate directory as a PEM bundle.
        val fonts = File(host.cacheDir, "mpv-fonts.conf")
        fonts.writeText("""<fontconfig><dir>/system/fonts</dir><cachedir>${host.cacheDir}</cachedir></fontconfig>""")
        android.system.Os.setenv("FONTCONFIG_FILE", fonts.absolutePath, true)
        val store = KeyStore.getInstance("AndroidCAStore").apply { load(null) }
        val file = File(host.cacheDir, "mpv-system-roots.pem")
        file.bufferedWriter().use { out ->
            for (alias in store.aliases()) {
                if (!alias.startsWith("system:")) continue
                val certificate = store.getCertificate(alias) ?: continue
                out.appendLine("-----BEGIN CERTIFICATE-----")
                out.write(Base64.encodeToString(certificate.encoded, Base64.DEFAULT))
                out.appendLine("-----END CERTIFICATE-----")
            }
        }
        file.absolutePath
    }

    override fun load(webView: WebView) {
        web = webView
        HarborMusicService.onControl = { active?.press(it) }
        // Without these the page cannot ask for the 1920 pixel canvas the TV layout uses.
        webView.settings.useWideViewPort = true
        webView.settings.loadWithOverviewMode = true
        (host as AppCompatActivity).addOnPictureInPictureModeChangedListener { info ->
            active?.pictureInPicture(info.isInPictureInPictureMode)
            web.visibility = if (info.isInPictureInPictureMode) View.INVISIBLE else View.VISIBLE
            if (!info.isInPictureInPictureMode) web.requestApplyInsets()
        }
        paintBars(Color.rgb(16, 17, 18), false)
        // WebView versions without CSS safe area support draw under Android's buttons.
        ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            val params = view.layoutParams as? ViewGroup.MarginLayoutParams
            if (params != null && (params.topMargin != safe.top || params.bottomMargin != safe.bottom ||
                    params.leftMargin != safe.left || params.rightMargin != safe.right)) {
                params.setMargins(safe.left, safe.top, safe.right, safe.bottom)
                view.layoutParams = params
            }
            insets
        }
        webView.requestApplyInsets()
    }

    private fun paintBars(color: Int, light: Boolean) {
        host.window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(color))
        (web.parent as? View)?.setBackgroundColor(color)
        WindowCompat.getInsetsController(host.window, web).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    /** A finished download. Only Harbor's own download folder may be opened by path. */
    private fun downloadedFile(path: String): File? = runCatching {
        val folder = host.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS)?.canonicalFile
        File(path).canonicalFile.takeIf { path.startsWith("/") && folder != null && it.isFile && it.startsWith(folder) }
    }.getOrNull()

    @Command
    fun play(invoke: Invoke) {
        host.runOnUiThread {
            val args = JSONObject(invoke.getRawArgs())
            if (args.has("action")) {
                val playback = active
                if (playback == null) { invoke.reject("No active playback"); return@runOnUiThread }
                try {
                    when (args.optString("action")) {
                        "stats" -> invoke.resolve(playback.stats())
                        "sample-source" -> invoke.resolve(playback.sampleSource())
                        "screenshot" -> playback.capture(captures, args, invoke)
                        "pip" -> {
                            val aspect = playback.aspect().coerceIn(0.43, 2.38)
                            val params = android.app.PictureInPictureParams.Builder()
                                .setAspectRatio(android.util.Rational((aspect*1000).toInt(),1000)).build()
                            if (host.enterPictureInPictureMode(params)) invoke.resolve(JSObject())
                            else invoke.reject("Picture in picture unavailable")
                        }
                        else -> { playback.control(args); invoke.resolve(JSObject()) }
                    }
                } catch (_: Exception) { invoke.reject("Player action failed") }
                return@runOnUiThread
            }
            val url = args.optString("url")
            val local = url.startsWith("content://") && host.checkUriPermission(
                Uri.parse(url), android.os.Process.myPid(), android.os.Process.myUid(),
                Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED
            val download = if (local) null else downloadedFile(url)
            if (host.isFinishing ||
                !(local || download != null || url.startsWith("https://") || url.startsWith("http://"))) {
                invoke.reject("Cannot open stream")
                return@runOnUiThread
            }
            val ticket = ++generation
            val previous = active
            previous?.close()
            if (!args.optBoolean("audioOnly")) HarborMusicService.stop()
            captures.abort()
            Thread {
                previous?.awaitRelease()
                val roots = runCatching { anchors.value }.getOrNull()
                val file = if (local) runCatching {
                    host.contentResolver.openFileDescriptor(Uri.parse(url), "r")
                }.getOrNull() else download?.let {
                    runCatching { android.os.ParcelFileDescriptor.open(it, android.os.ParcelFileDescriptor.MODE_READ_ONLY) }.getOrNull()
                }
                host.runOnUiThread ready@{
                    if (ticket != generation || ((local || download != null) && file == null) || host.isFinishing || host.isDestroyed ||
                        // Music may move to its next song with Harbor in the background.
                        !(host.hasWindowFocus() || (args.optBoolean("audioOnly") && HarborMusicService.active))) {
                        file?.close()
                        invoke.reject("Player no longer visible")
                        return@ready
                    }
                    val mpv = try { MPVLib.create(host) } catch (_: LinkageError) { null }
                    if (mpv == null) {
                        file?.close()
                        invoke.reject("Cannot initialize mpv")
                        return@ready
                    }
                    val player = Playback(host, web, mpv, args, file)
                    active = player
                    player.show(roots)
                    invoke.resolve(JSObject())
                }
            }.start()
        }
    }

    @Command
    fun capture(invoke: Invoke) {
        host.runOnUiThread {
            val args = JSONObject(invoke.getRawArgs())
            when (args.optString("action")) {
                "publish", "discard" -> captures.finish(args,invoke)
                "abort" -> { captures.abort(); invoke.resolve(JSObject()) }
                else -> active?.capture(captures,args,invoke) ?: invoke.reject("No active playback")
            }
        }
    }

    override fun onPause(activity: AppCompatActivity) {
        if (!activity.isInPictureInPictureMode) active?.background()
    }
    override fun onResume(activity: AppCompatActivity) {
        active?.foreground()
    }
    override fun onDestroy(activity: AppCompatActivity) { active?.close(); HarborMusicService.stop(); captures.destroy(); presence.destroy() }
}

private object PhoneLog : MPVLib.LogObserver {
    private val lines = java.util.ArrayDeque<String>()
    @Synchronized override fun logMessage(prefix: String, level: Int, text: String) {
        if (lines.size >= 200) lines.removeFirst()
        val severity = when { level <= 20 -> "error"; level <= 30 -> "warn"; else -> "info" }
        lines.addLast("[$prefix] $severity: "+text.trim().take(1024))
    }
    @Synchronized fun read() = lines.joinToString("\n")
    @Synchronized fun reset() = lines.clear()
}

private class Playback(
    val host: Activity, val web: WebView, val mpv: MPVLib, val args: JSONObject,
    val file: ParcelFileDescriptor?
) : SurfaceHolder.Callback, MPVLib.EventObserver {
    private val handler = Handler(Looper.getMainLooper())
    private val released = java.util.concurrent.CountDownLatch(1)
    private var video: SurfaceView? = null
    private val session = args.optString("session")
    private val audioOnly = args.optBoolean("audioOnly")
    private var position = 0.0
    private var duration = 0.0
    private var loaded = false
    private var started = false
    private var savedVideoTrack: String? = null
    private var attached = false
    private var boostSdr = false
    private val allowHdr = args.optString("renderer") != "gpu" &&
        !args.optBoolean("forceSdr") && !args.optBoolean("forceYuv420p")
    private var inBackground = false
    private var resumeWhenReady = false
    private var nativeSubs = false
    private var closed = false
    private var failed = false
    private var finished = false
    private val audio = host.getSystemService(AudioManager::class.java)
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(if (audioOnly) AudioAttributes.CONTENT_TYPE_MUSIC else AudioAttributes.CONTENT_TYPE_MOVIE).build())
        .setOnAudioFocusChangeListener({ change ->
            if (change < 0) {
                val playing = !closed && mpv.getPropertyBoolean("pause") != true
                pause()
                // A call or a spoken direction ends by itself, so music carries on after it.
                resumeAfterFocus = audioOnly && playing && change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
            } else if (resumeAfterFocus && !closed) {
                resumeAfterFocus = false
                mpv.setPropertyBoolean("pause", false)
                refresh()
            }
        }, handler).build()
    private var resumeAfterFocus = false
    private val unplugged = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: android.content.Context, intent: Intent) { pause(); refresh() }
    }

    private fun page(event: String) = web.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('harbor:music-control',{detail:'$event'}))", null)

    private val media = PhoneMediaSession(host, args.optString("title"), args.optString("artist"),
        audioOnly, args.optString("artwork"),
        object : MediaSession.Callback() {
            override fun onSkipToNext() = press("next")
            override fun onSkipToPrevious() = press("previous")
            override fun onPlay() = press("play")
            override fun onPause() = press("pause")
            override fun onSeekTo(pos: Long) = seek(pos)
            override fun onRewind() = seek((position * 1000).toLong() - 10000)
            override fun onFastForward() = seek((position * 1000).toLong() + 10000)
        }, handler)

    /** A system control: the notification, lock screen, headset or car. */
    fun press(control: String) {
        when (control) {
            "next", "previous" -> if (audioOnly) page(control)
            "play" -> {
                if (closed || !loaded || (!audioOnly && !attached)) return
                if (audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                    resumeWhenReady = false
                    mpv.setPropertyBoolean("pause", false)
                    refresh()
                }
            }
            "pause" -> {
                if (closed) return
                pause()
                refresh()
            }
        }
    }

    private fun seek(millis: Long) {
        if (closed || !loaded || duration <= 0) return
        val target = (millis / 1000.0).coerceIn(0.0, duration)
        mpv.command(arrayOf("seek", target.toString(), "absolute+exact"))
        refresh()
    }

    // Only apply portable playback options. The Android surface and app-owned files
    // must stay under the plugin's control, even with a synced desktop config.
    private fun configureVideo() {
        // mpv otherwise clips the player's requested boost at 130%.
        mpv.setOptionString("volume-max", args.optInt("volumeMax", 200).coerceIn(100, 600).toString())
        val supported = setOf(
            "sub-scale", "sub-font-size", "sub-pos", "sub-margin-x", "sub-margin-y", "sub-color",
            "sub-border-size", "sub-shadow-offset", "sub-ass-override", "sub-ass-force-margins",
            "hue", "deband-range", "deband-threshold", "deband-grain", "dither-size-fruit",
            "audio-pitch-correction", "volume-normalize-downmix", "video-zoom", "video-pan-x", "video-pan-y",
            "scale", "cscale", "dscale", "dither", "dither-depth", "deband", "deband-iterations",
            "vd-lavc-fast", "interpolation", "hdr-compute-peak", "correct-downscaling",
            "linear-downscaling", "sigmoid-upscaling", "target-contrast", "audio-channels",
            "brightness", "contrast", "saturation", "gamma", "sharpen", "tone-mapping",
            "cache-secs", "demuxer-readahead-secs", "demuxer-max-bytes",
            "demuxer-max-back-bytes", "cache-pause-initial", "cache-pause-wait"
        )
        var decoder = "mediacodec,mediacodec-copy"
        for (line in args.optString("tuning").lineSequence()) {
            val key = line.substringBefore('=').trim().removePrefix("--")
            val value = line.substringAfter('=', "").trim()
            if (value.isEmpty()) continue
            if (key == "inverse-tone-mapping") boostSdr = value == "yes"
            if (key in supported) mpv.setOptionString(key, value)
            if (key == "hwdec") {
                decoder = when (value) {
                    "no" -> "no"
                    "mediacodec-copy", "auto-copy" -> "mediacodec-copy"
                    else -> "mediacodec,mediacodec-copy"
                }
                if (value == "yes") mpv.setOptionString("hwdec-codecs", "all")
            }
        }
        if (args.optBoolean("forceYuv420p")) {
            mpv.setOptionString("vf", "format=yuv420p")
            if (decoder != "no") decoder = "mediacodec-copy"
        }
        mpv.setOptionString("hwdec", decoder)
    }

    fun show(roots: String?) {
        val focused = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (roots != null) mpv.setOptionString("tls-ca-file", roots)
        mpv.setOptionString("config", "no")
        mpv.setOptionString("load-scripts", "no")
        mpv.setOptionString("vo", "null")
        mpv.setOptionString("gpu-context", "android")
        mpv.setOptionString("opengl-es", "yes")
        mpv.setOptionString("ao", "audiotrack,opensles")
        mpv.setOptionString("tls-verify", "yes")
        mpv.setOptionString("idle", "yes")
        if (!audioOnly) {
            mpv.setOptionString("sub-visibility", "no")
            mpv.setOptionString("secondary-sub-visibility", "no")
            mpv.setOptionString("sub-use-margins", "no")
            mpv.setOptionString("cache", "yes")
            mpv.setOptionString("demuxer-max-back-bytes", "64MiB")
            configureVideo()
            val maxBytes = args.optLong("diskCacheBytes", 0L).coerceIn(0L, 100L shl 30)
            val dir = File(host.cacheDir, "mpv-cache")
            if (maxBytes > 0 && (dir.isDirectory || dir.mkdirs())) {
                val ahead = maxBytes / 4 * 3
                mpv.setOptionString("demuxer-cache-dir", dir.absolutePath)
                mpv.setOptionString("cache-on-disk", "yes")
                mpv.setOptionString("demuxer-max-bytes", ahead.toString())
                mpv.setOptionString("demuxer-max-back-bytes", (maxBytes - ahead).toString())
                mpv.setOptionString("demuxer-readahead-secs", "1800")
                mpv.setOptionString("cache-secs", "1800")
            }
            mpv.setOptionString("audio-device", androidAudioDevice(args.optString("audioDevice")))
        }
        if (audioOnly) {
            mpv.setOptionString("volume-max", "500")
            mpv.setOptionString("volume", args.optDouble("volume", 100.0).toString())
            mpv.setOptionString("speed", args.optDouble("speed", 1.0).toString())
            mpv.setOptionString("audio-pitch-correction", if (args.optBoolean("keepPitch")) "yes" else "no")
            mpv.setOptionString("replaygain", args.optString("replayGain", "no"))
            androidx.core.content.ContextCompat.registerReceiver(host, unplugged,
                android.content.IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED)
        }
        mpv.setOptionString("pause", if (!focused || args.optBoolean("paused")) "yes" else "no")
        val headers = args.optJSONObject("headers")
        headers?.keys()?.forEach { key ->
            val value = headers.getString(key)
            if (key.matches(Regex("[a-zA-Z0-9-]+")) && !value.contains(Regex("[\r\n\u0000]"))) {
                mpv.setOptionString("http-header-fields-append", "$key: $value")
            }
        }
        val start = args.optDouble("start", 0.0)
        if (start.isFinite() && start > 0) mpv.setOptionString("start", start.toString())
        mpv.addObserver(this)
        mpv.init()
        PhoneLog.reset()
        mpv.addLogObserver(PhoneLog)
        mpv.requestLogMessages("info")
        mpv.observeProperty("pause", MPVLib.MpvFormat.MPV_FORMAT_NONE)
        if (!audioOnly) {
            for (name in listOf("video-params/gamma", "sub-text", "secondary-sub-text", "sid", "secondary-sid")) {
                mpv.observeProperty(name, MPVLib.MpvFormat.MPV_FORMAT_NONE)
            }
        }
        if (audioOnly) {
            mpv.setPropertyString("vid", "no")
            startMedia()
        } else {
            val parent = web.parent as ViewGroup
            web.setBackgroundColor(Color.TRANSPARENT)
            val surface = SurfaceView(host)
            video = surface
            surface.holder.addCallback(this)
            parent.addView(surface, parent.indexOfChild(web), ViewGroup.MarginLayoutParams(web.layoutParams))
            web.keepScreenOn = true
            WindowCompat.getInsetsController(host.window, web).apply {
                systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
        }
        handler.post(update)
    }

    fun awaitRelease() = released.await()

    private val trackFiles = mutableListOf<ParcelFileDescriptor>()

    fun aspect() = if (closed) 1.0 else mpv.getPropertyDouble("video-params/aspect") ?: 16.0/9

    fun capture(store: PhoneCaptures, data: JSONObject, call: Invoke) {
        val surface = video
        if (closed || !loaded || surface == null) { call.reject("No active video"); return }
        store.run(data,call,surface,mpv,args)
    }

    // Synced desktop device identifiers are not valid Android outputs.
    private fun androidAudioDevice(value: String) = when (value) {
        "opensles", "audiotrack" -> value
        else -> "auto"
    }

    fun sampleSource() = JSObject().apply {
        put("url", args.getString("url"))
        put("headers", args.optJSONObject("headers") ?: JSONObject())
        put("position", position)
        put("live", args.optBoolean("live"))
    }

    fun control(data: JSONObject) {
        if (closed || (data.optString("session") != session && data.optString("action") != "audio-add")) return
        val value = data.optString("value")
        when (val action = data.optString("action")) {
            "stop" -> { close(); if (audioOnly) HarborMusicService.stop() }
            // This libmpv is built without FFmpeg's filters. Setting one leaves the file with no sound at all.
            "audio-filters" -> {}
            "audio-device" -> mpv.setPropertyString("audio-device", androidAudioDevice(value))
            "sub-visibility" -> {
                nativeSubs = value == "yes"
                pictureInPicture(host.isInPictureInPictureMode)
            }
            "pause" -> {
                resumeWhenReady = false
                mpv.setPropertyBoolean("pause", value == "yes")
            }
            "seek" -> value.toDoubleOrNull()?.let { mpv.command(arrayOf("seek", value, "absolute+exact")) }
            "audio-add", "sub-add" -> {
                val path = when {
                    value.startsWith("content://") -> {
                        val uri = Uri.parse(value)
                        require(host.checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(),
                            Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED)
                        val descriptor = checkNotNull(host.contentResolver.openFileDescriptor(uri,"r"))
                        trackFiles.add(descriptor)
                        "fd://"+descriptor.fd
                    }
                    value.startsWith("https://") || value.startsWith("http://") -> value
                    else -> throw IllegalArgumentException()
                }
                mpv.command(arrayOf(action,path,if(data.optBoolean("select")) "select" else "auto",
                    data.optString("title"),data.optString("lang")))
            }
            "shaders" -> {
                val files = data.getJSONArray("files")
                val chain = (0 until files.length()).map { i ->
                    val file = File(files.getString(i)).canonicalFile
                    require(file.isFile && file.extension in listOf("glsl","hook") &&
                        listOf("anime4k","shaders").any { file.startsWith(File(host.dataDir,it).canonicalFile) })
                    file.absolutePath
                }
                mpv.setPropertyString("glsl-shaders", chain.joinToString(":"))
            }
            "sub-scale", "sub-font-size", "sub-pos", "sub-margin-x", "sub-margin-y", "sub-color",
            "sub-border-size", "sub-shadow-offset", "sub-ass-override", "sub-ass-force-margins",
            "hue", "deband-range", "deband-threshold", "deband-grain", "dither-size-fruit",
            "audio-pitch-correction", "volume-normalize-downmix", "video-zoom", "video-pan-x", "video-pan-y", "replaygain",
            "scale", "cscale", "dscale", "deband", "sigmoid-upscaling", "linear-downscaling",
            "correct-downscaling", "scale-antiring", "cscale-antiring", "dscale-antiring",
            "glsl-shader-opts", "deband-iterations", "deband-threshold", "deband-range", "deband-grain",
            "sharpen",
            "mute", "volume", "speed", "aid", "sid", "secondary-sid",
            "sub-delay", "audio-delay", "panscan", "video-zoom", "video-aspect-override",
            "keepaspect", "brightness", "contrast", "saturation", "gamma", "hue",
            "ab-loop-a", "ab-loop-b", "audio-normalize-downmix" -> mpv.setPropertyString(action, value)
        }
    }

    // A single bounded read per tick while the overlay is open. Never return stream headers or URLs.
    fun stats(): JSObject {
        if (closed || !loaded || !attached || audioOnly) return JSObject()
        return JSObject().apply {
            fun number(key: String, property: String) {
                mpv.getPropertyDouble(property)?.takeIf { it.isFinite() }?.let { put(key, it) }
            }
            number("videoBitrate", "video-bitrate")
            number("audioBitrate", "audio-bitrate")
            number("frameDropDecoder", "decoder-frame-drop-count")
            number("frameDropOutput", "frame-drop-count")
            number("estimatedFps", "estimated-vf-fps")
            number("containerFps", "container-fps")
            number("cacheBufferingState", "cache-buffering-state")
            put("hwdec", mpv.getPropertyString("hwdec-current"))
            put("videoCodec", mpv.getPropertyString("video-codec"))
            put("audioCodec", mpv.getPropertyString("audio-codec-name"))
            put("vo", mpv.getPropertyString("current-vo"))
            put("interop", mpv.getPropertyString("hwdec-interop"))
            put("pixelFormat", mpv.getPropertyString("video-out-params/pixelformat"))
            put("hdrOutput", PhoneHdr.output(video?.holder?.surface))
            put("sourceGamma", mpv.getPropertyString("video-params/gamma"))
            put("targetGamma", mpv.getPropertyString("video-target-params/gamma"))
        }
    }

    private fun tracks(type: String): org.json.JSONArray {
        val tracks = org.json.JSONArray()
        val selected = mpv.getPropertyString(if (type == "audio") "aid" else "sid")
        val secondary = if (type == "sub") mpv.getPropertyString("secondary-sid") else null
        for (i in 0 until (mpv.getPropertyInt("track-list/count") ?: 0)) {
            val path = "track-list/$i"
            if (mpv.getPropertyString("$path/type") != type) continue
            val id = mpv.getPropertyInt("$path/id") ?: continue
            val lang = mpv.getPropertyString("$path/lang")
            val title = mpv.getPropertyString("$path/title")
            val codec = mpv.getPropertyString("$path/codec")
            tracks.put(JSONObject().apply {
                put("id", id.toString())
                put("kind", if (type == "audio") "audio" else "subtitle")
                put("label", title ?: lang ?: codec ?: id.toString())
                put("lang", lang)
                put("title", title)
                put("codec", codec)
                put("selected", selected == id.toString())
                put("secondary", secondary == id.toString())
                put("forced", mpv.getPropertyBoolean("$path/forced") == true)
                put("default", mpv.getPropertyBoolean("$path/default") == true)
                put("external", mpv.getPropertyBoolean("$path/external") == true)
            })
        }
        return tracks
    }

    private fun cue(id: String?, name: String): String {
        if (id?.toIntOrNull() == null) return ""
        return mpv.getPropertyString(name) ?: ""
    }

    private fun refresh() {
        if (loaded && !closed && (audioOnly || attached)) {
            handler.removeCallbacks(update)
            handler.post(update)
        }
    }

    override fun eventProperty(property: String) {
        handler.post {
            if (property == "video-params/gamma" && !closed && attached && allowHdr)
                PhoneHdr.configure(mpv, video?.display, allowHdr, boostSdr)
            refresh()
        }
    }

    private var trackKey = ""
    private fun publish(status: String) {
        val state = JSONObject().apply {
            put("session", session)
            put("status", status)
            put("positionSec", position)
            put("durationSec", duration)
            put("firstFrameReady", loaded)
            put("buffering", !loaded || mpv.getPropertyBoolean("paused-for-cache") == true)
            put("muted", mpv.getPropertyBoolean("mute") == true)
            put("volume", (mpv.getPropertyDouble("volume") ?: 100.0) / 100)
            put("rate", mpv.getPropertyDouble("speed") ?: 1.0)
            if (!audioOnly && loaded) {
                put("videoWidth", mpv.getPropertyInt("width") ?: 0)
                put("videoHeight", mpv.getPropertyInt("height") ?: 0)
                put("bufferedSec", position + (mpv.getPropertyDouble("demuxer-cache-duration") ?: 0.0))
                put("subDelaySec", mpv.getPropertyDouble("sub-delay") ?: 0.0)
                put("audioDelaySec", mpv.getPropertyDouble("audio-delay") ?: 0.0)
                val sid = mpv.getPropertyString("sid")
                val second = mpv.getPropertyString("secondary-sid")
                put("subText", cue(sid, "sub-text"))
                put("secondarySubText", cue(second, "secondary-sub-text"))
                put("subStartSec", mpv.getPropertyDouble("sub-start")?.takeIf { it.isFinite() } ?: 0.0)
                val key = listOf("aid", "sid", "secondary-sid", "track-list/count").joinToString { mpv.getPropertyString(it) ?: "" }
                if (trackKey != key) {
                    trackKey = key
                    put("audioTracks", tracks("audio"))
                    put("subtitleTracks", tracks("sub"))
                }
            }
        }
        if (loaded && !closed) {
            media.update(status == "playing", state.getBoolean("buffering"), position, duration,
                state.getDouble("rate"), duration > 0 && mpv.getPropertyBoolean("seekable") == true)
        }
        // Only playback properties cross into the page, never the stream URL or request headers.
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('harbor:mpv-state',{detail:$state}))", null)
    }

    private val update = object : Runnable {
        override fun run() {
            if (closed) return
            if (loaded) {
                position = mpv.getPropertyDouble("time-pos") ?: position
                duration = mpv.getPropertyDouble("duration") ?: duration
            }
            val paused = mpv.getPropertyBoolean("pause") == true
            publish(if (!loaded) "loading" else if (paused) "paused" else "playing")
            handler.postDelayed(this, if (paused || audioOnly) 500 else 250)
        }
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        if (closed) return
        attached = true
        mpv.attachSurface(holder.surface)
        PhoneHdr.configure(mpv, video?.display, allowHdr, boostSdr, attaching = true)
        mpv.setPropertyString("vo", if (args.optString("renderer") == "gpu") "gpu" else "gpu-next,gpu")
        savedVideoTrack?.let { mpv.setPropertyString("vid", it) }
        savedVideoTrack = null
        startMedia()
        trackKey = ""
        handler.removeCallbacks(update)
        handler.post(update)
        resumeIfReady()
    }

    private fun startMedia() {
        if (!started) {
            started = true
            mpv.command(arrayOf("loadfile", file?.let { "fd://${it.fd}" } ?: args.getString("url")))
        }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, w: Int, h: Int) {
        if (closed) return
        mpv.setPropertyString("android-surface-size", "${w}x$h")
        // A paused decoder has no upcoming frame to repaint a rotated SurfaceView.
        if (loaded && duration > 0 && mpv.getPropertyBoolean("pause") == true) {
            mpv.command(arrayOf("seek", position.toString(), "absolute+exact"))
        }
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        // Android is traversing the view hierarchy. Keep the view and decoder session
        // alive, and release just the output that owns this surface.
        if (closed || !attached) return
        attached = false
        suspendVideo()
        if (loaded) publish("paused")
        handler.removeCallbacks(update)
        savedVideoTrack = mpv.getPropertyString("vid") ?: "auto"
        mpv.setPropertyString("vid", "no")
        mpv.setPropertyString("vo", "null")
        mpv.detachSurface()
    }

    fun pictureInPicture(enabled: Boolean) {
        if (closed || audioOnly) return
        mpv.setPropertyBoolean("sub-visibility", nativeSubs || enabled)
        mpv.setPropertyBoolean("secondary-sub-visibility", enabled)
    }

    private fun suspendVideo() {
        if (mpv.getPropertyBoolean("pause") != true) {
            resumeWhenReady = true
            mpv.setPropertyBoolean("pause", true)
        }
        position = mpv.getPropertyDouble("time-pos") ?: position
    }

    fun background() {
        if (closed) return
        inBackground = true
        if (!audioOnly) suspendVideo()
    }

    fun foreground() {
        inBackground = false
        resumeIfReady()
    }

    private fun resumeIfReady() {
        if (closed || !attached || inBackground || !resumeWhenReady) return
        resumeWhenReady = false
        if (audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            mpv.setPropertyBoolean("pause", false)
        }
    }

    override fun event(eventId: Int) {
        if (eventId == MPVLib.MpvEvent.MPV_EVENT_FILE_LOADED) handler.post {
            if (!closed) {
                loaded = true
                val sub = args.optString("subtitle")
                if (args.optBoolean("subtitlesOff")) mpv.setPropertyString("sid", "no")
                else if (sub.startsWith("https://") || sub.startsWith("http://"))
                    mpv.command(arrayOf("sub-add", sub, "select"))
                handler.removeCallbacks(update)
                handler.post(update)
            }
        }
    }

    override fun eventEndFile(reason: Int, error: Int) {
        handler.post {
            if (!closed) {
                failed = reason == MPVLib.MpvEndFileReason.MPV_END_FILE_REASON_ERROR
                finished = reason == MPVLib.MpvEndFileReason.MPV_END_FILE_REASON_EOF
                if (failed || finished) close()
            }
        }
    }

    fun pause() {
        resumeWhenReady = false
        resumeAfterFocus = false
        if (!closed) mpv.setPropertyBoolean("pause", true)
    }
    fun close() {
        if (closed) return
        closed = true
        handler.removeCallbacksAndMessages(null)
        if (audioOnly) {
            runCatching { host.unregisterReceiver(unplugged) }
            HarborMusicService.awaitNext()
        }
        if (finished || failed) publish(if (failed) "error" else "ended")
        video?.let {
            it.holder.removeCallback(this)
            (it.parent as? ViewGroup)?.removeView(it)
            web.keepScreenOn = false
            WindowCompat.getInsetsController(host.window, web).show(WindowInsetsCompat.Type.systemBars())
        }
        media.release()
        audio.abandonAudioFocusRequest(focus)
        mpv.removeLogObserver(PhoneLog)
        mpv.removeObserver(this)
        Thread {
            try {
                mpv.destroy()
                trackFiles.forEach { it.close() }
                file?.close()
            } finally {
                released.countDown()
            }
        }.start()
    }
}
