package app.harbor

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.util.Log
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import androidx.annotation.Keep
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

@Keep
internal class PhoneDiscord(private val host: Activity) {
    companion object {
        private const val CLIENT = "1560796168663859263"
        private const val REDIRECT = "discord-$CLIENT:/authorize/callback"
        private const val SCOPES = "openid sdk.social_layer_presence"
        private const val STOP = 0
        private const val START = 1
        private const val UPDATE = 2
        private const val STATUS = 3
        private var pending = WeakReference<PhoneDiscord>(null)

        // Only short codes reach the screen and the log, never a response body.
        private fun detail(value: String?) =
            value?.takeIf { it.matches(Regex("[a-z_]{1,40}")) } ?: "refused"

        fun accept(uri: Uri?) {
            if (uri == null || uri.toString().substringBefore('?') != REDIRECT) return
            val owner = pending.get() ?: return
            val challenge = owner.challenge ?: return
            if (uri.getQueryParameter("state") != challenge.first) return
            owner.challenge = null
            pending.clear()
            val code = uri.getQueryParameter("code")
            if (code.isNullOrBlank()) {
                owner.fail("approval ${detail(uri.getQueryParameter("error"))}")
                return
            }
            val id = owner.generation
            owner.worker.execute { owner.exchange(id, code, challenge.second) }
        }
    }

    private external fun gateway(operation: Int, input: String): Int
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val file = AtomicFile(File(host.noBackupFilesDir, "discord.refresh"))
    private var challenge: Pair<String, String>? = null
    private var enabled = false
    @Volatile private var status = if (file.baseFile.exists()) "saved" else "idle"
    @Volatile private var reason = ""
    @Volatile private var generation = 0
    private var refresh: ScheduledFuture<*>? = null
    private var activity = ""
    // Access from the Discord account linked to the Harbor account; replaces this phone's own link.
    @Volatile private var account = ""

    private fun fail(why: String) {
        Log.w("HarborDiscord", "link failed: $why")
        reason = why
        status = "error"
    }

    private fun key(): SecretKey {
        val alias = "harbor.discord"
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance("AES", "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
        return generator.generateKey()
    }

    private fun save(token: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val data = cipher.iv + cipher.doFinal(token.toByteArray())
        val stream = file.startWrite()
        try {
            stream.write(data)
            file.finishWrite(stream)
        } catch (e: Exception) {
            file.failWrite(stream)
            throw e
        }
    }

    private fun restore(): String {
        val data = file.readFully()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, 12))
        return String(cipher.doFinal(data, 12, data.size - 12))
    }

    private fun encode(bytes: ByteArray) =
        Base64.encodeToString(bytes, Base64.NO_WRAP or Base64.NO_PADDING or Base64.URL_SAFE)

    private fun random() = encode(ByteArray(32).also { SecureRandom().nextBytes(it) })

    private fun link() {
        generation++
        worker.execute { refresh?.cancel(false); gateway(STOP, "") }
        val state = random()
        val verifier = random()
        val hash = encode(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))
        val uri = Uri.parse("https://discord.com/oauth2/authorize").buildUpon()
            .appendQueryParameter("client_id", CLIENT)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter("redirect_uri", REDIRECT)
            .appendQueryParameter("scope", SCOPES)
            .appendQueryParameter("state", state)
            .appendQueryParameter("code_challenge", hash)
            .appendQueryParameter("code_challenge_method", "S256").build()
        challenge = state to verifier
        pending = WeakReference(this)
        status = "connecting"
        host.startActivity(Intent(Intent.ACTION_VIEW, uri))
    }

    private fun exchange(id: Int, code: String? = null, verifier: String? = null) {
        if (id != generation) return
        var step = "sign-in"
        try {
            val form = Uri.Builder().appendQueryParameter("client_id", CLIENT)
            if (code != null) {
                form.appendQueryParameter("grant_type", "authorization_code")
                    .appendQueryParameter("code", code)
                    .appendQueryParameter("code_verifier", verifier)
                    .appendQueryParameter("redirect_uri", REDIRECT)
            } else {
                form.appendQueryParameter("grant_type", "refresh_token")
                    .appendQueryParameter("refresh_token", restore())
            }
            val conn = URL("https://discord.com/api/v10/oauth2/token").openConnection() as HttpURLConnection
            val data = try {
                conn.requestMethod = "POST"
                conn.doOutput = true
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 10000
                conn.readTimeout = 15000
                conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                conn.outputStream.use { it.write(form.build().encodedQuery!!.toByteArray()) }
                if (conn.responseCode != 200) {
                    val body = conn.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                    val error = runCatching { JSONObject(body).getString("error") }.getOrNull()
                    step = "sign-in ${conn.responseCode} ${detail(error)}"
                    error("token")
                }
                JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            } finally {
                conn.disconnect()
            }
            if (id != generation) return
            step = "storage"
            save(data.getString("refresh_token"))
            step = "gateway"
            val connected = gateway(START, data.getString("access_token"))
            if (connected != 1) {
                step = "gateway $connected"
                // A new link that never worked leaves nothing behind to unlink.
                if (code != null && id == generation) file.delete()
                error("gateway")
            }
            if (id != generation) return
            if (activity.isNotEmpty()) gateway(UPDATE, activity)
            status = "ready"
            val delay = (data.getLong("expires_in") - 120).coerceAtLeast(60)
            refresh = worker.schedule({ exchange(id) }, delay, TimeUnit.SECONDS)
        } catch (_: Exception) {
            if (id == generation) fail(step)
        }
    }

    private fun connect(id: Int) {
        if (id != generation || account.isEmpty()) return
        val connected = gateway(START, account)
        if (id != generation) return
        if (connected == 1) {
            if (activity.isNotEmpty()) gateway(UPDATE, activity)
            status = "ready"
            return
        }
        fail("gateway $connected")
        // A refused token waits for the app to bring a new one.
        if (connected != -1) retry(id)
    }

    private fun retry(id: Int) {
        if (account.isEmpty()) return
        refresh?.cancel(false)
        refresh = worker.schedule({ connect(id) }, 60, TimeUnit.SECONDS)
    }

    private fun resume() {
        val id = generation
        if (account.isNotEmpty()) {
            status = "connecting"
            worker.execute { connect(id) }
        } else if (status == "saved") {
            status = "connecting"
            worker.execute { exchange(id) }
        }
    }

    private fun useAccount(token: String) {
        if (token == account) return
        generation++
        challenge = null
        account = token
        status = if (file.baseFile.exists()) "saved" else "idle"
        worker.execute { refresh?.cancel(false); gateway(STOP, "") }
        if (enabled) resume()
    }

    private fun reset(forget: Boolean = false) {
        generation++
        challenge = null
        if (pending.get() === this) pending.clear()
        status = if (!forget && file.baseFile.exists()) "saved" else "idle"
        worker.execute {
            refresh?.cancel(false)
            activity = ""
            gateway(STOP, "")
            if (forget) file.delete()
        }
    }

    fun handle(invoke: Invoke) {
        val args = JSONObject(invoke.getRawArgs())
        try {
            when (args.optString("cmd")) {
                "discord_set_enabled" -> {
                    val on = args.optBoolean("on")
                    if (!on && enabled) reset()
                    if (on && !enabled) resume()
                    enabled = on
                }
                "discord_account" -> useAccount(args.optString("token"))
                "link" -> if (enabled && account.isEmpty()) link()
                "unlink" -> reset(true)
                "discord_set_presence", "discord_clear" -> if (enabled) {
                    val next = args.optJSONObject("p")?.toString().orEmpty()
                    val id = generation
                    worker.execute {
                        if (id != generation) return@execute
                        activity = next
                        if (status == "ready" && gateway(UPDATE, next) == 0 && id == generation) {
                            fail("update")
                            retry(id)
                        }
                    }
                }
                "status" -> if (status == "ready") {
                    val id = generation
                    worker.execute {
                        if (gateway(STATUS, "") == 0 && id == generation) {
                            fail("disconnected")
                            retry(id)
                        }
                    }
                }
            }
            val response = JSObject()
            response.put("status", status)
            response.put("saved", file.baseFile.exists())
            if (status == "error") response.put("reason", reason)
            invoke.resolve(response)
        } catch (_: Exception) {
            challenge = null
            fail("request")
            invoke.reject("Discord unavailable")
        }
    }

    fun destroy() {
        reset()
        worker.shutdown()
    }
}

class DiscordCallback : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        PhoneDiscord.accept(intent?.data)
        finish()
    }
}
