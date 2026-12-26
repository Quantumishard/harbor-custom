package app.harbor

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger

class HarborBackgroundService : Service() {
    private var multicast: WifiManager.MulticastLock? = null

    companion object {
        private const val ID = 11471
        // Seeded from the clock: a restarted process must not reuse an earlier alert's id and replace it.
        private val sequence = AtomicInteger(ID + 1 + (System.currentTimeMillis() / 1000 and 0x3FFFFFFF).toInt())
        private fun notification(context: Context, ongoing: Boolean, text: String, title: String, link: String?): Notification {
            val channel = if (ongoing) "harbor.background" else "harbor.alerts"
            val manager = context.getSystemService(NotificationManager::class.java)
            val importance = if (ongoing) NotificationManager.IMPORTANCE_LOW else NotificationManager.IMPORTANCE_DEFAULT
            manager.createNotificationChannel(NotificationChannel(channel, if (ongoing) "Harbor" else "Harbor · Alerts", importance))
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                if (link?.startsWith("harbor://detail/") == true) {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse(link)
                }
            }
            val pending = PendingIntent.getActivity(context, sequence.incrementAndGet(), intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            return Notification.Builder(context, channel)
                .setContentTitle(title).setContentText(text)
                .setSmallIcon(R.drawable.harbor_status)
                .setContentIntent(pending).setOngoing(ongoing).setAutoCancel(!ongoing).build()
        }

        fun alert(host: Context, args: JSONObject) {
            val manager = host.getSystemService(NotificationManager::class.java)
            check(manager.areNotificationsEnabled())
            manager.notify(sequence.incrementAndGet(), notification(host, false, args.getString("body"),
                args.getString("title"), args.optString("deepLink")))
        }

        fun sync(host: Activity, args: JSONObject) {
            val intent = Intent(host, HarborBackgroundService::class.java)
            val serving = args.optBoolean("serving")
            val recording = args.optBoolean("recording")
            if (!serving && !recording) { host.stopService(intent); return }
            check(host.getSystemService(NotificationManager::class.java).areNotificationsEnabled())
            host.startForegroundService(intent.putExtra("serving", serving).putExtra("recording", recording)
                .putExtra("text", args.getString("text")))
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val serving = intent?.getBooleanExtra("serving", false) == true
        val recording = intent?.getBooleanExtra("recording", false) == true
        if (!serving && !recording) { stopSelf(startId); return START_NOT_STICKY }
        val active = notification(this, true, intent?.getStringExtra("text").orEmpty(), "Harbor", null)
        if (Build.VERSION.SDK_INT >= 29) {
            var mask = 0
            if (serving) mask = mask or ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            if (recording) mask = mask or ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            startForeground(ID, active, mask)
        } else startForeground(ID, active)
        if (serving && multicast == null) {
            val wifi = applicationContext.getSystemService(WifiManager::class.java)
            multicast = wifi?.createMulticastLock("Harbor:LAN")?.apply { acquire() }
        } else if (!serving) releaseLock()
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) { stopSelf() }
    private fun releaseLock() {
        multicast?.let { if (it.isHeld) it.release() }
        multicast = null
    }
    override fun onDestroy() { releaseLock(); super.onDestroy() }
    override fun onBind(intent: Intent?): IBinder? = null
}
