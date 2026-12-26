package app.harbor

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.SystemClock
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs

/** One Android session per mpv instance. System controls follow mpv's playback clock. */
internal class PhoneMediaSession(
    private val host: Activity,
    private val title: String,
    private val artist: String,
    private val music: Boolean,
    artworkUrl: String,
    callback: MediaSession.Callback,
    private val handler: Handler
) {
    private val session = MediaSession(host, "Harbor").apply { setCallback(callback, handler) }
    private var publishedDuration = -1L
    private var previous: PlaybackState? = null
    private var artwork: Bitmap? = null
    private var playing = true
    private var released = false

    init {
        if (music) {
            describe()
            notice()
            if (artworkUrl.startsWith("https://") || artworkUrl.startsWith("http://")) Thread {
                val image = runCatching { loadArtwork(artworkUrl) }.getOrNull() ?: return@Thread
                handler.post {
                    if (released) return@post
                    artwork = image
                    describe()
                    notice()
                }
            }.start()
        }
    }

    private fun loadArtwork(url: String): Bitmap? {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 8000
        connection.readTimeout = 8000
        try {
            val data = connection.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val chunk = ByteArray(16384)
                while (true) {
                    val count = input.read(chunk)
                    if (count < 0) break
                    out.write(chunk, 0, count)
                    if (out.size() > 8 shl 20) return null
                }
                out.toByteArray()
            }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 512) sample *= 2
            return BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = sample })
        } finally { connection.disconnect() }
    }

    private fun describe() {
        val metadata = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title.ifBlank { "Harbor" })
        if (artist.isNotBlank()) metadata.putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
        if (publishedDuration > 0) metadata.putLong(MediaMetadata.METADATA_KEY_DURATION, publishedDuration)
        artwork?.let { metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it) }
        session.setMetadata(metadata.build())
    }

    private fun notice() {
        if (music) HarborMusicService.show(host,
            MusicNotice(session.sessionToken, title.ifBlank { "Harbor" }, artist, artwork, playing))
    }

    fun update(playing: Boolean, buffering: Boolean, position: Double, duration: Double, rate: Double, seekable: Boolean) {
        val length = (duration * 1000).toLong()
        if (publishedDuration != length) {
            publishedDuration = length
            describe()
        }
        if (this.playing != playing) {
            this.playing = playing
            notice()
        }
        val state = when {
            !playing -> PlaybackState.STATE_PAUSED
            buffering -> PlaybackState.STATE_BUFFERING
            else -> PlaybackState.STATE_PLAYING
        }
        var actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE
        if (music) actions = actions or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS
        if (seekable) actions = actions or PlaybackState.ACTION_SEEK_TO or
            PlaybackState.ACTION_REWIND or PlaybackState.ACTION_FAST_FORWARD
        val millis = (position * 1000).toLong().coerceAtLeast(0)
        val speed = if (state == PlaybackState.STATE_PLAYING) rate.toFloat() else 0f
        val now = SystemClock.elapsedRealtime()
        previous?.let {
            val elapsed = ((now - it.lastPositionUpdateTime) * it.playbackSpeed).toLong()
            if (it.state == state && it.actions == actions && it.playbackSpeed == speed &&
                abs(millis - it.position - elapsed) < 400) return
        }
        val snapshot = PlaybackState.Builder().setActions(actions)
            .setState(state, millis, speed, now).build()
        session.setPlaybackState(snapshot)
        previous = snapshot
        if (!session.isActive) session.isActive = true
    }

    fun release() {
        released = true
        session.isActive = false
        session.setCallback(null)
        session.release()
    }
}
