package app.harbor

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.drawable.Icon
import android.media.session.MediaSession
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager

/** What the notification shows. The session belongs to the track that is playing. */
internal class MusicNotice(
    val token: MediaSession.Token,
    val title: String,
    val artist: String,
    val artwork: Bitmap?,
    val playing: Boolean
)

/** Keeps music playing, and its controls on screen, while Harbor is not in front. Main thread only. */
class HarborMusicService : Service() {
    private var awake: PowerManager.WakeLock? = null

    companion object {
        private const val ID = 11470
        private const val CHANNEL = "harbor.music"
        private const val PAUSED_LIMIT = 10 * 60_000L
        private const val NEXT_TRACK_LIMIT = 45_000L
        private val handler = Handler(Looper.getMainLooper())
        private val expire = Runnable { stop() }
        private var running: HarborMusicService? = null
        private var host: Context? = null
        private var notice: MusicNotice? = null
        internal var onControl: ((String) -> Unit)? = null

        val active get() = running != null

        internal fun show(context: Context, next: MusicNotice) {
            val wasPlaying = notice?.playing
            notice = next
            host = context.applicationContext
            if (wasPlaying != next.playing || next.playing) handler.removeCallbacks(expire)
            if (!next.playing && wasPlaying != false) handler.postDelayed(expire, PAUSED_LIMIT)
            val service = running
            // Android refuses to start a service from the background, so a running one is updated in place.
            if (service != null) service.refresh()
            else if (next.playing) runCatching {
                context.startForegroundService(Intent(context, HarborMusicService::class.java))
            }
        }

        /** The page picks the next song. Stay alive until it does, but not for ever. */
        internal fun awaitNext() {
            if (running == null) return
            handler.removeCallbacks(expire)
            handler.postDelayed(expire, NEXT_TRACK_LIMIT)
        }

        internal fun stop() {
            handler.removeCallbacks(expire)
            notice = null
            host?.let { it.stopService(Intent(it, HarborMusicService::class.java)) }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val control = intent?.action
        if (control != null && running != null) {
            onControl?.invoke(control)
            return START_NOT_STICKY
        }
        running = this
        refresh()
        // Playback may have stopped before Android delivered the start.
        if (notice == null) stopSelf()
        return START_NOT_STICKY
    }

    private fun refresh() {
        val current = build(notice)
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(ID, current, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else startForeground(ID, current)
        if (notice?.playing == true) {
            if (awake == null) awake = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Harbor:music").apply { setReferenceCounted(false) }
            // Renewed on every change. The limit only covers a player that never reports back.
            awake?.acquire(6 * 60 * 60_000L)
        } else releaseAwake()
    }

    private fun build(state: MusicNotice?): Notification {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Harbor · Music", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE)
        fun action(name: String, icon: Int, label: String): Notification.Action {
            val intent = PendingIntent.getService(this, 0, Intent(this, HarborMusicService::class.java).setAction(name),
                PendingIntent.FLAG_IMMUTABLE)
            return Notification.Action.Builder(Icon.createWithResource(this, icon), label, intent).build()
        }
        val style = Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2)
        state?.let { style.setMediaSession(it.token) }
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.harbor_status)
            .setContentTitle(state?.title ?: "Harbor").setContentText(state?.artist.orEmpty())
            .setLargeIcon(state?.artwork)
            .setContentIntent(open).setOngoing(state?.playing == true).setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .addAction(action("previous", android.R.drawable.ic_media_previous, "Previous"))
            .addAction(if (state?.playing == true) action("pause", android.R.drawable.ic_media_pause, "Pause")
                else action("play", android.R.drawable.ic_media_play, "Play"))
            .addAction(action("next", android.R.drawable.ic_media_next, "Next"))
            .setStyle(style).build()
    }

    private fun releaseAwake() { awake?.let { if (it.isHeld) it.release() } }

    override fun onTaskRemoved(rootIntent: Intent?) { onControl?.invoke("pause"); stop() }
    override fun onDestroy() {
        running = null
        releaseAwake()
        super.onDestroy()
    }
    override fun onBind(intent: Intent?): IBinder? = null
}
