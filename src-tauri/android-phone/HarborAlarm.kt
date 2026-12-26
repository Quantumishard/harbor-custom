package app.harbor

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

// Keep one wakeup for all opt-in local alerts. No webhook URLs or credentials leave the WebView.
class HarborAlarm : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = refresh(context, null)

    companion object {
        fun refresh(context: Context, request: JSONObject?) {
            val prefs = context.getSharedPreferences("harbor.alarms", Context.MODE_PRIVATE)
            val manager = context.getSystemService(AlarmManager::class.java)
            val wake = PendingIntent.getBroadcast(context, 0, Intent(context, HarborAlarm::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val now = System.currentTimeMillis()
            var next = Long.MAX_VALUE
            val edit = prefs.edit()
            for (group in listOf("sports","tv")) {
                val replace = request?.optString("group") == group
                if (replace && request!!.optBoolean("enabled")) {
                    // Deliver due reminders before a periodic schedule refresh can discard them.
                    val old = JSONArray(prefs.getString(group,"[]"))
                    for (i in 0 until old.length()) {
                        val event = old.getJSONObject(i)
                        if (now - event.getLong("at") in 0L until 1800000L)
                            runCatching { HarborBackgroundService.alert(context,event) }
                    }
                }
                val events = if (replace) request!!.getJSONArray("events") else JSONArray(prefs.getString(group,"[]"))
                val pending = JSONArray()
                for (i in 0 until minOf(events.length(), 200)) {
                    val event = events.getJSONObject(i)
                    val at = event.getLong("at")
                    if (at <= now) {
                        if (!replace && now - at < 1800000L) runCatching { HarborBackgroundService.alert(context,event) }
                    } else {
                        next = minOf(next, at)
                        pending.put(event)
                    }
                }
                edit.putString(group,pending.toString())
            }
            edit.apply()
            if (next == Long.MAX_VALUE) manager.cancel(wake)
            else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake)
        }
    }
}
