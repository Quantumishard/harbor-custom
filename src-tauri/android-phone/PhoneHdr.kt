package app.harbor

import android.os.Build
import android.view.Display
import android.view.Surface
import androidx.annotation.Keep
import dev.jdtech.mpv.MPVLib

@Keep
internal object PhoneHdr {
    // The probe ships with the patched renderer. Older Android releases
    // lack ANativeWindow_getBuffersDataSpace.
    private val available = Build.VERSION.SDK_INT >= 28 && try {
        System.loadLibrary("harbor_hdr")
        true
    } catch (_: UnsatisfiedLinkError) {
        false
    }

    private external fun transfer(surface: Surface): String?

    fun output(surface: Surface?): String? =
        if (available && surface?.isValid == true) transfer(surface) else null

    @Suppress("DEPRECATION")
    fun configure(mpv: MPVLib, display: Display?, enabled: Boolean, boost: Boolean, attaching: Boolean = false) {
        val caps = display?.hdrCapabilities
        val types = caps?.supportedHdrTypes ?: intArrayOf()
        val hdr = enabled && available
        val pq = hdr && (Display.HdrCapabilities.HDR_TYPE_HDR10 in types ||
            Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS in types)
        val hlg = hdr && Display.HdrCapabilities.HDR_TYPE_HLG in types
        if (attaching) mpv.setPropertyString("egl-output-format", if (pq || hlg) "rgb10_a2" else "auto")
        val source = mpv.getPropertyString("video-params/gamma")
        val target = phoneHdrTarget(source, pq, hlg, boost)
        val expand = target != null && source != target
        val peak = caps?.desiredMaxLuminance?.takeIf { target != null && it in 10f..10000f }

        // Source hints alone would keep SDR in an SDR surface. Only override
        // the target for inverse tone mapping, and clear it on track changes.
        mpv.setPropertyString("target-colorspace-hint-mode", "source")
        mpv.setPropertyString("target-prim", if (expand) "bt.2020" else "auto")
        mpv.setPropertyString("target-trc", target?.takeIf { expand } ?: "auto")
        mpv.setPropertyString("target-peak", peak?.toInt()?.toString() ?: "auto")
        mpv.setPropertyString("inverse-tone-mapping", if (expand) "yes" else "no")
        mpv.setPropertyString("target-colorspace-hint", if (target != null) "yes" else "no")
    }
}

internal fun phoneHdrTarget(source: String?, pq: Boolean, hlg: Boolean, boost: Boolean): String? =
    when (source) {
        null, "", "auto", "unknown" -> null
        "pq" -> if (pq) source else null
        "hlg" -> if (hlg) source else null
        else -> when {
            !boost -> null
            pq -> "pq"
            hlg -> "hlg"
            else -> null
        }
    }
