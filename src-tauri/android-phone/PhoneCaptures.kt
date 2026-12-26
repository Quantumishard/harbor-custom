package app.harbor

import android.app.Activity
import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.Rect
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import java.nio.ByteBuffer
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.provider.MediaStore
import android.view.PixelCopy
import android.view.SurfaceView
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import dev.jdtech.mpv.MPVLib
import java.io.File
import java.util.UUID
import org.json.JSONObject
import kotlin.math.min

/** PixelCopy reads the video surface, without capturing the surrounding UI. */
internal class PhoneCaptures(private val host: Activity) {
    private val worker = Handler(HandlerThread("Harbor captures").apply { start() }.looper)
    private var recording: File? = null

    fun abort() { worker.post {
        recording?.let { discard(it) }
        recording = null
    } }

    fun destroy() { abort(); worker.looper.quitSafely() }

    private fun discard(dir: File) {
        dir.listFiles()?.forEach { it.delete() }
        dir.delete()
    }

    private fun save(file: File, requested: String, mime: String): String {
        val name = File(requested).name.substringBeforeLast('.').take(96).ifBlank { "Harbor" } + "." + file.extension
        val video = mime.startsWith("video")
        val folder = if (video) "Movies" else "Pictures"
        if (Build.VERSION.SDK_INT < 29) {
            val dest = File(host.getExternalFilesDir(folder), name)
            file.copyTo(dest, overwrite = false)
            return dest.absolutePath
        }
        val resolver = host.contentResolver
        val collection = if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        val row = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/Harbor")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = checkNotNull(resolver.insert(collection, row))
        try {
            checkNotNull(resolver.openOutputStream(uri)).use { output -> file.inputStream().use { it.copyTo(output) } }
            row.clear()
            row.put(MediaStore.MediaColumns.IS_PENDING, 0)
            check(resolver.update(uri, row, null, null) == 1)
            return uri.toString()
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
    }

    fun finish(args: JSONObject, invoke: Invoke) {
        worker.post {
            val id = args.optString("id")
            if (!Regex("gif-[a-f0-9-]{36}").matches(id)) {
                invoke.reject("Invalid recording")
                return@post
            }
            val dir = File(host.cacheDir, id)
            try {
                val result = JSObject()
                if (args.optString("action") == "publish") {
                    result.put("path", save(File(dir, "capture.gif"), args.optString("name"), "image/gif"))
                    result.put("frames", dir.listFiles()?.count { it.extension == "jpg" } ?: 0)
                }
                invoke.resolve(result)
            } catch (_: Exception) { invoke.reject("GIF export failed") }
            finally { discard(dir) }
        }
    }

    // Copy encoded samples starting at a keyframe without interrupting mpv.
    private fun clip(source: JSONObject, file: File, start: Long, end: Long): Double {
        val input = MediaExtractor()
        try {
            val headers = source.optJSONObject("headers") ?: JSONObject()
            val fields = headers.keys().asSequence().associateWith { headers.getString(it) }
            input.setDataSource(host, Uri.parse(source.getString("url")), fields)
            val output = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            try {
                val tracks = mutableMapOf<Int, Int>()
                for (kind in listOf("video/", "audio/")) {
                    val index = (0 until input.trackCount).firstOrNull {
                        input.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith(kind) == true
                    } ?: continue
                    val format = input.getTrackFormat(index)
                    if (format.containsKey(MediaFormat.KEY_ROTATION)) {
                        output.setOrientationHint(format.getInteger(MediaFormat.KEY_ROTATION))
                    }
                    tracks[index] = output.addTrack(format)
                    input.selectTrack(index)
                }
                check(tracks.isNotEmpty())
                input.seekTo(start, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
                val origin = input.sampleTime
                check(origin >= 0 && origin < end && end - origin <= 150_000_000)
                val bytes = ByteBuffer.allocateDirect(8 * 1024 * 1024)
                val info = MediaCodec.BufferInfo()
                output.start()
                var last = origin
                while (input.sampleTrackIndex >= 0 && input.sampleTime < end) {
                    bytes.clear()
                    val size = input.readSampleData(bytes, 0)
                    if (size < 0) break
                    val sync = input.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
                    val pts = input.sampleTime
                    info.set(0, size, (pts - origin).coerceAtLeast(0), if (sync) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                    output.writeSampleData(tracks.getValue(input.sampleTrackIndex), bytes, info)
                    last = maxOf(last, pts)
                    if (!input.advance()) break
                }
                output.stop()
                check(last > origin)
                return (last - origin) / 1e6
            } finally { output.release() }
        } finally { input.release() }
    }

    fun run(args: JSONObject, invoke: Invoke, view: SurfaceView, mpv: MPVLib, source: JSONObject) {
        val name = args.optString("name")
        val action = args.optString("action")
        if (action == "clip") {
            val end = mpv.getPropertyDouble("time-pos") ?: 0.0
            val start = (end - args.optDouble("seconds", 15.0).coerceIn(1.0, 120.0)).coerceAtLeast(0.0)
            if (end - start < 0.5) { invoke.reject("Not enough playback to clip yet"); return }
            val file = File(host.cacheDir, "clip-" + UUID.randomUUID() + ".mp4")
            worker.post {
                try {
                    val duration = clip(source, file, (start * 1e6).toLong(), (end * 1e6).toLong())
                    val path = save(file, name, "video/mp4")
                    invoke.resolve(JSObject().apply { put("path", path); put("duration", duration) })
                } catch (_: Exception) { invoke.reject("Clip save failed") }
                finally { file.delete() }
            }
            return
        }
        val aspect = mpv.getPropertyDouble("video-params/aspect") ?: (view.width.toDouble()/view.height.coerceAtLeast(1))
        val w = min(view.width, (view.height * aspect).toInt()).coerceAtLeast(1)
        val h = min(view.height, (view.width / aspect).toInt()).coerceAtLeast(1)
        val x = (view.width - w)/2
        val y = (view.height - h)/2
        val rect = Rect(x,y,x+w,y+h)
        worker.post {
            when (action) {
                "start" -> {
                    val dir = File(host.cacheDir, "gif-" + UUID.randomUUID())
                    if (recording != null || !dir.mkdir()) { invoke.reject("Cannot record GIF"); return@post }
                    recording = dir
                    invoke.resolve(JSObject())
                    frame(view,rect,dir,0)
                }
                "finish" -> {
                    val dir = recording
                    recording = null
                    if (dir == null) invoke.reject("No recording")
                    else invoke.resolve(JSObject().apply { put("directory",dir.absolutePath) })
                }
                "screenshot" -> {
                    val dest = File(host.cacheDir,"shot-" + UUID.randomUUID() + ".png")
                    copy(view,rect,1.0) { bitmap ->
                        try {
                            dest.outputStream().use { check(checkNotNull(bitmap).compress(Bitmap.CompressFormat.PNG,100,it)) }
                            val path = save(dest,name,"image/png")
                            invoke.resolve(JSObject().apply { put("ok",true); put("path",path) })
                        } catch (_: Exception) { invoke.reject("Frame grab failed") }
                        finally { dest.delete() }
                    }
                }
                else -> invoke.reject("Unknown capture")
            }
        }
    }

    private fun frame(view: SurfaceView, rect: Rect, dir: File, index: Int) {
        if (recording != dir || index >= 240) return
        val start = android.os.SystemClock.uptimeMillis()
        copy(view,rect,min(1.0,480.0/maxOf(rect.width(),rect.height()))) { bitmap ->
            if (recording == dir && bitmap != null) runCatching {
                File(dir,start.toString().padStart(16,'0')+".jpg").outputStream().use {
                    bitmap.compress(Bitmap.CompressFormat.JPEG,89,it)
                }
            }
            if (recording == dir) worker.postAtTime({ frame(view,rect,dir,index+1) }, start+125)
        }
    }

    private fun copy(view: SurfaceView, rect: Rect, scale: Double, done: (Bitmap?) -> Unit) {
        val bitmap = Bitmap.createBitmap((rect.width()*scale).toInt().coerceAtLeast(1),
            (rect.height()*scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        try {
            PixelCopy.request(view,rect,bitmap,{ status ->
                try { done(if (status == PixelCopy.SUCCESS) bitmap else null) }
                finally { bitmap.recycle() }
            },worker)
        } catch (_: IllegalArgumentException) { bitmap.recycle(); done(null) }
    }
}
