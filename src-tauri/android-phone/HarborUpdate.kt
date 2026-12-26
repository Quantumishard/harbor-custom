package app.harbor

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import app.tauri.plugin.Invoke
import java.io.File
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

object HarborUpdate {
    private val busy = AtomicBoolean()
    private val release = Regex("""https://github\.com/HarborCommunity/Harbor/releases/download/v?(\d+\.\d+\.\d+)(?:-beta)?/Harbor-\1-(phone|tv)(-arm64|-x86_64|-universal)?\.apk""")

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo) = if (Build.VERSION.SDK_INT >= 28)
        info.signingInfo?.apkContentsSigners?.toSet().orEmpty() else info.signatures?.toSet().orEmpty()

    @Suppress("DEPRECATION")
    fun install(host: Activity, data: JSONObject, invoke: Invoke) {
        val url = data.getString("url")
        val digest = data.getString("digest")
        require(release.matches(url) && busy.compareAndSet(false, true))
        Thread {
            val apk = File(host.cacheDir, "update.apk")
            try {
                val connection = URL(url).openConnection() as HttpsURLConnection
                connection.connectTimeout = 15000
                connection.readTimeout = 30000
                val hash = MessageDigest.getInstance("SHA-256")
                try {
                    require(connection.responseCode == 200)
                    connection.inputStream.use { input ->
                        apk.outputStream().use { out ->
                            val buffer = ByteArray(65536)
                            var size = 0L
                            while (true) {
                                val n = input.read(buffer)
                                if (n < 0) break
                                size += n
                                require(size <= 512L * 1024 * 1024)
                                hash.update(buffer, 0, n)
                                out.write(buffer, 0, n)
                            }
                        }
                    }
                } finally { connection.disconnect() }
                require(hash.digest().joinToString("") { "%02x".format(it) } == digest)
                val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
                val installed = host.packageManager.getPackageInfo(host.packageName, flags)
                val next = requireNotNull(host.packageManager.getPackageArchiveInfo(apk.path, flags))
                require(next.packageName == installed.packageName && next.versionCode > installed.versionCode)
                require(signers(next).isNotEmpty() && signers(next) == signers(installed))
                val uri = FileProvider.getUriForFile(host, host.packageName+".fileprovider", apk)
                host.runOnUiThread {
                    try {
                        host.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                        invoke.resolve()
                    } catch (_: Exception) { invoke.reject("Installer unavailable") }
                    finally { busy.set(false) }
                }
            } catch (_: Exception) {
                apk.delete()
                busy.set(false)
                invoke.reject("Could not download or verify Android update")
            }
        }.start()
    }
}
